import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { createApp } from '../src/app.ts';
import { DashboardSessions, hashToken } from '../src/auth.ts';
import { loadConfig } from '../src/config.ts';
import { migrate, openDatabase } from '../src/db.ts';
import { seedPricing } from '../src/pricing.ts';
import { MAX_BODY_BYTES, MAX_SAMPLES_PER_REQUEST } from '../src/routes/ingest.ts';
import { Store, type MemberStats, type ModelStats, type SeriesPoint, type Summary } from '../src/store.ts';
import type { Member, PriceRow, SampleInput } from '../src/types.ts';

const ingestPath = '/api/ingest/samples';
const price: PriceRow = { model: 'test-model', input: 1, output: 2, cacheRead: 3, cacheWrite: 4 };

function sample(key: number, overrides: Partial<SampleInput> = {}): SampleInput {
  return {
    sampleKey: key.toString(16).padStart(64, '0'),
    sessionKey: 'a'.repeat(64),
    occurredAt: '2026-01-03T18:30:00Z',
    model: price.model,
    inputTokens: 10,
    outputTokens: 20,
    cacheReadTokens: 30,
    cacheWriteTokens: 40,
    ...overrides,
  };
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  token?: string;
  cookie?: string;
  status?: number;
}

type Issued = { member: Member; token: string };

function server(t: TestContext, password: string | null = null) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  migrate(db);
  const store = new Store(db);
  const { publicDir, collectorDistDir, projectRoot, pricingSeedPath } = loadConfig({});
  seedPricing(store, pricingSeedPath);
  const app = createApp({
    store, sessions: new DashboardSessions(password), publicUrl: 'http://localhost:8086', publicDir, collectorDistDir, pricingSeedPath,
    chartJsPath: join(projectRoot, 'node_modules', 'chart.js', 'dist', 'chart.umd.js'),
  });

  async function api<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
    const { method = 'GET', body, token, cookie, status = 200 } = options;
    const headers = new Headers();
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    if (token) headers.set('Authorization', `Bearer ${token}`);
    if (cookie) headers.set('Cookie', cookie);
    const response = await app.request(path, {
      method, headers, body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    const data = await response.json();
    const error = data && typeof data === 'object' && 'error' in data ? data.error : undefined;
    assert.equal(response.status, status, `${method} ${path}: ${response.status} ${error ?? ''}`);
    if (status >= 400) assert.equal(typeof error, 'string');
    return data as T;
  }

  const create = (name: string, cookie?: string) =>
    api<Issued>('/api/members', { method: 'POST', body: { name }, cookie, status: 201 });
  async function upload(token: string, samples: SampleInput[]) {
    const result = await api(ingestPath, { method: 'POST', token, body: { samples } });
    assert.deepEqual(result, { accepted: samples.length });
  }
  return { db, app, api, create, upload };
}

test('install commands use the configured origin and downloads are accessible before login', async (t) => {
  const { app } = server(t, 'private');
  for (const name of ['install.cmd', 'install.sh']) {
    const response = await app.request('/download/' + name);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /# COLLECTOR_PAYLOAD/);
  }
  assert.equal((await app.request('/download/config.json')).status, 404);
  const { api } = server(t);
  const issued = await api<Issued & { commands: Record<'unix' | 'windows', string> }>('/api/members', {
    method: 'POST', body: { name: 'Installer' }, status: 201,
  });
  for (const command of Object.values(issued.commands)) {
    assert.ok(command.includes(issued.token));
    assert.ok(command.includes('http://localhost:8086/download/install.'));
  }
  assert.ok(!JSON.stringify(await api('/api/members')).includes(issued.token));
});

