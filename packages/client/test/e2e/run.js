const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { downloadAndUnzipVSCode, resolveCliArgsFromVSCodeExecutablePath, runTests } = require('@vscode/test-electron');

// PHP knowledge for typed Twig variables comes from Intelephense. Pinned: its hover format is parsed.
const INTELEPHENSE = 'bmewburn.vscode-intelephense-client@1.18.5';

(async () => {
  const vscodeExecutablePath = await downloadAndUnzipVSCode();
  // An extensions folder of our own: only Intelephense, never the user's extensions.
  const extensionsDir = path.resolve(__dirname, '../../.vscode-test/extensions');
  if (!fs.existsSync(path.join(extensionsDir, INTELEPHENSE.replace('@', '-')))) {
    const [cli] = resolveCliArgsFromVSCodeExecutablePath(vscodeExecutablePath, { reuseMachineInstall: true });
    // `--no-sandbox` and a user data dir let the CLI run as root, in Docker.
    const userDataDir = path.join(os.tmpdir(), 'twig-e2e-cli');
    const args = ['--no-sandbox', `--user-data-dir=${userDataDir}`, `--extensions-dir=${extensionsDir}`, '--install-extension', INTELEPHENSE];
    if (spawnSync(cli, args, { stdio: 'inherit', shell: process.platform === 'win32' }).status !== 0) throw new Error('Could not install Intelephense');
  }
  await runTests({
    vscodeExecutablePath,
    extensionDevelopmentPath: path.resolve(__dirname, '../..'),
    extensionTestsPath: path.resolve(__dirname, 'suite.js'),
    // A short user-data dir keeps VS Code's IPC socket path under the Unix length limit.
    launchArgs: [path.resolve(__dirname, '../fixtures/workspace'), `--extensions-dir=${extensionsDir}`, '--skip-welcome', '--disable-workspace-trust', `--user-data-dir=${path.join(os.tmpdir(), 'twig-e2e')}`],
  });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
