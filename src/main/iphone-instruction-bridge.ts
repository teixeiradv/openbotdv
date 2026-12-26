import { execFile } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { isIP } from "node:net";
import { networkInterfaces } from "node:os";
import { promisify } from "node:util";
import {
  IPHONE_INSTRUCTION_TTL_MS,
  IPHONE_INSTRUCTION_V1,
  type IphoneInstructionV1,
} from "@openbot/contracts/iphone-instruction-v1";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { writeFileAtomically } from "../backend/atomic-json-file";
import { runCauseEffect } from "../backend/effect-boundary";
import { readBodyWithin } from "./http-body";

export const IPHONE_INSTRUCTION_TOKEN_FILE = "iphone-instruction-token-v1.txt";
const DEFAULT_PORT = 18_766;
const BODY_LIMIT = 2_048;
const PENDING_LIMIT = 8;

interface PendingInstruction {
  id: string;
  instruction: IphoneInstructionV1;
  expiresAt: number;
}

export interface IphoneInstructionBridgeOptions {
  tokenFile: string;
  bindAddress?: string;
  port?: number;
  now?: () => number;
  allowLoopbackForTest?: boolean;
  /** Returns the Windows network category of the interface that owns `address`. Injectable for tests. */
  networkCategory?: (address: string) => Promise<string | null>;
}

export class IphoneInstructionBridge {
  readonly #options: IphoneInstructionBridgeOptions;
  readonly #now: () => number;
  readonly #pending = new Map<string, PendingInstruction>();
  #token: Buffer | null = null;
  #server: Server | null = null;
  #port: number | null = null;
  #address: string | null = null;
  #startupError: string | null = null;

  /** Why the listener did not start, or null. */
  get startupError(): string | null {
    return this.#startupError;
  }

