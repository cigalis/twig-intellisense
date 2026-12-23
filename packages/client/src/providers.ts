import { statSync } from 'node:fs';
import * as vscode from 'vscode';
import { symfonyFor } from './symfony/console.ts';
import { mergeEntries, templatePaths, type Route } from './symfony/debug.ts';
import { phpTypes } from './php/phpTypes.ts';
import { positionAt, templateAt, templateOf, usageOf } from './project.ts';
import { contextAt, lacksEndTag, openBlockAt, parentNames, regionAt, type Context } from './twig/context.ts';
import { FILTERS, FUNCTIONS, PAIRED_TAGS, TAGS, TESTS, type Entry } from './twig/core.ts';
import { NAME } from './twig/lexer.ts';
import { activeParameter, callAt, parametersOf } from './twig/signature.ts';
import { walk, type Template } from './twig/structure.ts';
import { attributeNames, classFor, findMember, outerVariables, typeOf, type PhpClass, type PhpMember } from './twig/types.ts';

const WORD = new RegExp(NAME);

type StringContext = Extract<Context, { kind: 'string' }>;

function documentation(entry: Entry): vscode.MarkdownString {
  return new vscode.MarkdownString()
    .appendCodeblock(entry.signature, 'twig')
    .appendMarkdown(entry.url ? `${entry.description}\n\n[Twig documentation](${entry.url})` : entry.description);
}

