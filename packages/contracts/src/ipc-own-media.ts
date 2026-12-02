import { isDynamicRecord } from "./runtime-values";

export type OwnMediaProviderId = "fal";

export const OWN_MEDIA_KEY_LIMIT = 512;

export interface OwnMediaState {
  provider: OwnMediaProviderId;
  keySaved: boolean;
  keyUnreadable: boolean;
  confirm: boolean;
}

export type OwnMediaKeyCheck =
  | { status: "valid"; balance: number | null; currency: string | null }
  | { status: "invalid" }
  | { status: "missing" }
  | { status: "failed"; reason: string };

export interface OwnMediaSaveKeyInput {
  key: string;
}

export interface OwnMediaConfirmInput {
  confirm: boolean;
}

export function isOwnMediaState(value: unknown): value is OwnMediaState {
  return (
    isDynamicRecord(value) &&
    value.provider === "fal" &&
    typeof value.keySaved === "boolean" &&
    typeof value.keyUnreadable === "boolean" &&
    typeof value.confirm === "boolean"
  );
}

export function isOwnMediaKeyCheck(value: unknown): value is OwnMediaKeyCheck {
  if (!isDynamicRecord(value)) return false;
  switch (value.status) {
    case "valid":
      return (
        (value.balance === null || typeof value.balance === "number") &&
        (value.currency === null || typeof value.currency === "string")
      );
    case "invalid":
    case "missing":
      return true;
    case "failed":
      return typeof value.reason === "string";
    default:
      return false;
  }
}