test('member model breakdown is scoped, and removed prices stay removed on restart', async (t) => {
  const { api, create, db, upload } = server(t);
  const first = await create('First');
  const other = await create('Other');
  await upload(first.token, [sample(1)]);
  await upload(other.token, [sample(2, { model: 'other' })]);
  const { models } = await api<{ models: ModelStats[] }>(`/api/stats/models?memberId=${first.member.id}`);
  assert.deepEqual(models.map(row => row.model), [price.model]);
  await api('/api/pricing', { method: 'PUT', body: { models: [price] } });
  seedPricing(new Store(db), loadConfig({}).pricingSeedPath);
  assert.deepEqual(await api('/api/pricing'), { models: [price] });
});

test('open dashboard needs no cookie but ingest still requires an install token', async (t) => {
  const { api } = server(t);
  assert.deepEqual(await api('/api/auth'), { passwordProtected: false, loggedIn: true });
  assert.deepEqual(await api('/api/members'), { members: [] });
  await api('/api/stats/summary');
  await api(ingestPath, { method: 'POST', body: { samples: [sample(1)] }, status: 401 });
});

test('protected dashboard separates login sessions from collector authorization and invalidates logout', async (t) => {
  const password = 'test-password';
  const { app, api, create, upload } = server(t, password);
  assert.deepEqual(await api('/api/health'), { ok: true });
  assert.deepEqual(await api('/api/auth'), { passwordProtected: true, loggedIn: false });
  for (const path of ['/api/members', '/api/stats/summary', '/api/pricing', '/api/settings']) {
    await api(path, { status: 401 });
  }
  await api('/api/members', { method: 'POST', body: { name: 'Denied' }, status: 401 });
  await api('/api/login', { method: 'POST', body: { password: 'incorrect' }, status: 401 });
  const login = await app.request('/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }),
  });
  assert.equal(login.status, 200);
  const setCookie = login.headers.get('set-cookie');
  assert.ok(setCookie);
  assert.match(setCookie, /HttpOnly/i);
  const [cookie] = setCookie.split(';');
  assert.ok(cookie);
  assert.deepEqual(await api('/api/auth', { cookie }), { passwordProtected: true, loggedIn: true });
  const { token } = await create('Alice', cookie);
  await api(ingestPath, { method: 'POST', cookie, body: { samples: [sample(1)] }, status: 401 });
  await api('/api/logout', { method: 'POST', cookie });
  await api('/api/members', { cookie, status: 401 });
  await api('/api/members', { token, status: 401 });
  await upload(token, [sample(1)]);
});

test('members can be created, listed and renamed without exposing token material', async (t) => {
  const { api, create, db } = server(t);
  await api('/api/members', { method: 'POST', body: { name: '   ' }, status: 400 });
  const { member, token } = await create('  Alice  ');
  assert.equal(member.name, 'Alice');
  assert.equal(member.lastSyncAt, null);
  assert.equal(member.revokedAt, null);
  assert.deepEqual(Object.keys(member).sort(), ['createdAt', 'id', 'lastSyncAt', 'name', 'revokedAt']);
  const row = db.prepare('SELECT token_hash FROM members WHERE id = ?').get(member.id) as { token_hash: string };
  assert.equal(row.token_hash, hashToken(token));
  const renamed = { ...member, name: 'Bob' };
  const patch = { method: 'PATCH', body: { name: ' Bob ' } };
  assert.deepEqual(await api(`/api/members/${member.id}`, patch), { member: renamed });
  await api(`/api/members/${member.id}`, { method: 'PATCH', body: { name: 'a'.repeat(81) }, status: 400 });
  await api('/api/members/not-an-id', { ...patch, status: 404 });
  await api('/api/members/9999/rotate', { method: 'POST', status: 404 });
  assert.deepEqual(await api('/api/members'), { members: [renamed] });
});