function routeDocumentation(route: Route): vscode.MarkdownString {
  const parameters = route.parameters.length ? `\n\nParameters: ${route.parameters.map((p) => `\`${p}\``).join(', ')}` : '';
  return new vscode.MarkdownString().appendCodeblock(route.path, 'text').appendMarkdown(`Methods: ${route.methods}${parameters}`);
}

const ENTRIES = { tag: TAGS, filter: FILTERS, test: TESTS, function: FUNCTIONS };

/** Built-in entries, plus the project's own when its Symfony console answered. */
function entriesOf(document: vscode.TextDocument, kind: keyof typeof ENTRIES): Entry[] {
  const twig = symfonyFor(document.uri)?.twig;
  return kind === 'tag' || !twig ? ENTRIES[kind] : mergeEntries(ENTRIES[kind], twig[kind]);
}
const KINDS = {
  tag: vscode.CompletionItemKind.Keyword,
  filter: vscode.CompletionItemKind.Function,
  test: vscode.CompletionItemKind.Function,
  function: vscode.CompletionItemKind.Function,
};

/** Variables of a document's template from outside it: from the controllers that render it, the templates that include it. */
const outerOf = (document: vscode.TextDocument) => outerVariables(usageOf(document.uri), phpTypes);

/** The PHP classes of the object before `.` in an attribute context (several when its variable has several origins). */
async function receiverClasses(document: vscode.TextDocument, template: Template, context: Extract<Context, { kind: 'attribute' }>) {
  const classes = new Map<string, PhpClass<vscode.Location>>();
  for (const receiver of await typeOf(template, context.start, context.receiver, phpTypes, outerOf(document))) {
    const cls = await classFor(receiver, phpTypes);
    if (cls && !classes.has(cls.name)) classes.set(cls.name, cls);
  }
  return [...classes.values()];
}

/** The PHP members of the attribute under `position` (`email` in `user.email`), with its range. */
async function membersAt(document: vscode.TextDocument, position: vscode.Position) {
  const range = document.getWordRangeAtPosition(position, WORD);
  if (!range) return undefined;
  const template = templateOf(document);
  const context = contextAt(template, document.offsetAt(range.end));
  if (context?.kind !== 'attribute') return undefined;
  const members = (await receiverClasses(document, template, context)).map((cls) => findMember(cls, document.getText(range))).filter((m) => m !== undefined);
  return members.length ? { members, range } : undefined;
}

export const completionProvider: vscode.CompletionItemProvider = {
  async provideCompletionItems(document, position, _token, trigger) {
    const template = templateOf(document);
    const offset = document.offsetAt(position);
    const context = contextAt(template, offset);
    if (!context) return undefined;
    // A space only opens the list where a name is expected: `{% ` and `is `, not between operands; a quote, in a string.
    const char = trigger.triggerCharacter;
    if (char === ' ' && context.kind !== 'tag' && context.kind !== 'test') return undefined;
    if ((char === "'" || char === '"') && context.kind !== 'string') return undefined;
    const range = new vscode.Range(document.positionAt(context.start), position);
    if (context.kind === 'string') return stringCompletions(document, context, range);

    if (context.kind === 'attribute') {
      const classes = await receiverClasses(document, template, context);
      if (!classes.length) return undefined;
      const names = new Map<string, PhpMember<vscode.Location>>();
      for (const [name, member] of classes.flatMap((cls) => [...attributeNames(cls)])) if (!names.has(name)) names.set(name, member);
      return [...names].map(([name, member]) => {
        const isMethod = member.kind === 'method' && name === member.name;
        const item = new vscode.CompletionItem(name, isMethod ? vscode.CompletionItemKind.Method : vscode.CompletionItemKind.Property);
        item.range = range;
        item.detail = member.type;
        if (member.documentation) item.documentation = new vscode.MarkdownString(member.documentation);
        if (isMethod && member.parameters) item.insertText = new vscode.SnippetString(`${name}($0)`);
        return item;
      });
    }

    const items = entriesOf(document, context.kind).map((entry) => {
      const item = new vscode.CompletionItem(entry.name, KINDS[context.kind]);
      item.range = range;
      item.detail = entry.signature;
      item.documentation = documentation(entry);
      if (context.kind === 'function') {
        item.insertText = new vscode.SnippetString(entry.name === 'parent' ? 'parent()' : `${entry.name}($0)`);
        // Only a typed `(` opens the signature by itself.
        if (parametersOf(entry.signature)?.length) item.command = { command: 'editor.action.triggerParameterHints', title: 'Show signature' };
      } else if (context.kind === 'tag' && !context.hasArguments && context.region.closed && PAIRED_TAGS.has(entry.name) && entry.name !== 'set') {
        // The auto-closed ` %}` after the cursor ends the `end…` tag of the snippet.
        const argument = entry.name === 'verbatim' || entry.name === 'sandbox' || entry.name === 'with' ? '' : ' $1';
        item.insertText = new vscode.SnippetString(`${entry.name}${argument} %}$0{% end${entry.name}`);
      }
      return item;
    });

    if (context.kind === 'tag') {
      const open = openBlockAt(template, context.region.start);
      if (open) {
        // Shopware closes `sw_macro_function` with `end_sw_macro_function`: reuse the spelling the document has.
        const endTag = template.regions.some((r) => r.tag === `end_${open.tag}`) ? `end_${open.tag}` : `end${open.tag}`;
        const end = new vscode.CompletionItem(endTag, vscode.CompletionItemKind.Keyword);
        end.range = range;
        end.detail = `Closes the "${open.tag}" tag`;
        // First in the list, unless the block already has its end tag: accepting it would add a second one.
        if (lacksEndTag(template, context.region.start)) {
          end.sortText = '\0';
          end.preselect = true;
        }
        items.push(end);
      }
    }
    if (context.kind === 'function') {
      for (const global of symfonyFor(document.uri)?.twig?.globals ?? []) {
        const item = new vscode.CompletionItem(global.name, vscode.CompletionItemKind.Variable);
        item.range = range;
        item.detail = global.value ?? 'Twig global';
        items.push(item);
      }
    }
    return items;
  },
};

/** Route names in `path('…')`/`url('…')`, template namespaces in template names. */
function stringCompletions(document: vscode.TextDocument, context: StringContext, range: vscode.Range): vscode.CompletionItem[] | undefined {
  const symfony = symfonyFor(document.uri);
  if (context.routeReference) {
    // Replace the whole name, when the list opens in the middle of it; not the code after an unclosed string.
    const end = document.positionAt(context.end);
    const whole = end.line === range.end.line && /^[\w.-]*$/.test(document.getText(range.with({ end }))) ? range.with({ end }) : range;
    return symfony?.routes?.map((route) => {
      const item = new vscode.CompletionItem(route.name, vscode.CompletionItemKind.Value);
      item.range = whole;
      item.detail = route.path;
      item.documentation = routeDocumentation(route);
      if (route.name.startsWith('_')) item.sortText = `~${route.name}`; // `_profiler`, `_wdt`… last
      return item;
    });
  }
  if (context.templateReference) {
    return Object.keys(symfony?.twig?.loaderPaths ?? {})
      .filter((namespace) => namespace.startsWith('@'))
      .map((namespace) => {
        const item = new vscode.CompletionItem(`${namespace}/`, vscode.CompletionItemKind.Folder);
        item.range = range;
        return item;
      });
  }
  return undefined;
}

export const hoverProvider: vscode.HoverProvider = {
  async provideHover(document, position) {
    const template = templateOf(document);
    const string = contextAt(template, document.offsetAt(position));
    if (string?.kind === 'string') {
      const route = string.routeReference && symfonyFor(document.uri)?.routes?.find((r) => r.name === string.value);
      const range = new vscode.Range(document.positionAt(string.start), document.positionAt(string.end));
      return route ? new vscode.Hover(routeDocumentation(route), range) : undefined;
    }
    const range = document.getWordRangeAtPosition(position, WORD);
    if (!range) return undefined;
    const context = contextAt(template, document.offsetAt(range.end));
    if (!context || context.kind === 'string') return undefined;
    if (context.kind === 'attribute') {
      const found = await membersAt(document, position);
      const documentation = found?.members.map((m) => m.documentation).filter(Boolean).join('\n\n---\n\n');
      return documentation ? new vscode.Hover(new vscode.MarkdownString(documentation), found!.range) : undefined;
    }
    const word = document.getText(range);
    if (context.kind === 'function' && !/^\s*\(/.test(template.text.slice(document.offsetAt(range.end)))) {
      const types = await typeOf(template, document.offsetAt(range.start), [word], phpTypes, outerOf(document));
      if (types.length) return new vscode.Hover(new vscode.MarkdownString().appendCodeblock(types.map((t) => `${t.type} ${word}`).join('\n'), 'php'), range);
      const global = symfonyFor(document.uri)?.twig?.globals.find((g) => g.name === word);
      const value = global?.value ? `: \`${global.value}\`` : '';
      return global && new vscode.Hover(new vscode.MarkdownString(`Twig global \`${global.name}\`${value}`), range);
    }

    const entry = entriesOf(document, context.kind).find((e) => e.name === word || (context.kind === 'test' && e.name.startsWith(`${word} `)));
    return entry && new vscode.Hover(documentation(entry), range);
  },
};

