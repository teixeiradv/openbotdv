import type { OwnMediaKeyCheck, OwnMediaProviderId } from "@openbot/contracts/ipc";
import { type Effect, Schema } from "effect";
import type { OwnMediaJob, OwnMediaModel } from "./own-media-models";

const OWN_MEDIA_FAILURE_REASONS = [
  "no_key",
  "invalid_key",
  "balance",
  "provider",
  "timeout",
  "network",
  "download",
  "too_large",
] as const;

type OwnMediaFailureReason = (typeof OWN_MEDIA_FAILURE_REASONS)[number];

export class OwnMediaFailed extends Schema.TaggedError<OwnMediaFailed>()("OwnMediaFailed", {
  reason: Schema.Literals(OWN_MEDIA_FAILURE_REASONS),
  detail: Schema.NullOr(Schema.String),
}) {}

export const ownMediaFailed = (reason: OwnMediaFailureReason, detail: string | null) =>
  new OwnMediaFailed({ reason, detail });

export interface OwnMediaOutput {
  bytes: Uint8Array;
  mimeType: string;
}

export interface OwnMediaProvider {
  id: OwnMediaProviderId;
  generate: (key: string, model: OwnMediaModel, job: OwnMediaJob) => Effect.Effect<OwnMediaOutput, OwnMediaFailed>;
  check: (key: string) => Effect.Effect<OwnMediaKeyCheck>;
}

export interface OwnMediaAccess {
  key: () => string | null;
  confirm: () => boolean;
}
