import { regionAt } from './context.ts';
import type { Template } from './structure.ts';

export interface Call {
  kind: 'filter' | 'test' | 'function';
  name: string;
  /** Position of the argument under the cursor, and its name when it is a named one (`relative: true`). */
  argument: number;
  argumentName?: string;
}

/** The innermost bracket left open at the end of `code`: where its content starts, and its own commas. */
function openBracket(code: string): { start: number; commas: number[] } | undefined {
  const stack: { start: number; commas: number[] }[] = [];
  // Strings (the last one may be unclosed) and inline comments are skipped whole.
  for (const { 0: token, index } of code.matchAll(/"(?:\\.|[^"\\])*(?:"|\\?$)|'(?:\\.|[^'\\])*(?:'|\\?$)|(?<=^|\s)#[^\n]*|[()[\]{},]/gs)) {
    if ('([{'.includes(token)) stack.push({ start: index + 1, commas: [] });
    else if (')]}'.includes(token)) stack.pop();
    else if (token === ',') stack.at(-1)?.commas.push(index);
  }
  return stack.at(-1);
}

/** The filter, test or function call whose arguments hold `offset`. */
export function callAt(template: Template, offset: number): Call | undefined {
  const region = regionAt(template, offset);
  if (!region) return undefined;
  let code = template.text.slice(region.contentStart, offset);
  const argumentName = (from: number, text: string) => /^\s*([a-zA-Z_]\w*)\s*(?:=(?!=)|:)/.exec(text.slice(from))?.[1];
  // Go outwards from arrays, mappings and grouping parentheses to the call that holds them.
  for (let open = openBracket(code); open; open = openBracket(code)) {
    const { start, commas } = open;
    const head = code.slice(0, start - 1);
    const name = code[start - 1] === '(' ? /[a-zA-Z_]\w*$/.exec(head)?.[0] : undefined;
    if (name) {
      const argument = { argument: commas.length, argumentName: argumentName((commas.at(-1) ?? start - 1) + 1, code) };
      const before = head.slice(0, -name.length);
      if (/\.\s*$/.test(before)) return undefined; // a method or macro
      if (/\|\s*$/.test(before)) return { kind: 'filter', name, ...argument };
      const test = /\bis\s+(?:not\s+)?(\w+(?:\s+\w+)?)$/.exec(head)?.[1];
      return test ? { kind: 'test', name: test.replace(/\s+/, ' '), ...argument } : { kind: 'function', name, ...argument };
    }
    code = head;
  }
  return undefined;
}

/** Offsets of the parameters in a signature like `path(name, parameters = [])`, or undefined without parentheses. */
export function parametersOf(signature: string): [start: number, end: number][] | undefined {
  const end = signature.lastIndexOf(')');
  const open = end < 0 ? undefined : openBracket(signature.slice(0, end));
  if (!open) return undefined;
  if (!signature.slice(open.start, end).trim()) return [];
  const starts = [open.start, ...open.commas.map((comma) => comma + 1)];
  return starts.map((start, i) => {
    const text = signature.slice(start, open.commas[i] ?? end);
    return [start + text.length - text.trimStart().length, start + text.trimEnd().length];
  });
}

/** Index of the parameter that the call's argument goes to. */
export function activeParameter(call: Call, signature: string, parameters: [start: number, end: number][]): number {
  const labels = parameters.map(([start, end]) => signature.slice(start, end));
  if (call.argumentName) {
    // Twig accepts snake_case names for camelCase PHP parameters.
    const plain = (name: string | undefined) => name?.replace(/_/g, '').toLowerCase();
    const named = labels.findIndex((label) => plain(/^\w+/.exec(label)?.[0]) === plain(call.argumentName));
    if (named >= 0) return named;
  }
  return /^(?:…|\.\.\.)/.test(labels.at(-1) ?? '') ? Math.min(call.argument, labels.length - 1) : call.argument;
}
