export interface CsViolation {
  level: 'error' | 'warning' | 'notice';
  /** 1-based, as Twig-CS-Fixer prints them; absent for file-level errors. */
  line?: number;
  column?: number;
  message: string;
  /** Rule identifier, e.g. `DelimiterSpacing.After`, printed with `--debug`. */
  rule?: string;
}

// `::error file=x.twig,line=20,col=81::Message` (`line` and `col` are optional, newlines are `%0A`).
const LINE = /^::(error|warning|notice) file=.*?(?:,line=(\d+))?(?:,col=(\d+))?::(.*)$/;
// With `--debug`, rule violations start with `Rule.Id:line:col -- `.
const DEBUG = /^([A-Za-z][\w.]*)(?::\d+)* -- (.*)$/s;

/** Parses the output of `twig-cs-fixer lint --report=github`. */
export function parseGithubReport(output: string): CsViolation[] {
  const violations: CsViolation[] = [];
  for (const row of output.split('\n')) {
    const match = LINE.exec(row.trimEnd());
    if (!match) continue;
    const [, level, line, column, text] = match;
    const [, rule, message] = DEBUG.exec(text) ?? [undefined, undefined, text];
    violations.push({
      level: level as CsViolation['level'],
      line: line ? Number(line) : undefined,
      column: column ? Number(column) : undefined,
      message: message.replaceAll('%0A', '\n'),
      ...(rule && { rule }),
    });
  }
  return violations;
}
