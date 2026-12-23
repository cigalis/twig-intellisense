import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scanRenders } from './renders.ts';

/** Rendered variables of `php`, with the text that starts at their offset. */
const scan = (php: string) => scanRenders(php).map((v) => [v.template, v.name, php.slice(v.offset).match(/^[$\w\\]+/)?.[0]]);

test('finds render calls and their variables', () => {
  const php = `<?php
class C extends AbstractController {
    public function a(User $user): Response {
        return $this->render('user/a.html.twig', [
            'user' => $user,
            "title" => 'Profile [of] ' . $user->getName(),
            'items' => array_map(fn ($u) => [$u], $list),
            'city' => $user->getAddress()?->getCity(),
            'static' => Foo::create($x)->bar,
            'created' => new \\App\\Entity\\Order(),
            'n' => 1,
            'nested' => ['a' => $a],
        ]);
    }
    public function b() {
        $html = $this->twig->render("b.html.twig", array('order' => $this->order));
        $view = $this->renderView('@Admin/c.html.twig', ['x' => $x]);
        return new Response($twig->render('d.html.twig', ['y' => $y]));
    }
}`;
  assert.deepEqual(scan(php), [
    ['user/a.html.twig', 'user', '$user'],
    ['user/a.html.twig', 'items', 'array_map'],
    ['user/a.html.twig', 'city', 'getCity'],
    ['user/a.html.twig', 'static', 'bar'],
    ['user/a.html.twig', 'created', 'App\\Entity\\Order'],
    ['b.html.twig', 'order', 'order'],
    ['@Admin/c.html.twig', 'x', '$x'],
    ['d.html.twig', 'y', '$y'],
  ]);
});

test('reads non-ASCII variable names', () => {
  assert.deepEqual(scan(`<?php $this->render('a.html.twig', ['employé' => $user]);`), [['a.html.twig', 'employé', '$user']]);
});

test('takes the third argument of renderBlock', () => {
  assert.deepEqual(scan(`<?php $this->renderBlock('a.html.twig', 'body', ['x' => $x]); $twig->renderBlockView('b.html.twig', 'b', ['y' => $y]);`), [
    ['a.html.twig', 'x', '$x'],
    ['b.html.twig', 'y', '$y'],
  ]);
});

test('skips comments, strings, dynamic names and non-literal arrays', () => {
  const php = `<?php
// $this->render('line.html.twig', ['a' => $a]);
# $this->render('hash.html.twig', ['a' => $a]);
/* $this->render('block.html.twig', ['a' => $a]); */
$s = "$this->render('string.html.twig', ['a' => \\$a])";
$this->render('dir/' . $name, ['a' => $a]);
$this->render("x{$name}.html.twig", ['a' => $a]);
$this->render($template, ['a' => $a]);
$this->render('vars.html.twig', $variables);
$this->render('compact.html.twig', compact('a'));
$this->render('none.html.twig');
$this->render('spread.html.twig', [...$base, 'b' => $b, 0 => $c, $d]);
$this->render('ok.html.twig', [
    'a' => $a, // ['x' => 1]
    /* 'skipped' => 1, */ 'b' => ")]", 'c' => $c,
]);`;
  assert.deepEqual(scan(php), [
    ['spread.html.twig', 'b', '$b'],
    ['ok.html.twig', 'a', '$a'],
    ['ok.html.twig', 'c', '$c'],
  ]);
});

test('skips heredocs', () => {
  const php = `<?php
$sql = <<<SQL
  SELECT $this->render('heredoc.html.twig', ['a' => 1]) (
  SQL;
$this->render('after.html.twig', ['a' => $a]);`;
  assert.deepEqual(scan(php), [['after.html.twig', 'a', '$a']]);
});

test('reads #[Template] methods from their returned arrays', () => {
  const php = `<?php
class C {
    #[Route('/a')]
    #[Template('a.html.twig')]
    public function a(User $user): array
    {
        $f = function () { return ['closure' => 1]; };
        $o = new class { public function x() { return ['anonymous' => 1]; } };
        if ($user->isAdmin()) {
            return ['user' => $user, 'admin' => true];
        }
        return array('user' => $user);
    }

    #[\\Symfony\\Bridge\\Twig\\Attribute\\Template(template: 'b.html.twig', vars: ['x'])]
    public function b(): array { return ['b' => $this->b()]; }

    #[Template('c.html.twig')]
    public function c(): array { return $this->variables(); }

    #[Route('/d', methods: ['GET']), Template('d.html.twig')]
    public function d(): array { return ['d' => $d]; }
}`;
  assert.deepEqual(scan(php), [
    ['a.html.twig', 'user', '$user'],
    ['a.html.twig', 'user', '$user'],
    ['b.html.twig', 'b', 'b'],
    ['d.html.twig', 'd', '$d'],
  ]);
});

test('hovers only values whose type is the expression\'s own', () => {
  const php = `<?php $this->render('a.html.twig', [
    'address' => $user ? $user->getAddress() : null,
    'isOwner' => $post->getAuthor() === $this->getUser(),
    'sum' => $a + $b,
    'first' => $items[0],
    'name' => $items[0]->name,
    'fallback' => $user->getAddress() ?? $default,
    'order' => new Order($x, [1]),
    'call' => new Order()->total(),
    'check' => $a instanceof Foo,
    'none' => null,
    'closure' => fn () => $x,
]);`;
  assert.deepEqual(scan(php), [
    ['a.html.twig', 'name', 'name'],
    ['a.html.twig', 'fallback', 'getAddress'],
    ['a.html.twig', 'order', 'Order'],
  ]);
});

test('reads named arguments', () => {
  assert.deepEqual(scan(`<?php
$this->render('a.html.twig', parameters: ['a' => $a]);
$this->render(view: 'b.html.twig', parameters: ['b' => $b]);
$this->render(parameters: ['c' => $c], view: 'c.html.twig');
$twig->render(name: 'd.html.twig', context: ['d' => $d]);
$this->renderBlock('e.html.twig', block: 'body', parameters: ['e' => $e]);
$this->render('f.html.twig', response: $response);`), [
    ['a.html.twig', 'a', '$a'],
    ['b.html.twig', 'b', '$b'],
    ['c.html.twig', 'c', '$c'],
    ['d.html.twig', 'd', '$d'],
    ['e.html.twig', 'e', '$e'],
  ]);
});

test('reads the __invoke() of #[Template] classes', () => {
  const php = `<?php
#[Template('a.html.twig')]
#[IsGranted(Voter::class)]
final class A {
    public function __construct(private Users $users) {}
    public function list(): array { return ['no' => $no]; }
    public function __invoke(): array { return ['user' => $user]; }
}

#[Template('b.html.twig')]
class B { public function other(): array { return ['no' => $no]; } }

class C {
    public function __invoke(): array { return ['no' => $no]; }

    #[Template('c.html.twig'), IsGranted(Voter::class)]
    public function c(): array { return ['c' => $c]; }
}`;
  assert.deepEqual(scan(php), [
    ['a.html.twig', 'user', '$user'],
    ['c.html.twig', 'c', '$c'],
  ]);
});

test('skips #[Template] methods without a body', () => {
  const php = `<?php
abstract class C {
    #[Template('a.html.twig')]
    abstract public function a(): array;

    public function other(): array { return ['secret' => $s]; }
}`;
  assert.deepEqual(scan(php), []);
});
