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
async function poll(fn, timeout = 15000) {
  const end = Date.now() + timeout;
  for (;;) {
    try {
      return await fn();
    } catch (e) {
      if (Date.now() > end) throw e;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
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
