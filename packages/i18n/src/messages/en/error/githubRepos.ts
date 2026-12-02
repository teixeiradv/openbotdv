import { defineMessages } from "../../../message";

export const messages = defineMessages("error.githubRepos", {
  "error.githubRepos.unavailable": "GitHub is not available now. Try again later.",
  "error.githubRepos.notFound": "GitHub did not find this repository.",
  "error.githubRepos.rateLimited": "GitHub limits requests now. Connect GitHub or try again later.",
  "error.githubRepos.tooLarge": "The repository download is larger than {limit} MB.",
  "error.githubRepos.archiveInvalid":
    "The repository archive is not valid, or it has more than {files} files or {limit} MB.",
  "error.githubRepos.empty": "The repository archive has no files.",
  "error.githubRepos.agentMissing": "This agent is not on this computer.",
  "error.githubRepos.writeFailed": "OpenBot could not write the repository to the agent workspace.",
  "error.githubRepos.fileTooLarge": "The file is larger than {limit} KB.",
  "error.githubRepos.notText": "The file is not text.",
  "error.githubRepos.cancelled": "You stopped the repository download.",
});