/** Signature of the filter, test or function whose arguments are being typed. */
export const signatureProvider: vscode.SignatureHelpProvider = {
  provideSignatureHelp(document, position) {
    const call = callAt(templateOf(document), document.offsetAt(position));
    const entry = call && entriesOf(document, call.kind).find((e) => e.name === call.name);
    const parameters = entry && parametersOf(entry.signature);
    if (!parameters) return undefined;
    const signature = new vscode.SignatureInformation(entry.signature, new vscode.MarkdownString(entry.description));
    signature.parameters = parameters.map((range) => new vscode.ParameterInformation(range));
    const help = new vscode.SignatureHelp();
    help.signatures = [signature];
    help.activeSignature = 0;
    help.activeParameter = activeParameter(call, entry.signature, parameters);
    return help;
  },
};

export const symbolProvider: vscode.DocumentSymbolProvider = {
  provideDocumentSymbols(document) {
    const roots: vscode.DocumentSymbol[] = [];
    const add = (blocks: Template['blocks'], parent: vscode.DocumentSymbol[]) => {
      for (const block of blocks) {
        let children = parent;
        if (block.name && block.nameStart !== undefined) {
          const symbol = new vscode.DocumentSymbol(
            block.name,
            block.tag,
            block.tag === 'macro' ? vscode.SymbolKind.Function : vscode.SymbolKind.Module,
            new vscode.Range(document.positionAt(block.open.start), document.positionAt((block.close ?? block.open).end)),
            new vscode.Range(document.positionAt(block.nameStart), document.positionAt(block.nameStart + block.name.length)),
          );
          parent.push(symbol);
          children = symbol.children;
        }
        add(block.children, children);
      }
    };
    add(templateOf(document).blocks, roots);
    return roots;
  },
};

