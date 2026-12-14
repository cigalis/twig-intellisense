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
}

/** A type, with the class it was declared in: short class names are relative to that class's file. */
export interface Typed<L = unknown> {
  type: string;
  from?: PhpClass<L>;
}

/** Variables and their types from `{% types {user: '\\App\\Entity\\User', items?: '…'} %}` tags. */
export function declaredTypes(template: Template): Map<string, string> {
  const types = new Map<string, string>();
  for (const region of template.regions) {
    if (region.tag !== 'types') continue;
    const code = template.text.slice(region.tagStart + 5, region.contentEnd);
    for (const m of code.matchAll(/([a-zA-Z_]\w*)\??\s*:\s*(['"])((?:\\.|(?!\2).)*)\2/g)) {
      types.set(m[1], m[3].replace(/\\\\/g, '\\'));
    }
  }
  return types;
}

/** Names of an attribute chain such as `user.address` or `user.getOrders(1).first`, if `code` is one. */
export function parseChain(code: string): string[] | undefined {
  const names: string[] = [];
  const re = /\s*([a-zA-Z_]\w*)\s*/y;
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

/** Names of the attribute chain that ends `code` (`user.address` in `{{ user.address`), if any. */
export function chainBefore(code: string): string[] | undefined {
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
    const m = /[a-zA-Z_]\w*$/.exec(code.slice(0, i));
    if (!m || /\w/.test(code[m.index - 1] ?? '')) return undefined;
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
    const getter = /^(?:get|is|has)([A-Z_]\w*)$/.exec(member.name);
    if (getter && !member.parameters) {
      // `getURLPath` → `urlPath`, `getFullName` → `fullName`
      const name = getter[1].replace(/^[A-Z]+(?=[A-Z][a-z]|$)|^[A-Z]/, (s) => s.toLowerCase());
      if (!names.has(name)) names.set(name, member);
    }
    if (!names.has(member.name)) names.set(member.name, member);
  }
  return names;
}

/**
 * Type of the attribute chain `names` at `offset`, e.g. `['user', 'address']`.
 * Variables get their type from `{% types %}`, `{% set x = chain %}` and `{% for x in chain %}`.
 * shortcut: scopes are approximate (a `set` applies to the rest of the template, a `for` variable to its body,
 * macros see the template's variables); enough for typical templates.
 */
export async function typeOf<L>(template: Template, offset: number, names: string[], php: PhpTypes<L>, depth = 0): Promise<Typed<L> | undefined> {
  if (depth > 20) return undefined;
  let typed = await variableType(template, offset, names[0], php, depth);
  for (const name of names.slice(1)) {
    const cls = typed && (await classFor(typed, php));
    const member = cls && findMember(cls, name);
    if (!member?.type) return undefined;
    // shortcut: `static`/`$this` from a parent or trait resolve to that parent, not the receiver; rare in templates.
    typed = { type: member.type, from: member.declaredIn ?? cls };
  }
  return typed;
}

async function variableType<L>(template: Template, offset: number, name: string, php: PhpTypes<L>, depth: number): Promise<Typed<L> | undefined> {
  // The declaration closest before `offset` wins: `for` and `set` shadow `{% types %}`.
  let best: { at: number; type: () => Promise<Typed<L> | undefined> } | undefined;
  const declare = (at: number, type: () => Promise<Typed<L> | undefined>) => {
    if (!best || at > best.at) best = { at, type };
  };
  const declared = declaredTypes(template).get(name);
  if (declared) declare(-1, async () => ({ type: declared }));

  for (const region of template.regions) {
    if (region.tag !== 'set' || region.end > offset) continue;
    const set = /^\s*set\s+([a-zA-Z_]\w*)\s*=([\s\S]*)$/.exec(template.text.slice(region.contentStart, region.contentEnd));
    const chain = set?.[1] === name && parseChain(set[2]);
    if (chain) declare(region.start, () => typeOf(template, region.start, chain, php, depth + 1));
  }
  for (const block of walk(template.blocks)) {
    const end = block.close?.start ?? block.end ?? Infinity;
    if (block.tag !== 'for' || offset < block.open.end || offset > end) continue;
    const open = block.open;
    const loop = /^\s*for\s+(?:[a-zA-Z_]\w*\s*,\s*)?([a-zA-Z_]\w*)\s+in\s+([\s\S]*)$/.exec(template.text.slice(open.contentStart, open.contentEnd));
    const chain = loop?.[1] === name && parseChain(loop[2]);
    if (chain) {
      declare(open.start, async () => {
        const iterable = await typeOf(template, open.start, chain, php, depth + 1);
        const element = iterable && elementOf(iterable.type);
        return element ? { type: element, from: iterable.from } : undefined;
      });
    }
  }
  return best?.type();
}
