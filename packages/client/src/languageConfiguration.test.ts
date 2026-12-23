import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PAIRED_TAGS } from './twig/core.ts';

const { onEnterRules, indentationRules } = JSON.parse(readFileSync(new URL('../language-configuration.json', import.meta.url), 'utf8'));

test('every paired tag indents its body', () => {
  const [between, after] = onEnterRules.map((rule: { beforeText: string }) => new RegExp(rule.beforeText));
  const increase = new RegExp(indentationRules.increaseIndentPattern);
  for (const tag of PAIRED_TAGS) {
    const open = `{% ${tag} x %}`;
    assert.match(open, between);
    assert.match(open, after);
    assert.match(open, increase);
  }
});
