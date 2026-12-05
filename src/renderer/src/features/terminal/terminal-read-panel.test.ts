import { afterEach, describe, expect, it, vi } from "vitest";
import { startSequentialPolling } from "./terminal-read-poll";
import { redactTerminalLine } from "./terminal-read-security";

afterEach(() => {
  vi.useRealTimers();
});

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

describe("startSequentialPolling", () => {
  it("waits for a request to finish before starting the next poll", async () => {
    vi.useFakeTimers();
    const resolvers: Array<() => void> = [];
    const poll = vi.fn(() => new Promise<void>((resolve) => resolvers.push(resolve)));
    const stop = startSequentialPolling(poll, 4_000);

    expect(poll).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(8_000);
    expect(poll).toHaveBeenCalledTimes(1);

    resolvers.shift()?.();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(3_999);
    expect(poll).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(poll).toHaveBeenCalledTimes(2);

    stop();
  });

  it("does not schedule another poll after it stops", async () => {
    vi.useFakeTimers();
    const poll = vi.fn().mockResolvedValue(undefined);
    const stop = startSequentialPolling(poll, 4_000);
    await Promise.resolve();
    stop();
    await vi.advanceTimersByTimeAsync(8_000);

    expect(poll).toHaveBeenCalledTimes(1);
  });
});
