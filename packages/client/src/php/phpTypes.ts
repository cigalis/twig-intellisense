import * as vscode from 'vscode';
import type { PhpClass, PhpMember, PhpTypes, Typed } from '../twig/types.ts';
import { parseImports, parseMemberHover, parseParents, parseValueHover } from './declarations.ts';

const INTELEPHENSE = 'bmewburn.vscode-intelephense-client';
// Intelephense reports traits as modules.
const CLASS_KINDS = new Set([vscode.SymbolKind.Class, vscode.SymbolKind.Interface, vscode.SymbolKind.Enum, vscode.SymbolKind.Module]);
const MEMBER_KINDS = new Set([vscode.SymbolKind.Property, vscode.SymbolKind.Method]);
const classes = new Map<string, Promise<PhpClass<vscode.Location> | undefined>>();
// By location object: the project index makes new ones when it rescans a file, so a type never outlives its offset.
let values = new WeakMap<vscode.Location, Promise<Typed<vscode.Location> | undefined>>();

type Cache<K, T> = { get(key: K): Promise<T | undefined> | undefined; set(key: K, value: Promise<T | undefined>): unknown; delete(key: K): unknown };

function cached<K, T>(cache: Cache<K, T>, key: K, load: () => Promise<T | undefined>): Promise<T | undefined> {
  let found = cache.get(key);
  if (!found) {
    const loading = load().catch(() => undefined);
    // Not found may mean "not indexed yet": ask again next time.
    void loading.then((c) => {
      if (!c && cache.get(key) === loading) cache.delete(key);
    });
    cache.set(key, (found = loading));
  }
  return found;
}

/**
 * PHP classes from the PHP extension's providers (Intelephense), through VS Code's `vscode.execute…Provider`
 * commands: workspace symbols find the class, document symbols list its members, hovers give their types.
 * Without a PHP extension the commands return nothing, and so does this.
 */
export const phpTypes: PhpTypes<vscode.Location> = {
  findClass: (name) => cached(classes, name.toLowerCase(), () => loadClass(name)),
  // Without Intelephense, whose hovers we read, do not open the PHP files to ask.
  typeAt: async (location) => (vscode.extensions.getExtension(INTELEPHENSE) ? cached(values, location, () => loadType(location)) : undefined),
};

/** Forgets classes and value types when PHP files change. */
export function watchPhpTypes(context: vscode.ExtensionContext): void {
  const watcher = vscode.workspace.createFileSystemWatcher('**/*.php');
  const clear = () => {
    classes.clear();
    values = new WeakMap();
  };
  context.subscriptions.push(watcher, watcher.onDidChange(clear), watcher.onDidCreate(clear), watcher.onDidDelete(clear));
}

const markdownOf = (hovers: vscode.Hover[] = []) => hovers.flatMap((h) => h.contents).map((c) => (typeof c === 'string' ? c : c.value)).join('\n\n');

/** The type of the PHP expression at `location`, from its hover: a docblock type is relative to the member's class. */
async function loadType({ uri, range }: vscode.Location): Promise<Typed<vscode.Location> | undefined> {
  // The index has the offsets of the file on disk: unsaved changes may have moved the value.
  if (vscode.workspace.textDocuments.some((d) => d.isDirty && d.uri.toString() === uri.toString())) return undefined;
  await vscode.extensions.getExtension(INTELEPHENSE)?.activate();
  const { type, declaredIn } = parseValueHover(markdownOf(await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', uri, range.start)));
  return type ? { type, from: declaredIn ? await phpTypes.findClass(declaredIn) : undefined } : undefined;
}

const fullName = (s: vscode.SymbolInformation) => (s.containerName ? `${s.containerName}\\${s.name}` : s.name);

async function loadClass(name: string): Promise<PhpClass<vscode.Location> | undefined> {
  // Intelephense only starts with PHP files: start it for Twig too, if installed.
  await vscode.extensions.getExtension(INTELEPHENSE)?.activate();
  const lower = name.toLowerCase();
  const short = lower.slice(lower.lastIndexOf('\\') + 1);
  // A full name narrows the fuzzy search: a short one matches hundreds of symbols in a big project.
  const query = name.includes('\\') ? name : short;
  const symbols = (await vscode.commands.executeCommand<vscode.SymbolInformation[]>('vscode.executeWorkspaceSymbolProvider', query)) ?? [];
  // Results are fuzzy matches, members included.
  const symbol = symbols.find((s) => {
    const full = fullName(s).toLowerCase();
    return CLASS_KINDS.has(s.kind) && (lower.includes('\\') ? full === lower : full.endsWith(`\\${short}`) || full === short);
  });
  if (!symbol) return undefined;

  const { uri } = symbol.location;
  const [bytes, outline] = await Promise.all([
    vscode.workspace.fs.readFile(uri),
    vscode.commands.executeCommand<vscode.DocumentSymbol[]>('vscode.executeDocumentSymbolProvider', uri),
  ]);
  const flat = (list: vscode.DocumentSymbol[] = []): vscode.DocumentSymbol[] => list.flatMap((s) => [s, ...flat(s.children)]);
  const className = fullName(symbol).slice(fullName(symbol).lastIndexOf('\\') + 1);
  const declaration = flat(outline).find((s) => CLASS_KINDS.has(s.kind) && s.name === className);
  const members = await Promise.all(
    (declaration?.children ?? []).filter((s) => MEMBER_KINDS.has(s.kind)).map(async (s): Promise<PhpMember<vscode.Location> | undefined> => {
      const documentation = markdownOf(await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', uri, s.selectionRange.start));
      const { visible, type, parameters } = parseMemberHover(documentation);
      if (!visible) return undefined;
      const kind = s.kind === vscode.SymbolKind.Method ? 'method' : 'property';
      return { name: s.name.replace(/^\$/, ''), kind, type, parameters, documentation, location: new vscode.Location(uri, s.selectionRange) };
    }),
  );
  const text = new TextDecoder().decode(bytes);
  return { name: fullName(symbol), imports: parseImports(text), parents: parseParents(text, className), members: members.filter((m) => m !== undefined) };
}
