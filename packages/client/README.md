# Twig IntelliSense

Twig support for VS Code that **keeps everything you get in HTML files**: Emmet, HTML/CSS/JavaScript completion, tag auto-closing, smart Enter between tags. It adds Twig on top instead of replacing HTML.

> Early preview. HTML ergonomics and core Twig IntelliSense are here; Symfony integration and typed variables are on the roadmap below.

## Features

- **Twig highlighting inside HTML**: in text, attribute values, `<script>` and `<style>`, with HTML, CSS and JavaScript highlighting kept.
- **HTML features from VS Code's built-in HTML language server**: tag and attribute completion, hover, tag auto-closing, linked editing, folding, formatting, and CSS/JavaScript support in `<style>` and `<script>`.
- **Emmet** in Twig files, with no configuration (your own `emmet.includeLanguages` entries are kept).
- **Smart Enter**: pressing Enter between `<div>` and `</div>`, or between `{% if %}` and `{% endif %}`, opens an indented line.
- **Auto-closing**: typing `{{`, `{%` or `{#` inserts the matching ` }}`, ` %}` or ` #}`.
- **Twig comments**: the comment command uses `{# #}`.
- **Twig completion**: tags, filters, functions and tests, with their documentation. Paired tags insert their end tag, and `{% end… %}` suggests the tag to close first.
- **Hover documentation** for Twig tags, filters, functions and tests.
- **Syntax errors**: unclosed `{{`, `{%`, `{#`, missing or unexpected end tags.
- **[Twig-CS-Fixer](https://github.com/VincentLanglet/Twig-CS-Fixer) problems**: when the workspace folder has `vendor/bin/twig-cs-fixer`, its errors and warnings show when a Twig file is opened or saved, with the project's configuration. Trusted workspaces only; settings `twigIntellisense.twigCsFixer.enable` and `twigIntellisense.phpCommand`.
- **Outline** of blocks and macros.
- **Go to definition** of templates (`extends`, `include`, `embed`, `use`, `import`, `from`, `include()`, `source()`) found in `templates/` folders, and from a block to the parent block it overrides.

## PHP in Docker

Tools from your project (Twig-CS-Fixer) run with `php` from your machine by default. If PHP runs in a Docker container, set the command that runs it in the workspace's `.vscode/settings.json`:

```json
{
  "twigIntellisense.phpCommand": ["docker", "compose", "exec", "-T", "php", "php"]
}
```

`php` is the Compose service here. Paths are passed relative to the workspace folder, so the container's working directory must be the project root: if it is not, add `"-w", "/app"` (your mount point) before the service name. The container must be running. In a [Dev Container](https://code.visualstudio.com/docs/devcontainers/containers), the extension already runs inside the container: keep the default.

## Roadmap

- Symfony integration: custom filters, functions and globals from `bin/console debug:twig`, routes in `path()`/`url()`, `@Namespace` templates and custom template paths. Runs only in trusted workspaces.
- Typed variables: property and getter completion for objects declared with Twig's `{% types %}` tag (Twig 3.13+) or inferred from controllers' `render()` calls, using [Intelephense](https://marketplace.visualstudio.com/items?itemName=bmewburn.vscode-intelephense-client) for PHP.

## Known limitations

- The HTML language server reads Twig as plain text. Markup split across Twig branches (`{% if %}<div a>{% else %}<div b>{% endif %}</div>`) or Twig inside a tag (`<div {{ attrs }}>`) can confuse tag auto-closing and folding.
- JavaScript inside `<script>` is not validated in Twig files, so no errors are reported there, false or real.
- Other Twig extensions also define the `twig` language: disable them to avoid conflicts.

## Contributing

Issues and pull requests are welcome on [GitHub](https://github.com/cigalis/twig-intellisense).

## License

[MIT](LICENSE)