test('wrong, revoked and superseded tokens cannot ingest; rotation reactivates a revoked member', async (t) => {
  const { api, create, upload } = server(t);
  const { member, token } = await create('Alice');
  const path = `/api/members/${member.id}`;
  const reject = (token: string) => api(ingestPath, { method: 'POST', token, body: { samples: [sample(2)] }, status: 401 });
  await reject('wrong-token');
  await upload(token, [sample(1)]);
  const revoked = await api<{ member: Member }>(`${path}/revoke`, { method: 'POST' });
  assert.ok(revoked.member.revokedAt);
  assert.ok(revoked.member.lastSyncAt);
  await reject(token);
  const rotated = await api<Issued>(`${path}/rotate`, { method: 'POST' });
  assert.notEqual(rotated.token, token);
  assert.equal(rotated.member.revokedAt, null);
  await reject(token);
  await upload(rotated.token, [sample(3)]);
  assert.equal((await api<Summary>('/api/stats/summary')).requests, 2);
});

test('a full-size batch can be replayed without duplicating usage or sessions', async (t) => {
  const { api, create, upload } = server(t);
  const { token } = await create('Alice');
  const batch = Array.from({ length: MAX_SAMPLES_PER_REQUEST }, (_, i) =>
    sample(i, { sessionKey: (i % 2 ? 'b' : 'c').repeat(64) }),
  );
  await upload(token, batch);
  await upload(token, batch);
  assert.partialDeepStrictEqual(await api('/api/stats/summary'), {
    requests: batch.length, sessions: 2, totalTokens: batch.length * 100,
  });
});

test('ingest rejects malformed JSON, invalid batches and invalid samples without partial writes or sync', async (t) => {
  const { api, create } = server(t);
  const { token, member } = await create('Alice');
  const reject = (body: unknown, status = 400) => api(ingestPath, { method: 'POST', token, body, status });
  await reject('{');
  await reject({});
  await reject({ samples: [] });
  await reject({ samples: Array(MAX_SAMPLES_PER_REQUEST + 1).fill(sample(1)) });
  await reject({ samples: [sample(1, { occurredAt: '2026-02-30T00:00:00Z' })] });
  await reject({ samples: [sample(1, { model: 'x'.repeat(MAX_BODY_BYTES) })] }, 413);
  for (const invalid of [
    { sampleKey: 'raw-message-id' }, { sessionKey: 'A'.repeat(64) },
    { occurredAt: '2026-01-03T18:30:00' }, { occurredAt: '2026-13-01T00:00:00Z' },
    { model: '  ' }, { model: 'line\nbreak' }, { model: 'x'.repeat(101) },
    { inputTokens: -1 }, { outputTokens: 0.5 }, { cacheReadTokens: '3' },
    { cacheWriteTokens: Number.MAX_SAFE_INTEGER + 1 }, { inputTokens: undefined },
  ]) {
    await reject({ samples: [sample(1), { ...sample(2), ...invalid }] });
  }
  assert.deepEqual(await api('/api/members'), { members: [member] });
  assert.equal((await api<Summary>('/api/stats/summary')).requests, 0);
});

for (const [location, body] of [
  ['envelope', { samples: [sample(1)], projectPath: '/private/project' }],
  ['sample', { samples: [sample(1), { ...sample(2), prompt: 'private conversation' }] }],
] as const) {
  test(`ingest rejects unknown ${location} fields rather than silently stripping private data`, async (t) => {
    const { api, create } = server(t);
    const { token, member } = await create('Alice');
    await api(ingestPath, { method: 'POST', token, body, status: 400 });
    assert.deepEqual(await api('/api/members'), { members: [member] });
    assert.equal((await api<Summary>('/api/stats/summary')).requests, 0);
  });
}

