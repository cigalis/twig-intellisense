import { type ChildProcess, execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { type CsViolation, parseGithubReport } from './report.ts';

const SEVERITY = {
  error: vscode.DiagnosticSeverity.Error,
  warning: vscode.DiagnosticSeverity.Warning,
  notice: vscode.DiagnosticSeverity.Information,
};

const TOKEN = /\w+|([^\s\w])\1*/;

function toDiagnostic(document: vscode.TextDocument, violation: CsViolation): vscode.Diagnostic {
  const start = document.validatePosition(
    new vscode.Position(Math.max((violation.line ?? 1) - 1, 0), Math.max((violation.column ?? 1) - 1, 0)),
  );
  // The column points at a token: underline it (a word, or a run like `{{`), not a word that ends there.
  const token = document.getWordRangeAtPosition(document.validatePosition(start.translate(0, 1)), TOKEN);
  const range = !violation.column
    ? document.lineAt(start.line).range
    : token?.start.isEqual(start)
      ? token
      : document.validateRange(new vscode.Range(start, start.translate(0, 1)));
  const diagnostic = new vscode.Diagnostic(range, violation.message, SEVERITY[violation.level]);
  diagnostic.source = 'twig-cs-fixer';
  if (violation.rule) diagnostic.code = violation.rule;
  return diagnostic;
}

/**
 * Shows Twig-CS-Fixer problems for saved Twig files, when the workspace folder has `vendor/bin/twig-cs-fixer`.
 * It runs the project's PHP code, so only in trusted workspaces.
 */
export function watchTwigCsFixer(context: vscode.ExtensionContext, log: vscode.OutputChannel): void {
  const collection = vscode.languages.createDiagnosticCollection('twig-cs-fixer');
  const running = new Map<string, ChildProcess>();
  /** Documents to lint again once their current run ends. */
  const outdated = new Set<string>();

  const lint = (document: vscode.TextDocument) => {
    if (document.languageId !== 'twig' || document.uri.scheme !== 'file' || document.isDirty || !vscode.workspace.isTrusted) return;
    const folder = vscode.workspace.getWorkspaceFolder(document.uri);
    const config = vscode.workspace.getConfiguration('twigIntellisense', document);
    if (!folder || !config.get<boolean>('twigCsFixer.enable')) return;
    const root = folder.uri.fsPath;
    if (!existsSync(path.join(root, 'vendor', 'bin', 'twig-cs-fixer'))) return;
    const [php = 'php', ...phpArgs] = config.get<string[]>('phpCommand') ?? [];

    const key = document.uri.toString();
    // One run at a time per file: killing `docker compose exec` leaves PHP running in the container.
    if (running.has(key)) {
      outdated.add(key);
      return;
    }
    // Twig-CS-Fixer has no stdin mode: it lints the saved file (hence no run on dirty documents).
    // Paths are relative to the folder, so they also hold in a container whose working directory is the project.
    // `--no-cache` keeps it from writing into the project; `--debug` adds rule names.
    const file = path.relative(root, document.uri.fsPath).split(path.sep).join('/');
    const args = [...phpArgs, '-d', 'display_errors=stderr', 'vendor/bin/twig-cs-fixer', 'lint', '--no-cache', '--debug', '--report=github', file];
    const child = execFile(php, args, { cwd: root, timeout: 30_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (running.get(key) !== child) return; // the document was closed
      running.delete(key);
      if (outdated.delete(key)) {
        lint(document);
        return;
      }
      const violations = parseGithubReport(stdout);
      // Exit code 1 means that errors were found; with none, it is a failure, e.g. `docker compose exec` on a stopped service.
      if (error && (error.code !== 1 || violations.length === 0)) {
        collection.delete(document.uri);
        log.appendLine(`twig-cs-fixer failed on ${document.uri.fsPath}: ${error.message}\n${stdout}${stderr}`);
        return;
      }
      collection.set(document.uri, violations.map((v) => toDiagnostic(document, v)));
    });
    running.set(key, child);
  };
  const lintAll = () => {
    collection.clear();
    vscode.workspace.textDocuments.forEach(lint);
  };

  lintAll();
  context.subscriptions.push(
    collection,
    vscode.workspace.onDidOpenTextDocument(lint),
    vscode.workspace.onDidSaveTextDocument(lint),
    vscode.workspace.onDidCloseTextDocument((document) => {
      const key = document.uri.toString();
      running.get(key)?.kill();
      running.delete(key);
      outdated.delete(key);
      collection.delete(document.uri);
    }),
    vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration('twigIntellisense') && lintAll()),
    vscode.workspace.onDidGrantWorkspaceTrust(lintAll),
    { dispose: () => running.forEach((child) => child.kill()) },
  );
}
