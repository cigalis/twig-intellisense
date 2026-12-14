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
  HTML/CSS/JS features come from VS Code's built-in HTML extension: `htmlLanguageParticipants` in `package.json` plus `extension.js`, which activates that extension for Twig files.

## Commands (from `packages/client`; `test` and `test:e2e` also work from the repo root)
- `pnpm test`: TextMate grammar snapshot tests (`test/grammar/*.twig`). After an intended grammar change, run `pnpm test:update` and review the `.snap` diff.
- `pnpm test:e2e`: editor behaviour in a real VS Code (Enter rules, auto-closing, emmet, HTML/CSS features). Downloads VS Code into `.vscode-test/` on first run. Tests that type keystrokes need the VS Code window to have OS focus; they are reported as skipped otherwise.
- F5 in VS Code (`Run Extension`) to try the extension by hand.
- `pnpm package`: build the `.vsix` (only the files allowed by `.vscodeignore`).

## Release
Bump `version` in `packages/client/package.json`, add a `CHANGELOG.md` entry, commit, then push a matching `vX.Y.Z` tag. `.github/workflows/release.yml` tests, packages and publishes to the VS Code Marketplace and Open VSX with trusted publishing (OIDC): no tokens are stored.
