import type { GitHubRepoSummary, InfraCatalogRepo, InfraCatalogType } from "@openbot/contracts/ipc";

function curatedLine(repo: InfraCatalogRepo): string {
  return `- ${repo.fullName} (${repo.stars} estrelas, licença ${repo.license}, último push ${repo.pushedAt}, stack: ${repo.stack}) — ${repo.summary} — ${repo.url}`;
}

function liveLine(repo: GitHubRepoSummary): string {
  const details = [
    `${repo.stars} estrelas`,
    `licença ${repo.license ?? "não informada"}`,
    `último push ${repo.pushedAt?.slice(0, 10) ?? "desconhecido"}`,
    repo.language ? `linguagem ${repo.language}` : null,
  ].filter((detail) => detail !== null);
  return `- ${repo.fullName} (${details.join(", ")}) — ${repo.description ?? "sem descrição"} — ${repo.url}`;
}

export function chooseReposPrompt(input: {
  type: InfraCatalogType;
  live: readonly GitHubRepoSummary[];
  goal: string;
}): string {
  const { type } = input;
  const goal = input.goal.trim();
  const sections = [
    `Quero criar: ${type.name}. ${type.description}`,
    `Meu objetivo: ${goal || "não informado. Pergunte se precisar."}`,
    [
      "Stacks recomendadas:",
      ...type.stacks.map((stack) => `- ${stack.name}: ${stack.components.join(", ")}. Quando usar: ${stack.whenToUse}`),
    ].join("\n"),
    ["Repositórios curados:", ...type.repos.map(curatedLine)].join("\n"),
    input.live.length > 0
      ? [`Repositórios ao vivo do GitHub (busca: ${type.searchQuery}):`, ...input.live.map(liveLine)].join("\n")
      : null,
    `Hospedagem possível: ${type.hosting.join("; ")}`,
    [
      "Tarefa:",
      "1. Escolha de 1 a 3 repositórios da lista que melhor servem ao meu objetivo.",
      "2. Justifique cada escolha: encaixe na stack, manutenção recente, estrelas, licença e riscos.",
      "3. Proponha a stack final e a hospedagem, com o motivo.",
      "4. Se fizer sentido, clone o repositório escolhido no seu workspace e diga os próximos passos.",
      "Se faltar uma informação importante, pergunte antes de clonar.",
    ].join("\n"),
  ];
  return sections.filter((section) => section !== null).join("\n\n");
}
