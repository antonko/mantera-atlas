import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const image = process.env.ATLAS_VERIFY_IMAGE ?? 'atlas:bootstrap';
const docker = (args) =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    env: runtimeEnv,
  });
const url = new URL(process.env.TEST_DATABASE_URL ?? '');
assert.equal(url.pathname, '/atlas_test');
assert.equal(url.username, 'atlas_test_owner');
url.hostname = 'db';
const runtimeEnv = {
  ...process.env,
  DATABASE_URL: url.toString(),
  APP_ENV: 'production',
};
const db = docker(['compose', 'ps', '-q', 'db']).trim();
assert.ok(db);
const info = JSON.parse(docker(['inspect', db]))[0];
const network = Object.keys(info.NetworkSettings.Networks)[0];
const common = [
  '--rm',
  '--read-only',
  '--network',
  network,
  '-e',
  'DATABASE_URL',
  '-e',
  'APP_ENV',
];
for (let i = 0; i < 2; i++)
  docker(['run', ...common, image, 'dist/db-cli.cjs', 'migrate']);
const name = `atlas-runner-verify-${process.pid}`;
let started = false;
try {
  docker([
    'run',
    '-d',
    ...common,
    '--name',
    name,
    '-p',
    '127.0.0.1:3001:3000',
    image,
  ]);
  started = true;
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch('http://127.0.0.1:3001/api/health');
      if (response.ok) break;
    } catch {
      /* Server may still be starting. */
    }
    if (attempt === 39) throw new Error('RUNNER_NOT_READY');
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const page = await fetch('http://127.0.0.1:3001');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('cache-control') ?? '', /private/);
  assert.match(page.headers.get('cache-control') ?? '', /no-store/);
  const html = await page.text();
  assert.equal(new URL(page.url).pathname, '/login');
  assert.ok(html.includes('Вход в Atlas'));
  for (const method of ['GET', 'POST', 'DELETE']) {
    const mcp = await fetch('http://127.0.0.1:3001/api/mcp', { method });
    assert.equal(mcp.status, 401);
    assert.match(mcp.headers.get('www-authenticate') ?? '', /Bearer/);
  }
  const css = html.match(/href="([^"]+\.css[^"]*)"/);
  assert.ok(css);
  assert.equal(
    (
      await fetch(
        new URL(css[1].replaceAll('&amp;', '&'), 'http://127.0.0.1:3001'),
      )
    ).status,
    200,
  );
  docker([
    'exec',
    name,
    '/nodejs/bin/node',
    '-e',
    'process.exit(process.getuid() === 0 ? 1 : 0)',
  ]);
  docker([
    'exec',
    name,
    '/nodejs/bin/node',
    '-e',
    "const fs=require('fs');for(const p of ['/bin/sh','node_modules/typescript','node_modules/vitest','node_modules/drizzle-kit','dist/db-reset.cjs','scripts/docker/oidc.json','.env'])if(fs.existsSync(p))process.exit(1)",
  ]);
  assert.doesNotMatch(docker(['logs', name]), /EROFS/);
  console.log(
    'PASS: read-only distroless runner migrates twice, serves HTTP page/health/static assets, runs non-root, has no shell/dev tools/secrets',
  );
} finally {
  if (started) docker(['stop', name]);
}
