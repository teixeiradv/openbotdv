import { describe, expect, it } from "vitest";
import { redactTerminalLine } from "./terminal-read-security";

describe("redactTerminalLine", () => {
  it("hides lines that label credentials", () => {
    expect(redactTerminalLine("OPENAI_API_KEY=sk-example-secret")).toBe("[redacted]");
    expect(redactTerminalLine("Authorization: Bearer abcdefgh12345678")).toBe("[redacted]");
    expect(redactTerminalLine("password: correct horse battery staple")).toBe("[redacted]");
  });

  it("keeps ordinary output readable", () => {
    expect(redactTerminalLine("Installing package 12/30")).toBe("Installing package 12/30");
  });
});
