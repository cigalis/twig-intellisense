import { type ChildProcess, execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { parseDebugRouter, parseDebugTwig, type Route, type TwigEnvironment } from './debug.ts';

export interface SymfonyData {
  twig?: TwigEnvironment;
  routes?: Route[];
}

/** Last good result per workspace folder URI. Providers only read it: they never wait for the console. */
const cache = new Map<string, SymfonyData>();

/** The Symfony data of the folder of `uri`; untitled documents use the first folder. */
export function symfonyFor(uri: vscode.Uri): SymfonyData | undefined {
  const folder = vscode.workspace.getWorkspaceFolder(uri) ?? vscode.workspace.workspaceFolders?.[0];
  return folder && cache.get(folder.uri.toString());
}

const run = (php: string, args: string[], cwd: string, children: Set<ChildProcess>) =>
  new Promise<string>((resolve, reject) => {
    // A cold Symfony cache can take a while, more so in Docker.
    const child = execFile(php, args, { cwd, timeout: 120_000, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      children.delete(child);
      if (error) reject(new Error(`${error.message}\n${stdout}${stderr}`));
      else resolve(stdout);
    });
    children.add(child);
  });

/**
 * Runs the project's `bin/console debug:twig` and `debug:router` (trusted workspaces only) and caches the result,
 * refreshed when the project's config or PHP sources change, and kept in workspaceState for the next window.
 */
export function watchSymfony(context: vscode.ExtensionContext, log: vscode.OutputChannel): void {
  const stateKey = (folder: vscode.WorkspaceFolder) => `symfony:${folder.uri}`;
  const generations = new Map<string, number>();
  const timers = new Map<string, NodeJS.Timeout>();
  const running = new Map<string, Set<ChildProcess>>();

  const refresh = async (folder: vscode.WorkspaceFolder) => {
    if (!vscode.workspace.isTrusted) return;
    const key = folder.uri.toString();
    const config = vscode.workspace.getConfiguration('twigIntellisense', folder);
    const consolePath = (config.get<string>('symfony.console') || 'bin/console').replace(/\\/g, '/');
    const root = folder.uri.fsPath;
    const generation = (generations.get(key) ?? 0) + 1;
    generations.set(key, generation);
    // Stop the previous run: its result would be dropped anyway, and both would write to the project's cache.
    running.get(key)?.forEach((child) => child.kill());
    const children = new Set<ChildProcess>();
    running.set(key, children);
    if (!existsSync(path.join(root, consolePath))) {
      cache.delete(key);
      void context.workspaceState.update(stateKey(folder), undefined);
      return;
    }
    const [php = 'php', ...phpArgs] = config.get<string[]>('phpCommand') ?? [];
    // Symfony's project dir holds `bin/console`; loader paths are printed relative to it.
    const projectDir = path.resolve(root, consolePath, '../..');

    const command = (name: string) => run(php, [...phpArgs, '-d', 'display_errors=stderr', consolePath, name, '--format=json'], root, children);
    const [twig, routes] = await Promise.allSettled([
      command('debug:twig').then((output) => parseDebugTwig(output, projectDir)),
      command('debug:router').then(parseDebugRouter),
    ]);
    if (generations.get(key) !== generation) return; // a newer run replaced this one
    running.delete(key);
    const previous = cache.get(key) ?? {};
    for (const [name, result] of [['debug:twig', twig], ['debug:router', routes]] as const) {
      if (result.status === 'rejected') log.appendLine(`${consolePath} ${name} failed in ${root}: ${(result.reason as Error).message}`);
    }
    const data: SymfonyData = {
      twig: twig.status === 'fulfilled' ? twig.value : previous.twig,
      routes: routes.status === 'fulfilled' ? routes.value : previous.routes,
    };
    cache.set(key, data);
    void context.workspaceState.update(stateKey(folder), data);
  };

  const schedule = (folder: vscode.WorkspaceFolder | undefined) => {
    if (!folder) return;
    const key = folder.uri.toString();
    clearTimeout(timers.get(key));
    timers.set(key, setTimeout(() => void refresh(folder), 1500));
  };
  const refreshAll = () => vscode.workspace.workspaceFolders?.forEach((folder) => void refresh(folder));

  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    const saved = context.workspaceState.get<SymfonyData>(stateKey(folder));
    if (saved) cache.set(folder.uri.toString(), saved);
  }
  refreshAll();

  // shortcut: matches these names in subfolders too (e.g. vendor/*/src), which only costs a debounced extra run.
  const watcher = vscode.workspace.createFileSystemWatcher('**/{composer.lock,config/**,src/**/*.php}');
  const changed = (uri: vscode.Uri) => schedule(vscode.workspace.getWorkspaceFolder(uri));
  context.subscriptions.push(
    watcher,
    watcher.onDidChange(changed),
    watcher.onDidCreate(changed),
    watcher.onDidDelete(changed),
    vscode.workspace.onDidChangeConfiguration((e) => {
      for (const folder of vscode.workspace.workspaceFolders ?? []) {
        if (e.affectsConfiguration('twigIntellisense.symfony.console', folder) || e.affectsConfiguration('twigIntellisense.phpCommand', folder)) schedule(folder);
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders((e) => e.added.forEach(schedule)),
    vscode.workspace.onDidGrantWorkspaceTrust(refreshAll),
    {
      dispose: () => {
        timers.forEach(clearTimeout);
        running.forEach((children) => children.forEach((child) => child.kill()));
      },
    },
  );
}
