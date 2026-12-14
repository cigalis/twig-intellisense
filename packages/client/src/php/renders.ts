/** A variable that PHP code passes to a template: `['user' => $user]` in `$this->render('user.html.twig', …)`. */
export interface RenderedVariable {
  template: string;
  name: string;
  /** Where to ask PHP for the value's type: the last member of a call chain, the class of `new`, else the value's start. */
  offset: number;
}

const RENDER_CALL = /(?:->|::)\s*(render|renderView|renderForm|renderBlock|renderBlockView)\s*\(/g;
// `#[Template(…)]`, or `Template(…)` after another attribute of the same group.
const TEMPLATE_ATTRIBUTE = /(?:#\[|,)\s*(?:\\?(?:\w+\\)*)Template\s*\(/g;
const OPEN = '([{';
const CLOSE = ')]}';

/**
 * Variables passed to templates by the render calls of a PHP file (`render`, `renderView`, `renderBlock`…, on a controller
 * or Twig's `Environment`) and by `#[Template]` methods, from the keys of their array literal.
 * A text scan, not a PHP parser: dynamic template names and variables that are not array literals are skipped.
 */
export function scanRenders(php: string): RenderedVariable[] {
  const code = mask(php);
  const found: RenderedVariable[] = [];
  const add = (template: string | undefined, array: [number, number] | undefined) => {
    if (template !== undefined && array) found.push(...arrayVariables(php, code, array).map((v) => ({ template, ...v })));
  };

  for (const m of code.matchAll(RENDER_CALL)) {
    const args = argumentsAt(code, m.index + m[0].length - 1);
    add(stringAt(php, args[0]), args[m[1].startsWith('renderBlock') ? 2 : 1]);
  }
  for (const m of code.matchAll(TEMPLATE_ATTRIBUTE)) {
    const open = m.index + m[0].length - 1;
    const [first] = argumentsAt(code, open);
    const named = first && /^template\s*:\s*/.exec(code.slice(...first));
    const template = stringAt(php, named ? [first[0] + named[0].length, first[1]] : first);
    // The method after the attribute: its returns, not those of its closures.
    const fn = /\bfunction\b[^(]*\(/g;
    fn.lastIndex = open;
    const signature = fn.exec(code);
    const body = signature && code.indexOf('{', closing(code, signature.index + signature[0].length - 1));
    if (!signature || body === null || body < 0) continue;
    const end = closing(code, body);
    for (const r of code.slice(body, end).matchAll(/\breturn\s+/g)) {
      const at = body + r.index;
      if (!inClosure(code, body + 1, at)) add(template, arrayAt(code, at + r[0].length));
    }
  }
  return found;
}

/** `php` with comments blanked and the contents of strings blanked (quotes kept), so brackets in them never count. */
export function mask(php: string): string {
  const out = php.split('');
  const blank = (from: number, to: number) => {
    for (let i = from; i < to; i++) if (out[i] !== '\n') out[i] = ' ';
  };
  for (let i = 0; i < php.length; ) {
    const c = php[i];
    const next = php[i + 1];
    let end: number;
    if ((c === '/' && next === '/') || (c === '#' && next !== '[')) {
      end = php.indexOf('\n', i);
      end = end < 0 ? php.length : end;
      blank(i, end);
    } else if (c === '/' && next === '*') {
      end = php.indexOf('*/', i + 2);
      end = end < 0 ? php.length : end + 2;
      blank(i, end);
    } else if (c === "'" || c === '"') {
      end = i + 1;
      while (end < php.length && php[end] !== c) end += php[end] === '\\' ? 2 : 1;
      blank(i + 1, end);
      end++;
    } else if (c === '<' && php.startsWith('<<<', i)) {
      const heredoc = /^<<<[ \t]*(["']?)(\w+)\1\r?\n/.exec(php.slice(i));
      const close = heredoc && new RegExp(`^[ \\t]*${heredoc[2]}\\b`, 'm').exec(php.slice(i + heredoc[0].length));
      end = heredoc ? (close ? i + heredoc[0].length + close.index + close[0].length : php.length) : i + 3;
      if (heredoc) blank(i, end);
    } else {
      end = i + 1;
    }
    i = end;
  }
  return out.join('');
}

/** Offset of the bracket matching the one at `open` in masked code, or the code's length. */
function closing(code: string, open: number): number {
  let level = 0;
  for (let i = open; i < code.length; i++) {
    if (OPEN.includes(code[i])) level++;
    else if (CLOSE.includes(code[i]) && --level === 0) return i;
  }
  return code.length;
}

/** Whether `to` is in the body of a function declared after `from` (a closure, or a method of an anonymous class). */
function inClosure(code: string, from: number, to: number): boolean {
  const braces: number[] = [];
  for (let i = from; i < to; i++) {
    if (code[i] === '{') braces.push(i);
    else if (code[i] === '}') braces.pop();
  }
  return braces.some((brace) => /\bfunction\b[^;{}]*$/.test(code.slice(from, brace)));
}

/** Trimmed ranges of the comma-separated items between the bracket at `open` and its match. */
function argumentsAt(code: string, open: number): [number, number][] {
  const end = closing(code, open);
  const items: [number, number][] = [];
  let start = open + 1;
  for (let i = start, level = 0; i <= end; i++) {
    if (OPEN.includes(code[i])) level++;
    else if (CLOSE.includes(code[i]) && i < end) level--;
    else if ((code[i] === ',' && level === 0) || i === end) {
      const text = code.slice(start, i);
      const from = start + text.length - text.trimStart().length;
      const to = start + text.trimEnd().length;
      if (to > from) items.push([from, to]);
      start = i + 1;
    }
  }
  return items;
}

/** The value of a plain string literal (no interpolation, no concatenation) at `range`. */
function stringAt(php: string, range: [number, number] | undefined): string | undefined {
  const m = range && /^'([^'\\]*)'$|^"([^"\\$]*)"$/.exec(php.slice(...range));
  return m ? (m[1] ?? m[2]) : undefined;
}

/** The range of an array literal (`[…]` or `array(…)`) starting at `at`, up to its closing bracket. */
function arrayAt(code: string, at: number): [number, number] | undefined {
  const m = /^(?:\[|array\s*\()/i.exec(code.slice(at));
  return m ? [at, closing(code, at + m[0].length - 1) + 1] : undefined;
}

/** `'key' => value` items of the array literal at `range`, with the offset to ask the value's type at. */
function arrayVariables(php: string, code: string, range: [number, number]): { name: string; offset: number }[] {
  const array = arrayAt(code, range[0]);
  if (!array || array[1] !== range[1]) return [];
  const open = code.indexOf(code[range[0]] === '[' ? '[' : '(', range[0]);
  return argumentsAt(code, open).flatMap(([from, to]) => {
    const key = /^(['"])(\w+)\1\s*=>\s*/.exec(php.slice(from, to));
    return key ? [{ name: key[2], offset: valueOffset(code, from + key[0].length, to) }] : [];
  });
}

/** Where to hover a value: `c` in `$a->b()->c`, `Foo` in `new Foo()`, else the value's start. */
function valueOffset(code: string, from: number, to: number): number {
  const created = /^new\s+\\?/.exec(code.slice(from, to));
  if (created) return from + created[0].length;
  const head = /^\$?[a-zA-Z_\\][\w\\]*/.exec(code.slice(from, to));
  if (!head) return from;
  let last = from;
  let i = from + head[0].length;
  for (;;) {
    while (/\s/.test(code[i] ?? '')) i++;
    if (i >= to) return last;
    if (code[i] === '(' || code[i] === '[') {
      i = closing(code, i) + 1;
      continue;
    }
    const member = /^(?:\??->|::)\s*(\$?\w+)/.exec(code.slice(i, to));
    if (!member) return last;
    last = i + member[0].length - member[1].length;
    i += member[0].length;
  }
}
