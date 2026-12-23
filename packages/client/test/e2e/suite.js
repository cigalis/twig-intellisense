const assert = require('node:assert');
const vscode = require('vscode');

// Untitled documents are dirty: revert them so closing never prompts.
async function closeAll() {
  while (vscode.window.activeTextEditor) {
    await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
  }
}

class Skip extends Error {}

// `type` only reaches the editor when the VS Code window has OS focus (not the case when
// the machine is locked or another app is in front), so these tests are skipped then.
function requireFocus() {
  if (!vscode.window.state.focused) throw new Skip('window not focused');
}

// Twig-CS-Fixer and Symfony's console are PHP stubs in the fixture workspace.
function requirePhp() {
  if (require('node:child_process').spawnSync('php', ['-v']).error) throw new Skip('php is not installed');
}

async function typeText(text) {
  requireFocus();
  await vscode.commands.executeCommand('type', { text });
}

async function editorWith(content, offset) {
  const doc = await vscode.workspace.openTextDocument({ language: 'twig', content });
  const editor = await vscode.window.showTextDocument(doc);
  // `type` goes to whatever has focus: make sure it is this editor.
  await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
  editor.options = { insertSpaces: true, tabSize: 2 };
  const pos = doc.positionAt(offset ?? content.length);
  editor.selection = new vscode.Selection(pos, pos);
  return editor;
}

// The built-in HTML language server starts lazily: retry until it answers.
async function poll(fn, timeout = 15000, interval = 200) {
  const end = Date.now() + timeout;
  for (;;) {
    try {
      return await fn();
    } catch (e) {
      if (Date.now() > end) throw e;
      await new Promise((r) => setTimeout(r, interval));
    }
  }
}

const label = (item) => (typeof item.label === 'string' ? item.label : item.label.label);

async function completionItems(editor, triggerCharacter) {
  const list = await vscode.commands.executeCommand(
    'vscode.executeCompletionItemProvider', editor.document.uri, editor.selection.active, triggerCharacter);
  return list.items;
}

async function completionLabels(editor) {
  const list = await vscode.commands.executeCommand(
    'vscode.executeCompletionItemProvider', editor.document.uri, editor.selection.active);
  return list.items.map((i) => (typeof i.label === 'string' ? i.label : i.label.label));
}

// Resolves once the HTML server answers for this document (it outlines the HTML elements).
function htmlServerReady(editor) {
  return poll(async () => {
    const symbols = await vscode.commands.executeCommand(
      'vscode.executeDocumentSymbolProvider', editor.document.uri);
    assert.ok(symbols && symbols.length > 0, 'HTML server gave no document symbols');
  });
}

