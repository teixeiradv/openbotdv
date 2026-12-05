import { describe, expect, it } from "vitest";
import { decodeIphoneInstructionQueueResult } from "./iphone-instruction-decoding";

describe("iPhone instruction preload boundary", () => {
  it("accepts the receipt only, without extra fields", () => {
    expect(decodeIphoneInstructionQueueResult({ ok: true, id: "receipt", expiresAt: 1_800_000_000_000 })).toEqual({
      ok: true,
      id: "receipt",
      expiresAt: 1_800_000_000_000,
    });
    expect(() =>
      decodeIphoneInstructionQueueResult({ ok: true, id: "receipt", expiresAt: 1, token: "unexpected" }),
    ).toThrow("Invalid iPhone instruction result.");
  });

  it("accepts only known local refusal reasons", () => {
    expect(decodeIphoneInstructionQueueResult({ ok: false, reason: "automation_disabled" })).toEqual({
      ok: false,
      reason: "automation_disabled",
    });
    expect(() => decodeIphoneInstructionQueueResult({ ok: false, reason: "unknown" })).toThrow(
      "Invalid iPhone instruction result.",
    );
  });
});
