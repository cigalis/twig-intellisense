# Twig IntelliSense

Twig support for VS Code that **keeps everything you get in HTML files**: Emmet, HTML/CSS/JavaScript completion, tag auto-closing, smart Enter between tags. It adds Twig on top instead of replacing HTML.

> Early preview. HTML ergonomics, core Twig IntelliSense and typed variables are here; Symfony integration is on the roadmap below.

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
- **Typed variables**: for variables declared with Twig's [`{% types %}`](https://twig.symfony.com/doc/3.x/tags/types.html) tag (Twig 3.13+), typing `.` completes what Twig can read on the object: public properties, getters by their Twig name (`fullName` for `getFullName()`, `admin` for `isAdmin()`) and public methods (`hasRole()` for methods with parameters). Hover shows the PHP declaration and *Go to Definition* opens it. Types follow chains (`user.address.city`), `{% set address = user.address %}` and `{% for order in user.orders %}` (element type of `Order[]`, `array<int, Order>`, `iterable<Order>`, `Collection<int, Order>`). PHP knowledge comes from a PHP extension: install [Intelephense](https://marketplace.visualstudio.com/items?itemName=bmewburn.vscode-intelephense-client) (its free features are enough). Without one, these features are simply off.

  ```twig
  {% types {user: '\\App\\Entity\\User'} %}
  {{ user.fullName }}
  {% for order in user.orders %}{{ order.reference }}{% endfor %}
  ```
- **Outline** of blocks and macros.
- **Go to definition** of templates (`extends`, `include`, `embed`, `use`, `import`, `from`, `include()`, `source()`) found in `templates/` folders, and from a block to the parent block it overrides.

## PHP in Docker

Tools from your project (Twig-CS-Fixer) run with the `php` of your machine by default. If your project's PHP runs in Docker, tell the extension how to reach it with the `twigIntellisense.phpCommand` setting: the program and arguments that start PHP, as a list.

### Automatic setup

When you open a Twig file in a trusted project with a `composer.json` and a Compose file (`compose.yaml`, `docker-compose.yml`…) at its root, the extension reads `docker compose config` and looks for the services that mount the project. It asks the running ones which has PHP, whatever its name (`php`, `app`, `fpm`…); if none is running, it falls back to a service with "php" in its name or image. If it finds one, it offers to write the setting for you, with the right service and working directory, in `.vscode/settings.json`. Choose *Don't Ask Again* to keep using your machine's PHP.

If it finds nothing, or several possible services, set it by hand as follows.

### 1. Find your PHP service and its working directory

In a terminal, at the root of the project:

```sh
docker compose config --services  # the service that runs PHP, e.g. php, app, fpm
docker compose exec php pwd       # its working directory, e.g. /app or /var/www/html
```

The working directory must be the folder where your project (with `vendor/`) is mounted.

### 2. Add the setting to the project

Create or edit `.vscode/settings.json` at the root of the project (or use *Preferences: Open Workspace Settings (JSON)*). It is a per-project setting: put it in the workspace, not in your user settings.

```json
{
  "twigIntellisense.phpCommand": ["docker", "compose", "exec", "-T", "php", "php"]
}
```

Here the first `php` is the service name, the second one is the PHP program in the container. `-T` tells Docker not to allocate a terminal: the extension runs the command in the background, without one.

Common variants:

| Your setup | `twigIntellisense.phpCommand` |
| --- | --- |
| Compose, working directory is the project root | `["docker", "compose", "exec", "-T", "php", "php"]` |
| Compose, project mounted elsewhere (e.g. `/var/www/html`) | `["docker", "compose", "exec", "-T", "-w", "/var/www/html", "php", "php"]` |
| Compose file outside the project root | `["docker", "compose", "-f", "docker/compose.yaml", "exec", "-T", "php", "php"]` |
| Plain container, by name | `["docker", "exec", "-i", "-w", "/app", "my-container", "php"]` |

### 3. Check it

- The container must be running (`docker compose up -d`).
- The workspace must be trusted: tools never run in Restricted Mode.
- Run the same command by hand, from the root of the project:

  ```sh
  docker compose exec -T php php vendor/bin/twig-cs-fixer --version
  ```

- Open and save a Twig file: Twig-CS-Fixer problems appear in the Problems panel. If nothing shows, the reason is in the *Twig IntelliSense* output channel (*View: Toggle Output*).

### How it works

The extension runs the command from the workspace folder and appends PHP's arguments with paths relative to that folder, for example `vendor/bin/twig-cs-fixer lint … templates/base.html.twig`. That is why the container's working directory must be the project root. The extension checks that `vendor/bin/twig-cs-fixer` exists on your machine, so `vendor/` must be in the project folder, as a bind mount usually provides.

In a [Dev Container](https://code.visualstudio.com/docs/devcontainers/containers), the extension already runs inside the container: keep the default `["php"]`.

## Roadmap

- Symfony integration: custom filters, functions and globals from `bin/console debug:twig`, routes in `path()`/`url()`, `@Namespace` templates and custom template paths. Runs only in trusted workspaces.
- Typed variables inferred from controllers' `render()` calls.

## Known limitations

- The HTML language server reads Twig as plain text. Markup split across Twig branches (`{% if %}<div a>{% else %}<div b>{% endif %}</div>`) or Twig inside a tag (`<div {{ attrs }}>`) can confuse tag auto-closing and folding.
- JavaScript inside `<script>` is not validated in Twig files, so no errors are reported there, false or real.
- Other Twig extensions also define the `twig` language: disable them to avoid conflicts.
- Typed variables: only a class's own members are listed, not inherited or trait members. Variable scopes are approximate: a `{% set %}` applies to the rest of the template, a `for` variable to the loop body. Short class names in docblocks are resolved with the file's `use` imports, then its namespace, then any class with that name. Right after opening a project, Intelephense needs a moment to index it.

## Contributing

Issues and pull requests are welcome on [GitHub](https://github.com/cigalis/twig-intellisense).

## License

[MIT](LICENSE)
