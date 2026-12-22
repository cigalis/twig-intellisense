import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeParameter, callAt, parametersOf } from './signature.ts';
import { parse } from './structure.ts';

/** The call at the `¦` cursor, as `kind name argument [argumentName]`. */
function at(source: string) {
  const call = callAt(parse(source.replace('¦', '')), source.indexOf('¦'));
  return call && [call.kind, call.name, call.argument, call.argumentName].filter((v) => v !== undefined).join(' ');
}

test('finds the call around the cursor', () => {
  assert.equal(at('{{ path(¦) }}'), 'function path 0');
  assert.equal(at("{{ path('¦') }}"), 'function path 0');
  assert.equal(at("{{ path('a', ¦) }}"), 'function path 1');
  assert.equal(at("{{ path('a', {slug: 'b', page: ¦}) }}"), 'function path 1');
  assert.equal(at("{{ path('a', {b: 1, c: [1, 2]}, ¦) }}"), 'function path 2');
  assert.equal(at("{{ path('a, (b', (1 + ¦2)) }}"), 'function path 1');
  assert.equal(at("{{ path('it\\'s, ', ¦) }}"), 'function path 1');
  assert.equal(at('{{ max(1, min(2, 3, ¦)) }}'), 'function min 2');
  assert.equal(at('{{ max(1, min(2, 3), ¦) }}'), 'function max 2');
  assert.equal(at('{{ total|number_format(2, ¦) }}'), 'filter number_format 1');
  assert.equal(at('{% if n is not divisible by(¦) %}'), 'test divisible by 0');
  assert.equal(at('{% if x is constant(¦) %}'), 'test constant 0');
  assert.equal(at("{{ path(\n  # it's (a, b\n  'a', ¦) }}"), 'function path 1');
});

test('finds named arguments', () => {
  assert.equal(at("{{ path('a', relative: ¦) }}"), 'function path 1 relative');
  assert.equal(at("{{ path('a', relative = ¦) }}"), 'function path 1 relative');
  assert.equal(at("{{ path('a', b == ¦) }}"), 'function path 1');
});

test('finds no call outside of arguments, or for methods', () => {
  assert.equal(at("{{ path('a')¦ }}"), undefined);
  assert.equal(at('{{ user.path(¦) }}'), undefined);
  assert.equal(at('{% if (¦a) %}'), undefined);
  assert.equal(at('{# path(¦) #}'), undefined);
  assert.equal(at('<p>path(¦)</p>'), undefined);
});

test('splits signatures into parameters', () => {
  const parameters = (signature: string) => parametersOf(signature)?.map(([start, end]) => signature.slice(start, end));
  assert.deepEqual(parameters('path(name, parameters = [], relative = false)'), ['name', 'parameters = []', 'relative = false']);
  assert.deepEqual(parameters('value|price(decimals = 0, decPoint = ",)")'), ['decimals = 0', 'decPoint = ",)"']);
  assert.deepEqual(parameters('parent()'), []);
  assert.equal(parameters('value|raw'), undefined);
});

test('picks the active parameter', () => {
  const active = (signature: string, argument: number, argumentName?: string) =>
    activeParameter({ kind: 'function', name: 'f', argument, argumentName }, signature, parametersOf(signature)!);
  assert.equal(active('url(name, parameters = [], schemeRelative = false)', 1), 1);
  assert.equal(active('url(name, parameters = [], schemeRelative = false)', 1, 'scheme_relative'), 2);
  assert.equal(active('url(name, parameters = [], schemeRelative = false)', 1, 'unknown'), 1);
  assert.equal(active('max(…values)', 3), 0);
});
