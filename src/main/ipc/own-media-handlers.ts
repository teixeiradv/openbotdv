import { OWN_MEDIA_KEY_LIMIT, type OwnMediaConfirmInput, type OwnMediaSaveKeyInput } from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { sourceText } from "@openbot/i18n/source";
import { registerSecretValue } from "@openbot/logging";
import { runCauseEffect } from "../../backend/effect-boundary";
import type { OwnMediaSettings } from "../own-media-settings";
import { handler, type IpcGroupHandlers, payloadHandler } from "./define-ipc-group";

export interface OwnMediaIpcDependencies {
  ownMedia: OwnMediaSettings;
}

function parseOwnMediaKey(value: unknown): OwnMediaSaveKeyInput {
  if (!isDynamicRecord(value) || typeof value.key !== "string" || !value.key.trim())
    throw new Error(sourceText("error.provider.keyRequired"));
  const key = value.key.trim();
  registerSecretValue(key);
  if (key.length > OWN_MEDIA_KEY_LIMIT) throw new Error(sourceText("error.provider.keyTooLong"));
  return { key };
}

function parseOwnMediaConfirm(value: unknown): OwnMediaConfirmInput {
  if (!isDynamicRecord(value) || typeof value.confirm !== "boolean")
    throw new Error("Invalid media confirmation choice.");
  return { confirm: value.confirm };
}

export function ownMediaIpcHandlers({ ownMedia }: OwnMediaIpcDependencies): Pick<IpcGroupHandlers, "ownMedia"> {
  return {
    ownMedia: {
      getState: handler(() => ownMedia.state()),
      saveKey: payloadHandler(parseOwnMediaKey, ({ key }) => runCauseEffect(ownMedia.saveKey(key))),
      removeKey: handler(() => runCauseEffect(ownMedia.removeKey())),
      checkKey: handler(() => runCauseEffect(ownMedia.checkKey())),
      setConfirm: payloadHandler(parseOwnMediaConfirm, ({ confirm }) => runCauseEffect(ownMedia.setConfirm(confirm))),
    },
  };
}
