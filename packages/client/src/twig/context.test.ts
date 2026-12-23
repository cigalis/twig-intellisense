import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contextAt, lacksEndTag, openBlockAt, parentNames } from './context.ts';
import { parse } from './structure.ts';

/** Parses `text` with a `|` cursor marker and returns the context at the cursor. */
function at(source: string) {
  const offset = source.indexOf('¦');
  const template = parse(source.replace('¦', ''));
  const context = contextAt(template, offset);
  return context && { kind: context.kind, word: template.text.slice(context.start, offset), ...pick(context) };
}

function pick(context: NonNullable<ReturnType<typeof contextAt>>) {
  if (context.kind === 'tag') return { hasArguments: context.hasArguments };
  if (context.kind === 'string') return { value: context.value, templateReference: context.templateReference };
  if (context.kind === 'attribute') return { receiver: context.receiver };
  return {};
}

test('detects tag names', () => {
  assert.deepEqual(at('{% i¦ %}'), { kind: 'tag', word: 'i', hasArguments: false });
  assert.deepEqual(at('{%- ¦ -%}'), { kind: 'tag', word: '', hasArguments: false });
  assert.deepEqual(at('{% fo¦ item in items %}'), { kind: 'tag', word: 'fo', hasArguments: true });
});

test('detects filters, tests and functions', () => {
  assert.deepEqual(at('{{ name|up¦ }}'), { kind: 'filter', word: 'up' });
  assert.deepEqual(at('{{ name | ¦ }}'), { kind: 'filter', word: '' });
  assert.deepEqual(at('{% if x is not e¦ %}'), { kind: 'test', word: 'e' });
  assert.deepEqual(at('{{ ra¦ }}'), { kind: 'function', word: 'ra' });
  assert.deepEqual(at('{% if a and ra¦ %}'), { kind: 'function', word: 'ra' });
});

test('detects attributes and their receiver chain', () => {
  assert.deepEqual(at('{{ user.na¦ }}'), { kind: 'attribute', word: 'na', receiver: ['user'] });
  assert.deepEqual(at('{{ user.address.¦ }}'), { kind: 'attribute', word: '', receiver: ['user', 'address'] });
  assert.deepEqual(at("{% if user.hasRole('a').¦ %}"), { kind: 'attribute', word: '', receiver: ['user', 'hasRole'] });
  assert.deepEqual(at('{{ a ~ user . na¦ }}'), { kind: 'attribute', word: 'na', receiver: ['user'] });
  assert.equal(at('{{ items|first.na¦ }}'), undefined);
  assert.equal(at('{{ 1.5¦ }}'), undefined);
  assert.equal(at('{{ 1..¦ }}'), undefined);
  assert.equal(at("{{ 'a'.¦ }}"), undefined);
});

test('reads non-ASCII names whole', () => {
  assert.deepEqual(at('{{ prénom.no¦ }}'), { kind: 'attribute', word: 'no', receiver: ['prénom'] });
  assert.deepEqual(at('{{ user.prén¦ }}'), { kind: 'attribute', word: 'prén', receiver: ['user'] });
  assert.deepEqual(at('{{ pré¦ }}'), { kind: 'function', word: 'pré' });
  assert.equal(at('{{ {pré¦nom: 1} }}'), undefined);
});

test('tells hash keys and argument names from variables', () => {
  assert.equal(at('{{ {ti¦tle: 1} }}'), undefined);
  assert.equal(at('{{ {a, title¦ : 1} }}'), undefined);
  assert.equal(at('{{ f(title¦: 1) }}'), undefined);
  assert.deepEqual(at('{{ {title¦} }}'), { kind: 'function', word: 'title' });
  assert.deepEqual(at('{{ {a: title¦} }}'), { kind: 'function', word: 'title' });
  assert.deepEqual(at('{{ a ? title¦ : 1 }}'), { kind: 'function', word: 'title' });
  assert.deepEqual(at("{% types {title¦: 'string'} %}"), { kind: 'function', word: 'title' });
});

