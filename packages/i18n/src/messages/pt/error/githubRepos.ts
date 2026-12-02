import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/githubRepos";

export const messages = {
  "error.githubRepos.unavailable": "O GitHub não está disponível agora. Tente de novo mais tarde.",
  "error.githubRepos.notFound": "O GitHub não encontrou este repositório.",
  "error.githubRepos.rateLimited": "O GitHub está limitando pedidos agora. Conecte o GitHub ou tente mais tarde.",
  "error.githubRepos.tooLarge": "O download do repositório passa de {limit} MB.",
  "error.githubRepos.archiveInvalid":
    "O arquivo do repositório não é válido ou tem mais de {files} arquivos ou {limit} MB.",
  "error.githubRepos.empty": "O arquivo do repositório não tem arquivos.",
  "error.githubRepos.agentMissing": "Este agente não está neste computador.",
  "error.githubRepos.writeFailed": "O OpenBot não conseguiu gravar o repositório no workspace do agente.",
  "error.githubRepos.fileTooLarge": "O arquivo passa de {limit} KB.",
  "error.githubRepos.notText": "O arquivo não é texto.",
  "error.githubRepos.cancelled": "Você cancelou o download do repositório.",
} as const satisfies PartialTranslation<typeof source>;
