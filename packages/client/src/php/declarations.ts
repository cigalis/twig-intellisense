/** What a PHP member's hover (Intelephense's markdown) says about it. */
export function parseMemberHover(markdown: string): { visible: boolean; type?: string; parameters: boolean } {
  const code = /```php\n(?:<\?php\n)?([\s\S]*?)\n```/.exec(markdown)?.[1] ?? '';
  const modifiers = code.slice(0, Math.max(0, code.search(/\bfunction\b|\$/)));
  // `@var` shows `string $email` when there is no docblock: drop the name.
  const type = /_@(?:return|var)_ `([^`]+)`/.exec(markdown)?.[1].replace(/\s+\$\w+$/, '');
  // A required parameter: a `$name` that is neither variadic nor followed by a default value.
  return { visible: !/\b(?:private|protected)\b/.test(modifiers), type, parameters: /(?<!\.\.\.)\$\w+\b(?!\s*=)/.test(code.slice(code.indexOf('('))) };
}

/** Top-level `use` imports of a PHP file: alias → fully qualified name. */
export function parseImports(php: string): Map<string, string> {
  const imports = new Map<string, string>();
  for (const [, statement] of php.matchAll(/^use\s+(?!(?:function|const)\s)([^;()]+);/gm)) {
    // `use A\{B, C as D};` or `use A, B as C;`
    const group = /^\\?([\w\\]+\\)\s*\{([^}]*)\}\s*$/.exec(statement);
    for (const item of (group?.[2] ?? statement).split(',')) {
      // Not a group's `function f` or `const C`.
      const m = /^\s*\\?([\w\\]+)(?:\s+as\s+(\w+))?\s*$/.exec(item);
      if (!m) continue;
      const name = (group?.[1] ?? '') + m[1];
      imports.set(m[2] ?? name.slice(name.lastIndexOf('\\') + 1), name);
    }
  }
  return imports;
}

/** Used traits, then parent class or extended interfaces, of the class `name` (short name) declared in a PHP file. */
export function parseParents(php: string, name: string): string[] {
  const header = new RegExp(`\\b(?:class|interface|trait|enum)\\s+${name}\\b([^{]*)\\{`).exec(php);
  if (!header) return [];
  const extended = /\bextends\s+([\w\\\s,]+?)\s*(?:\bimplements\b|$)/.exec(header[1])?.[1].split(',') ?? [];
  // Trait `use` lines are indented, unlike top-level imports.
  const traits = [...php.slice(header.index).matchAll(/^\s+use\s+([\w\\\s,]+?)\s*[;{]/gm)].flatMap((m) => m[1].split(','));
  // Trait members override inherited ones, as in PHP.
  return [...traits, ...extended].map((s) => s.trim());
}

/**
 * The type of a PHP expression from its hover (Intelephense's markdown): a variable's (`_@var_`/`_@param_`, fully qualified),
 * a called method's return or a property's type, or the class of `new Foo`. `declaredIn` is the member's class:
 * a docblock type is relative to its file.
 */
export function parseValueHover(markdown: string): { type?: string; declaredIn?: string } {
  const header = /^__([\w\\]+?)(::\$?\w+)?__$/m.exec(markdown);
  const owner = header?.[1].replace(/\\\\/g, '\\');
  const tag = (name: string) => new RegExp(`_@${name}_ \`([^\`]+)\``).exec(markdown)?.[1].replace(/\s+(?:\.\.\.)?\$\w+$/, '');
  // A class first: the hover of `new Foo` adds its constructor's section, whose `@return` is `void`.
  if (owner && !header?.[2] && /```php\n(?:<\?php\n)?[\w ]*\b(?:class|interface|enum)\b/.test(markdown)) return { type: `\\${owner}` };
  const type = tag('return') ?? tag('var') ?? tag('param');
  return type ? { type, declaredIn: header?.[2] ? owner : undefined } : {};
}
