import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { FILTERS } from '../twig/core.ts';
import { mergeEntries, parseDebugRouter, parseDebugTwig, routeParameters, templateNames, templatePaths } from './debug.ts';

// Real output of Symfony 8.2 / Twig 3.31 (a skeleton with a custom Twig extension, twig.paths, twig.globals and the web profiler), trimmed.
const fixture = (name: string) => readFileSync(path.join(import.meta.dirname, '../../test/fixtures/symfony', name), 'utf8');
const twig = parseDebugTwig(fixture('debug-twig.json'), '/home/me/app');

test('reads filters, functions and tests with their arguments', () => {
  const signature = (list: { name: string; signature: string }[], name: string) => list.find((e) => e.name === name)?.signature;
  assert.equal(signature(twig.filter, 'price'), 'value|price(decimals = 0, decPoint = ".")');
  assert.equal(signature(twig.filter, 'raw'), 'value|raw');
  assert.equal(signature(twig.function, 'greet'), 'greet(name, greeting = null)');
  assert.equal(signature(twig.function, 'parent'), 'parent()');
  assert.equal(signature(twig.test, 'even_number'), 'value is even_number');
  assert.ok(!twig.function.some((e) => e.name.includes('*')), 'render_* is not a name');
});

test('reads globals, with a preview of scalar values', () => {
  assert.deepEqual(twig.globals, [
    { name: 'site_name', value: '"Demo"' },
    { name: 'app', value: undefined },
    { name: 'support_email', value: '"support@example.com"' },
  ]);
});

test('resolves loader paths against the project folder, keeping absolute ones', () => {
  assert.deepEqual(twig.loaderPaths['@Admin'], ['/home/me/app/lib/admin/templates']);
  assert.deepEqual(twig.loaderPaths['@Shared'], ['/opt/shared/templates']);
  assert.deepEqual(twig.loaderPaths['(None)'], ['/home/me/app/templates']);
});

test('maps template names to loader paths', () => {
  assert.deepEqual(templatePaths('@Admin/dashboard/index.html.twig', twig.loaderPaths), ['/home/me/app/lib/admin/templates/dashboard/index.html.twig']);
  assert.deepEqual(templatePaths('@!WebProfiler/Profiler/base.html.twig', twig.loaderPaths), [
    '/home/me/app/vendor/symfony/web-profiler-bundle/Resources/views/Profiler/base.html.twig',
  ]);
  assert.deepEqual(templatePaths('blog/show.html.twig', twig.loaderPaths), ['/home/me/app/templates/blog/show.html.twig']);
  assert.deepEqual(templatePaths('@Unknown/a.twig', twig.loaderPaths), []);
  assert.deepEqual(templatePaths('@Admin', twig.loaderPaths), []);
  assert.deepEqual(templatePaths('@Admin/', twig.loaderPaths), []);
  assert.deepEqual(templatePaths('', twig.loaderPaths), []);
});

test('names template files', () => {
  assert.deepEqual(templateNames('/home/me/app/templates/blog/show.html.twig', twig.loaderPaths), ['blog/show.html.twig']);
  assert.deepEqual(templateNames('/home/me/app/lib/admin/templates/dashboard/index.html.twig', twig.loaderPaths), ['@Admin/dashboard/index.html.twig']);
  assert.deepEqual(templateNames('/home/me/app/vendor/symfony/web-profiler-bundle/Resources/views/Profiler/base.html.twig', twig.loaderPaths), [
    '@WebProfiler/Profiler/base.html.twig',
    '@!WebProfiler/Profiler/base.html.twig',
  ]);
  // Without Symfony's loader paths, or out of them: relative to the last `templates` folder.
  assert.deepEqual(templateNames('/home/me/app/templates/templates/a.html.twig'), ['a.html.twig']);
  assert.deepEqual(templateNames('/home/me/app/themes/templates/blog/a.html.twig', twig.loaderPaths), ['blog/a.html.twig']);
  assert.deepEqual(templateNames('/home/me/app/blog/a.html.twig'), []);
  assert.deepEqual(templateNames('Untitled-1'), []);
});

test('reads routes with their path, methods and parameters', () => {
  assert.deepEqual(parseDebugRouter(fixture('debug-router.json')), [
    { name: '_wdt', path: '/_wdt/{token}', methods: 'ANY', parameters: ['token'] },
    { name: 'blog_show', path: '/blog/{slug}/{page}', methods: 'GET|HEAD', parameters: ['slug', 'page = 1'] },
    { name: 'home', path: '/', methods: 'ANY', parameters: [] },
  ]);
  assert.deepEqual(routeParameters('/{_locale}/post/{!id}.{_format}', { _format: 'html' }), ['_locale', 'id', '_format = "html"']);
  // Not the properties every JavaScript object has.
  assert.deepEqual(routeParameters('/{constructor}/{toString}', {}), ['constructor', 'toString']);
});

test('keeps the curated built-ins and adds the project entries', () => {
  const merged = mergeEntries(FILTERS, twig.filter);
  assert.equal(merged.find((e) => e.name === 'upper'), FILTERS.find((e) => e.name === 'upper'));
  assert.ok(merged.some((e) => e.name === 'price'));
  assert.equal(merged.filter((e) => e.name === 'raw').length, 1);
});
