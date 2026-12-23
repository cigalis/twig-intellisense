import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lex } from './lexer.ts';
import { parse, walk } from './structure.ts';

const slice = (text: string, start: number, end: number) => text.slice(start, end);

test('lexes the three region kinds with whitespace control', () => {
  const text = '<p>{{- user.name -}}</p>{%~ if a ~%}{# note #}';
  const regions = lex(text);
  assert.deepEqual(regions.map((r) => [r.kind, slice(text, r.start, r.end), slice(text, r.contentStart, r.contentEnd), r.tag]), [
    ['output', '{{- user.name -}}', ' user.name ', ''],
    ['statement', '{%~ if a ~%}', ' if a ', 'if'],
    ['comment', '{# note #}', ' note ', ''],
  ]);
});

test('ignores delimiters inside strings and hash literals', () => {
  const text = `{{ '}}' ~ "%}" }}{{ {a: {b: 1}} }}{% set x = {k: '%}'} %}`;
  assert.deepEqual(lex(text).map((r) => slice(text, r.start, r.end)), [
    `{{ '}}' ~ "%}" }}`,
    '{{ {a: {b: 1}} }}',
    `{% set x = {k: '%}'} %}`,
  ]);
});

test('region openers inside strings are string content', () => {
  const text = `{% if s starts with '{{' %}{{ x|replace({'{{ year }}': y, '{%-': '{#'}) }}`;
  assert.deepEqual(lex(text).map((r) => slice(text, r.start, r.end)), [`{% if s starts with '{{' %}`, text.slice(27)]);
  // A string still open at the end of its line is being typed: the next region is not swallowed.
  assert.deepEqual(lex(`{{ 'abc\n{% include 'a' %}`).map((r) => r.tag), ['', 'include']);
  assert.deepEqual(lex(`{{ 'abc {{ x }}\n`).map((r) => r.closed), [false, true]);
});

test('lexes nested strings in interpolations', () => {
  const text = '{{ "a #{"b #{c} d"} e" }}{{ "#{x}}" }}{{ y }}';
  assert.deepEqual(lex(text).map((r) => [r.closed, slice(text, r.start, r.end)]), [
    [true, '{{ "a #{"b #{c} d"} e" }}'],
    [true, '{{ "#{x}}" }}'],
    [true, '{{ y }}'],
  ]);
});

test('inline comments do not change the form of a tag', () => {
  const { blocks, problems } = parse('{% block # note\n title # note\n %}{% set x # note\n %}{% endset %}{% trans # note\n %}{% endtrans %}{% endblock %}');
  assert.deepEqual(problems, []);
  assert.equal(blocks[0].name, 'title');
  assert.deepEqual(blocks[0].children.map((b) => b.tag), ['set', 'trans']);
  // Still the short forms.
  assert.deepEqual(parse("{% block title ' # ' %}{% set x = ' # ' %}").problems, []);
});

test('inline comments run to the end of the line', () => {
  const text = "{% props\n  ## it's open: '{{' %}\n  a = 1,\n%}{{ b }}";
  assert.deepEqual(lex(text).map((r) => [r.closed, slice(text, r.start, r.end)]), [
    [true, text.slice(0, -7)],
    [true, '{{ b }}'],
  ]);
});

test('stops an unclosed region at the next one', () => {
  const text = '{{ user.name <p>{% if a %}';
  const [output, statement] = lex(text);
  assert.equal(output.closed, false);
  assert.equal(slice(text, output.start, output.end), '{{ user.name <p>');
  assert.equal(statement.tag, 'if');
});

test('HTML apostrophes and anchors in an unclosed region do not swallow the next tag', () => {
  for (const text of ["{{ x\n<p>Don't {% if a %} it's</p>\n{% endif %}", '{{ user.name <a href=#top>{% if a %}\n{% endif %}', `<a title="{{ 'abc" href="{{ path('home') }}">\n{% if a %}{% endif %}`]) {
    assert.deepEqual(parse(text).problems.map((p) => p.message), ['Unclosed "{{".']);
  }
});

