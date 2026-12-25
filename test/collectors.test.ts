import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { installationOrigin, installCommands } from '../src/install.ts';

const windows = process.platform === 'win32';
const shell = windows ? 'powershell.exe' : 'pwsh';
const fixtures = resolve('test/fixtures/transcripts');
const expected = JSON.parse(readFileSync('test/fixtures/expected.json', 'utf8'));
const installer = resolve('collector-dist/install.sh');
const run = promisify(execFile);

// Fixed historical dates keep both previews byte-for-byte comparable after parsing.
test('Python preview filters, hashes, merges and exposes only allowed fields', () => {
  const output = execFileSync(windows ? 'python' : 'python3', ['-I', 'collector/posix/collector.py', '--json', '--days', '30000', '--projects-dir', fixtures]);
  assert.deepEqual(JSON.parse(output.toString()), expected);
});

test('PowerShell preview matches Python fixtures', {
  skip: !windows && !!spawnSync(shell, ['-NoProfile', '-Command', 'exit']).error && 'pwsh not installed',
}, () => {
  const output = execFileSync(shell, ['-NoProfile', '-NonInteractive', '-File', resolve('collector/windows/collector.ps1'), '-Json', '-Days', '30000', '-ProjectsDir', fixtures]);
  assert.deepEqual(JSON.parse(output.toString()), expected);
});

test('bundles preserve source payloads and platform line endings', () => {
  const batch = readFileSync('collector-dist/install.cmd', 'utf8');
  assert.doesNotMatch(batch, /(?<!\r)\n/);
  const text = batch.replaceAll('\r\n', '\n');
  const [prefix, script] = text.split('\n# COLLECTOR_PAYLOAD\n');
  const source = (file: string) => readFileSync('collector/' + file, 'utf8').replaceAll('\r\n', '\n').trimEnd();
  assert.equal(prefix?.split('\n:POWERSHELL_INSTALLER\n')[1], source('windows/installer.ps1'));
  assert.equal(script?.trimEnd(), source('windows/collector.ps1'));
  const unix = readFileSync(installer, 'utf8');
  assert.doesNotMatch(unix, /\r/);
  assert.equal(unix.split('\n# COLLECTOR_PAYLOAD\n')[1]?.trimEnd(), source('posix/collector.py'));
});

test('installation origins require HTTPS or local HTTP and a clean origin', () => {
  for (const url of ['http://example.org', 'http://172.32.0.1', 'https://example.org/p', 'https://me@example.org']) {
    assert.throws(() => installationOrigin(url));
  }
  for (const url of ['https://example.org', 'http://192.168.1.10:8086', 'http://[::1]', 'http://localhost:8086']) {
    assert.equal(installationOrigin(url + '/'), url);
  }
});

test('temporary install, preview, failed batch, retry and incremental sync', { skip: windows }, async t => {
  const home = mkdtempSync(join(tmpdir(), 'usage-test-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const directory = join(home, process.platform === 'darwin' ? 'Library/Application Support/ClaudeUsageDashboard' : '.local/share/claude-usage-dashboard');
  const state = join(directory, 'state.json');
  const uploads: number[] = [];
  const server = createServer(async (req, res) => {
    assert.equal(req.url, '/api/ingest/samples');
    assert.equal(req.headers.authorization, 'Bearer fixture-token');
    let body = '';
    for await (const chunk of req) body += chunk;
    const payload = JSON.parse(body);
    assert.deepEqual(Object.keys(payload), ['samples']);
    assert.deepEqual(Object.keys(payload.samples[0]).sort(), Object.keys(expected[0]).sort());
    uploads.push(payload.samples.length);
    res.writeHead(uploads.length === 2 ? 307 : 200, { Location: '/not-allowed' }).end('{}');
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.close(); });
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const url = `http://127.0.0.1:${addr.port}`;
  const env = { ...process.env, HOME: home, CLAUDE_USAGE_URL: url, CLAUDE_USAGE_TOKEN: 'fixture-token', CLAUDE_CONFIG_DIR: join(home, 'claude') };
  const bash = (...args: string[]) => run('bash', [installer, ...args], { env });
  await assert.rejects(bash('--no-schedule', '--url', 'http://example.org'));
  await bash('--no-schedule');
  assert.equal(statSync(join(directory, 'config.json')).mode & 0o777, 0o600);
  assert.match((await bash('--status')).stdout, /Schedule: none/);
  assert.deepEqual(JSON.parse((await bash('--run', '--json', '--projects-dir', fixtures, '--days', '30000')).stdout), expected);
  assert.ok(!existsSync(state));
  const projects = join(env.CLAUDE_CONFIG_DIR, 'projects');
  mkdirSync(projects, { recursive: true });
  const sample = (id: number, delta = 0) => JSON.stringify({ type: 'assistant', timestamp: new Date(Date.now() + delta).toISOString(), message: { id: String(id), usage: { input_tokens: 10 } } });
  writeFileSync(join(projects, 'session.jsonl'), [...Array.from({ length: 501 }, (_, i) => sample(i)), sample(502, -8 * 86400000), sample(503, 15 * 60000)].join('\n'));
  await assert.rejects(bash('--run'), /307/);
  assert.ok(!existsSync(state));
  await bash('--run');
  assert.ok(existsSync(state));
  await bash('--run');
  assert.deepEqual(uploads, [500, 1, 500, 1]);
  writeFileSync(state, '{broken');
  await bash('--run');
  await bash('--run', '--full');
  assert.deepEqual(uploads, [500, 1, 500, 1, 500, 1, 500, 1]);
  await bash('--uninstall');
  assert.ok(!existsSync(directory));
  const { unix } = installCommands(url, 'fixture-token');
  execFileSync('bash', ['-n', '-c', unix]);
});
