/** A Twig delimited region: `{# … #}`, `{{ … }}` or `{% … %}`. Offsets are document offsets. */
export interface Region {
  kind: 'comment' | 'output' | 'statement';
  /** Offset of the opening `{`. */
  start: number;
  /** Offset just after the closing delimiter, or where the region stops if it is not closed. */
  end: number;
  closed: boolean;
  /** Inner content, between the delimiters and their whitespace-control modifiers. */
  contentStart: number;
  contentEnd: number;
  /** Statements only: the tag name (`if`, `endfor`…) and its offset; empty if missing. */
  tag: string;
  tagStart: number;
}

/** A Twig name: like Twig's `[a-zA-Z_\x7f-\xff][a-zA-Z0-9_\x7f-\xff]*` on UTF-8 bytes. */
export const NAME = '[a-zA-Z_\\x7f-\\uffff][\\w\\x7f-\\uffff]*';
/** The name at the start of a tag's content or arguments, after whitespace. */
export const LEADING_NAME = new RegExp(`^\\s*(${NAME})`);
/** The name that ends some code, such as the word before the cursor. */
export const TRAILING_NAME = new RegExp(`${NAME}$`);
const OPEN = /\{([{%#])([-~]?)/g;
const RAW_TAGS = new Set(['verbatim', 'raw']);
export const NAME_CHAR = /[\w\x7f-\uffff]/;

/** Splits a template into Twig regions, like Twig's own lexer, without failing on errors. */
export function lex(text: string): Region[] {
  const regions: Region[] = [];
  OPEN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = OPEN.exec(text))) {
    const start = match.index;
    const contentStart = OPEN.lastIndex;
    const region =
      match[1] === '#'
        ? lexComment(text, start, contentStart)
        : lexCode(text, start, contentStart, match[1] === '{' ? 'output' : 'statement');
    regions.push(region);
    OPEN.lastIndex = region.end;

    if (region.kind === 'statement' && RAW_TAGS.has(region.tag)) {
      // Raw content is not lexed: jump to the matching end tag.
      const endTag = new RegExp(`\\{%[-~]?\\s*end${region.tag}\\s*[-~]?%\\}`, 'g');
      endTag.lastIndex = region.end;
      const end = endTag.exec(text);
      OPEN.lastIndex = end ? end.index : text.length;
    }
  }
  return regions;
}

function lexComment(text: string, start: number, contentStart: number): Region {
  const close = text.indexOf('#}', contentStart);
  const end = close === -1 ? text.length : close + 2;
  let contentEnd = close === -1 ? text.length : close;
  if (close !== -1 && /[-~]/.test(text[close - 1] ?? '') && close - 1 >= contentStart) contentEnd--;
  return { kind: 'comment', start, end, closed: close !== -1, contentStart, contentEnd, tag: '', tagStart: -1 };
}

function lexCode(text: string, start: number, contentStart: number, kind: 'output' | 'statement'): Region {
  const closer = kind === 'output' ? '}' : '%';
  const brackets: string[] = [];
  let quote = '';
  let multiline = false;
  let i = contentStart;
  let closed = false;
  let contentEnd = text.length;
  let end = text.length;

  for (; i < text.length; i++) {
    const c = text[i];
    const opensRegion = c === '{' && i + 1 < text.length && '{%#'.includes(text[i + 1]);
    if (quote) {
      if (opensRegion) {
        // `'{{'` is plain string content, but a string still open at the end of its first line is
        // probably being typed: let the delimiter start a new region.
        const close = multiline ? -1 : stringEndOnLine(text, i, quote);
        if (close === -1) {
          contentEnd = end = i;
          break;
        }
        i = close;
        quote = '';
      } else if (c === '\\') i++;
      else if (c === quote) quote = '';
      else if (c === '\n') multiline = true;
      else if (quote === '"' && c === '#' && text[i + 1] === '{') {
        // `"#{ expression }"` interpolation: code (maybe with nested strings) until its `}`.
        brackets.push('#{');
        quote = '';
        i++;
      }
      continue;
    }
    if (c === '#' && (i === contentStart || /\s/.test(text[i - 1]))) {
      // Inline comment (Twig 3.15): runs to the end of the line, delimiters included. Twig needs no
      // space before it, but requiring one keeps HTML like `href=#top` in an unclosed region from
      // swallowing the next tag.
      const eol = text.indexOf('\n', i);
      i = eol === -1 ? text.length : eol;
    } else if (c === '"' || c === "'") {
      quote = c;
      multiline = false;
    } else if (c === closer && text[i + 1] === '}' && (closer === '%' || !brackets.at(-1)?.endsWith('{'))) {
      // `}}` may close a hash or an interpolation; `%}` and `}}` after an unclosed `(`/`[` end the region.
      closed = true;
      contentEnd = /[-~]/.test(text[i - 1] ?? '') && i - 1 >= contentStart ? i - 1 : i;
      end = i + 2;
      break;
    } else if (opensRegion) {
      // A new region starts: this one was never closed.
      contentEnd = end = i;
      break;
    } else if ('([{'.includes(c)) {
      brackets.push(c);
    } else if (')]}'.includes(c)) {
      if (brackets.pop() === '#{') quote = '"';
    }
  }

  let tag = '';
  let tagStart = -1;
  if (kind === 'statement') {
    const m = LEADING_NAME.exec(text.slice(contentStart, contentEnd));
    if (m) {
      tag = m[1];
      tagStart = contentStart + m[0].length - tag.length;
    }
  }
  return { kind, start, end, closed, contentStart, contentEnd, tag, tagStart };
}

/**
 * Offset of the quote closing the string that contains `from`, or -1 if the line ends first or the
 * quote is followed by a name (`it's`, `('home'`): not valid Twig, so the region is being typed.
 */
function stringEndOnLine(text: string, from: number, quote: string): number {
  for (let i = from; i < text.length && text[i] !== '\n'; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === quote) return NAME_CHAR.test(text[i + 1] ?? '') ? -1 : i;
  }
  return -1;
}
