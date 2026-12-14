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
  for (const m of php.matchAll(/^use\s+\\?([\w\\]+)(?:\s+as\s+(\w+))?\s*;/gm)) {
    imports.set(m[2] ?? m[1].slice(m[1].lastIndexOf('\\') + 1), m[1]);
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
