import type { OpenBotDesktopApi } from "@openbot/contracts/ipc";

export interface InfraCatalogPort {
  infraCatalog: OpenBotDesktopApi["infraCatalog"];
  githubRepos: OpenBotDesktopApi["githubRepos"];
  agent: Pick<
    OpenBotDesktopApi["agent"],
    "createAgent" | "readAgentInstructions" | "saveAgentInstructions" | "readGithubSkills" | "installAgentSkill"
  >;
  openUrl: OpenBotDesktopApi["openUrl"];
}

export function infraCatalogPort(): InfraCatalogPort {
  return window.openbot;
}
