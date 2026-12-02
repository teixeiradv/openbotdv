### Added

- The "Infrastructure" page has a new "GitHub orchestrators" tab. It searches GitHub for
  repositories where a lead agent coordinates other agents. You select the searches and can type an
  extra search. OpenBot runs the searches one at a time, removes duplicates, gives each repository a
  relevance score and shows curated lists in a separate group. When GitHub limits requests, the tab
  shows the time to try again, and tells you to connect GitHub when you are not connected.
- "Analyze" reads the file list of a repository and shows what it has: skills, agent files, or a
  framework to clone.
- "Import skills" installs the selected skills of the repository on an agent. "Import agents"
  creates one agent for each selected agent file, with the file text as its instructions. When the
  repository has a lead agent, you can create them as a team with a channel and a sidebar folder.
  "Clone" downloads the repository into the workspace of an agent. Each action asks you first.
- The command palette has "Search agent orchestrators on GitHub".
- The tab works only with agents on this computer.