test('ignores comments and HTML', () => {
  assert.equal(at('{# na¦ #}'), undefined);
  assert.equal(at('<p>na¦</p>'), undefined);
});

test('skips inline comments', () => {
  assert.equal(at("{% props\n  # it's a fl¦ag\n  a = 1 %}"), undefined);
  assert.deepEqual(at("{% props\n  # it's a flag\n  a = ra¦ %}"), { kind: 'function', word: 'ra' });
  // Like the lexer, a `#` right after code is not a comment.
  assert.deepEqual(at('{{ a#b|up¦ }}'), { kind: 'filter', word: 'up' });
});

test('detects strings and template references', () => {
  assert.deepEqual(at("{% extends 'ba¦se.html.twig' %}"), { kind: 'string', word: 'ba', value: 'base.html.twig', templateReference: true });
  assert.deepEqual(at('{{ include("part¦ials/x.html.twig") }}'), { kind: 'string', word: 'part', value: 'partials/x.html.twig', templateReference: true });
  assert.deepEqual(at("{{ 'hel¦lo'|trans }}"), { kind: 'string', word: 'hel', value: 'hello', templateReference: false });
});

test('detects route names', () => {
  const route = (source: string) => {
    const context = contextAt(parse(source.replace('¦', '')), source.indexOf('¦'));
    return context?.kind === 'string' && context.routeReference;
  };
  assert.equal(route("{{ path('blog¦_show', {slug: 'a'}) }}"), true);
  assert.equal(route('<a href="{{ url( "¦") }}">'), true);
  assert.equal(route("{{ path('home', {slug: 'a¦'}) }}"), false);
  assert.equal(route("{{ xpath('a¦') }}"), false);
  assert.equal(route("{{ user.path('a¦') }}"), false);
});

test('ends unclosed strings at the cursor', () => {
  assert.deepEqual(at("{{ path('bl¦) }}"), { kind: 'string', word: 'bl', value: 'bl', templateReference: false });
});

test('finds the innermost open block', () => {
  const text = '{% block a %}{% if x %}¦{% endif %}{% endblock %}';
  const block = openBlockAt(parse(text.replace('¦', '')), text.indexOf('¦'));
  assert.equal(block?.tag, 'if');
  const unclosed = '{% for x in y %}{% if x %}{% endif %}¦';
  assert.equal(openBlockAt(parse(unclosed.replace('¦', '')), unclosed.indexOf('¦'))?.tag, 'for');
  // `endif` also ends the unclosed `for` inside it.
  const cut = '{% block b %}{% if a %}{% for x in y %}{% endif %}¦';
  assert.equal(openBlockAt(parse(cut.replace('¦', '')), cut.indexOf('¦'))?.tag, 'block');
});

test('tells whether the innermost block lacks its end tag', () => {
  const lacks = (source: string) => lacksEndTag(parse(source.replace('¦', '')), source.indexOf('¦'));
  assert.equal(lacks('{% if x %}¦'), true);
  assert.equal(lacks('{% if x %}¦{% endif %}'), false);
  assert.equal(lacks('{% if x %}{% if y %}¦{% endif %}'), true);
  assert.equal(lacks('{% for x in y %}{% if x %}¦{% endif %}'), false);
  assert.equal(lacks('{% if x %}{% for y in z %}¦{% endif %}'), true);
  assert.equal(lacks('¦'), false);
});

test('reads parent template names', () => {
  assert.deepEqual(parentNames(parse(`{% extends "base.html.twig" %}`)), ['base.html.twig']);
  assert.deepEqual(parentNames(parse(`{% extends ajax ? 'ajax.html.twig' : 'base.html.twig' %}`)), ['ajax.html.twig', 'base.html.twig']);
  assert.deepEqual(parentNames(parse(`{% extends base ~ '.html.twig' %}`)), []);
});
