import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse } from './structure.ts';
import {
  attributeNames, chainBefore, classFor, classOf, declaredTypes, elementOf, findMember, includesOf, outerVariables, parseChain, typeOf,
  type Outer, type PhpClass, type PhpMember, type PhpTypes, type Typed, type Usage,
} from './types.ts';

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
  { name: 'App\\Entity\\Admin', imports: new Map(), members: [property('email', 'string'), method('getAddress', 'Address')] },
];

/** Fake PHP knowledge: classes by fully qualified or short name. */
const php: PhpTypes<string> = {
  async findClass(name) {
    return CLASSES.find((c) => c.name === name || (!name.includes('\\') && c.name.endsWith(`\\${name}`)));
  },
};

/** Types of the chain written at the `¦` marker of `source`, joined by ` | `. */
async function typeAt(source: string, chain: string, outer?: Outer<string>) {
  const offset = source.indexOf('¦');
  const types = await typeOf(parse(source.replace('¦', '')), offset, chain.split('.'), php, outer);
  return types.map((t) => t.type).join(' | ') || undefined;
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
  // Brackets in strings.
  assert.deepEqual(parseChain("user.trans(':)').name"), ['user', 'trans', 'name']);
  assert.deepEqual(chainBefore(`{{ user.trans(':(', ")")`), ['user', 'trans']);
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

test('types variables with non-ASCII names', async () => {
  const types = "{% types {employé: '\\\\App\\\\Entity\\\\User'} %}";
  assert.equal(await typeAt(`${types}{% set prénom = employé.address %}{{ ¦ }}`, 'prénom'), await typeAt(`${types}{{ ¦ }}`, 'employé.address'));
  assert.ok(await typeAt(`${types}{{ ¦ }}`, 'employé.address'));
  assert.equal(await typeAt(`${types}{% for été in employé.orders %}{{ ¦ }}{% endfor %}`, 'été'), await typeAt(`${types}{% for o in employé.orders %}{{ ¦ }}{% endfor %}`, 'o'));
  assert.deepEqual([...includesOf(parse("{{ include('a', {employé: user, 'été': user.x}) }}"))[0].variables], [['employé', ['user']], ['été', ['user', 'x']]]);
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
  assert.deepEqual(await typeOf(parse(types.replace('¦', '')), 50, ['user', 'email'], { findClass: async () => undefined }), []);
});

test('types variables from outside the template, after its own declarations', async () => {
  const outer: Outer<string> = async (name) => (name === 'user' ? [{ type: '\\App\\Entity\\User' }, { type: '\\App\\Entity\\Admin' }] : []);
  assert.equal(await typeAt('{{ ¦ }}', 'user', outer), '\\App\\Entity\\User | \\App\\Entity\\Admin');
  // Each candidate class resolves the chain; the same type twice is listed once.
  assert.equal(await typeAt('{{ ¦ }}', 'user.email', outer), 'string');
  assert.equal(await typeAt('{{ ¦ }}', 'user.address.city', outer), 'string');
  assert.equal(await typeAt('{{ ¦ }}', 'user.fullName', outer), 'string');
  assert.equal(await typeAt('{% set a = user.address %}{{ ¦ }}', 'a.city', outer), 'string');
  // `{% types %}`, `set` and `for` win over the controllers.
  assert.equal(await typeAt(`{% types {user: '\\\\App\\\\Entity\\\\Order'} %}{{ ¦ }}`, 'user', outer), '\\App\\Entity\\Order');
  assert.equal(await typeAt('{% set user = user.address %}{{ ¦ }}', 'user', outer), '\\App\\Entity\\Address | Address'); // Admin's is relative to its file
  // A value we cannot read replaces the variable too, unless it is derived from it; `{% types %}` may document it.
  assert.equal(await typeAt('{% set user = users|first %}{{ ¦ }}', 'user', outer), undefined);
  assert.equal(await typeAt('{% set user %}x{% endset %}{{ ¦ }}', 'user', outer), undefined);
  assert.equal(await typeAt('{% for user in users|filter(u => u) %}{{ ¦ }}{% endfor %}', 'user', outer), undefined);
  assert.equal(await typeAt('{% for user, x in items %}{{ ¦ }}{% endfor %}', 'user', outer), undefined);
  assert.equal(await typeAt('{% set user = user|default(null) %}{{ ¦ }}', 'user', outer), '\\App\\Entity\\User | \\App\\Entity\\Admin');
  assert.equal(await typeAt(`{% types {user: '\\\\App\\\\Entity\\\\Order'} %}{% set user = users|first %}{{ ¦ }}`, 'user', outer), '\\App\\Entity\\Order');
});

test('reads include tags and calls', () => {
  const template = parse(`{% include 'a.html.twig' %}
{% include ['b.html.twig', "c.html.twig"] ignore missing with {user: user, 'title': page.title, n: 1 + 2, item} only %}
{% embed 'd.html.twig' with vars %}{% endembed %}
{{ include('e.html.twig', {u: users|first, x: f(a, 'with, only')}, false) }}
{{ include('f.html.twig', with_context = false) ~ include("g.html.twig") }}
{# include('comment.html.twig') #}{{ user.include('h') }}
{{ include('i.html.twig', {user}, with_context: false) }}
{{ include('j.html.twig', variables: {u: user}) }}
{{ include(with_context = false, variables = {u: user}, template = 'k.html.twig') }}
{{ include(a == 'x' ? 'l.html.twig' : 'm.html.twig', ignore_missing: true) }}`);
  assert.deepEqual(includesOf(template).map((i) => [template.text.slice(i.start, i.start + 3), i.names, [...i.variables], i.only]), [
    ['{% ', ['a.html.twig'], [], false],
    ['{% ', ['b.html.twig', 'c.html.twig'], [['user', ['user']], ['title', ['page', 'title']], ['n', undefined], ['item', ['item']]], true],
    ['{% ', ['d.html.twig'], [], false],
    ['{{ ', ['e.html.twig'], [['u', undefined], ['x', ['f']]], true],
    ['{{ ', ['f.html.twig'], [], true],
    ['{{ ', ['g.html.twig'], [], false],
    ['{{ ', ['i.html.twig'], [['user', ['user']]], true],
    ['{{ ', ['j.html.twig'], [['u', ['user']]], false],
    ['{{ ', ['k.html.twig'], [['u', ['user']]], true],
    ['{{ ', ['x', 'l.html.twig', 'm.html.twig'], [], false],
  ]);
});

test('passes variable types to included templates', async () => {
  // Controllers render `page` with a User or an Admin; `page` includes `card` twice and `loop`, which includes `page` back.
  const locations: Record<string, Typed<string>> = { a: { type: '\\App\\Entity\\User' }, b: { type: '\\App\\Entity\\Admin' } };
  const typed: PhpTypes<string> = { ...php, typeAt: async (location) => locations[location] };
  const page = parse(`{% for order in user.orders %}{% include 'card' with {owner: user, order} %}{% endfor %}{% include 'card' only %}{% include 'loop' %}`);
  const card = parse('');
  const loop = parse(`{% include 'page' with {user: user.address} %}`);
  const usages: Record<string, Usage<string>> = {
    page: { id: 'page', rendered: (name) => (name === 'user' ? ['a', 'b', 'unknown'] : []), includers: async () => [{ template: loop, include: includesOf(loop)[0], usage: usages.loop }] },
    card: { id: 'card', rendered: () => [], includers: async () => includesOf(page).slice(0, 2).map((include) => ({ template: page, include, usage: usages.page })) },
    loop: { id: 'loop', rendered: () => [], includers: async () => [{ template: page, include: includesOf(page)[2], usage: usages.page }] },
  };
  const types = async (template: string, chain: string) =>
    (await typeOf(parse('{{ x }}'), 3, chain.split('.'), typed, outerVariables(usages[template], typed))).map((t) => t.type);
  assert.deepEqual(await types('page', 'user'), ['\\App\\Entity\\User', '\\App\\Entity\\Admin']);
  assert.deepEqual(await types('card', 'owner.email'), ['string']);
  assert.deepEqual(await types('card', 'order.reference'), ['string']);
  // `user` reaches `card` through the first include, not through the `only` one.
  assert.deepEqual(await types('card', 'user.fullName'), ['string']);
  assert.deepEqual(await types('card', 'title'), []);
  // `loop` gets `page`'s variables, but not back from itself: the cycle stops.
  assert.deepEqual(await types('loop', 'user.email'), ['string']);
  // Without PHP types, nothing.
  assert.deepEqual(await typeOf(parse(''), 0, ['user'], php, outerVariables(usages.page, php)), []);
});

test('walks each including template once per lookup', async () => {
  // 6 layers, each template included by the 6 templates of the next layer: 6^5 paths, 31 templates.
  let calls = 0;
  const usages = new Map<string, Usage<string>>();
  const usage = (layer: number, i: number): Usage<string> => {
    const id = `${layer}:${i}`;
    if (!usages.has(id)) {
      usages.set(id, {
        id,
        rendered: () => [],
        async includers() {
          calls++;
          const template = parse(`{% include 'l${layer}.html.twig' %}`);
          return layer < 5 ? Array.from({ length: 6 }, (_, j) => ({ template, include: includesOf(template)[0], usage: usage(layer + 1, j) })) : [];
        },
      });
    }
    return usages.get(id)!;
  };
  const typed: PhpTypes<string> = { ...php, typeAt: async () => undefined };
  assert.deepEqual(await typeOf(parse('{{ x }}'), 3, ['nope'], typed, outerVariables(usage(0, 0), typed)), []);
  assert.ok(calls <= 31, `${calls} includers() calls`);
});
