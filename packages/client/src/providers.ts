import * as vscode from 'vscode';
import { phpTypes } from './php/phpTypes.ts';
import { contextAt, openBlockAt, parentNames, regionAt, type Context } from './twig/context.ts';
import { FILTERS, FUNCTIONS, PAIRED_TAGS, TAGS, TESTS, type Entry } from './twig/core.ts';
import { parse, walk, type Template } from './twig/structure.ts';
import { attributeNames, classFor, findMember, typeOf } from './twig/types.ts';

const cache = new WeakMap<vscode.TextDocument, { version: number; template: Template }>();

/** Parsed template of a document, cached per document version. */
export function templateOf(document: vscode.TextDocument): Template {
  const cached = cache.get(document);
  if (cached?.version === document.version) return cached.template;
  const template = parse(document.getText());
  cache.set(document, { version: document.version, template });
  return template;
}

function documentation(entry: Entry): vscode.MarkdownString {
  return new vscode.MarkdownString()
    .appendCodeblock(entry.signature, 'twig')
    .appendMarkdown(`${entry.description}\n\n[Twig documentation](${entry.url})`);
}

const ENTRIES = { tag: TAGS, filter: FILTERS, test: TESTS, function: FUNCTIONS };
const KINDS = {
  tag: vscode.CompletionItemKind.Keyword,
  filter: vscode.CompletionItemKind.Function,
  test: vscode.CompletionItemKind.Function,
  function: vscode.CompletionItemKind.Function,
};

/** The PHP class of the object before `.` in an attribute context, from `{% types %}`, `set` and `for`. */
async function receiverClass(template: Template, context: Extract<Context, { kind: 'attribute' }>) {
  const receiver = await typeOf(template, context.start, context.receiver, phpTypes);
  return receiver && classFor(receiver, phpTypes);
}

/** The PHP member of the attribute under `position` (`email` in `user.email`), with its range. */
async function memberAt(document: vscode.TextDocument, position: vscode.Position) {
  const range = document.getWordRangeAtPosition(position, /[a-zA-Z_]\w*/);
  if (!range) return undefined;
  const template = templateOf(document);
  const context = contextAt(template, document.offsetAt(range.end));
  if (context?.kind !== 'attribute') return undefined;
  const cls = await receiverClass(template, context);
  const member = cls && findMember(cls, document.getText(range));
  return member && { member, range };
}

export const completionProvider: vscode.CompletionItemProvider = {
  async provideCompletionItems(document, position, _token, trigger) {
    const template = templateOf(document);
    const offset = document.offsetAt(position);
    const context = contextAt(template, offset);
    if (!context || context.kind === 'string') return undefined;
    // A space only opens the list where a name is expected: `{% ` and `is `, not between operands.
    if (trigger.triggerCharacter === ' ' && context.kind !== 'tag' && context.kind !== 'test') return undefined;
    const range = new vscode.Range(document.positionAt(context.start), position);

    if (context.kind === 'attribute') {
      const cls = await receiverClass(template, context);
      if (!cls) return undefined;
      return [...attributeNames(cls)].map(([name, member]) => {
        const isMethod = member.kind === 'method' && name === member.name;
        const item = new vscode.CompletionItem(name, isMethod ? vscode.CompletionItemKind.Method : vscode.CompletionItemKind.Property);
        item.range = range;
        item.detail = member.type;
        if (member.documentation) item.documentation = new vscode.MarkdownString(member.documentation);
        if (isMethod && member.parameters) item.insertText = new vscode.SnippetString(`${name}($0)`);
        return item;
      });
    }

    const items = ENTRIES[context.kind].map((entry) => {
      const item = new vscode.CompletionItem(entry.name, KINDS[context.kind]);
      item.range = range;
      item.detail = entry.signature;
      item.documentation = documentation(entry);
      if (context.kind === 'function') {
        item.insertText = new vscode.SnippetString(entry.name === 'parent' ? 'parent()' : `${entry.name}($0)`);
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
        const end = new vscode.CompletionItem(`end${open.tag}`, vscode.CompletionItemKind.Keyword);
        end.range = range;
        end.detail = `Closes the "${open.tag}" tag`;
        end.sortText = '\0';
        end.preselect = true;
        items.push(end);
      }
    }
    return items;
  },
};

export const hoverProvider: vscode.HoverProvider = {
  async provideHover(document, position) {
    const range = document.getWordRangeAtPosition(position, /[a-zA-Z_]\w*/);
    if (!range) return undefined;
    const template = templateOf(document);
    const context = contextAt(template, document.offsetAt(range.end));
    if (!context || context.kind === 'string') return undefined;
    if (context.kind === 'attribute') {
      const found = await memberAt(document, position);
      return found?.member.documentation ? new vscode.Hover(new vscode.MarkdownString(found.member.documentation), found.range) : undefined;
    }
    const word = document.getText(range);
    if (context.kind === 'function' && !/^\s*\(/.test(template.text.slice(document.offsetAt(range.end)))) return undefined;

    const entry = ENTRIES[context.kind].find((e) => e.name === word || (context.kind === 'test' && e.name.startsWith(`${word} `)));
    return entry && new vscode.Hover(documentation(entry), range);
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
      const files = await findTemplates(context.value);
      return files.map((uri) => ({ originSelectionRange: origin, targetUri: uri, targetRange: new vscode.Range(0, 0, 0, 0) }));
    }

    const region = regionAt(template, offset);
    const block = region?.tag === 'block' && [...walk(template.blocks)].find((b) => b.open === region);
    if (block && block.name && block.nameStart !== undefined && offset >= block.nameStart && offset <= block.nameStart + block.name.length) {
      return findParentBlock(template, block.name, new Set([document.uri.toString()]));
    }
    const found = await memberAt(document, position);
    return found && [{ originSelectionRange: found.range, targetUri: found.member.location.uri, targetRange: found.member.location.range }];
  },
};

/** Files for a template name, looked up in the workspace's `templates/` folders. */
export async function findTemplates(name: string): Promise<vscode.Uri[]> {
  // shortcut: `@Namespace/` names and custom Twig paths need Symfony's loader config (milestone 4).
  if (!name || name.startsWith('@') || /[*?{}[\]]/.test(name)) return [];
  return vscode.workspace.findFiles(`**/templates/${name}`, '{**/node_modules/**,**/vendor/**}', 5);
}

async function findParentBlock(template: Template, name: string, seen: Set<string>): Promise<vscode.Location[]> {
  for (const parentName of parentNames(template)) {
    for (const uri of await findTemplates(parentName)) {
      if (seen.has(uri.toString()) || seen.size > 20) continue;
      seen.add(uri.toString());
      const parent = await vscode.workspace.openTextDocument(uri);
      const parentTemplate = templateOf(parent);
      const block = [...walk(parentTemplate.blocks)].find((b) => b.tag === 'block' && b.name === name);
      if (block?.nameStart !== undefined) {
        return [new vscode.Location(uri, parent.positionAt(block.nameStart))];
      }
      const found = await findParentBlock(parentTemplate, name, seen);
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
