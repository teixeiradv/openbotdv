// Padrões de segredo para linhas de terminal exibidas no OpenBot. Host e renderer usam o mesmo arquivo.
export const TERMINAL_SECRET_LABEL =
  /(?:password|passwd|passphrase|\bpass\b|\bpwd\b|token|secret|api[_-]?key|private[_-]?key|private\s+key|authorization|bearer|credential|access[_-]?key|senha|chave|segredo|credencial)/iu;

// Flag de senha colada em linha de comando, ex.: mysql -u root -pSenhaForte
export const TERMINAL_SECRET_INLINE_FLAG = /(?:^|\s)-p\S{4,}/u;

export const PEM_PRIVATE_KEY_BEGIN = /-----BEGIN [A-Z ]*PRIVATE KEY-----/u;
export const PEM_PRIVATE_KEY_END = /-----END [A-Z ]*PRIVATE KEY-----/u;

export function isTerminalSecretLine(line: string): boolean {
  return TERMINAL_SECRET_LABEL.test(line) || TERMINAL_SECRET_INLINE_FLAG.test(line) || PEM_PRIVATE_KEY_BEGIN.test(line);
}
