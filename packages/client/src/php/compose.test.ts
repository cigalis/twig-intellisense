import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type ComposeConfig, guessByName, mountingServices, phpCommand } from './compose.ts';

const composePhpCommand = (config: ComposeConfig, root: string, sep: string) => {
  const pick = guessByName(mountingServices(config, root, sep));
  return pick && phpCommand(pick);
};

const bind = (source: string, target: string) => ({ type: 'bind', source, target });

test('picks the PHP service that mounts the project', () => {
  const config = {
    services: {
      nginx: { image: 'nginx:alpine', volumes: [bind('/p/public', '/var/www/html/public')] },
      database: { image: 'postgres', volumes: [{ type: 'volume', target: '/var/lib/postgresql/data' }] },
      php: { image: 'app-php', volumes: [bind('/p', '/app')] },
    },
  };
  assert.deepEqual(composePhpCommand(config, '/p', '/'), ['docker', 'compose', 'exec', '-T', '-w', '/app', 'php', 'php']);
});

test('follows a mount of a parent folder', () => {
  const config = { services: { app: { image: 'my-app', volumes: [bind('/work', '/srv')] } } };
  assert.deepEqual(composePhpCommand(config, '/work/site', '/'), ['docker', 'compose', 'exec', '-T', '-w', '/srv/site', 'app', 'php']);
});

test('prefers the service named php among several PHP services', () => {
  const config = {
    services: {
      worker: { image: 'app-php', volumes: [bind('/p', '/app')] },
      php: { image: 'app-php', volumes: [bind('/p', '/app')] },
    },
  };
  assert.equal(composePhpCommand(config, '/p', '/')?.[6], 'php');
});

test('gives up without a clear choice', () => {
  const two = { services: { app: { volumes: [bind('/p', '/app')] }, node: { volumes: [bind('/p', '/app')] } } };
  assert.equal(composePhpCommand(two, '/p', '/'), undefined);
  assert.equal(composePhpCommand({ services: { php: { volumes: [bind('/other', '/app')] } } }, '/p', '/'), undefined);
  assert.equal(composePhpCommand({}, '/p', '/'), undefined);
});

test('handles Windows paths', () => {
  const config = { services: { php: { volumes: [bind('C:\\work', '/app')] } } };
  assert.deepEqual(composePhpCommand(config, 'C:\\work\\site', '\\')?.slice(4, 6), ['-w', '/app/site']);
  assert.equal(composePhpCommand(config, 'D:\\site', '\\'), undefined);
});

test('lists every service that mounts the project, PHP-named first', () => {
  const config = {
    services: {
      nginx: { image: 'nginx', volumes: [bind('/p', '/var/www/html')] },
      app: { image: 'project-app', volumes: [bind('/p', '/var/www/html')] },
      cli: { image: 'php:8.4-cli', volumes: [bind('/p', '/srv')] },
    },
  };
  assert.deepEqual(mountingServices(config, '/p', '/').map((c) => c.service), ['cli', 'nginx', 'app']);
  assert.equal(guessByName(mountingServices({ services: { nginx: config.services.nginx, app: config.services.app } }, '/p', '/')), undefined);
});
