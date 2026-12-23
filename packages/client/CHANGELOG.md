# Changelog

All notable changes to this extension are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Fixed
- With PHP in Docker, saving files quickly no longer piles up PHP processes in the container: Symfony's console and Twig-CS-Fixer finish their run before the next one starts.
- Changing `twigIntellisense.symfony.console` reads the controllers next to the new console at once: variables typed from them no longer need a window reload.
- Variables passed by `include()` with named arguments (`variables: {…}`, `with_context: false`) are read, with `:` or `=`.
- Go to definition on a block no longer opens its parent templates in the background, which ran Twig-CS-Fixer on them.
- Variables returned by an invokable controller with `#[Template]` on its class are typed, also when the class has a constructor.
- Tag completion no longer puts the end tag of a block first when the block already has one.
- Grouped PHP imports (`use App\Entity\{User, Address as Home};`) are read to resolve the types of PHP members.
- A bracket inside a string argument, as in `user.find(':)').name`, no longer hides the type of the expression.
- Enter after `{% stopwatch %}` indents, like after the other tags with a body.
- No more false error on `{% block name %}`, `{% set name %}` and `{% trans %}` with an inline `#` comment in the tag.
- Hovering a hash key or the name of an argument no longer shows the type of a variable with the same name.
- Route parameters called `constructor` or `toString` no longer show an `undefined` default value.
- Variables and attributes with accented names, such as `prénom.nom`, are read whole: completion no longer uses the type of another variable (`nom`).

## [0.1.2] - 2026-12-22

### Added
- Signature help inside the parentheses of filters, functions and tests, with the current parameter highlighted, also for named arguments.
- Warning when Symfony's console fails and the project's routes, functions or filters are missing, for example because the PHP container is stopped, with *Retry* and *Show Log* buttons.
- After a failure, Symfony's console runs again while you work in a Twig file: containers started after VS Code no longer need a window reload.

## [0.1.1] - 2026-12-18

### Changed
- Display name is now "Twig IntelliSense by Cigalis": the Visual Studio Marketplace rejected "Twig IntelliSense" as too close to another extension's name. The extension ID `cigalis.twig-intellisense` is unchanged.

## [0.1.0] - 2026-12-15

First release.

### Added
- `twig` language for `*.twig` files, with a TextMate grammar that keeps HTML, CSS and JavaScript highlighting and adds Twig inside text, attributes, `<script>` and `<style>`.
- Enter between HTML tags or Twig block tags indents the cursor; `{{`, `{%` and `{#` auto-close.
- Emmet in Twig files.
- HTML/CSS/JavaScript features from VS Code's built-in HTML language server: completion, hover, tag auto-closing, linked editing, folding and formatting.
- Completion of Twig tags (paired tags insert their end tag, and the end tag of the open block comes first), filters, functions and tests, with documentation.
- Hover documentation for Twig tags, filters, functions and tests.
- Syntax diagnostics: unclosed `{{`, `{%` or `{#`, missing or unexpected end tags. No false errors on delimiters inside strings, inline `#` comments, string interpolation, non-ASCII block names, Drupal's short `{% trans 'text' %}` or tags from extensions.
- Twig-CS-Fixer diagnostics on open and save, when `vendor/bin/twig-cs-fixer` exists in a trusted workspace (`twigIntellisense.twigCsFixer.enable`, `twigIntellisense.phpCommand`, which can run PHP in Docker; offered automatically when a Docker Compose service runs the project's PHP).
- Symfony integration, from the project's `bin/console debug:twig` and `debug:router` (trusted workspaces, `twigIntellisense.symfony.console`, run with `twigIntellisense.phpCommand`): completion and hover of the project's filters, functions, tests and globals, route names in `path()`/`url()` with their path, methods and parameters, go to definition of `@Namespace` templates and configured template paths. Cached per project and refreshed when its config or PHP sources change.
- Typed variables with `{% types %}` (Twig 3.13+): completion after `.` of public properties, getters by their Twig name and methods, including those of parent classes and traits; hover and go to definition of the PHP member. Types follow attribute chains, `{% set %}` and `{% for %}`. Uses Intelephense (recommended, not required) through VS Code's symbol and hover commands.
- Variables typed from controllers: without `{% types %}`, a variable gets the type Intelephense gives the value passed for it by `render()`, `renderView()`, `renderBlock()`… calls and `#[Template]` methods in `src/`; the union of the types when several controllers render the template. Included templates get the types through `with` and the including template's context. Hover on a variable shows its type.
- Outline of blocks and macros.
- Go to definition for templates in `extends`, `include`, `embed`, `use`, `import`, `from` and `include()`/`source()`, and from a block to the block it overrides.