test('does not lex verbatim content', () => {
  const text = '{% verbatim %}{{ raw }}{% if %}{% endverbatim %}';
  assert.deepEqual(lex(text).map((r) => r.tag), ['verbatim', 'endverbatim']);
});

test('pairs tags into a tree with names and middles', () => {
  const text = `{% block body %}{% if a %}{% else %}{% macro m(x) %}{% endmacro %}{% endif %}{% endblock %}`;
  const { blocks, problems } = parse(text);
  assert.deepEqual(problems, []);
  const all = [...walk(blocks)];
  assert.deepEqual(all.map((b) => [b.tag, b.name, b.middles.length, !!b.close]), [
    ['block', 'body', 0, true],
    ['if', undefined, 1, true],
    ['macro', 'm', 0, true],
  ]);
  assert.equal(slice(text, all[0].nameStart!, all[0].nameStart! + 4), 'body');
});

test('short block and set forms are not paired', () => {
  const { blocks, problems } = parse(`{% block title 'Home' %}{% set x = 1 %}{% set y %}y{% endset %}`);
  assert.deepEqual(problems, []);
  assert.deepEqual(blocks.map((b) => b.tag), ['set']);
});

test('Drupal short trans form is not paired', () => {
  const { blocks, problems } = parse(`{% trans 'Hi' with {'context': 'c'} %}{% trans with {'%n': 1} from 'app' %}x{% endtrans %}`);
  assert.deepEqual(problems, []);
  assert.deepEqual(blocks.map((b) => b.tag), ['trans']);
});

test('block names may use non-ASCII characters', () => {
  const { blocks, problems } = parse('{% block § %}{% endblock § %}{% block été %}{% endblock %}');
  assert.deepEqual(problems, []);
  assert.deepEqual(blocks.map((b) => b.name), ['§', 'été']);
});

test('unknown tags are paired only when their end tag exists', () => {
  const { blocks, problems } = parse('{% custom %}{% endcustom %}{% other %}');
  assert.deepEqual(problems, []);
  assert.deepEqual(blocks.map((b) => b.tag), ['custom']);
});

test('custom tags never get pairing problems', () => {
  const text = '{% sw_macro_function f() %}{% return 1 %}{% end_sw_macro_function %}{% x %}{% x %}{% else %}{% endx %}{% endy %}';
  const { blocks, problems } = parse(text);
  assert.deepEqual(problems, []);
  assert.deepEqual([...walk(blocks)].map((b) => [b.tag, b.middles.length, !!b.close]), [
    ['sw_macro_function', 0, true],
    ['x', 0, false],
    ['x', 1, true],
  ]);
});

test('reports unclosed, unexpected and mismatched tags', () => {
  const text = '{% for x in y %}{% if a %}{% endfor %}{% endif %}{% else %}{% block b %}{{ x';
  const messages = parse(text).problems.map((p) => [slice(text, p.start, p.end), p.message]);
  assert.deepEqual(messages, [
    ['if', '"if" tag is not closed: missing "endif".'],
    ['endif', 'Unexpected "endif" tag: no open "if".'],
    ['else', 'Unexpected "else" tag.'],
    ['{{', 'Unclosed "{{".'],
    ['block', '"block" tag is not closed: missing "endblock".'],
  ]);
});

test('an unterminated string only breaks its own region', () => {
  const { blocks, problems } = parse('{{ "x }}\n{% block a %}{% endblock %}');
  assert.deepEqual(blocks.map((b) => b.name), ['a']);
  assert.deepEqual(problems.map((p) => p.message), ['Unclosed "{{".']);
});

test('tags named like Object properties do not crash', () => {
  assert.doesNotThrow(() => parse('{% for x in y %}{% toString %}{% constructor %}{% endfor %}'));
});
