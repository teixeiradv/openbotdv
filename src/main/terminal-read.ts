import { isTerminalSecretLine, PEM_PRIVATE_KEY_BEGIN, PEM_PRIVATE_KEY_END } from "@openbot/contracts/terminal-secret";
import { redactText } from "@openbot/logging";

export const TERMINAL_READ_LINE_LIMIT = 80;
export const TERMINAL_READ_BYTE_LIMIT = 16 * 1024;

const OMITTED_LINE = "[line omitted]";

function plainText(data: string): string {
  let output = "";
  for (let index = 0; index < data.length; index++) {
    const code = data.charCodeAt(index);
    if (code === 27) {
      const next = data[index + 1];
      if (next === "[") {
        index += 2;
        while (index < data.length && (data.charCodeAt(index) < 64 || data.charCodeAt(index) > 126)) index++;
      } else if (next === "]" || next === "P" || next === "^" || next === "_" || next === "X") {
        index += 2;
        while (index < data.length && data.charCodeAt(index) !== 7) {
          if (data.charCodeAt(index) === 27 && data[index + 1] === "\\") {
            index++;
            break;
          }
          index++;
        }
      } else index++;
      continue;
    }
    if (code === 13) {
      output += "\n";
      if (data[index + 1] === "\n") index++;
    } else if (code === 10) output += "\n";
    else if (code === 9) output += " ";
    else if (code >= 32 && code !== 127) output += data[index];
  }
  return output;
}

export function terminalReadLines(data: string): string[] {
  const cleaned = plainText(data);
  // Redact after joining PTY chunks: a token can span several onData callbacks.
  const redacted = redactText(cleaned);
  const lines: string[] = [];
  let insidePrivateKey = false;
  for (const line of redacted.split("\n")) {
    // Corpo de chave PEM privada sai inteiro: a linha BEGIN vira [redacted] e tudo até END é descartado.
    if (insidePrivateKey) {
      if (PEM_PRIVATE_KEY_END.test(line)) insidePrivateKey = false;
      continue;
    }
    if (PEM_PRIVATE_KEY_BEGIN.test(line)) {
      lines.push("[redacted]");
      insidePrivateKey = !PEM_PRIVATE_KEY_END.test(line);
      continue;
    }
    if (isTerminalSecretLine(line)) lines.push("[redacted]");
    else lines.push(Buffer.byteLength(line, "utf8") > TERMINAL_READ_BYTE_LIMIT ? OMITTED_LINE : line);
  }
  const tail = lines.slice(-TERMINAL_READ_LINE_LIMIT);
  while (tail.length > 0 && Buffer.byteLength(tail.join("\n"), "utf8") > TERMINAL_READ_BYTE_LIMIT) tail.shift();
  return tail;
}