const tests = {
  async 'Enter between HTML tags indents and outdents'() {
    const editor = await editorWith('<div></div>', 5);
    await typeText('\n');
    assert.strictEqual(editor.document.getText(), '<div>\n  \n</div>');
  },
  async 'Enter between Twig block tags indents and outdents'() {
    const editor = await editorWith('{% if a %}{% endif %}', 10);
    await typeText('\n');
    assert.strictEqual(editor.document.getText(), '{% if a %}\n  \n{% endif %}');
  },
  async 'Typing {% auto-closes with %}'() {
    const editor = await editorWith('');
    await typeText('{');
    await typeText('%');
    assert.strictEqual(editor.document.getText(), '{% %}');
    assert.strictEqual(editor.selection.active.character, 2);
  },
  async 'Typing {{ and {# auto-close with a space'() {
    for (const [open, expected] of [['{', '{{ }}'], ['#', '{# #}']]) {
      const editor = await editorWith('');
      await typeText('{');
      await typeText(open);
      assert.strictEqual(editor.document.getText(), expected);
      assert.strictEqual(editor.selection.active.character, 2);
      await closeAll();
    }
  },
  async 'Enter after a short-form block does not indent'() {
    const editor = await editorWith("{% block title 'Home' %}");
    await typeText('\n');
    assert.strictEqual(editor.document.getText(), "{% block title 'Home' %}\n");
  },
  async 'emmet.includeLanguages maps twig to html, even with a user value'() {
    const emmet = vscode.workspace.getConfiguration('emmet');
    assert.strictEqual(emmet.get('includeLanguages').twig, 'html');
    await emmet.update('includeLanguages', { foo: 'bar' }, vscode.ConfigurationTarget.Global);
    const merged = vscode.workspace.getConfiguration('emmet').get('includeLanguages');
    await emmet.update('includeLanguages', undefined, vscode.ConfigurationTarget.Global);
    assert.deepStrictEqual(merged, { twig: 'html', foo: 'bar' });
  },
  async 'Emmet expands HTML abbreviations'() {
    requireFocus();
    const editor = await editorWith('ul>li');
    await vscode.commands.executeCommand('editor.emmet.action.expandAbbreviation');
    assert.match(editor.document.getText(), /^<ul>\s*<li><\/li>\s*<\/ul>$/);
  },
  async 'HTML completion works in Twig files'() {
    const editor = await editorWith('<div><');
    await poll(async () => assert.ok((await completionLabels(editor)).includes('span')));
  },
  async 'HTML attribute completion works after a Twig attribute value'() {
    const editor = await editorWith(`<a href="{{ path('home') }}" `);
    await poll(async () => assert.ok((await completionLabels(editor)).includes('class')));
  },
  async 'CSS completion works in <style>'() {
    const editor = await editorWith('<style>.a { backgr');
    await poll(async () => assert.ok((await completionLabels(editor)).includes('background-color')));
  },
  async 'HTML hover works on tags'() {
    const editor = await editorWith('<div></div>');
    await poll(async () => {
      const hovers = await vscode.commands.executeCommand(
        'vscode.executeHoverProvider', editor.document.uri, new vscode.Position(0, 2));
      assert.ok(hovers.length > 0);
    });
  },
  async 'Inserting > auto-closes the HTML tag'() {
    const editor = await editorWith('{% if a %}<section{% endif %}', 18);
    await htmlServerReady(editor);
    await editor.edit((b) => b.insert(editor.selection.active, '>'));
    await poll(async () => assert.strictEqual(
      editor.document.getText(), '{% if a %}<section></section>{% endif %}'), 5000);
  },
  async 'Formatting keeps Twig tags intact'() {
    const source = "<div>\n{% if user is defined %}\n<p class=\"{{ cls }}\">{{ user.name|upper }}</p>\n{% else %}\n<p>{{ 'none'|trans }}</p>\n{% endif %}\n</div>\n";
    const editor = await editorWith(source);
    const edits = await poll(async () => {
      const result = await vscode.commands.executeCommand(
        'vscode.executeFormatDocumentProvider', editor.document.uri, { insertSpaces: true, tabSize: 2 });
      assert.ok(result);
      return result;
    });
    const we = new vscode.WorkspaceEdit();
    we.set(editor.document.uri, edits);
    await vscode.workspace.applyEdit(we);
    const text = editor.document.getText();
    console.log('    formatted:\n' + text.replace(/^/gm, '      | '));
    for (const tag of ['{% if user is defined %}', '{{ cls }}', '{{ user.name|upper }}', '{% else %}', "{{ 'none'|trans }}", '{% endif %}']) {
      assert.ok(text.includes(tag), `lost ${tag}`);
    }
  },
  async 'Twig in <script> raises no false JavaScript errors'() {
    // Control: the HTML server reports JS errors for `html` documents in this harness. It does not
    // validate `twig` documents at all, so Twig in scripts never shows false JavaScript errors.
    const control = await vscode.workspace.openTextDocument({ language: 'html', content: '<script>\nconst = ;\n</script>\n' });
    const broken = await vscode.window.showTextDocument(control);
    await poll(async () => assert.ok(vscode.languages.getDiagnostics(broken.document.uri).length > 0, 'no JS validation at all'));
    await closeAll();
    const editor = await editorWith('<script>\nconst data = {{ data|json_encode|raw }};\n</script>\n');
    await htmlServerReady(editor);
    await new Promise((r) => setTimeout(r, 2000)); // let validation publish
    const errors = vscode.languages.getDiagnostics(editor.document.uri);
    assert.deepStrictEqual(errors.map((d) => d.message), []);
  },
  async 'Completes Twig tags with their end tag'() {
    const editor = await editorWith('{%  %}', 3);
    const items = await completionItems(editor);
    const item = items.find((i) => label(i) === 'if');
    assert.ok(item, 'no "if" item');
    assert.strictEqual(item.insertText.value, 'if $1 %}$0{% endif');
    assert.ok(items.some((i) => label(i) === 'extends'));
  },
  async 'Suggests the end tag of the open block first'() {
    const editor = await editorWith('{% for x in y %}{% if x %}{% e %}', 30);
    const end = (await completionItems(editor)).find((i) => i.preselect);
    assert.strictEqual(end && label(end), 'endif');
    await closeAll();
    const closed = await editorWith('{% if x %}{% e %}{% endif %}', 14);
    const items = await completionItems(closed);
    assert.ok(items.some((i) => label(i) === 'endif') && !items.some((i) => i.preselect), 'a second "endif" is suggested first');
  },
  async 'Completes filters, tests and functions'() {
    for (const [content, offset, expected] of [['{{ name| }}', 8, 'upper'], ['{% if a is  %}', 11, 'defined'], ['{{ ra }}', 5, 'range']]) {
      const editor = await editorWith(content, offset);
      assert.ok((await completionItems(editor)).some((i) => label(i) === expected), `${expected} missing in ${content}`);
      await closeAll();
    }
  },
  async 'A typed space only opens tag and test lists'() {
    const twigLabels = async (content, offset) => {
      const editor = await editorWith(content, offset);
      const names = (await completionItems(editor, ' ')).map(label);
      await closeAll();
      return names;
    };
    assert.ok((await twigLabels('{%  %}', 3)).includes('if'));
    assert.ok((await twigLabels('{% if a is  %}', 11)).includes('defined'));
    assert.ok(!(await twigLabels('{% for item  %}', 12)).includes('range'));
    assert.ok(!(await twigLabels('{{ name  }}', 8)).includes('range'));
  },
  async 'Hovers Twig filters'() {
    const editor = await editorWith('{{ name|upper }}');
    const hovers = await vscode.commands.executeCommand('vscode.executeHoverProvider', editor.document.uri, new vscode.Position(0, 10));
    const text = hovers.flatMap((h) => h.contents.map((c) => c.value ?? c)).join('\n');
    assert.match(text, /Uppercases a string/);
  },
  async 'Reports unclosed Twig tags'() {
    const editor = await editorWith('<div>{% if a %}</div>');
    await poll(async () => {
      const messages = vscode.languages.getDiagnostics(editor.document.uri).map((d) => d.message);
      assert.deepStrictEqual(messages, ['"if" tag is not closed: missing "endif".']);
    }, 5000);
  },
  async 'Shows Twig-CS-Fixer problems'() {
    requirePhp();
    const root = vscode.workspace.workspaceFolders[0].uri;
    const uri = vscode.Uri.joinPath(root, 'templates/page.html.twig');
    await vscode.window.showTextDocument(uri);
    await poll(async () => {
      const problems = vscode.languages.getDiagnostics(uri).filter((d) => d.source === 'twig-cs-fixer');
      assert.deepStrictEqual(problems.map((d) => [d.severity, d.message, d.code, d.range.start.line, d.range.start.character]), [
        [vscode.DiagnosticSeverity.Error, 'Expecting 1 whitespace: found 0.', 'DelimiterSpacing.After', 0, 3],
        [vscode.DiagnosticSeverity.Information, 'Checked page.html.twig.', undefined, 0, 0],
      ]);
    }, 10000);
  },
  async 'Outlines blocks and macros'() {
    const editor = await editorWith('{% block body %}{% if a %}{% block inner %}{% endblock %}{% endif %}{% endblock %}{% macro m() %}{% endmacro %}');
    const symbols = await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', editor.document.uri);
    const body = symbols.find((s) => s.name === 'body');
    assert.ok(body, 'no "body" symbol');
    assert.deepStrictEqual(body.children.map((c) => c.name), ['inner']);
    assert.ok(symbols.some((s) => s.name === 'm'));
  },
  async 'Completes the project filters from Symfony'() {
    requirePhp();
    const editor = await editorWith('{{ amount| }}', 10);
    // The console answers after activation: wait for its data.
    const item = await poll(async () => {
      const found = (await completionItems(editor)).find((i) => label(i) === 'price');
      assert.ok(found, 'no "price" filter');
      return found;
    });
    assert.strictEqual(item.detail, 'value|price(decimals = 0, decPoint = ".")');
  },
  async 'Completes Twig globals from Symfony'() {
    requirePhp();
    const editor = await editorWith('{{ si }}', 5);
    await poll(async () => assert.ok((await completionItems(editor)).some((i) => label(i) === 'site_name'), 'no "site_name" global'));
  },
  async 'Completes route names in path()'() {
    requirePhp();
    const editor = await editorWith("<a href=\"{{ path('') }}\">", 18);
    const route = await poll(async () => {
      const found = (await completionItems(editor, "'")).find((i) => label(i) === 'blog_show');
      assert.ok(found, 'no "blog_show" route');
      return found;
    });
    assert.strictEqual(route.detail, '/blog/{slug}/{page}');
  },
  async 'Shows the signature of path()'() {
    requirePhp();
    const editor = await editorWith("{{ path('home', ) }}", 16);
    const help = await poll(async () => {
      const found = await vscode.commands.executeCommand('vscode.executeSignatureHelpProvider', editor.document.uri, editor.selection.active, ',');
      assert.ok(found?.signatures.length, 'no signature');
      return found;
    });
    assert.strictEqual(help.signatures[0].label, 'path(name, parameters = [], relative = false)');
    assert.strictEqual(help.activeParameter, 1);
  },
  async 'Reruns the console when the project config changes'() {
    requirePhp();
    const file = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'config/e2e-routes.json');
    const editor = await editorWith("{{ path('') }}", 9);
    const hasRoute = async () => (await completionItems(editor, "'")).some((i) => label(i) === 'e2e_added');
    await poll(async () => assert.ok((await completionItems(editor, "'")).some((i) => label(i) === 'blog_show'), 'no routes yet'));
    try {
      await vscode.workspace.fs.writeFile(file, Buffer.from(JSON.stringify({ e2e_added: { path: '/added', method: 'GET' } })));
      await poll(async () => assert.ok(await hasRoute(), 'the new route did not show up'));
    } finally {
      await vscode.workspace.fs.delete(vscode.Uri.joinPath(file, '..'), { recursive: true });
    }
    await poll(async () => assert.ok(!(await hasRoute()), 'the removed route is still there'));
  },
  async 'Retries a failed console while a Twig file is edited'() {
    requirePhp();
    const root = vscode.workspace.workspaceFolders[0].uri;
    const down = vscode.Uri.joinPath(root, 'e2e-console-down');
    const file = vscode.Uri.joinPath(root, 'config/e2e-routes.json');
    const editor = await editorWith("{{ path('') }}", 9);
    const hasRoute = async () => (await completionItems(editor, "'")).some((i) => label(i) === 'e2e_retried');
    try {
      await vscode.workspace.fs.writeFile(down, Buffer.from(''));
      await vscode.workspace.fs.writeFile(file, Buffer.from(JSON.stringify({ e2e_retried: { path: '/retried', method: 'GET' } })));
      // Both commands ran and failed.
      await poll(async () => assert.ok((await vscode.workspace.fs.stat(down)).size >= 2, 'the console did not run'));
      await new Promise((r) => setTimeout(r, 2000)); // no run left from the file changes
      assert.ok(!(await hasRoute()), 'the console did not fail');
      await vscode.workspace.fs.delete(down);
      // Only the cursor moves from here: no watched file changes.
      await poll(async () => {
        const pos = editor.document.positionAt(editor.selection.active.character === 9 ? 8 : 9);
        editor.selection = new vscode.Selection(pos, pos);
        assert.ok(pos.character === 9 && (await hasRoute()), 'the console did not run again');
      }, 30000);
    } finally {
      await vscode.workspace.fs.delete(down).then(undefined, () => {});
      await vscode.workspace.fs.delete(vscode.Uri.joinPath(file, '..'), { recursive: true });
    }
    await poll(async () => assert.ok(!(await hasRoute()), 'the removed route is still there'));
  },
  async 'Lets a console run end before the next one starts'() {
    requirePhp();
    const root = vscode.workspace.workspaceFolders[0].uri;
    const slow = vscode.Uri.joinPath(root, 'e2e-console-slow');
    const file = vscode.Uri.joinPath(root, 'config/e2e-routes.json');
    const editor = await editorWith("{{ path('') }}", 9);
    const hasRoute = async (name) => (await completionItems(editor, "'")).some((i) => label(i) === name);
    const runs = async () => Buffer.from(await vscode.workspace.fs.readFile(slow)).toString().trim();
    const writeRoute = (name) => vscode.workspace.fs.writeFile(file, Buffer.from(JSON.stringify({ [name]: { path: '/slow', method: 'GET' } })));
    try {
      await vscode.workspace.fs.writeFile(slow, Buffer.from(''));
      await writeRoute('e2e_first');
      await poll(async () => assert.strictEqual(await runs(), 'start'));
      await writeRoute('e2e_second'); // its run is due while the first one sleeps
      await poll(async () => assert.strictEqual(await runs(), 'start end start end'), 20000);
      await poll(async () => assert.ok(await hasRoute('e2e_second'), 'the last change was not read'));
    } finally {
      await vscode.workspace.fs.delete(slow);
      await vscode.workspace.fs.delete(vscode.Uri.joinPath(file, '..'), { recursive: true });
    }
    await poll(async () => assert.ok(!(await hasRoute('e2e_second')), 'the removed route is still there'));
  },
  async 'Goes to @Namespace templates'() {
    requirePhp();
    const editor = await editorWith("{% include '@Admin/dashboard/index.html.twig' %}", 20);
    await poll(async () => {
      const definitions = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', editor.document.uri, editor.selection.active);
      assert.deepStrictEqual(definitions.map((d) => vscode.workspace.asRelativePath(d.targetUri ?? d.uri)), ['lib/admin/templates/dashboard/index.html.twig']);
    });
  },
  async 'Goes to templates and parent blocks'() {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const page = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'templates/page.html.twig'));
    await vscode.window.showTextDocument(page);
    const definitions = async (line, character) => (await vscode.commands.executeCommand(
      'vscode.executeDefinitionProvider', page.uri, new vscode.Position(line, character)))
      .map((d) => [vscode.workspace.asRelativePath(d.targetUri ?? d.uri), (d.targetRange ?? d.range).start.line]);
    assert.deepStrictEqual(await definitions(0, 15), [['templates/layout.html.twig', 0]]);
    assert.deepStrictEqual(await definitions(3, 20), [['templates/partials/card.html.twig', 0]]);
    // `body` is not in layout.html.twig: it comes from base.html.twig, two levels up.
    assert.deepStrictEqual(await definitions(2, 11), [['templates/base.html.twig', 3]]);
    // Opening the parents would run Twig-CS-Fixer on them.
    assert.ok(!vscode.workspace.textDocuments.some((d) => d.uri.path.endsWith('/templates/base.html.twig')), 'the parent template was opened');
  },
  async 'Completes, hovers and goes to PHP attributes of typed variables (Intelephense)'() {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'templates/user.html.twig'));
    await vscode.window.showTextDocument(doc);
    const after = (text) => doc.positionAt(doc.getText().indexOf(text) + text.length);
    const labels = async (text) => (await vscode.commands.executeCommand(
      'vscode.executeCompletionItemProvider', doc.uri, after(text), '.')).items.map(label);

    // Intelephense indexes the workspace first; requests every 200 ms keep it from indexing.
    const user = await poll(async () => {
      const names = await labels('{{ user.');
      assert.ok(names.includes('email'), `no "email" in ${names}`);
      return names;
    }, 60000, 2000);
    for (const name of ['fullName', 'getFullName', 'admin', 'address', 'orders', 'hasRole', 'createdAt', 'updatedAt']) assert.ok(user.includes(name), `no "${name}"`);
    assert.ok(!user.includes('password'), 'private property completed');
    const hasRole = (await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', doc.uri, after('{{ user.'), '.'))
      .items.find((i) => label(i) === 'hasRole');
    assert.strictEqual(hasRole.insertText.value, 'hasRole($0)');
    assert.ok((await labels('{{ user.address.')).includes('city'), 'chained attribute');
    assert.ok((await labels('{{ order.')).includes('reference'), 'for loop element');

    const hovers = await vscode.commands.executeCommand('vscode.executeHoverProvider', doc.uri, after('{{ user.em'));
    assert.match(hovers.flatMap((h) => h.contents.map((c) => c.value ?? c)).join('\n'), /public string \$email/);

    const [definition] = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', doc.uri, after('{{ user.full'));
    assert.deepStrictEqual(
      [vscode.workspace.asRelativePath(definition.targetUri ?? definition.uri), (definition.targetRange ?? definition.range).start.line],
      ['src/Entity/User.php', 17],
    );
  },
  async 'Types template variables from the controllers that render them (Intelephense)'() {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = async (file) => {
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'templates/user', file));
      await vscode.window.showTextDocument(doc);
      return doc;
    };
    const after = (doc, text) => doc.positionAt(doc.getText().indexOf(text) + text.length);
    const labels = async (doc, text) => (await vscode.commands.executeCommand(
      'vscode.executeCompletionItemProvider', doc.uri, after(doc, text), '.')).items.map(label);
    const has = (doc, text, ...names) => poll(async () => {
      const found = await labels(doc, text);
      for (const name of names) assert.ok(found.includes(name), `no "${name}" after "${text}" in ${doc.fileName}: ${found}`);
      return found;
    }, 60000, 2000);

    // UserController renders profile.html.twig with a User, and with an Admin: members of both.
    const profile = await open('profile.html.twig');
    const user = await has(profile, '{{ user.', 'fullName', 'permissions', 'email');
    assert.strictEqual(user.filter((n) => n === 'email').length, 1, '"email" listed twice');
    const hovers = await vscode.commands.executeCommand('vscode.executeHoverProvider', profile.uri, after(profile, '{{ us'));
    const hover = hovers.flatMap((h) => h.contents.map((c) => c.value ?? c)).join('\n');
    assert.match(hover, /\\App\\Entity\\User user/);
    assert.match(hover, /\\App\\Entity\\Admin user/);

    // {% types %} overrides the controller's type.
    const settings = await open('settings.html.twig');
    const city = await has(settings, '{{ user.', 'city');
    assert.ok(!city.includes('email'), 'the controller type is used despite {% types %}');

    // #[Template] method; a docblock type (Collection<int, Order>) relative to User's file.
    const address = await open('address.html.twig');
    await has(address, '{{ address.', 'city');
    await has(address, '{{ order.', 'reference');
    // `new Order(…)`: the class, not its constructor's `void`.
    await has(address, '{{ latest.', 'reference');

    // The partial gets `member` from `include … with`, and the including template's `user`.
    const details = await open('_details.html.twig');
    await has(details, '{{ member.', 'fullName', 'permissions');
    await has(details, '{{ user.', 'fullName');
  },
  async 'Reads other controllers when the console setting changes (Intelephense)'() {
    const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'templates/report/show.html.twig');
    const editor = await vscode.window.showTextDocument(uri);
    editor.selection = new vscode.Selection(0, 12, 0, 12); // after `order.`
    const typed = async () => (await completionItems(editor, '.')).some((i) => label(i) === 'reference');
    const settings = vscode.workspace.getConfiguration('twigIntellisense');
    assert.ok(!(await typed()), 'app/src is read with the default console');
    try {
      await settings.update('symfony.console', 'app/bin/console', vscode.ConfigurationTarget.Global);
      await poll(async () => assert.ok(await typed(), 'app/src was not read'), 60000, 2000);
    } finally {
      await settings.update('symfony.console', undefined, vscode.ConfigurationTarget.Global);
    }
    await poll(async () => assert.ok(!(await typed()), 'app/src is still used'));
  },
};

exports.run = async () => {
  let failed = 0;
  let skipped = 0;
  for (const [name, fn] of Object.entries(tests)) {
    try {
      await fn();
      console.log(`  ✓ ${name}`);
    } catch (e) {
      if (e instanceof Skip) {
        skipped++;
        console.log(`  - ${name} (skipped: ${e.message})`);
      } else {
        failed++;
        console.log(`  ✗ ${name}\n    ${e.message.replace(/\n/g, '\n    ')}`);
      }
    }
    await closeAll();
  }
  if (skipped) console.log(`  ${skipped} test(s) skipped`);
  if (failed) throw new Error(`${failed} e2e test(s) failed`);
};
