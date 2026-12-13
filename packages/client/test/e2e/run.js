const path = require('node:path');
const { runTests } = require('@vscode/test-electron');

runTests({
  extensionDevelopmentPath: path.resolve(__dirname, '../..'),
  extensionTestsPath: path.resolve(__dirname, 'suite.js'),
  launchArgs: ['--disable-extensions', '--skip-welcome'],
}).catch(() => process.exit(1));