  /** Whether the listener runs and, if it did not start, why. Contains no token. */
  get status(): { listening: boolean; error: string | null } {
    return { listening: this.#server !== null, error: this.#startupError };
  }

  constructor(options: IphoneInstructionBridgeOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
  }

  get port(): number | null {
    return this.#port;
  }

  get address(): string | null {
    return this.#address;
  }

  async initialize(): Promise<void> {
    try {
      await this.#loadTokenAndStart();
      this.#startupError = null;
    } catch (error) {
      this.#startupError = error instanceof Error ? error.message : "unknown startup error";
      throw error;
    }
  }

  async #loadTokenAndStart(): Promise<void> {
    let token: string;
    try {
      token = (await readFile(this.#options.tokenFile, "utf8")).trim();
      if (!/^[A-Za-z0-9_-]{43}$/u.test(token)) throw new Error("The iPhone instruction token file is invalid.");
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
      token = randomBytes(32).toString("base64url");
      await runCauseEffect(writeFileAtomically(this.#options.tokenFile, `${token}\n`, { createDirectory: true }));
    }
    this.#token = Buffer.from(token);
    await this.#start();
  }

  async rotateToken(): Promise<void> {
    if (!this.#token) throw new Error("The iPhone instruction listener is unavailable.");
    const next = randomBytes(32).toString("base64url");
    await runCauseEffect(writeFileAtomically(this.#options.tokenFile, `${next}\n`, { createDirectory: true }));
    this.#token = Buffer.from(next);
    this.#pending.clear();
  }

  async close(): Promise<void> {
    const server = this.#server;
    this.#server = null;
    this.#token = null;
    this.#port = null;
    this.#address = null;
    this.#pending.clear();
    if (!server) return;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  enqueue(instruction: IphoneInstructionV1): { id: string; expiresAt: number } {
    if (!this.#server || !this.#token) throw new Error(unavailableMessage(this.#startupError));
    this.#expire();
    if (this.#pending.size >= PENDING_LIMIT) throw new Error("Too many pending iPhone instructions.");
    const id = randomBytes(12).toString("base64url");
    const expiresAt = this.#now() + IPHONE_INSTRUCTION_TTL_MS;
    this.#pending.set(id, { id, instruction, expiresAt });
    return { id, expiresAt };
  }

  async #start(): Promise<void> {
    if (this.#server) return;
    const address = this.#options.bindAddress ?? privateLanAddress();
    if (
      !address ||
      !isPrivateLanAddress(address) ||
      (address.startsWith("127.") && !(this.#options.port === 0 && this.#options.allowLoopbackForTest))
    )
      throw new Error("No private LAN IPv4 address is available for the iPhone listener.");
    if (!address.startsWith("127.")) {
      const category = await (this.#options.networkCategory ?? windowsNetworkCategory)(address);
      if (category !== "Private")
        throw new Error(
          `Windows marks the network of ${address} as ${category ?? "unknown"}; the iPhone listener only starts on a Private network. Set this network to Private in Windows settings.`,
        );
    }
    const server = createServer((request, response) => void this.#handle(request, response));
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(this.#options.port ?? DEFAULT_PORT, address, () => {
        server.removeListener("error", reject);
        resolve();
      });
    });
    const bound = server.address();
    if (!bound || typeof bound === "string") {
      server.close();
      throw new Error("The iPhone instruction listener has no TCP port.");
    }
    this.#server = server;
    this.#port = bound.port;
    this.#address = address;
  }

  async #handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = request.url;
    if (
      !this.#address ||
      !this.#port ||
      !isPrivateLanAddress(request.socket.remoteAddress) ||
      request.headers.host !== `${this.#address}:${this.#port}` ||
      request.headers.origin !== undefined
    )
      return send(response, 403, { error: "forbidden" });
    if (
      request.method !== "POST" ||
      (path !== IPHONE_INSTRUCTION_V1.claim && path !== IPHONE_INSTRUCTION_V1.acknowledge)
    )
      return send(response, 404, { error: "not found" });
    if (!authorized(request.headers.authorization, this.#token)) return send(response, 401, { error: "unauthorized" });
    if (request.headers["content-type"]?.split(";", 1)[0]?.trim() !== "application/json")
      return send(response, 415, { error: "JSON required" });
    const body = await readBodyWithin(request, BODY_LIMIT).catch(() => null);
    if (body === null) return send(response, 413, { error: "request too large" });
    let value: unknown;
    try {
      value = JSON.parse(body.toString("utf8"));
    } catch {
      return send(response, 400, { error: "invalid JSON" });
    }
    if (!isDynamicRecord(value)) return send(response, 400, { error: "invalid request" });
    this.#expire();
    if (path === IPHONE_INSTRUCTION_V1.claim) {
      if (Object.keys(value).length !== 0) return send(response, 400, { error: "invalid request" });
      const item = this.#pending.values().next().value;
      if (!item) return send(response, 204, null);
      return send(response, 200, { version: 1, ...item });
    }
    if (
      Object.keys(value).length !== 2 ||
      typeof value.id !== "string" ||
      (value.status !== "done" && value.status !== "cancelled")
    )
      return send(response, 400, { error: "invalid acknowledgement" });
    if (!this.#pending.delete(value.id)) return send(response, 404, { error: "instruction not found" });
    send(response, 200, { ok: true });
  }

  #expire(): void {
    const now = this.#now();
    for (const [id, item] of this.#pending) if (item.expiresAt <= now) this.#pending.delete(id);
  }
}

export function unavailableMessage(reason: string | null): string {
  return reason
    ? `The iPhone instruction listener is unavailable: ${reason}`
    : "The iPhone instruction listener is unavailable.";
}

function authorized(value: string | undefined, token: Buffer | null): boolean {
  if (!value?.startsWith("Bearer ") || !token) return false;
  const candidate = Buffer.from(value.slice(7));
  return candidate.length === token.length && timingSafeEqual(candidate, token);
}

export function isPrivateLanAddress(value: string | undefined): boolean {
  if (!value) return false;
  const address = value.startsWith("::ffff:") ? value.slice(7) : value;
  if (isIP(address) !== 4) return false;
  const octets = address.split(".").map(Number);
  return (
    octets[0] === 127 ||
    octets[0] === 10 ||
    (octets[0] === 172 && (octets[1] ?? 0) >= 16 && (octets[1] ?? 0) <= 31) ||
    (octets[0] === 192 && octets[1] === 168)
  );
}

function privateLanAddress(): string | null {
  for (const entries of Object.values(networkInterfaces()))
    for (const entry of entries ?? [])
      if (!entry.internal && entry.family === "IPv4" && isPrivateLanAddress(entry.address)) return entry.address;
  return null;
}

const execFileAsync = promisify(execFile);

// Address comes from isPrivateLanAddress (validated IPv4), so interpolating it into the command is safe.
async function windowsNetworkCategory(address: string): Promise<string | null> {
  if (process.platform !== "win32") return "Private";
  try {
    const { stdout } = await execFileAsync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `(Get-NetIPAddress -IPAddress ${address} | Get-NetConnectionProfile).NetworkCategory`,
      ],
      { timeout: 5_000, windowsHide: true },
    );
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  response.end(status === 204 ? undefined : JSON.stringify(body));
}
