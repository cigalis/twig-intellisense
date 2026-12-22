# Agent guidelines

## Language
This is an open-source project: **everything is written in English**: code, identifiers, comments, docs, README, commit messages, issues and pull requests.

## Git
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/), in English: `type(scope): summary`.
  - Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `ci`, `build`, `perf`.
  - Scopes: `client`, `server`, `grammar`, `fixtures` (omit the scope for repo-wide changes).
- No co-authors: never add `Co-Authored-By:` trailers or any AI attribution to commits or pull requests.

## Layout
- `packages/client`: the VS Code extension. Twig features are VS Code providers written in TypeScript, bundled by esbuild into `dist/extension.js` (no separate language server).
  - `src/twig/`: editor-independent Twig code, unit tested: `lexer.ts` (regions), `structure.ts` (tag pairing, syntax problems; only Twig's own tags get pairing problems, custom tags stay silent: no false errors on valid templates), `context.ts` (what the cursor is on), `signature.ts` (the call around the cursor and its parameters), `core.ts` (built-in tags, filters, functions, tests), `types.ts` (typed variables: `{% types %}`, `set`/`for` propagation, Twig attribute rules, union types of variables from outside the template (`outerVariables`: render calls and `include`/`embed` tags through a `Usage` interface), over a `PhpTypes` interface faked in tests).
  - `src/providers.ts`: completion, hover, signature help, symbols, definition, diagnostics. `src/extension.ts` registers them.
  - `src/project.ts`: parsed documents (`templateOf`) and a background index of the render calls of `src/**/*.php` (next to the Symfony console's `bin/`) and the includes of Twig files, refreshed on change; `usageOf(uri)` gives a template's `Usage` and never waits for the index.
  - `src/php/`: Docker Compose detection: offers to set `twigIntellisense.phpCommand` when a Compose service mounts the project. `phpTypes.ts` implements `PhpTypes` with VS Code's `vscode.execute…Provider` commands (workspace symbols, document symbols, hovers), answered by Intelephense; `renders.ts` scans PHP text for render calls and `#[Template]` methods (template name, array keys, where to hover each value); `declarations.ts` parses Intelephense's hover markdown (members, and values for `PhpTypes.typeAt`) and, from the PHP file, `use` imports, parent classes and traits (merged by `classFor` in `src/twig/types.ts`).
  - `src/symfony/`: runs the project's `bin/console debug:twig` and `debug:router` (trusted workspaces only, through `twigIntellisense.phpCommand`), caches the result per folder in `workspaceState` and refreshes it on config/source changes (`console.ts`); providers read the cache with `symfonyFor(uri)` and never wait. `debug.ts` parses the JSON and maps template names to files and back, unit tested with real output in `test/fixtures/symfony/`, which the e2e stub `test/fixtures/workspace/bin/console` prints.
  - `src/twigCsFixer/`: runs the project's `vendor/bin/twig-cs-fixer` on open/save (trusted workspaces only) and parses its `github` report. The e2e tests use a PHP stub in `test/fixtures/workspace/vendor/bin/`.
  - HTML/CSS/JS features come from VS Code's built-in HTML extension: `htmlLanguageParticipants` in `package.json`, and `extension.ts` activates that extension for Twig files.
  - PHP knowledge (types, class members) comes from Intelephense through VS Code's `vscode.execute…Provider` commands, not from our own PHP parser. Intelephense is not an `extensionDependencies` entry: that would force-install it and block activation without it; features are off when no PHP extension answers.
  - `syntaxes/`, `language-configuration.json`: TextMate grammar and editor rules.

## Commands (from `packages/client` unless noted; `pnpm test` also works from the repo root)
- `pnpm test`: type check, unit tests (`src/**/*.test.ts`, run by Node directly) and TextMate grammar snapshot tests (`test/grammar/*.twig`). After an intended grammar change, run `pnpm test:update` and review the `.snap` diff.
- `pnpm build` / `pnpm watch`: bundle the extension into `dist/`.
- `pnpm test:e2e` (repo root): checks editor behaviour in a real VS Code opened on `test/fixtures/workspace` (Enter rules, auto-closing, emmet, HTML/CSS and Twig features), **in Docker** on a virtual display (`xvfb`): no window opens on your desktop. Downloads VS Code for Linux into the `twig-intellisense-vscode` Docker volume on first run. Always run e2e tests this way; never launch VS Code test instances on the host, including one-off checks. The runner installs a pinned Intelephense into `.vscode-test/extensions` (its own extensions folder: no user extensions); after bumping the pin in `test/e2e/run.js`, check the hover samples in `src/php/declarations.test.ts`.
- `pnpm test:e2e:local` (repo root; `pnpm test:e2e` in `packages/client`): the same tests in a VS Code window on the host, for debugging only. It takes the focus; tests that type keystrokes are skipped without it. CI uses it under `xvfb-run`.
- F5 in VS Code (`Run Extension`) to try the extension by hand.
- `test/php/Dockerfile`: the real PHP tools (Twig-CS-Fixer), to check their actual output when PHP is not installed: `docker build -t twig-intellisense-php test/php`, then `docker run --rm -v "$PWD/test/fixtures/workspace:/app" twig-intellisense-php twig-cs-fixer lint --debug --report=github templates`.
- `pnpm package`: build the `.vsix` (only the files allowed by `.vscodeignore`).

## Release
Bump `version` in `packages/client/package.json`, add a `CHANGELOG.md` entry, commit, then push a matching `vX.Y.Z` tag. `.github/workflows/release.yml` tests, packages and publishes to the VS Code Marketplace and Open VSX with trusted publishing (OIDC): no tokens are stored.
