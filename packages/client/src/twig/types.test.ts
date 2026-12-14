import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse } from './structure.ts';
import { attributeNames, chainBefore, classFor, classOf, declaredTypes, elementOf, findMember, parseChain, typeOf, type PhpClass, type PhpMember, type PhpTypes } from './types.ts';

const method = (name: string, type?: string, parameters = false): PhpMember<string> => ({ name, kind: 'method', type, parameters, location: name });
const property = (name: string, type?: string): PhpMember<string> => ({ name, kind: 'property', type, location: name });

const CLASSES: PhpClass<string>[] = [
  {
    name: 'App\\Entity\\User',
    imports: new Map([['Collection', 'Doctrine\\Common\\Collections\\Collection'], ['Base', 'App\\Model\\Base']]),
    parents: ['Timestamps', 'Base'],
    members: [
      property('email', 'string'),
      method('getFullName', 'string'),
      method('isAdmin', 'bool'),
      method('hasRole', 'bool', true),
      method('getAddress', '\\App\\Entity\\Address'),
      method('getOrders', 'Collection<int, Order>'),
      method('getFriends', '?User[]'),
      method('getURLPath', 'string'),
      method('withEmail', 'static', true),
      method('__toString', 'string'),
      method('setName', '$this', true),
      method('getManager', '$this|null'),
    ],
  },
  // `Tag` in Base is App\Model\Tag (its namespace), not App\Entity\Tag (User's).
  { name: 'App\\Model\\Base', imports: new Map(), parents: ['Base'], members: [method('getTag', 'Tag')] },
  { name: 'App\\Model\\Tag', imports: new Map(), members: [method('getLabel', 'string')] },
  { name: 'App\\Entity\\Tag', imports: new Map(), members: [method('getLabel', 'int')] },
  { name: 'App\\Entity\\Timestamps', imports: new Map(), members: [method('getCreatedAt', '\\DateTime'), method('getFullName', 'int')] },
  { name: 'App\\Entity\\Address', imports: new Map(), members: [method('getCity', 'string')] },
  { name: 'App\\Entity\\Order', imports: new Map(), members: [method('getReference', 'string')] },
];

/** Fake PHP knowledge: classes by fully qualified or short name. */
const php: PhpTypes<string> = {
  async findClass(name) {
    return CLASSES.find((c) => c.name === name || (!name.includes('\\') && c.name.endsWith(`\\${name}`)));
  },
};

/** Type of the chain written at the `¦` marker of `source`. */
async function typeAt(source: string, chain: string) {
  const offset = source.indexOf('¦');
  const typed = await typeOf(parse(source.replace('¦', '')), offset, chain.split('.'), php);
  return typed?.type;
}

test('reads {% types %} declarations', () => {
  const template = parse(`{% types {user: '\\\\App\\\\Entity\\\\User', items?: "array<\\\\App\\\\Item>", n: 'int'} %}{% types {a: '\\\\A'} %}`);
  assert.deepEqual([...declaredTypes(template)], [
    ['user', '\\App\\Entity\\User'],
    ['items', 'array<\\App\\Item>'],
    ['n', 'int'],
    ['a', '\\A'],
  ]);
});

test('parses attribute chains', () => {
  assert.deepEqual(parseChain(' user.address '), ['user', 'address']);
  assert.deepEqual(parseChain("user.getOrders('a', f(1)) . first"), ['user', 'getOrders', 'first']);
  assert.equal(parseChain('user|first'), undefined);
  assert.equal(parseChain('1..5'), undefined);
  assert.equal(parseChain('a ~ b'), undefined);
  assert.deepEqual(chainBefore('{{ user.getAddress() '), ['user', 'getAddress']);
  assert.equal(chainBefore('x|first'), undefined);
});

test('finds class and element types', () => {
  assert.equal(classOf('?\\App\\User'), '\\App\\User');
  assert.equal(classOf('null|User'), 'User');
  assert.equal(classOf('Collection<int, User>'), 'Collection');
  assert.equal(classOf('string|int'), undefined);
  assert.equal(elementOf('User[]'), 'User');
  assert.equal(elementOf('array<User>'), 'User');
  assert.equal(elementOf('?array<int, User>'), 'User');
  assert.equal(elementOf('iterable<User>'), 'User');
  assert.equal(elementOf('\\Doctrine\\Collection<int, \\App\\User>|null'), '\\App\\User');
  assert.equal(elementOf('array<string, array<int, User>>'), 'array<int, User>');
  assert.equal(elementOf('User'), undefined);
});

