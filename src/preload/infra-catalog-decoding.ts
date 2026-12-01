import { isInfraCatalog } from "@openbot/contracts/ipc";
import { guardedDecoder } from "@openbot/contracts/ipc-decoding";

export const decodeInfraCatalog = guardedDecoder(isInfraCatalog, "infrastructure catalog");
