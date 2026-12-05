// @vitest-environment node

import { mkdtemp, readFile, rm } from "node:fs/promises";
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
