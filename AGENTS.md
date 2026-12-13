# Agent guidelines

## Language
This is an open-source project: **everything is written in English**: code, identifiers, comments, docs, README, commit messages, issues and pull requests.

## Git
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/), in English: `type(scope): summary`.
  - Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `ci`, `build`, `perf`.
  - Scopes: `client`, `server`, `grammar`, `fixtures` (omit the scope for repo-wide changes).
- No co-authors: never add `Co-Authored-By:` trailers or any AI attribution to commits or pull requests.

## Layout
- `packages/client`: VS Code extension (language contribution, TextMate grammar, language configuration).

## Commands (from `packages/client`)
- `pnpm test`: TextMate grammar snapshot tests (`test/grammar/*.twig`). After an intended grammar change, run `pnpm test:update` and review the `.snap` diff.
- `pnpm test:e2e`: editor behaviour in a real VS Code (Enter rules, auto-closing, emmet). Downloads VS Code into `.vscode-test/` on first run.
- F5 in VS Code (`Run Extension`) to try the extension by hand.
