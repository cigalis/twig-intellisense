import { LEADING_NAME, NAME, NAME_CHAR, TRAILING_NAME } from './lexer.ts';
import { walk, type Template } from './structure.ts';

/** A public member of a PHP class. `L` is the editor's location type. */
export interface PhpMember<L = unknown> {
  name: string;
  kind: 'property' | 'method';
  /** PHP type of the property or of the method's return value, as declared (`?Foo`, `Collection<int, Foo>`). */
  type?: string;
  /** Methods only: whether it has a required parameter (Twig calls `getTitle(?string $locale = null)` as `title`). */
  parameters?: boolean;
  /** Markdown that describes the member (signature, docblock). */
  documentation?: string;
  location: L;
  /** For inherited and trait members: the class that declares it, whose file its type is relative to. */
  declaredIn?: PhpClass<L>;
}

export interface PhpClass<L = unknown> {
  /** Fully qualified name, without the leading `\`. */
  name: string;
  /** `use` imports of its file: alias → fully qualified name. */
  imports: Map<string, string>;
  /** Own members only: those of `parents` are added by `classFor`. */
  members: PhpMember<L>[];
  /** Parent classes, extended interfaces and used traits, as written in its file. */
  parents?: string[];
}

/** PHP knowledge, from the editor (Intelephense) or a fake in tests. */
export interface PhpTypes<L = unknown> {
  /** A class by fully qualified name (no leading `\`), or by short name when `name` has no `\`. */
  findClass(name: string): Promise<PhpClass<L> | undefined>;
  /** The type of the PHP expression at `location` (a value passed to a template). */
  typeAt?(location: L): Promise<Typed<L> | undefined>;
}

/** A type, with the class it was declared in: short class names are relative to that class's file. */
export interface Typed<L = unknown> {
  type: string;
  from?: PhpClass<L>;
}

const DECLARATION = new RegExp(`(${NAME})\\??\\s*:\\s*(['"])((?:\\\\.|(?!\\2).)*)\\2`, 'g');

/** Variables and their types from `{% types {user: '\\App\\Entity\\User', items?: '…'} %}` tags. */
export function declaredTypes(template: Template): Map<string, string> {
  const types = new Map<string, string>();
  for (const region of template.regions) {
    if (region.tag !== 'types') continue;
    const code = template.text.slice(region.tagStart + 5, region.contentEnd);
    for (const m of code.matchAll(DECLARATION)) {
      types.set(m[1], m[3].replace(/\\\\/g, '\\'));
    }
  }
  return types;
}

/** Names of an attribute chain such as `user.address` or `user.getOrders(1).first`, if `source` is one. */
export function parseChain(source: string): string[] | undefined {
  const code = maskStrings(source); // brackets in strings do not count
  const names: string[] = [];
  const re = new RegExp(`\\s*(${NAME})\\s*`, 'y');
  let i = 0;
  for (;;) {
    re.lastIndex = i;
    const m = re.exec(code);
    if (!m) return undefined;
    names.push(m[1]);
    i = re.lastIndex;
    if (code[i] === '(') {
      i = closingParen(code, i);
      if (i === -1) return undefined;
      while (/\s/.test(code[i] ?? '')) i++;
    }
    if (i === code.length) return names;
    if (code[i] !== '.' || code[i + 1] === '.') return undefined;
    i++;
  }
}

/** Offset after the `)` matching the `(` at `open`, or -1. */
function closingParen(code: string, open: number): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === '(') depth++;
    else if (code[i] === ')' && --depth === 0) return i + 1;
  }
  return -1;
}

