const SECRET_LINE =
  /(?:password|passphrase|token|secret|api[_-]?key|private[_-]?key|authorization|bearer|credential|access[_-]?key)\s*[:=]|\bbearer\s+[a-z0-9._~+/-]{8,}/iu;

export function redactTerminalLine(line: string): string {
  return SECRET_LINE.test(line) ? "[redacted]" : line;
}
