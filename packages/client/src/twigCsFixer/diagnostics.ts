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

function toDiagnostic(document: vscode.TextDocument, violation: CsViolation): vscode.Diagnostic {
  const start = document.validatePosition(
    new vscode.Position(Math.max((violation.line ?? 1) - 1, 0), Math.max((violation.column ?? 1) - 1, 0)),
  );
  const range = violation.column
    ? (document.getWordRangeAtPosition(start) ?? document.validateRange(new vscode.Range(start, start.translate(0, 1))))
    : document.lineAt(start.line).range;
  const diagnostic = new vscode.Diagnostic(range, violation.message, SEVERITY[violation.level]);
  diagnostic.source = 'twig-cs-fixer';
  if (violation.rule) diagnostic.code = violation.rule;
  return diagnostic;
}

/**
 * Shows Twig-CS-Fixer problems for saved Twig files, when the workspace folder has `vendor/bin/twig-cs-fixer`.
 * It runs the project's PHP code, so only in trusted workspaces.
 */
export function watchTwigCsFixer(context: vscode.ExtensionContext): void {
  const collection = vscode.languages.createDiagnosticCollection('twig-cs-fixer');
  const log = vscode.window.createOutputChannel('Twig IntelliSense');
  const running = new Map<string, ChildProcess>();

  const lint = (document: vscode.TextDocument) => {
    if (document.languageId !== 'twig' || document.uri.scheme !== 'file' || document.isDirty || !vscode.workspace.isTrusted) return;
    const folder = vscode.workspace.getWorkspaceFolder(document.uri);
    const config = vscode.workspace.getConfiguration('twigIntellisense', document);
    if (!folder || !config.get<boolean>('twigCsFixer.enable')) return;
    const binary = path.join(folder.uri.fsPath, 'vendor', 'bin', 'twig-cs-fixer');
    if (!existsSync(binary)) return;

    const key = document.uri.toString();
    running.get(key)?.kill();
    // Twig-CS-Fixer has no stdin mode: it lints the saved file (hence no run on dirty documents). `--no-cache` keeps it from writing into the project; `--debug` adds rule names.
    const args = ['-d', 'display_errors=stderr', binary, 'lint', '--no-cache', '--debug', '--report=github', document.uri.fsPath];
    const child = execFile(config.get<string>('phpExecutable') || 'php', args, { cwd: folder.uri.fsPath, timeout: 30_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (running.get(key) !== child) return; // a newer run replaced this one
      running.delete(key);
      // Exit code 1 only means that errors were found.
      if (error && error.code !== 1) {
        collection.delete(document.uri);
        log.appendLine(`twig-cs-fixer failed on ${document.uri.fsPath}: ${error.message}\n${stdout}${stderr}`);
        return;
      }
      collection.set(document.uri, parseGithubReport(stdout).map((v) => toDiagnostic(document, v)));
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
    log,
    vscode.workspace.onDidOpenTextDocument(lint),
    vscode.workspace.onDidSaveTextDocument(lint),
    vscode.workspace.onDidCloseTextDocument((document) => {
      const key = document.uri.toString();
      running.get(key)?.kill();
      running.delete(key);
      collection.delete(document.uri);
    }),
    vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration('twigIntellisense') && lintAll()),
    vscode.workspace.onDidGrantWorkspaceTrust(lintAll),
    { dispose: () => running.forEach((child) => child.kill()) },
  );
}
