// @vitest-environment node

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IPHONE_INSTRUCTION_V1, isIphoneInstructionV1 } from "@openbot/contracts/iphone-instruction-v1";
import { afterEach, describe, expect, it } from "vitest";
import { IphoneInstructionBridge, isPrivateLanAddress } from "./iphone-instruction-bridge";

const bridges: IphoneInstructionBridge[] = [];
const directories: string[] = [];
afterEach(async () => {
  for (const bridge of bridges) await bridge.close();
  for (const path of directories) await rm(path, { recursive: true, force: true });
  bridges.length = 0;
  directories.length = 0;
});

async function setup() {
  const directory = await mkdtemp(join(tmpdir(), "openbot-iphone-test-"));
  directories.push(directory);
  const tokenFile = join(directory, "token.txt");
  const bridge = new IphoneInstructionBridge({
    tokenFile,
    bindAddress: "127.0.0.1",
    port: 0,
    allowLoopbackForTest: true,
  });
  bridges.push(bridge);
  await bridge.initialize();
  const token = (await readFile(tokenFile, "utf8")).trim();
  return { bridge, token, tokenFile, port: bridge.port ?? 0 };
}

function request(port: number, path: string, body: unknown, token: string) {
  return fetch(`http://127.0.0.1:${port}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}

describe("iPhone instruction bridge", () => {
  it("keeps a token outside the repository and returns no token to the claim client", async () => {
    const { bridge, token, port } = await setup();
    const receipt = bridge.enqueue({ kind: "create_reminder", title: "Call home" });
    const claimed = await request(port, IPHONE_INSTRUCTION_V1.claim, {}, token);
    expect(claimed.status).toBe(200);
    const body = await claimed.json();
    expect(body).toMatchObject({
      version: 1,
      id: receipt.id,
      instruction: { kind: "create_reminder", title: "Call home" },
    });
    expect(JSON.stringify(body)).not.toContain(token);
    expect(
      (await request(port, IPHONE_INSTRUCTION_V1.acknowledge, { id: receipt.id, status: "done" }, token)).status,
    ).toBe(200);
    expect((await request(port, IPHONE_INSTRUCTION_V1.claim, {}, token)).status).toBe(204);
  });

  it("rejects a wrong token and an Origin header", async () => {
    const { bridge, token, port } = await setup();
    bridge.enqueue({ kind: "open_app", app: "Maps" });
    expect((await request(port, IPHONE_INSTRUCTION_V1.claim, {}, "wrong-token")).status).toBe(401);
    const forbidden = await fetch(`http://127.0.0.1:${port}${IPHONE_INSTRUCTION_V1.claim}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}`, origin: "https://example.com" },
      body: "{}",
    });
    expect(forbidden.status).toBe(403);
    const wrongHostStatus = await new Promise<number | undefined>((resolve, reject) => {
      const request = httpRequest(
        {
          hostname: "127.0.0.1",
          port,
          path: IPHONE_INSTRUCTION_V1.claim,
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${token}`, host: "example.com" },
        },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        },
      );
      request.on("error", reject);
      request.end("{}");
    });
    expect(wrongHostStatus).toBe(403);
  });

  it("rejects malformed claim and acknowledgement payloads", async () => {
    const { token, port } = await setup();
    expect((await request(port, IPHONE_INSTRUCTION_V1.claim, { unexpected: true }, token)).status).toBe(400);
    expect(
      (await request(port, IPHONE_INSTRUCTION_V1.acknowledge, { id: "unknown", status: "sent" }, token)).status,
    ).toBe(400);
    const invalidJson = await fetch(`http://127.0.0.1:${port}${IPHONE_INSTRUCTION_V1.claim}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: "{",
    });
    expect(invalidJson.status).toBe(400);
  });

  it("refuses a public or loopback bind in production", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-iphone-test-"));
    directories.push(directory);
    for (const bindAddress of ["8.8.8.8", "127.0.0.1", "0.0.0.0"]) {
      const bridge = new IphoneInstructionBridge({ tokenFile: join(directory, "token.txt"), bindAddress, port: 0 });
      bridges.push(bridge);
      await expect(bridge.initialize()).rejects.toThrow("No private LAN IPv4 address");
      expect(bridge.address).toBeNull();
    }
  });

  it("refuses a LAN bind whose Windows network profile is not Private, and reports why", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-iphone-test-"));
    directories.push(directory);
    for (const category of ["Public", "DomainAuthenticated", null]) {
      const bridge = new IphoneInstructionBridge({
        tokenFile: join(directory, "token.txt"),
        bindAddress: "192.168.0.10",
        port: 0,
        networkCategory: async () => category,
      });
      bridges.push(bridge);
      await expect(bridge.initialize()).rejects.toThrow(/only starts on a Private network/);
      expect(bridge.address).toBeNull();
      expect(bridge.status).toEqual({ listening: false, error: expect.stringMatching(/Private network/) });
      expect(() => bridge.enqueue({ kind: "create_reminder", title: "Call home" })).toThrow(
        /is unavailable: .*Private network/,
      );
    }
  });

  it("exposes a failed bind in the status without the token", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-iphone-test-"));
    directories.push(directory);
    const tokenFile = join(directory, "token.txt");
    // A private address that no interface owns makes the real bind fail.
    const bridge = new IphoneInstructionBridge({
      tokenFile,
      bindAddress: "10.255.255.254",
      port: 0,
      networkCategory: async () => "Private",
    });
    bridges.push(bridge);
    const failure = await bridge.initialize().then(
      () => null,
      (error: unknown) => error,
    );
    const token = (await readFile(tokenFile, "utf8")).trim();
    expect(bridge.status).toEqual({ listening: false, error: expect.stringMatching(/EADDRNOTAVAIL/) });
    expect(String(failure)).not.toContain(token);
    expect(JSON.stringify(bridge.status)).not.toContain(token);
  });

  it("rotation revokes the old token and clears pending instructions", async () => {
    const { bridge, token, tokenFile, port } = await setup();
    bridge.enqueue({ kind: "open_app", app: "Maps" });
    await bridge.rotateToken();
    expect((await request(port, IPHONE_INSTRUCTION_V1.claim, {}, token)).status).toBe(401);
    const next = (await readFile(tokenFile, "utf8")).trim();
    expect((await request(port, IPHONE_INSTRUCTION_V1.claim, {}, next)).status).toBe(204);
  });

  it("rejects destructive actions and recognizes only private IPv4 peers", () => {
    expect(isIphoneInstructionV1({ kind: "delete_file", path: "/" })).toBe(false);
    expect(isIphoneInstructionV1({ kind: "send_message", recipient: "Alice", text: "Hello" })).toBe(false);
    expect(
      isIphoneInstructionV1({ kind: "send_message", recipient: "Alice", text: "Hello", requiresConfirmation: true }),
    ).toBe(true);
    expect(isPrivateLanAddress("::ffff:192.168.1.4")).toBe(true);
    expect(isPrivateLanAddress("172.32.0.4")).toBe(false);
    expect(isPrivateLanAddress("8.8.8.8")).toBe(false);
  });
});
