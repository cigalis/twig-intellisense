import * as path from 'node:path';
import * as vscode from 'vscode';
import { scanRenders } from './php/renders.ts';
import { symfonyFor } from './symfony/console.ts';
import { templateNames } from './symfony/debug.ts';
import { parse, type Template } from './twig/structure.ts';
import { includesOf, type Usage } from './twig/types.ts';

const parsed = new WeakMap<vscode.TextDocument, { version: number; template: Template }>();

/** Parsed template of a document, cached per document version. */
export function templateOf(document: vscode.TextDocument): Template {
  const cached = parsed.get(document);
  if (cached?.version === document.version) return cached.template;
  const template = parse(document.getText());
  parsed.set(document, { version: document.version, template });
  return template;
}

/** Variables that PHP files pass to templates, by PHP file URI. */
const renders = new Map<string, { template: string; name: string; location: vscode.Location }[]>();
/** Names of the templates that Twig files include or embed, by Twig file URI. */
const includes = new Map<string, string[]>();
/** Parsed Twig files that include others, read when a template's includers are asked for. */
const includers = new Map<string, Template>();

const EXCLUDED = '{**/node_modules/**,**/vendor/**,**/var/**}';

/** The folder's PHP sources: `src/` next to the `bin/` of the Symfony console (`twigIntellisense.symfony.console`). */
function sourcesOf(folder: vscode.WorkspaceFolder): string {
  const console = vscode.workspace.getConfiguration('twigIntellisense', folder).get<string>('symfony.console') || 'bin/console';
  return path.posix.join(console.replace(/\\/g, '/'), '../../src');
}

/** PHP files under the folder's sources, Twig files out of `vendor/`, `var/` and `node_modules/`. */
function indexed(uri: vscode.Uri): boolean {
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  if (!folder) return false;
  const relative = vscode.workspace.asRelativePath(uri, false);
  if (uri.path.endsWith('.php')) return relative.startsWith(`${sourcesOf(folder)}/`);
  return uri.path.endsWith('.twig') && !/(?:^|\/)(?:node_modules|vendor|var)\//.test(relative);
}

/** Like `TextDocument.positionAt`, for the text of a file that is not open. */
export const positionAt = (text: string, offset: number) => {
  const before = text.slice(0, offset);
  return new vscode.Position(before.split('\n').length - 1, offset - before.lastIndexOf('\n') - 1);
};

async function scan(uri: vscode.Uri): Promise<void> {
  const key = uri.toString();
  let text: string;
  try {
    text = new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
  } catch {
    forget(uri);
    return;
  }
  forget(uri);
  // Only files that render or include templates: lookups go through all of them.
  if (uri.path.endsWith('.php')) {
    const found = scanRenders(text).map(({ template, name, offset }) => ({ template, name, location: new vscode.Location(uri, positionAt(text, offset)) }));
    if (found.length) renders.set(key, found);
  } else {
    const names = includesOf(parse(text)).flatMap((include) => include.names);
    if (names.length) includes.set(key, names);
  }
}

function forget(uri: vscode.Uri): void {
  renders.delete(uri.toString());
  includes.delete(uri.toString());
  includers.delete(uri.toString());
}

/**
 * Indexes, in the background, the render calls of the project's PHP files and the includes of its Twig files,
 * rescanning changed files after a short delay, and folders whose `twigIntellisense.symfony.console` changes. Providers only read the index: they never wait for it.
 */
export function watchProject(context: vscode.ExtensionContext): void {
  const pending = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  const schedule = (uri: vscode.Uri) => {
    if (!indexed(uri)) return;
    pending.add(uri.toString());
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const keys = [...pending];
      pending.clear();
      for (const key of keys) await scan(vscode.Uri.parse(key));
    }, 500);
  };
  const scanFolders = async (folders: readonly vscode.WorkspaceFolder[] = []) => {
    for (const folder of folders) {
      const php = await vscode.workspace.findFiles(new vscode.RelativePattern(folder, `${sourcesOf(folder)}/**/*.php`));
      const twig = await vscode.workspace.findFiles(new vscode.RelativePattern(folder, '**/*.twig'), new vscode.RelativePattern(folder, EXCLUDED));
      // One file at a time: a background task that never competes with the editor.
      for (const uri of [...php, ...twig].filter(indexed)) await scan(uri);
    }
  };
  void scanFolders(vscode.workspace.workspaceFolders);

  const watcher = vscode.workspace.createFileSystemWatcher('**/*.{php,twig}');
  context.subscriptions.push(
    watcher,
    watcher.onDidChange(schedule),
    watcher.onDidCreate(schedule),
    watcher.onDidDelete(forget),
    vscode.workspace.onDidChangeWorkspaceFolders((e) => void scanFolders(e.added)),
    vscode.workspace.onDidChangeConfiguration((e) => {
      const moved = vscode.workspace.workspaceFolders?.filter((folder) => e.affectsConfiguration('twigIntellisense.symfony.console', folder));
      if (!moved?.length) return;
      for (const uri of [...renders.keys()].map((key) => vscode.Uri.parse(key))) if (!indexed(uri)) forget(uri);
      void scanFolders(moved);
    }),
    { dispose: () => clearTimeout(timer) },
  );
}

/** A Twig file's template: the open document's, else the file's. */
export async function templateAt(uri: vscode.Uri): Promise<Template> {
  const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  // Reading the file, not opening a document: opening one would run Twig-CS-Fixer on it.
  return open ? templateOf(open) : parse(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)));
}

/** The template of a Twig file that includes others: an unopened file is parsed once until it changes. */
async function includerAt(uri: vscode.Uri): Promise<Template> {
  const key = uri.toString();
  if (vscode.workspace.textDocuments.some((d) => d.uri.toString() === key)) return templateAt(uri);
  let template = includers.get(key);
  if (!template) includers.set(key, (template = await templateAt(uri)));
  return template;
}

/** How the project uses the template of a Twig file: the render calls and includes of the same workspace folder. */
export function usageOf(uri: vscode.Uri): Usage<vscode.Location> {
  const names = new Set(templateNames(uri.fsPath, symfonyFor(uri)?.twig?.loaderPaths));
  const folder = vscode.workspace.getWorkspaceFolder(uri)?.uri.toString();
  const inFolder = ([file]: [string, unknown]) => vscode.workspace.getWorkspaceFolder(vscode.Uri.parse(file))?.uri.toString() === folder;
  return {
    id: uri.toString(),
    rendered: (name) =>
      [...renders].filter(inFolder).flatMap(([, variables]) => variables.filter((v) => v.name === name && names.has(v.template)).map((v) => v.location)),
    async includers() {
      const found: Awaited<ReturnType<Usage<vscode.Location>['includers']>> = [];
      for (const entry of includes) {
        if (!entry[1].some((name) => names.has(name)) || !inFolder(entry)) continue;
        const parent = vscode.Uri.parse(entry[0]);
        const template = await includerAt(parent).catch(() => undefined);
        if (!template) continue;
        for (const include of includesOf(template)) {
          if (include.names.some((name) => names.has(name))) found.push({ template, include, usage: usageOf(parent) });
        }
      }
      return found;
    },
  };
}
