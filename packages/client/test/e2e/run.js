const os = require('node:os');
const path = require('node:path');
const { runTests } = require('@vscode/test-electron');

runTests({
  extensionDevelopmentPath: path.resolve(__dirname, '../..'),
  extensionTestsPath: path.resolve(__dirname, 'suite.js'),
  // A short user-data dir keeps VS Code's IPC socket path under the Unix length limit.
  launchArgs: [path.resolve(__dirname, '../fixtures/workspace'), '--disable-extensions', '--skip-welcome', '--disable-workspace-trust', `--user-data-dir=${path.join(os.tmpdir(), 'twig-e2e')}`],
}).catch(() => process.exit(1));