test('resolves attributes like Twig', () => {
  const [user] = CLASSES;
  const resolved = (name: string) => findMember(user, name)?.name;
  assert.equal(resolved('email'), 'email');
  assert.equal(resolved('fullName'), 'getFullName');
  assert.equal(resolved('FULLNAME'), 'getFullName');
  assert.equal(resolved('admin'), 'isAdmin');
  assert.equal(resolved('role'), 'hasRole');
  assert.equal(resolved('getAddress'), 'getAddress');
  assert.equal(resolved('password'), undefined);
  assert.deepEqual([...attributeNames(user).keys()], [
    'email', 'fullName', 'getFullName', 'admin', 'isAdmin', 'hasRole', 'address', 'getAddress', 'orders', 'getOrders',
    'friends', 'getFriends', 'urlPath', 'getURLPath', 'withEmail', 'setName', 'manager', 'getManager',
  ]);
});

test('types variables from {% types %}, set and for', async () => {
  const types = `{% types {user: '\\\\App\\\\Entity\\\\User'} %}`;
  assert.equal(await typeAt(`${types}{{ ¦ }}`, 'user.email'), 'string');
  assert.equal(await typeAt(`${types}{{ ¦ }}`, 'user.address.city'), 'string');
  assert.equal(await typeAt(`${types}{{ ¦ }}`, 'user.getAddress.city'), 'string');
  assert.equal(await typeAt(`${types}{{ ¦ }}`, 'user.withEmail.address'), '\\App\\Entity\\Address');
  assert.equal(await typeAt(`${types}{{ ¦ }}`, 'user.nope.city'), undefined);
  assert.equal(await typeAt(`{{ ¦ }}`, 'user.email'), undefined);
  // `Order` is relative to User's namespace.
  assert.equal(await typeAt(`${types}{% for order in user.orders %}{{ ¦ }}{% endfor %}`, 'order.reference'), 'string');
  assert.equal(await typeAt(`${types}{% for i, friend in user.friends %}{% for o in friend.orders %}{{ ¦ }}{% endfor %}{% endfor %}`, 'o.reference'), 'string');
  assert.equal(await typeAt(`${types}{% for order in user.orders %}{% endfor %}{{ ¦ }}`, 'order.reference'), undefined);
  assert.equal(await typeAt(`${types}{% set a = user.address %}{{ ¦ }}`, 'a.city'), 'string');
  assert.equal(await typeAt(`${types}{{ ¦ }}{% set a = user.address %}`, 'a.city'), undefined);
  // The closest declaration wins.
  assert.equal(await typeAt(`${types}{% set user = user.address %}{{ ¦ }}`, 'user.city'), 'string');
  assert.equal(await typeAt(`{% types {items: 'array<\\\\App\\\\Entity\\\\Order>'} %}{% for x in items %}{{ ¦ }}{% endfor %}`, 'x.reference'), 'string');
});

test('resolves $this, parent and trait members', async () => {
  const types = `{% types {user: '\\\\App\\\\Entity\\\\User'} %}{{ ¦ }}`;
  assert.equal(await typeAt(types, 'user.setName.email'), 'string');
  assert.equal(await typeAt(types, 'user.manager.email'), 'string');
  assert.equal(await typeAt(types, 'user.tag.label'), 'string');
  assert.equal(await typeAt(types, 'user.createdAt'), '\\DateTime');
  assert.equal(await typeAt(types, 'user.fullName'), 'string'); // own members win
  const user = await classFor({ type: 'App\\Entity\\User' }, php);
  assert.deepEqual([...attributeNames(user!).keys()].slice(-4), ['createdAt', 'getCreatedAt', 'tag', 'getTag']);
  assert.equal(await classFor({ type: '$this' }, php), undefined);
  // Without a PHP extension, nothing is typed.
  assert.equal(await typeOf(parse(types.replace('¦', '')), 50, ['user', 'email'], { findClass: async () => undefined }), undefined);
});
