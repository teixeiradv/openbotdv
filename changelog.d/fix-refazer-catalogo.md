### Fixed

- The infrastructure catalog no longer stays on "Loading" and no longer stops the window. It opens on the first
  creation type, with a list of types on the left and the recommended repositories, stacks and team on the right.
- The catalog and the orchestrator tab now search GitHub live, with pages, a sort choice and one search at a time.
  They use the GitHub connector, then `GITHUB_TOKEN` or the `gh` sign-in, and show the limit when GitHub refuses.
- Clone uses `git clone --depth 1` when git is installed, and the archive download in small steps when it is not.
  The dialog shows the progress and can stop the download.
- A new team gets a short role message instead of the welcome question, so only the leader asks what to build.
