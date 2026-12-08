import { isTerminalSecretLine } from "@openbot/contracts/terminal-secret";

export function redactTerminalLine(line: string): string {
  return isTerminalSecretLine(line) ? "[redacted]" : line;
}
