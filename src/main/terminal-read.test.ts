// @vitest-environment node

import { describe, expect, it } from "vitest";
import { terminalReadLines } from "./terminal-read";

describe("terminal read tail", () => {
  it("keeps only the last bounded lines and removes ANSI", () => {
    const input = `${Array.from({ length: 100 }, (_, index) => `line ${index}`).join("\n")}\n\u001b[31mready\u001b[0m`;
    const lines = terminalReadLines(input);
    expect(lines).toHaveLength(80);
    expect(lines.at(-1)).toBe("ready");
    expect(lines[0]).toBe("line 21");
  });

  it("masks a secret reconstructed across output chunks", () => {
    const chunks = ["start\nAPI_", "KEY=abc123def456\n", "done\n"];
    const lines = terminalReadLines(chunks.join(""));
    expect(lines.join("\n")).not.toContain("abc123def456");
    expect(lines[1]).toContain("[redacted]");
  });

  it("masks Portuguese labels, PWD assignments and inline -p passwords", () => {
    const input = [
      "senha: hunter2-longa",
      "chave do cliente = abc",
      "PWD=/home/davi",
      "mysql -u root -pSenhaForte123 banco",
      "Installing package 12/30",
    ].join("\n");
    const lines = terminalReadLines(input);
    expect(lines[0]).toBe("[redacted]");
    expect(lines[1]).toBe("[redacted]");
    expect(lines[3]).toBe("[redacted]");
    expect(lines.join("\n")).not.toContain("hunter2");
    expect(lines.join("\n")).not.toContain("SenhaForte123");
    expect(lines[4]).toBe("Installing package 12/30");
  });

  it("replaces a whole PEM private key block with a single redacted line", () => {
    const input = [
      "before",
      "-----BEGIN OPENSSH PRIVATE KEY-----",
      "b3BlbnNzaC1rZXktdjEAAAAABG5vbmU",
      "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      "-----END OPENSSH PRIVATE KEY-----",
      "after",
    ].join("\n");
    const lines = terminalReadLines(input);
    expect(lines).toEqual(["before", "[redacted]", "after"]);
    expect(lines.join("\n")).not.toContain("b3BlbnNzaC1rZXk");
  });

  it("never serializes more than 16 KiB", () => {
    const lines = terminalReadLines(`safe\n${"x".repeat(32_000)}`);
    expect(Buffer.byteLength(lines.join("\n"), "utf8")).toBeLessThanOrEqual(16 * 1024);
  });
});
