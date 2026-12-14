import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { type Candidate, type ComposeConfig, guessByName, mountingServices, phpCommand } from './compose.ts';

const run = (args: string[], cwd: string) =>
  new Promise<string | undefined>((resolve) =>
    execFile('docker', args, { cwd, timeout: 30_000 }, (error, stdout) => resolve(error ? undefined : stdout)),
  );

const COMPOSE_FILES = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml'];

/**
 * In a PHP project run by Docker Compose, offers once to set `twigIntellisense.phpCommand` in the folder's settings,
 * unless it is already set there. Trusted workspaces only, as `docker compose config` reads the project's `.env`.
 */
export function offerDockerPhp(context: vscode.ExtensionContext): void {
  const offer = async (folder: vscode.WorkspaceFolder) => {
    const root = folder.uri.fsPath;
    const declined = `dockerPhp.declined:${folder.uri}`;
    const setting = vscode.workspace.getConfiguration('twigIntellisense', folder).inspect('phpCommand');
    if (
      !vscode.workspace.isTrusted ||
      context.workspaceState.get(declined) ||
      setting?.workspaceFolderValue !== undefined ||
      setting?.workspaceValue !== undefined ||
      !existsSync(path.join(root, 'composer.json')) ||
      !COMPOSE_FILES.some((file) => existsSync(path.join(root, file)))
    ) {
      return;
    }
    const output = await run(['compose', 'config', '--format', 'json'], root);
    let candidates: Candidate[];
    try {
      candidates = output ? mountingServices(JSON.parse(output) as ComposeConfig, root) : [];
    } catch {
      return; // not JSON: an old Docker Compose
    }
    // Ask the running containers which one has PHP (`app`, `fpm`… are not named after it), else guess from the names.
    let pick: Candidate | undefined;
    for (const candidate of candidates) {
      if ((await run([...phpCommand(candidate).slice(1), '-r', 'echo PHP_VERSION;'], root)) !== undefined) {
        pick = candidate;
        break;
      }
    }
    pick ??= guessByName(candidates);
    if (!pick) return;
    const command = phpCommand(pick);

    const use = 'Use Docker';
    const never = "Don't Ask Again";
    const answer = await vscode.window.showInformationMessage(
      `PHP seems to run in the Docker Compose service "${pick.service}". Run this project's PHP tools (Symfony's console, Twig-CS-Fixer) there? This sets "twigIntellisense.phpCommand" in .vscode/settings.json.`,
      use,
      never,
    );
    if (answer === use) {
      await vscode.workspace
        .getConfiguration('twigIntellisense', folder)
        .update('phpCommand', command, vscode.ConfigurationTarget.WorkspaceFolder);
    } else if (answer === never) {
      await context.workspaceState.update(declined, true);
    }
  };
  const offerAll = () => vscode.workspace.workspaceFolders?.forEach((folder) => void offer(folder));

  offerAll();
  context.subscriptions.push(vscode.workspace.onDidGrantWorkspaceTrust(offerAll));
}
