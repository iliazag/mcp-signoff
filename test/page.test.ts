import { request as httpRequest } from 'node:http';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { serveApprovalPage } from '../src/approvals/page.js';
import { ApprovalStore } from '../src/approvals/store.js';
import { openDatabase } from '../src/lib/db.js';
import { DecisionLog } from '../src/lib/log.js';

let page: Awaited<ReturnType<typeof serveApprovalPage>>;
let approvals: ApprovalStore;
let origin: string;
let cookie: string;
let id: string;

beforeEach(async () => {
  const db = openDatabase(':memory:');
  approvals = new ApprovalStore(db, 60_000);
  id = approvals.request({ tool: 'set_price', args: { sku: '<script>alert(1)</script>', price: 300 }, change: { before: 400, after: 300 }, rule: 'test' }).id;
  page = await serveApprovalPage({ approvals, log: new DecisionLog(db), port: 0 });
  origin = new URL(page.url).origin;
  const login = await fetch(page.url, { redirect: 'manual' });
  cookie = login.headers.get('set-cookie')!.split(';')[0]!;
});
afterEach(() => void page.server.close());

const answer = (headers: Record<string, string>) =>
  fetch(`${origin}/answer`, { method: 'POST', redirect: 'manual', headers, body: new URLSearchParams({ id, answer: 'approved' }) });

test('shows old and new values, with text from the agent escaped', async () => {
  const text = await (await fetch(origin, { headers: { cookie } })).text();
  expect(text).toContain('<span class="old">400</span> → <b>300</b>');
  expect(text).not.toContain('<script>alert');
});

test('shows nothing without the link', async () => {
  expect((await fetch(origin)).status).toBe(401);
  expect((await fetch(`${origin}/?token=wrong`)).status).toBe(401);
});

test('takes one answer from the page itself', async () => {
  expect((await answer({ origin })).status).toBe(401);
  expect((await answer({ cookie })).status).toBe(403);
  expect((await answer({ cookie, origin: 'https://evil.example' })).status).toBe(403);
  expect(approvals.pending()).toHaveLength(1);
  expect((await answer({ cookie, origin })).status).toBe(303);
  expect(approvals.get(id)?.status).toBe('approved');
  expect((await answer({ cookie, origin })).status).toBe(409);
});

test('refuses requests made under another host name', async () => {
  const status = await new Promise((resolve) => {
    httpRequest(origin, { headers: { host: 'evil.example', cookie } }, (r) => resolve(r.statusCode)).end();
  });
  expect(status).toBe(403);
});
