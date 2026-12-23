# Twig IntelliSense by Cigalis

Twig support for VS Code that **keeps everything you get in HTML files**: Emmet, HTML/CSS/JavaScript completion, tag auto-closing, smart Enter between tags. It adds Twig on top instead of replacing HTML.

> Early preview. HTML ergonomics, core Twig IntelliSense, Symfony integration and typed variables (declared or inferred from controllers) are here.

## Features

- **Twig highlighting inside HTML**: in text, attribute values, `<script>` and `<style>`, with HTML, CSS and JavaScript highlighting kept.
- **HTML features from VS Code's built-in HTML language server**: tag and attribute completion, hover, tag auto-closing, linked editing, folding, formatting, and CSS/JavaScript support in `<style>` and `<script>`.
- **Emmet** in Twig files, with no configuration (your own `emmet.includeLanguages` entries are kept).
- **Smart Enter**: pressing Enter between `<div>` and `</div>`, or between `{% if %}` and `{% endif %}`, opens an indented line.
- **Auto-closing**: typing `{{`, `{%` or `{#` inserts the matching ` }}`, ` %}` or ` #}`.
- **Twig comments**: the comment command uses `{# #}`.
- **Twig completion**: tags, filters, functions and tests, with their documentation. Paired tags insert their end tag, and `{% end… %}` suggests the tag to close first.
- **Signature help** while typing the arguments of filters, functions and tests, such as `path(name, parameters = [], relative = false)`.
- **Hover documentation** for Twig tags, filters, functions and tests.
- **Syntax errors**: unclosed `{{`, `{%`, `{#`, missing or unexpected end tags. Checked against thousands of real templates (Symfony, EasyAdmin, Sylius, Drupal, Craft CMS, Shopware, Twig's own tests) to avoid false errors. Tags from extensions (Drupal's `trans`, Shopware's `sw_*`, your own) cannot be checked without knowing their syntax: they are paired with their end tag when one exists, but never reported as unclosed or unexpected.
- **[Twig-CS-Fixer](https://github.com/VincentLanglet/Twig-CS-Fixer) problems**: when the workspace folder has `vendor/bin/twig-cs-fixer`, its errors and warnings show when a Twig file is opened or saved, with the project's configuration. Trusted workspaces only; settings `twigIntellisense.twigCsFixer.enable` and `twigIntellisense.phpCommand`.
- **Symfony integration**: when the workspace folder has `bin/console`, the extension asks it (`debug:twig`, `debug:router`) about the project, in trusted workspaces only, and adds:
  - the project's own filters, functions and tests to completion and hover, with their arguments;
  - Twig globals (`app`, and those of `twig.globals` or Twig extensions) as variables;
  - route names in `path('…')` and `url('…')`, with their path, methods and parameters, also on hover;
  - `@Namespace/…` templates and the configured template paths for go to definition, and namespaces in template name completion.

  The answer is kept per project, so a new window has it at once; it is refreshed when `composer.lock`, `config/` or `src/**/*.php` change. Problems are logged in the *Twig IntelliSense* output channel; when the project's data is missing because the console failed (for example, a stopped container), a warning tells you. After a failure, the console runs again while you work in a Twig file (at most every 10 seconds), so you can start your containers after VS Code.
- **Typed variables**: for variables declared with Twig's [`{% types %}`](https://twig.symfony.com/doc/3.x/tags/types.html) tag (Twig 3.13+), typing `.` completes what Twig can read on the object: public properties, getters by their Twig name (`fullName` for `getFullName()`, `admin` for `isAdmin()`) and public methods (`hasRole()` for methods with required parameters), including those of parent classes and traits. Hover shows the PHP declaration and *Go to Definition* opens it. Types follow chains (`user.address.city`), `{% set address = user.address %}` and `{% for order in user.orders %}` (element type of `Order[]`, `array<int, Order>`, `iterable<Order>`, `Collection<int, Order>`). PHP knowledge comes from a PHP extension: install [Intelephense](https://marketplace.visualstudio.com/items?itemName=bmewburn.vscode-intelephense-client) (its free features are enough). Without one, these features are simply off.

  ```twig
  {% types {user: '\\App\\Entity\\User'} %}
  {{ user.fullName }}
  {% for order in user.orders %}{{ order.reference }}{% endfor %}
  ```
- **Variables typed from controllers**: without `{% types %}`, a variable gets the type of the value the project's PHP code passes for it: `$this->render('user/profile.html.twig', ['user' => $user])` (also `renderView()`, `renderBlock()`, `renderBlockView()`, `renderForm()`, Twig's `$twig->render()`) and `#[Template('user/profile.html.twig')]` methods or invokable controllers (keys of the arrays they return), in `src/**/*.php` (the `src/` next to `twigIntellisense.symfony.console`'s `bin/`), named arguments included. Intelephense gives the value's type (a typed parameter, a variable, a method's return type). When several controllers render the same template with different types, completion lists the members of all of them and hover on the variable shows each type. Included templates get the types too: from `with {member: user}` and, unless `only`, the including template's own variables (`{% include %}`, `{% embed %}`, `include()`). `{% types %}`, `{% set %}` and `{% for %}` take precedence. Template names come from Symfony's loader paths, else from the path under `templates/`.
- **Outline** of blocks and macros.
- **Go to definition** of templates (`extends`, `include`, `embed`, `use`, `import`, `from`, `include()`, `source()`) found in Symfony's template paths or in `templates/` folders, and from a block to the parent block it overrides.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `twigIntellisense.phpCommand` | `["php"]` | The program and arguments that run PHP for the project's tools; see [PHP in Docker](#php-in-docker). |
| `twigIntellisense.symfony.console` | `"bin/console"` | Symfony's console, relative to the workspace folder. Nothing runs when it does not exist. |
| `twigIntellisense.twigCsFixer.enable` | `true` | Show Twig-CS-Fixer problems when `vendor/bin/twig-cs-fixer` exists. |

The project's tools only run in trusted workspaces, and these settings are ignored in a workspace's settings until it is trusted.

## PHP in Docker

Tools from your project (Symfony's console, Twig-CS-Fixer) run with the `php` of your machine by default. If your project's PHP runs in Docker, tell the extension how to reach it with the `twigIntellisense.phpCommand` setting: the program and arguments that start PHP, as a list.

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

## Known limitations

- The HTML language server reads Twig as plain text. Markup split across Twig branches (`{% if %}<div a>{% else %}<div b>{% endif %}</div>`) or Twig inside a tag (`<div {{ attrs }}>`) can confuse tag auto-closing and folding.
- JavaScript inside `<script>` is not validated in Twig files, so no errors are reported there, false or real.
- Other Twig extensions also define the `twig` language: disable them to avoid conflicts.
- Typed variables: scopes are approximate: a `{% set %}` applies to the rest of the template, a `for` variable to the loop body. Short class names in docblocks are resolved with the file's `use` imports, then its namespace, then any class with that name. Right after opening a project, Intelephense needs a moment to index it.
- Variables typed from controllers: only render calls with a plain string template name and an array literal of `'key' => value` pairs are read (not `compact()`, variables holding the array, or spreads); the type is the one Intelephense shows on the value: a variable, `new Foo()`, or the last member of a call chain (`$a ?? $b` gives `$a`'s). Other values (literals, ternaries, comparisons, `$a['key']`) get no type. A controller with unsaved changes is ignored until saved. Propagation through includes stops after 5 levels. A `{% set %}` or `{% for %}` whose value cannot be read (`users|first`) hides the controller's type, unless `{% types %}` declares it.

## Contributing

Issues and pull requests are welcome on [GitHub](https://github.com/cigalis/twig-intellisense).

## License

[MIT](LICENSE)