test('retries merge per member and sample key using the earliest timestamp and each counter maximum', async (t) => {
  const { api, create, upload } = server(t);
  const alice = await create('Alice');
  const bob = await create('Bob');
  const original = sample(1);
  const update = sample(1, {
    occurredAt: '2026-01-03T18:00:00Z', inputTokens: 5, outputTokens: 25, cacheReadTokens: 35, cacheWriteTokens: 0,
  });
  await upload(alice.token, [original]);
  await upload(alice.token, [update]);
  await upload(alice.token, [update, original]);
  await upload(bob.token, [original]);
  const { members } = await api<{ members: MemberStats[] }>('/api/stats/members');
  assert.partialDeepStrictEqual(members[0], {
    id: alice.member.id, requests: 1, inputTokens: 10, outputTokens: 25, cacheReadTokens: 35,
    cacheWriteTokens: 40, totalTokens: 110, lastSeenAt: '2026-01-03T18:00:00.000Z',
  });
  assert.partialDeepStrictEqual(members[1], { id: bob.member.id, requests: 1, totalTokens: 100 });
  assert.partialDeepStrictEqual(await api('/api/stats/summary'), { requests: 2, activeMembers: 2, sessions: 2, totalTokens: 210 });
});

test('stats use inclusive from and exclusive to, normalize offsets, and retain idle members with zero requests', async (t) => {
  const { api, create, upload } = server(t);
  const alice = await create('Alice');
  const bob = await create('Bob');
  await upload(alice.token, [sample(1), sample(2, { occurredAt: '2026-01-03T18:59:59Z' })]);
  await upload(bob.token, [
    sample(1, { occurredAt: '2026-01-03T18:29:59.999Z' }), sample(2, { occurredAt: '2026-01-03T19:00:00Z' }),
  ]);
  const query = new URLSearchParams({ from: '2026-01-04T00:00:00+05:30', to: '2026-01-03T19:00:00Z' });
  assert.partialDeepStrictEqual(await api(`/api/stats/summary?${query}`), {
    range: { from: '2026-01-03T18:30:00.000Z', to: '2026-01-03T19:00:00.000Z' },
    requests: 2, sessions: 1, activeMembers: 1, totalTokens: 200,
  });
  const { members } = await api<{ members: MemberStats[] }>(`/api/stats/members?${query}`);
  assert.equal(members.length, 2);
  assert.partialDeepStrictEqual(members[1], { name: 'Bob', requests: 0, unpricedRequests: 0, totalTokens: 0, lastSeenAt: null });
});

test('series groups by day or hour in viewer time, optionally split by model and filtered by member', async (t) => {
  const { api, create, upload } = server(t);
  const alice = await create('Alice');
  const bob = await create('Bob');
  await upload(alice.token, [
    sample(1, { occurredAt: '2026-01-03T18:29:59Z' }), sample(2),
    sample(3, { occurredAt: '2026-01-03T18:45:00Z', model: 'other' }),
  ]);
  await upload(bob.token, [sample(1)]);
  async function points(query: string) {
    const { points } = await api<{ points: SeriesPoint[] }>(`/api/stats/series?${query}`);
    return points.map(({ bucket, model, requests }) => [bucket, model, requests]);
  }
  assert.deepEqual(await points(''), [['2026-01-03', null, 4]]);
  assert.deepEqual(await points('tz=330'), [['2026-01-03', null, 1], ['2026-01-04', null, 3]]);
  assert.deepEqual(await points(`bucket=hour&tz=330&byModel=1&memberId=${alice.member.id}`), [
    ['2026-01-03T23:00', price.model, 1], ['2026-01-04T00:00', 'other', 1], ['2026-01-04T00:00', price.model, 1],
  ]);
});

test('activity counts local weekday/hour cells across midnight, with range and member filters', async (t) => {
  const { api, create, upload } = server(t);
  const alice = await create('Alice');
  const bob = await create('Bob');
  const sunday = '2026-01-04T00:10:00Z';
  await upload(alice.token, [sample(1, { occurredAt: sunday }), sample(2, { occurredAt: '2026-01-11T00:40:00Z' })]);
  await upload(bob.token, [sample(1, { occurredAt: sunday })]);
  const cells = async (query: string) => (await api<{ cells: unknown[] }>(`/api/stats/activity?${query}`)).cells;
  assert.deepEqual(await cells(''), [{ weekday: 0, hour: 0, requests: 3 }]);
  assert.deepEqual(await cells('tz=-300'), [{ weekday: 6, hour: 19, requests: 3 }]);
  assert.deepEqual(await cells(`tz=-300&memberId=${alice.member.id}&to=2026-01-10T00:00:00Z`), [
    { weekday: 6, hour: 19, requests: 1 },
  ]);
});

