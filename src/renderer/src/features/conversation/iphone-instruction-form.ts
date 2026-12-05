import { type IphoneInstructionV1, isIphoneInstructionV1 } from "@openbot/contracts/iphone-instruction-v1";

export type IphoneInstructionKind = IphoneInstructionV1["kind"];
export type IphoneInstructionFields = Readonly<Record<string, string>>;

export function iphoneInstructionFromForm(
  kind: IphoneInstructionKind,
  fields: IphoneInstructionFields,
): IphoneInstructionV1 | null {
  let candidate: unknown;
  switch (kind) {
    case "open_app":
      candidate = { kind, app: fields.app };
      break;
    case "create_reminder":
      candidate = { kind, title: fields.title };
      break;
    case "play_media":
      candidate = { kind, url: fields.url };
      break;
    case "dictate_text":
      candidate = { kind, prompt: fields.prompt };
      break;
    case "send_message":
      candidate = { kind, recipient: fields.recipient, text: fields.text, requiresConfirmation: true };
      break;
  }
  return isIphoneInstructionV1(candidate) ? candidate : null;
}
