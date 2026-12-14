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

const OPEN = /\{([{%#])([-~]?)/g;
const RAW_TAGS = new Set(['verbatim', 'raw']);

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
  let i = contentStart;
  let closed = false;
  let contentEnd = text.length;
  let end = text.length;

  for (; i < text.length; i++) {
    const c = text[i];
    const opensRegion = c === '{' && i + 1 < text.length && '{%#'.includes(text[i + 1]);
    if (quote && !opensRegion) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
    } else if (c === closer && text[i + 1] === '}' && (closer === '%' || brackets.at(-1) !== '{')) {
      // `}}` may close a hash literal; `%}` and `}}` after an unclosed `(`/`[` end the region.
      closed = true;
      contentEnd = /[-~]/.test(text[i - 1] ?? '') && i - 1 >= contentStart ? i - 1 : i;
      end = i + 2;
      break;
    } else if (opensRegion) {
      // A new region starts (even inside an unterminated string): this one was never closed.
      contentEnd = end = i;
      break;
    } else if ('([{'.includes(c)) {
      brackets.push(c);
    } else if (')]}'.includes(c)) {
      brackets.pop();
    }
  }

  let tag = '';
  let tagStart = -1;
  if (kind === 'statement') {
    const m = /^\s*([a-zA-Z_]\w*)/.exec(text.slice(contentStart, contentEnd));
    if (m) {
      tag = m[1];
      tagStart = contentStart + m[0].length - tag.length;
    }
  }
  return { kind, start, end, closed, contentStart, contentEnd, tag, tagStart };
}
