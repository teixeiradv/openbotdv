import { afterEach, describe, expect, it, vi } from "vitest";
import { waitForDevelopmentApi } from "./dev-services";

describe("waitForDevelopmentApi", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("waits for an API that becomes healthy after 30 seconds", async () => {
    vi.useFakeTimers();
    const startedAt = Date.now();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: Date.now() - startedAt >= 44_000 ? 200 : 503 })),
    );

    const child = { exitCode: null };
    const waiting = waitForDevelopmentApi("3100", child);
    const result = expect(waiting).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(44_100);
    await result;
  });
});
