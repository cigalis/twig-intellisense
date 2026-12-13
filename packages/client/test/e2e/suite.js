const assert = require('node:assert');
const vscode = require('vscode');

async function editorWith(content, offset) {
  const doc = await vscode.workspace.openTextDocument({ language: 'twig', content });
  const editor = await vscode.window.showTextDocument(doc);
  editor.options = { insertSpaces: true, tabSize: 2 };
  const pos = doc.positionAt(offset ?? content.length);
  editor.selection = new vscode.Selection(pos, pos);
  return editor;
}

const tests = {
  async 'Enter between HTML tags indents and outdents'() {
    const editor = await editorWith('<div></div>', 5);
    await vscode.commands.executeCommand('type', { text: '\n' });
    assert.strictEqual(editor.document.getText(), '<div>\n  \n</div>');
  },
  async 'Enter between Twig block tags indents and outdents'() {
    const editor = await editorWith('{% if a %}{% endif %}', 10);
    await vscode.commands.executeCommand('type', { text: '\n' });
    assert.strictEqual(editor.document.getText(), '{% if a %}\n  \n{% endif %}');
  },
  async 'Typing {% auto-closes with %}'() {
    const editor = await editorWith('');
    await vscode.commands.executeCommand('type', { text: '{' });
    await vscode.commands.executeCommand('type', { text: '%' });
    assert.strictEqual(editor.document.getText(), '{% %}');
    assert.strictEqual(editor.selection.active.character, 2);
  },
  async 'Typing {{ and {# auto-close with a space'() {
    for (const [open, expected] of [['{', '{{ }}'], ['#', '{# #}']]) {
      const editor = await editorWith('');
      await vscode.commands.executeCommand('type', { text: '{' });
      await vscode.commands.executeCommand('type', { text: open });
      assert.strictEqual(editor.document.getText(), expected);
      assert.strictEqual(editor.selection.active.character, 2);
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    }
  },
  async 'Enter after a short-form block does not indent'() {
    const editor = await editorWith("{% block title 'Home' %}");
    await vscode.commands.executeCommand('type', { text: '\n' });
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
    const editor = await editorWith('ul>li');
    await vscode.commands.executeCommand('editor.emmet.action.expandAbbreviation');
    assert.match(editor.document.getText(), /^<ul>\s*<li><\/li>\s*<\/ul>$/);
  },
};

exports.run = async () => {
  let failed = 0;
  for (const [name, fn] of Object.entries(tests)) {
    try {
      await fn();
      console.log(`  ✓ ${name}`);
    } catch (e) {
      failed++;
      console.log(`  ✗ ${name}\n    ${e.message.replace(/\n/g, '\n    ')}`);
    }
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  }
  if (failed) throw new Error(`${failed} e2e test(s) failed`);
};
