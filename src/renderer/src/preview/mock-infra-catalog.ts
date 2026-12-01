import type { GitHubRepoSummary, InfraCatalog, OpenBotDesktopApi } from "@openbot/contracts/ipc";

const MOCK_CATALOG: InfraCatalog = {
  version: 1,
  generatedAt: "2026-12-01",
  types: [
    {
      id: "site-institucional",
      name: "Site institucional / portfólio",
      description: "Site de apresentação de empresa, marca pessoal ou portfólio, rápido, com SEO e fácil de editar.",
      stacks: [
        {
          name: "Astro + Tailwind + Cloudflare Pages",
          components: ["Astro", "Tailwind CSS", "Cloudflare Pages"],
          whenToUse: "Padrão para sites de conteúdo estático.",
        },
      ],
      repos: [
        {
          fullName: "arthelokyo/astrowind",
          url: "https://github.com/arthelokyo/astrowind",
          stars: 6163,
          license: "MIT",
          pushedAt: "2026-09-12",
          summary: "Template Astro + Tailwind completo pronto para produção.",
          stack: "Astro + Tailwind + Cloudflare Pages",
        },
      ],
      hosting: ["Cloudflare Pages", "Vercel"],
      team: [
        { id: "lead-site", name: "Coordenador do site", lead: true, instructions: "Você coordena a criação do site." },
        { id: "dev-site", name: "Desenvolvedor", lead: false, instructions: "Você implementa o site." },
      ],
      searchQuery: "topic:portfolio-template stars:>100 archived:false",
    },
  ],
};

const MOCK_REPO: GitHubRepoSummary = {
  fullName: "withastro/astro",
  url: "https://github.com/withastro/astro",
  description: "The web framework for content-driven websites.",
  stars: 64392,
  license: "MIT",
  pushedAt: "2026-12-01T00:00:00Z",
  language: "TypeScript",
  archived: false,
  defaultBranch: "main",
  topics: ["astro"],
};

export function mockInfraCatalog(): Pick<OpenBotDesktopApi, "infraCatalog" | "githubRepos"> {
  return {
    infraCatalog: {
      list: async () => MOCK_CATALOG,
    },
    githubRepos: {
      search: async () => ({
        outcome: "found",
        repositories: [MOCK_REPO],
        total: 1,
        fetchedAt: new Date().toISOString(),
        cached: false,
        authenticated: false,
      }),
      tree: async (input) => ({
        outcome: "found",
        fullName: input.fullName,
        ref: input.ref ?? "main",
        entries: [{ path: "README.md", kind: "file", size: 1024 }],
        truncated: false,
      }),
      download: async (input) => ({
        fullName: input.fullName,
        ref: input.ref ?? "main",
        path: `/mock/Agents/${input.agentId}/${input.folderName ?? input.fullName.split("/")[1] ?? "repo"}`,
        files: 1,
        bytes: 1024,
        skipped: 0,
      }),
    },
  };
}
