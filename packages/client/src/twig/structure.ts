import { PAIRED_TAGS } from './core.ts';
import { LEADING_NAME, lex, NAME, type Region } from './lexer.ts';

/** A tag with a body, from its opening tag to its `end…` tag. */
export interface Block {
  tag: string;
  open: Region;
  /** `else`/`elseif` tags inside this block. */
  middles: Region[];
  close?: Region;
  /** Unclosed block cut short by its parent's end tag: offset of that end tag. */
  end?: number;
  /** Name of a `block` or `macro`, with its offset. */
  name?: string;
  nameStart?: number;
  children: Block[];
}

export interface Problem {
  start: number;
  end: number;
  message: string;
}

export interface Template {
  text: string;
  regions: Region[];
  blocks: Block[];
  problems: Problem[];
}

// Plus the deprecated or removed paired tags still found in older templates. Pairing problems are
// only reported for these: custom tags (from extensions) can have optional or oddly named end tags.
const PAIRED = new Set([...PAIRED_TAGS, 'filter', 'spaceless', 'raw']);
const MIDDLES: Record<string, string[]> = { else: ['if', 'for', 'guard'], elseif: ['if'] };
const ONLY_NAME = new RegExp(`^\\s*${NAME}\\s*$`);
const DELIMITERS = { comment: '{#', output: '{{', statement: '{%' } as const;

/** Lexes a template and pairs its tags into a tree of blocks, collecting syntax problems. */
export function parse(text: string): Template {
  const regions = lex(text);
  const problems: Problem[] = [];
  const roots: Block[] = [];
  const stack: Block[] = [];
  const endTags = new Set(regions.filter((r) => r.tag.startsWith('end')).map((r) => openerOf(r.tag)));

  for (const region of regions) {
    if (!region.closed) {
      problems.push({ start: region.start, end: region.start + 2, message: `Unclosed "${DELIMITERS[region.kind]}".` });
    }
    const { tag } = region;
    if (!tag) continue;

    if (Object.hasOwn(MIDDLES, tag)) {
      const top = stack.at(-1);
      if (top && (MIDDLES[tag].includes(top.tag) || !PAIRED.has(top.tag))) top.middles.push(region);
      else problems.push(at(region, `Unexpected "${tag}" tag.`));
    } else if (tag.length > 3 && tag.startsWith('end')) {
      const name = openerOf(tag);
      const index = stack.findLastIndex((b) => b.tag === name);
      if (index === -1) {
        if (PAIRED.has(name)) problems.push(at(region, `Unexpected "${tag}" tag: no open "${name}".`));
        continue;
      }
      for (const unclosed of stack.splice(index + 1).reverse()) {
        unclosed.end = region.start;
        if (PAIRED.has(unclosed.tag)) problems.push(unclosedProblem(unclosed));
      }
      stack.pop()!.close = region;
    } else if (isPaired(region, text, endTags)) {
      const block: Block = { tag, open: region, middles: [], children: [] };
      const name = LEADING_NAME.exec(argumentsOf(region, text));
      if (name && (tag === 'block' || tag === 'macro')) {
        block.name = name[1];
        block.nameStart = region.tagStart + tag.length + name[0].length - name[1].length;
      }
      (stack.at(-1)?.children ?? roots).push(block);
      stack.push(block);
    }
  }
  for (const unclosed of stack) if (PAIRED.has(unclosed.tag)) problems.push(unclosedProblem(unclosed));
  return { text, regions, blocks: roots, problems };
}

/** What follows the tag name, with inline comments blanked (also a ` #` in a string: only the start matters to callers). */
function argumentsOf(region: Region, text: string): string {
  return text.slice(region.tagStart + region.tag.length, region.contentEnd).replace(/(?<=\s)#[^\n]*/g, (comment) => ' '.repeat(comment.length));
}

function isPaired(region: Region, text: string, endTags: Set<string>): boolean {
  const { tag } = region;
  const args = argumentsOf(region, text);
  // `{% block title 'Home' %}` and `{% set x = 1 %}` are the short, unpaired forms.
  if (tag === 'block' || tag === 'set') return ONLY_NAME.test(args);
  if (tag === 'verbatim' || tag === 'raw') return true;
  // Symfony's `{% trans with {…} from 'domain' %}…{% endtrans %}` vs Drupal's short `{% trans 'Hello' %}`.
  if (tag === 'trans') return /^\s*(?:(?:count|with|from|into)\b|$)/.test(args);
  return PAIRED.has(tag) || (!tag.startsWith('end') && endTags.has(tag));
}

/** `endif` closes `if`; Shopware's `end_sw_macro_function` closes `sw_macro_function`. */
function openerOf(endTag: string): string {
  return endTag.slice(endTag[3] === '_' ? 4 : 3);
}

function at(region: Region, message: string): Problem {
  return { start: region.tagStart, end: region.tagStart + region.tag.length, message };
}

function unclosedProblem(block: Block): Problem {
  return at(block.open, `"${block.tag}" tag is not closed: missing "end${block.tag}".`);
}

/** Yields every block of the tree, depth first. */
export function* walk(blocks: Block[]): Generator<Block> {
  for (const block of blocks) {
    yield block;
    yield* walk(block.children);
  }
}