test('stats reject invalid query parameters', async (t) => {
  const { api } = server(t);
  for (const query of ['bucket=week', 'tz=841', 'tz=-841', 'tz=1.5', 'memberId=0', 'from=bad', 'to=2026-01-01T00:00']) {
    await api(`/api/stats/series?${query}`, { status: 400 });
  }
});

test('unpriced usage has null cost in summary, members, models and series', async (t) => {
  const { api, create, upload } = server(t);
  const { token } = await create('Alice');
  await upload(token, [sample(1), sample(2)]);
  const summary = await api<Summary>('/api/stats/summary');
  const { members } = await api<{ members: MemberStats[] }>('/api/stats/members');
  const { models } = await api<{ models: ModelStats[] }>('/api/stats/models');
  const { points } = await api<{ points: SeriesPoint[] }>('/api/stats/series');
  for (const row of [summary, members[0], models[0], points[0]]) {
    assert.partialDeepStrictEqual(row, { requests: 2, unpricedRequests: 2, totalTokens: 200, costUsd: null });
  }
});

test('mixed usage sums only priced requests at current rates, including cache reads and writes', async (t) => {
  const { api, create, upload } = server(t);
  const { token } = await create('Alice');
  const counts = { inputTokens: 100_000, outputTokens: 200_000, cacheReadTokens: 300_000, cacheWriteTokens: 400_000 };
  await upload(token, [sample(1, counts), sample(2, counts), sample(3, { model: 'unknown' })]);
  await api('/api/pricing', { method: 'PUT', body: { models: [price] } });
  const summary = await api<Summary>('/api/stats/summary');
  const { members } = await api<{ members: MemberStats[] }>('/api/stats/members');
  const { points } = await api<{ points: SeriesPoint[] }>('/api/stats/series');
  for (const row of [summary, members[0], points[0]]) {
    assert.partialDeepStrictEqual(row, { requests: 3, unpricedRequests: 1, totalTokens: 2_000_100, costUsd: 6 });
  }
  const { models } = await api<{ models: ModelStats[] }>('/api/stats/models');
  assert.deepEqual(models.map(({ model, requests, unpricedRequests, costUsd }) => [model, requests, unpricedRequests, costUsd]), [
    [price.model, 2, 0, 6], ['unknown', 1, 1, null],
  ]);
});

test('pricing replaces the whole list, preserves it on invalid updates and resets to seed prices', async (t) => {
  const { api } = server(t);
  const initial = await api<{ models: PriceRow[] }>('/api/pricing');
  assert.ok(initial.models.length > 0);
  const body = { models: [price] };
  assert.deepEqual(await api('/api/pricing', { method: 'PUT', body }), body);
  for (const models of [[], [price, { ...price, model: 'bad', input: -1 }]]) {
    await api('/api/pricing', { method: 'PUT', body: { models }, status: 400 });
  }
  assert.deepEqual(await api('/api/pricing'), body);
  assert.deepEqual(await api('/api/pricing/reset', { method: 'POST' }), initial);
  assert.deepEqual(await api('/api/pricing'), initial);
});

test('monthly budget supports setting, updating, zero and clearing, and rejects invalid values', async (t) => {
  const { api } = server(t);
  assert.deepEqual(await api('/api/settings'), { monthlyBudgetUsd: null });
  for (const monthlyBudgetUsd of [125.75, 0, null]) {
    const body = { monthlyBudgetUsd };
    assert.deepEqual(await api('/api/settings', { method: 'PUT', body }), body);
    await api('/api/settings', { method: 'PUT', body: { monthlyBudgetUsd: -1 }, status: 400 });
    assert.deepEqual(await api('/api/settings'), body);
  }
});