/** Names of the attribute chain that ends `source` (`user.address` in `{{ user.address`), if any. */
export function chainBefore(source: string): string[] | undefined {
  const code = maskStrings(source);
  const names: string[] = [];
  let i = code.length;
  const skipSpaces = () => {
    while (i > 0 && /\s/.test(code[i - 1])) i--;
  };
  for (;;) {
    skipSpaces();
    if (code[i - 1] === ')') {
      for (let depth = 0; i > 0; ) {
        const c = code[--i];
        if (c === ')') depth++;
        else if (c === '(' && --depth === 0) break;
      }
      skipSpaces();
    }
    const m = TRAILING_NAME.exec(code.slice(0, i));
    if (!m || NAME_CHAR.test(code[m.index - 1] ?? '')) return undefined;
    names.unshift(m[0]);
    i = m.index;
    skipSpaces();
    if (code[i - 1] !== '.') return code[i - 1] === '|' ? undefined : names; // a filter's result is not typed
    if (code[i - 2] === '.' || code[i - 2] === '?') return undefined;
    i--;
  }
}

/** Splits `text` on `separator` outside of `<>`, `()`, `{}` and `[]`. */
function splitTop(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if ('<({['.includes(c)) depth++;
    else if ('>)}]'.includes(c)) depth--;
    else if (c === separator && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts;
}

const NOT_CLASSES = new Set(
  'null string int integer float double bool boolean true false array iterable list mixed void never object callable resource scalar'.split(' '),
);

/** The class name in a type (`Foo` for `?Foo`, `Foo|null` or `Foo<int, Bar>`), if any. */
export function classOf(type: string): string | undefined {
  for (const part of splitTop(type.replace(/^\?/, ''), '|')) {
    const name = part.replace(/<[\s\S]*$/, '');
    if (/^(?:\\?[a-zA-Z_][\w\\]*|\$this)$/.test(name) && !NOT_CLASSES.has(name.toLowerCase())) return name;
  }
  return undefined;
}

/** The element type of an iterable type: `Foo` for `Foo[]`, `array<Foo>`, `array<int, Foo>`, `Collection<int, Foo>`. */
export function elementOf(type: string): string | undefined {
  for (const part of splitTop(type.replace(/^\?/, ''), '|')) {
    if (part.endsWith('[]')) return part.slice(0, -2);
    const generic = /^[\\\w-]+<([\s\S]*)>$/.exec(part);
    if (generic) return splitTop(generic[1], ',').at(-1);
  }
  return undefined;
}

/** Fully qualified names to try for a class name written in `from`'s file (or in a template, when `from` is unset). */
function candidates(name: string, from?: PhpClass): string[] {
  if (name.startsWith('\\') || !from) return [name.replace(/^\\/, '')];
  const [first, ...rest] = name.split('\\');
  const imported = from.imports.get(first);
  if (imported) return [[imported, ...rest].join('\\')];
  const namespace = from.name.split('\\').slice(0, -1).join('\\');
  // shortcut: falls back to any class with that short name; enough until classes clash across namespaces.
  return [namespace ? `${namespace}\\${name}` : name, ...(rest.length ? [] : [name])];
}

/** The class of a type, if PHP knows it, with the members of its parents and traits. */
export async function classFor<L>({ type, from }: Typed<L>, php: PhpTypes<L>, seen = new Set<string>()): Promise<PhpClass<L> | undefined> {
  const name = classOf(type);
  if (!name) return undefined;
  if (/^(?:self|static|\$this)$/i.test(name)) return from;
  for (const candidate of candidates(name, from)) {
    const found = await php.findClass(candidate);
    if (found) return seen.has(found.name) ? undefined : withParents(found, php, seen.add(found.name));
  }
  return undefined;
}

async function withParents<L>(cls: PhpClass<L>, php: PhpTypes<L>, seen: Set<string>): Promise<PhpClass<L>> {
  if (!cls.parents?.length) return cls;
  const members = [...cls.members];
  for (const name of cls.parents) {
    const parent = await classFor({ type: name, from: cls }, php, seen);
    for (const m of parent?.members ?? []) {
      if (!members.some((o) => o.kind === m.kind && o.name === m.name)) members.push(m.declaredIn ? m : { ...m, declaredIn: parent });
    }
  }
  return { ...cls, members };
}

/** The member `name` resolves to in Twig: a public property, else a method `name()`, `getName()`, `isName()` or `hasName()`. */
export function findMember<L>(cls: PhpClass<L>, name: string): PhpMember<L> | undefined {
  const lower = name.toLowerCase();
  return (
    cls.members.find((m) => m.kind === 'property' && m.name === name) ??
    ['', 'get', 'is', 'has'].map((p) => cls.members.find((m) => m.kind === 'method' && m.name.toLowerCase() === p + lower)).find(Boolean)
  );
}

/** Names to complete after `object.`: properties, names derived from getters (`email` for `getEmail()`), and methods. */
export function attributeNames<L>(cls: PhpClass<L>): Map<string, PhpMember<L>> {
  const names = new Map<string, PhpMember<L>>();
  const members = cls.members.filter((m) => !m.name.startsWith('__'));
  for (const member of members.filter((m) => m.kind === 'property')) names.set(member.name, member);
  for (const member of members.filter((m) => m.kind === 'method')) {
    const getter = /^(?:get|is|has)([A-Z_][\w\x7f-\uffff]*)$/.exec(member.name);
    if (getter && !member.parameters) {
      // `getURLPath` → `urlPath`, `getFullName` → `fullName`
      const name = getter[1].replace(/^[A-Z]+(?=[A-Z][a-z]|$)|^[A-Z]/, (s) => s.toLowerCase());
      if (!names.has(name)) names.set(name, member);
    }
    if (!names.has(member.name)) names.set(member.name, member);
  }
  return names;
}

/** Types of the variables a template gets from outside it: from the controllers that render it, the templates that include it. */
export type Outer<L> = (name: string) => Promise<Typed<L>[]>;

/**
 * Types of the attribute chain `names` at `offset`, e.g. `['user', 'address']`: several when the variable has several origins.
 * Variables get their type from `{% types %}`, `{% set x = chain %}` and `{% for x in chain %}`, else from `outer`.
 * shortcut: scopes are approximate (a `set` applies to the rest of the template, a `for` variable to its body,
 * macros see the template's variables); enough for typical templates.
 */
export async function typeOf<L>(template: Template, offset: number, names: string[], php: PhpTypes<L>, outer?: Outer<L>, depth = 0): Promise<Typed<L>[]> {
  if (depth > 20) return [];
  let types = await variableTypes(template, offset, names[0], php, outer, depth);
  for (const name of names.slice(1)) {
    const next: Typed<L>[] = [];
    for (const typed of types) {
      const cls = await classFor(typed, php);
      const member = cls && findMember(cls, name);
      // shortcut: `static`/`$this` from a parent or trait resolve to that parent, not the receiver; rare in templates.
      if (member?.type) next.push({ type: member.type, from: member.declaredIn ?? cls });
    }
    types = unique(next);
  }
  return types;
}

const SET = new RegExp(`^\\s*set\\s+(${NAME})\\s*(?:=([\\s\\S]*))?$`);
const FOR = new RegExp(`^\\s*for\\s+(?:(${NAME})\\s*,\\s*)?(${NAME})\\s+in\\s+([\\s\\S]*)$`);

/** Types without duplicates; class names count with the file they are relative to. */
function unique<L>(types: Typed<L>[]): Typed<L>[] {
  const keys = new Set<string>();
  return types.filter(({ type, from }) => {
    const key = classOf(type) || elementOf(type) ? `${from?.name}:${type}` : type;
    return !keys.has(key) && keys.add(key);
  });
}

async function variableTypes<L>(template: Template, offset: number, name: string, php: PhpTypes<L>, outer: Outer<L> | undefined, depth: number): Promise<Typed<L>[]> {
  // The declaration closest before `offset` wins: `for` and `set` shadow `{% types %}`. Without one, the variable comes from outside.
  let best: { at: number; types: () => Promise<Typed<L>[]> } | undefined;
  const declare = (at: number, types: () => Promise<Typed<L>[]>) => {
    if (!best || at > best.at) best = { at, types };
  };
  const declared = declaredTypes(template).get(name);
  if (declared) declare(-1, async () => [{ type: declared }]);
  // A declaration of unknown type: `{% types %}` may document it, outer types are for another value.
  const unknown = async (): Promise<Typed<L>[]> => (declared ? [{ type: declared }] : []);

  for (const region of template.regions) {
    if (region.tag !== 'set' || region.end > offset) continue;
    const set = SET.exec(template.text.slice(region.contentStart, region.contentEnd));
    if (set?.[1] !== name) continue;
    const chain = set[2] !== undefined && parseChain(set[2]);
    if (chain) declare(region.start, () => typeOf(template, region.start, chain, php, outer, depth + 1));
    // A value we cannot read (`users|first`, a `set` block) replaces the variable, unless it is derived from it (`items|slice(1)`).
    else if (LEADING_NAME.exec(set[2] ?? '')?.[1] !== name) declare(region.start, unknown);
  }
  for (const block of walk(template.blocks)) {
    const end = block.close?.start ?? block.end ?? Infinity;
    if (block.tag !== 'for' || offset < block.open.end || offset > end) continue;
    const open = block.open;
    const loop = FOR.exec(template.text.slice(open.contentStart, open.contentEnd));
    if (!loop || (loop[1] !== name && loop[2] !== name)) continue;
    const chain = loop[2] === name && parseChain(loop[3]);
    if (!chain) declare(open.start, unknown);
    else {
      declare(open.start, async () =>
        (await typeOf(template, open.start, chain, php, outer, depth + 1)).flatMap((iterable) => {
          const element = elementOf(iterable.type);
          return element ? [{ type: element, from: iterable.from }] : [];
        }),
      );
    }
  }
  return best ? best.types() : (outer?.(name) ?? []);
}

/** An `include` or `embed` tag, or an `include()` call: the templates it includes and the variables it passes them. */
export interface Include {
  /** Offset of its region: where the passed values are evaluated. */
  start: number;
  names: string[];
  /** Its `with` hash: variable → attribute chain of the value, or undefined when the value is not one. */
  variables: Map<string, string[] | undefined>;
  /** `only` or `with_context = false`: the included template does not see the variables of the including one. */
  only: boolean;
}

/** `code` with the contents of its strings blanked (quotes kept). */
const maskStrings = (code: string) => code.replace(/(['"])(?:\\[\s\S]|(?!\1)[\s\S])*\1/g, (s) => s[0] + ' '.repeat(s.length - 2) + s[0]);
const stringsIn = (code: string) => [...code.matchAll(/(['"])((?:\\.|(?!\1).)*)\1/g)].map((m) => m[2]);

/** Comma-separated parts of `code` outside of brackets and strings, trimmed, up to its first unmatched closing bracket. */
function topParts(code: string): string[] {
  const masked = maskStrings(code);
  const parts: string[] = [];
  let level = 0;
  let start = 0;
  for (let i = 0; i <= code.length; i++) {
    const c = masked[i] ?? '';
    if (c && '([{'.includes(c)) level++;
    else if (c && ')]}'.includes(c) && --level < 0) return [...parts, code.slice(start, i).trim()];
    else if ((c === ',' && level === 0) || i === code.length) {
      parts.push(code.slice(start, i).trim());
      start = i + 1;
    }
  }
  return parts;
}

/** The argument named `name` (`name: value` or `name = value`), else the positional one at `index`, without its label. */
function argument(args: string[], name: string, index: number): string | undefined {
  const labeled = args.map((arg) => {
    const label = /^(\w+)\s*(?::|=(?![=>]))\s*/.exec(arg);
    return { name: label?.[1], value: arg.slice(label?.[0].length ?? 0) };
  });
  const found = labeled.find((a) => a.name === name) ?? labeled[index];
  return found && (!found.name || found.name === name) ? found.value : undefined;
}

/** Variables of the hash literal that starts `code`: `{user: user, 'title': page.title, item}`. */
function hashVariables(code: string): Map<string, string[] | undefined> {
  const variables = new Map<string, string[] | undefined>();
  const hash = /^\s*\{/.exec(code);
  for (const part of hash ? topParts(code.slice(hash[0].length)) : []) {
    const m = /^(?:(['"])([\w\x7f-\uffff]+)\1|([\w\x7f-\uffff]+))\s*(?::\s*([\s\S]*))?$/.exec(part);
    const name = m && (m[2] ?? m[3]);
    if (name) variables.set(name, m[4] === undefined ? [name] : parseChain(m[4]));
  }
  return variables;
}

/** The `include`/`embed` tags and `include()` calls of a template. */
export function includesOf(template: Template): Include[] {
  const found: Include[] = [];
  for (const region of template.regions) {
    if (region.kind === 'comment') continue;
    const code = template.text.slice(region.contentStart, region.contentEnd);
    const masked = maskStrings(code);
    if (region.kind === 'statement' && (region.tag === 'include' || region.tag === 'embed')) {
      const keyword = /\b(?:with|only|ignore\s+missing)\b/.exec(masked);
      const hash = /\bwith\b/.exec(masked);
      found.push({
        start: region.start,
        names: stringsIn(code.slice(0, keyword?.index)),
        variables: hash ? hashVariables(code.slice(hash.index + 4)) : new Map(),
        only: /\bonly\s*$/.test(masked),
      });
      continue;
    }
    for (const call of masked.matchAll(/(?<![.\w])include\s*\(/g)) {
      const args = topParts(code.slice(call.index + call[0].length));
      found.push({
        start: region.start,
        names: stringsIn(argument(args, 'template', 0) ?? ''),
        variables: hashVariables(argument(args, 'variables', 1) ?? ''),
        only: argument(args, 'with_context', 2) === 'false',
      });
    }
  }
  return found;
}

/** How the project uses a template: the editor's index, or a fake in tests. */
export interface Usage<L> {
  /** The template's file, to stop at include cycles. */
  id: string;
  /** PHP locations of the values that render calls pass to the template for the variable `name`. */
  rendered(name: string): L[];
  /** The templates that include or embed this one, with each tag that does. */
  includers(): Promise<{ template: Template; include: Include; usage: Usage<L> }[]>;
}

const MAX_INCLUDE_DEPTH = 5;

/**
 * Variables of a template from outside it: the types of the values its render calls pass (PHP knows them) and, through
 * the templates that include it, the types of their `with` values and (unless `only`) of their own variables.
 */
export function outerVariables<L>(usage: Usage<L>, php: PhpTypes<L>, trail: string[] = [usage.id], memo = new Map<string, Promise<Typed<L>[]>>()): Outer<L> {
  // One lookup per template and name: templates included through several paths are not walked again.
  // shortcut: the first path to reach a template sets how deep its own includers are walked; fine within 5 levels.
  return (name) => {
    const key = `${usage.id}\0${name}`;
    let found = memo.get(key);
    if (!found) memo.set(key, (found = lookup(name)));
    return found;
  };
  async function lookup(name: string): Promise<Typed<L>[]> {
    const rendered = await Promise.all(usage.rendered(name).map((location) => php.typeAt?.(location)));
    const types = rendered.filter((t) => t !== undefined);
    if (trail.length <= MAX_INCLUDE_DEPTH) {
      for (const { template, include, usage: parent } of await usage.includers()) {
        if (trail.includes(parent.id)) continue;
        const chain = include.variables.has(name) ? include.variables.get(name) : include.only ? undefined : [name];
        if (chain) types.push(...(await typeOf(template, include.start, chain, php, outerVariables(parent, php, [...trail, parent.id], memo))));
      }
    }
    return unique(types);
  }
}
