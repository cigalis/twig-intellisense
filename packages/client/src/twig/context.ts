import { TRAILING_NAME, type Region } from './lexer.ts';
import { walk, type Block, type Template } from './structure.ts';
import { chainBefore } from './types.ts';

/** What the cursor is on, inside a Twig region. `start` is where the word or string value starts. */
export type Context =
  | { kind: 'tag'; start: number; region: Region; hasArguments: boolean }
  | { kind: 'filter' | 'test' | 'function'; start: number; region: Region }
  /** An attribute after `receiver.`: `receiver` is the chain before the dot, e.g. `['user', 'address']`. */
  | { kind: 'attribute'; start: number; region: Region; receiver: string[] }
  | { kind: 'string'; start: number; end: number; value: string; region: Region; templateReference: boolean; routeReference: boolean };

const TEMPLATE_TAGS = new Set(['extends', 'include', 'embed', 'use', 'import', 'from']);

export function regionAt(template: Template, offset: number): Region | undefined {
  return template.regions.find((r) => r.kind !== 'comment' && r.contentStart <= offset && offset <= r.contentEnd);
}

export function contextAt(template: Template, offset: number): Context | undefined {
  const region = regionAt(template, offset);
  if (!region) return undefined;
  const { text } = template;
  const before = text.slice(region.contentStart, offset);

  const quote = openQuote(before);
  if (quote?.char === '#') return undefined;
  if (quote) {
    const start = region.contentStart + quote.index + 1;
    let end = start;
    while (end < region.contentEnd && text[end] !== quote.char) end += text[end] === '\\' ? 2 : 1;
    // Unclosed string (the lexer then runs the region on): its value ends at the cursor, not at the code after it.
    if (end >= region.contentEnd) end = offset;
    const prefix = text.slice(region.contentStart, start - 1);
    const templateReference =
      (region.kind === 'statement' && TEMPLATE_TAGS.has(region.tag)) || /\b(?:include|source)\s*\(\s*$/.test(prefix);
    const routeReference = /(?:^|[^.\w])(?:path|url)\s*\(\s*$/.test(prefix); // not `user.path('…')`
    return { kind: 'string', start, end, value: text.slice(start, end), region, templateReference, routeReference };
  }

  const word = TRAILING_NAME.exec(before)?.[0] ?? '';
  const start = offset - word.length;
  const head = before.slice(0, before.length - word.length);
  if (region.kind === 'statement' && /^\s*$/.test(head)) {
    const hasArguments = text.slice(offset, region.contentEnd).trim() !== '';
    return { kind: 'tag', start, region, hasArguments };
  }
  if (/\|\s*$/.test(head)) return { kind: 'filter', start, region };
  if (/\bis\s+(?:not\s+)?$/.test(head)) return { kind: 'test', start, region };
  const dot = /\.\s*$/.exec(head);
  if (dot) {
    const receiver = chainBefore(head.slice(0, dot.index));
    return receiver && { kind: 'attribute', start, region, receiver };
  }
  if (/\d$/.test(head)) return undefined; // number
  // A hash key or an argument's name (`{title: 1}`, `f(title: 1)`), not a variable, except in `{% types {title: '…'} %}`.
  if (region.tag !== 'types' && /[{(,]\s*$/.test(head) && /^[\w\x7f-\uffff]*\s*:/.test(text.slice(offset, region.contentEnd))) return undefined;
  return { kind: 'function', start, region };
}

/** Start of the unterminated string literal (or `#` inline comment) at the end of `code`, if any. */
function openQuote(code: string): { char: string; index: number } | undefined {
  let open: { char: string; index: number } | undefined;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (open?.char === '#') {
      if (c === '\n') open = undefined;
    } else if (open) {
      if (c === '\\') i++;
      else if (c === open.char) open = undefined;
    } else if (c === '"' || c === "'" || (c === '#' && (i === 0 || /\s/.test(code[i - 1])))) {
      // `#` starts a comment under the lexer's rule: after whitespace only.
      open = { char: c, index: i };
    }
  }
  return open;
}

/** The blocks whose body contains `offset`, outermost first. */
function blocksAt(template: Template, offset: number): Block[] {
  return [...walk(template.blocks)].filter((block) => block.open.end <= offset && offset <= (block.close?.start ?? block.end ?? Infinity));
}

/** The innermost block whose body contains `offset`. */
export const openBlockAt = (template: Template, offset: number): Block | undefined => blocksAt(template, offset).at(-1);

/**
 * Whether the end tag of the innermost block at `offset` is missing. In `{% if a %}{% if b %}¦{% endif %}` it is,
 * although the inner `if` has one: the outer `if` is left without.
 */
export function lacksEndTag(template: Template, offset: number): boolean {
  const blocks = blocksAt(template, offset);
  return blocks.some((block) => block.tag === blocks.at(-1)?.tag && !block.close);
}

/** Template names referenced by `extends` tags; strings concatenated with `~` are not names. */
export function parentNames(template: Template): string[] {
  return template.regions
    .filter((r) => r.tag === 'extends')
    .flatMap((r) => {
      const code = template.text.slice(r.contentStart, r.contentEnd);
      return [...code.matchAll(/(['"])((?:\\.|(?!\1).)*)\1/g)]
        .filter((m) => !/~\s*$/.test(code.slice(0, m.index)) && !/^\s*~/.test(code.slice(m.index + m[0].length)))
        .map((m) => m[2]);
    });
}
