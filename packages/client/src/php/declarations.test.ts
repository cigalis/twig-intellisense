import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseImports, parseMemberHover } from './declarations.ts';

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
  assert.equal(parseMemberHover('```php\n<?php\nprotected static function make(): static { }\n```').visible, false);
});

test('reads use imports', () => {
  const php = '<?php\nnamespace App;\n\nuse Doctrine\\Common\\Collections\\Collection;\nuse \\App\\Model\\Item as BaseItem;\nuse function strlen;\n\nclass A {\n    use SomeTrait;\n}\n';
  assert.deepEqual([...parseImports(php)], [
    ['Collection', 'Doctrine\\Common\\Collections\\Collection'],
    ['BaseItem', 'App\\Model\\Item'],
  ]);
});
