import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseImports, parseMemberHover, parseParents, parseValueHover } from './declarations.ts';

// Hovers given by Intelephense 1.18.5.
test('reads member hovers', () => {
  assert.deepEqual(parseMemberHover('__App\\\\Entity\\\\User::$email__\n\n```php\n<?php\npublic string $email;\n```\n\n_@var_ `string $email`'), {
    visible: true, type: 'string', parameters: false,
  });
  assert.deepEqual(parseMemberHover('__App\\\\Entity\\\\User::$orders__\n\n```php\n<?php\nprivate Collection $orders;\n```\n\n_@var_ `\\Doctrine\\Common\\Collections\\Collection<int, \\App\\Entity\\Order>`'), {
    visible: false, type: '\\Doctrine\\Common\\Collections\\Collection<int, \\App\\Entity\\Order>', parameters: false,
  });
  assert.deepEqual(parseMemberHover('__App\\\\Entity\\\\User::getOrders__\n\n```php\n<?php\npublic function getOrders(): Collection { }\n```\n\n_@return_ `Collection<int, Order>`'), {
    visible: true, type: 'Collection<int, Order>', parameters: false,
  });
  assert.deepEqual(parseMemberHover('__App\\\\Entity\\\\User::hasRole__\n\n```php\n<?php\npublic function hasRole(string $role): bool { }\n```\n\n_@param_ `string $role`\n\n_@return_ `bool`'), {
    visible: true, type: 'bool', parameters: true,
  });
  const parameters = (signature: string) => parseMemberHover(`\`\`\`php\n<?php\npublic function ${signature}: string { }\n\`\`\``).parameters;
  assert.equal(parameters('getTitle(?string $locale = null)'), false);
  assert.equal(parameters('join(string ...$parts)'), false);
  assert.equal(parameters('f(string $a, int $b = 1)'), true);
  assert.equal(parameters('f(\n    string $a,\n)'), true);
  assert.equal(parseMemberHover('```php\n<?php\nprotected static function make(): static { }\n```').visible, false);
});

test('reads use imports', () => {
  const php = '<?php\nnamespace App;\n\nuse Doctrine\\Common\\Collections\\Collection;\nuse \\App\\Model\\Item as BaseItem;\nuse function strlen;\n\nclass A {\n    use SomeTrait;\n}\n';
  assert.deepEqual([...parseImports(php)], [
    ['Collection', 'Doctrine\\Common\\Collections\\Collection'],
    ['BaseItem', 'App\\Model\\Item'],
  ]);
});

test('reads grouped use imports', () => {
  const php = '<?php\nuse App\\Entity\\{\n    User,\n    Post\\Tag as PostTag,\n    function f,\n};\nuse \\App\\A, App\\B as C;\nuse function App\\{g, h};\nuse function i, j;\nuse const App\\X;\n';
  assert.deepEqual([...parseImports(php)], [
    ['User', 'App\\Entity\\User'],
    ['PostTag', 'App\\Entity\\Post\\Tag'],
    ['A', 'App\\A'],
    ['C', 'App\\B'],
  ]);
});

test('reads parents and traits', () => {
  const php = '<?php\nnamespace App;\n\nuse Foo\\Base;\n\nfinal class A extends Base implements \\Countable\n{\n    use HasTimestamps, \\Foo\\Named;\n    use Sluggable { slug as protected; }\n\n    public function f() { return function () use ($x) {}; }\n}\n';
  assert.deepEqual(parseParents(php, 'A'), ['HasTimestamps', '\\Foo\\Named', 'Sluggable', 'Base']);
  assert.deepEqual(parseParents('<?php\ninterface I extends J, K {}', 'I'), ['J', 'K']);
  assert.deepEqual(parseParents('<?php\nclass B {}', 'A'), []);
});

// Hovers given by Intelephense 1.18.5 on values passed to templates (test/fixtures/workspace/src/Controller).
test('reads value hovers', () => {
  assert.deepEqual(parseValueHover('_@param_ `\\App\\Entity\\Admin $admin`'), { type: '\\App\\Entity\\Admin', declaredIn: undefined });
  assert.deepEqual(parseValueHover('_@var_ `\\Doctrine\\Common\\Collections\\Collection<int, \\App\\Entity\\Order> $orders`'), {
    type: '\\Doctrine\\Common\\Collections\\Collection<int, \\App\\Entity\\Order>', declaredIn: undefined,
  });
  assert.deepEqual(parseValueHover('__App\\\\Entity\\\\User::getOrders__\n\n```php\n<?php\npublic function getOrders(): Collection { }\n```\n\n_@return_ `Collection<int, Order>`'), {
    type: 'Collection<int, Order>', declaredIn: 'App\\Entity\\User',
  });
  assert.deepEqual(parseValueHover('__App\\\\Entity\\\\User::$email__\n\n```php\n<?php\npublic string $email;\n```\n\n_@var_ `string $email`'), {
    type: 'string', declaredIn: 'App\\Entity\\User',
  });
  assert.deepEqual(parseValueHover('__App\\\\Entity\\\\Order__\n\n```php\n<?php\nclass Order { }\n```'), { type: '\\App\\Entity\\Order' });
  const arrayMap = 'Applies the callback to the elements of the given arrays\n\n```php\narray_map( callable $callback , array $array1 [, array $... ]): array\n```\n\n\n__array\\_map__\n\n```php\n<?php\nfunction array_map(?callable $callback, array $array, array ...$arrays): array { }\n```\n\n_@param_ `(callable(TItem $item): TReturn)|null $callback`  \nCallback function to run for each element in each array.\n\n_@param_ `array<string|int, TItem> $array`  \nAn array to run through the callback function.\n\n_@return_ `array<string|int, TReturn>`  \nan array containing all the elements.';
  assert.equal(parseValueHover(arrayMap).type, 'array<string|int, TReturn>');
  // `new Order('x')`, with a constructor.
  const created = "__App\\\\Entity\\\\Order__\n\n```php\n<?php\nclass Order { }\n```\n\n---\n\n__App\\\\Entity\\\\Order::\\_\\_construct__\n\n```php\n<?php\npublic function __construct(private string $reference = '') { }\n```\n\n_@param_ `string $reference`\n\n_@return_ `void`";
  assert.deepEqual(parseValueHover(created), { type: '\\App\\Entity\\Order' });
  assert.deepEqual(parseValueHover(''), {});
});
