import * as vscode from 'vscode';
import { offerDockerPhp } from './php/offerDocker.ts';
import { watchPhpTypes } from './php/phpTypes.ts';
import { watchProject } from './project.ts';
import { watchSymfony } from './symfony/console.ts';
import { watchTwigCsFixer } from './twigCsFixer/diagnostics.ts';
import { completionProvider, definitionProvider, hoverProvider, signatureProvider, symbolProvider, watchDiagnostics } from './providers.ts';

export function activate(context: vscode.ExtensionContext): void {
  // The built-in HTML extension only activates on HTML/Handlebars files; start it for Twig too,
  // so the `htmlLanguageParticipants` contribution makes its server handle `twig` documents.
  void vscode.extensions.getExtension('vscode.html-language-features')?.activate();

  const twig: vscode.DocumentSelector = { language: 'twig' };
  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(twig, completionProvider, ' ', '|', "'", '"', '.'),
    vscode.languages.registerHoverProvider(twig, hoverProvider),
    vscode.languages.registerSignatureHelpProvider(twig, signatureProvider, '(', ','),
    vscode.languages.registerDocumentSymbolProvider(twig, symbolProvider),
    vscode.languages.registerDefinitionProvider(twig, definitionProvider),
  );
  const log = vscode.window.createOutputChannel('Twig IntelliSense');
  context.subscriptions.push(log);
  watchDiagnostics(context);
  watchSymfony(context, log);
  watchPhpTypes(context);
  watchProject(context);
  watchTwigCsFixer(context, log);
  offerDockerPhp(context);
}