export const definitionProvider: vscode.DefinitionProvider = {
  async provideDefinition(document, position) {
    const template = templateOf(document);
    const offset = document.offsetAt(position);
    const context = contextAt(template, offset);
    if (context?.kind === 'string' && context.templateReference) {
      const origin = new vscode.Range(document.positionAt(context.start), document.positionAt(context.end));
      const files = await findTemplates(context.value, document.uri);
      return files.map((uri) => ({ originSelectionRange: origin, targetUri: uri, targetRange: new vscode.Range(0, 0, 0, 0) }));
    }

    const region = regionAt(template, offset);
    const block = region?.tag === 'block' && [...walk(template.blocks)].find((b) => b.open === region);
    if (block && block.name && block.nameStart !== undefined && offset >= block.nameStart && offset <= block.nameStart + block.name.length) {
      return findParentBlock(template, block.name, new Set([document.uri.toString()]), document.uri);
    }
    const found = await membersAt(document, position);
    return found?.members.map((m) => ({ originSelectionRange: found.range, targetUri: m.location.uri, targetRange: m.location.range }));
  },
};

/** Files for a template name: in the Twig loader paths of Symfony, else in the workspace's `templates/` folders. */
export async function findTemplates(name: string, from: vscode.Uri): Promise<vscode.Uri[]> {
  const loaderPaths = symfonyFor(from)?.twig?.loaderPaths;
  // Like Twig's loader: the first existing file wins.
  const loaded = loaderPaths && templatePaths(name, loaderPaths).find((file) => statSync(file, { throwIfNoEntry: false })?.isFile());
  if (loaded) return [vscode.Uri.file(loaded)];
  if (!name || name.startsWith('@') || /[*?{}[\]]/.test(name)) return [];
  return vscode.workspace.findFiles(`**/templates/${name}`, '{**/node_modules/**,**/vendor/**}', 5);
}

async function findParentBlock(template: Template, name: string, seen: Set<string>, from: vscode.Uri): Promise<vscode.Location[]> {
  for (const parentName of parentNames(template)) {
    for (const uri of await findTemplates(parentName, from)) {
      if (seen.has(uri.toString()) || seen.size > 20) continue;
      seen.add(uri.toString());
      const parentTemplate = await templateAt(uri);
      const block = [...walk(parentTemplate.blocks)].find((b) => b.tag === 'block' && b.name === name);
      if (block?.nameStart !== undefined) {
        return [new vscode.Location(uri, positionAt(parentTemplate.text, block.nameStart))];
      }
      const found = await findParentBlock(parentTemplate, name, seen, from);
      if (found.length) return found;
    }
  }
  return [];
}

export function watchDiagnostics(context: vscode.ExtensionContext): void {
  const collection = vscode.languages.createDiagnosticCollection('twig');
  const update = (document: vscode.TextDocument) => {
    if (document.languageId !== 'twig') return;
    collection.set(
      document.uri,
      templateOf(document).problems.map((p) => {
        const diagnostic = new vscode.Diagnostic(
          new vscode.Range(document.positionAt(p.start), document.positionAt(p.end)),
          p.message,
          vscode.DiagnosticSeverity.Error,
        );
        diagnostic.source = 'twig';
        return diagnostic;
      }),
    );
  };
  vscode.workspace.textDocuments.forEach(update);
  context.subscriptions.push(
    collection,
    vscode.workspace.onDidOpenTextDocument(update),
    vscode.workspace.onDidChangeTextDocument((e) => update(e.document)),
    vscode.workspace.onDidCloseTextDocument((d) => collection.delete(d.uri)),
  );
}
