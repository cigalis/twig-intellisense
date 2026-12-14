import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseImports, parseMemberHover, parseParents } from './declarations.ts';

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

test('reads parents and traits', () => {
  const php = '<?php\nnamespace App;\n\nuse Foo\\Base;\n\nfinal class A extends Base implements \\Countable\n{\n    use HasTimestamps, \\Foo\\Named;\n    use Sluggable { slug as protected; }\n\n    public function f() { return function () use ($x) {}; }\n}\n';
  assert.deepEqual(parseParents(php, 'A'), ['HasTimestamps', '\\Foo\\Named', 'Sluggable', 'Base']);
  assert.deepEqual(parseParents('<?php\ninterface I extends J, K {}', 'I'), ['J', 'K']);
  assert.deepEqual(parseParents('<?php\nclass B {}', 'A'), []);
});
