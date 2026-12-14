import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseGithubReport } from './report.ts';

test('parses github annotations', () => {
  const output = [
    '::error file=templates/a.html.twig,line=20,col=81::Expecting 0 whitespace after "|"; found 1.',
    '::warning file=/tmp/b.twig,line=3::Deprecated: use "x" :: instead.',
    '::notice file=c.twig::Two%0Alines',
    'Some other output',
    '',
  ].join('\n');
  assert.deepEqual(parseGithubReport(output), [
    { level: 'error', line: 20, column: 81, message: 'Expecting 0 whitespace after "|"; found 1.' },
    { level: 'warning', line: 3, column: undefined, message: 'Deprecated: use "x" :: instead.' },
    { level: 'notice', line: undefined, column: undefined, message: 'Two\nlines' },
  ]);
});

test('reads the rule of real --debug output (Twig-CS-Fixer 4.2)', () => {
  const output = [
    '::error file=/app/templates/style.html.twig,line=4,col=6::OperatorSpacing.After:4:6 -- Expecting 0 whitespace after "|"; found 1.',
    '::error file=/app/templates/a.html.twig::File is invalid: Unexpected -- token.',
  ].join('\n');
  assert.deepEqual(parseGithubReport(output), [
    { level: 'error', line: 4, column: 6, message: 'Expecting 0 whitespace after "|"; found 1.', rule: 'OperatorSpacing.After' },
    { level: 'error', line: undefined, column: undefined, message: 'File is invalid: Unexpected -- token.' },
  ]);
});

test('accepts Windows line endings', () => {
  assert.equal(parseGithubReport('::error file=a.twig,line=1,col=2::Message\r\n')[0].message, 'Message');
});
