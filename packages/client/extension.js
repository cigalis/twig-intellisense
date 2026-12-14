const vscode = require('vscode');

// The built-in HTML extension only activates on HTML/Handlebars files; start it for Twig too,
// so the `htmlLanguageParticipants` contribution makes its server handle `twig` documents.
exports.activate = () => vscode.extensions.getExtension('vscode.html-language-features')?.activate();
