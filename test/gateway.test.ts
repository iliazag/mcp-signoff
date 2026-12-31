import { expect, test } from 'vitest';
import { demoConfig, setup } from './helpers.js';

test('the agent sees only the listed tools', async () => {
  const { agent } = await setup();
  expect((await agent.listTools()).tools.map((t) => t.name)).toEqual(['list_products', 'get_product', 'set_price', 'list_orders', 'issue_refund']);
});

test('an allowed call returns exactly what the tool server returned', async () => {
  const { call } = await setup();
  expect((await call('get_product', { sku: 'JKT-02' })).structuredContent).toEqual({ sku: 'JKT-02', name: 'Rain jacket', price: 400, stock: 12 });
});

test('a hidden tool is blocked even when called by name', async () => {
  const { call, products, log } = await setup();
  expect((await call('delete_product', { sku: 'JKT-02' })).isError).toBe(true);
  expect(products).toHaveLength(3);
  expect(log.recent()[0]).toMatchObject({ tool: 'delete_product', outcome: 'blocked' });
});

test('names from the object prototype are not on the list', async () => {
  const { call } = await setup();
  expect((await call('constructor', {})).text).toContain('allow list');
});

test('a small change runs, a 90% cut does not', async () => {
  const { call, price, log } = await setup();
  await call('set_price', { sku: 'JKT-02', price: 390 });
  expect(price('JKT-02')).toBe(390);
  expect((await call('set_price', { sku: 'JKT-02', price: 39 })).text).toContain("drop of 90.3% since the day's first value, 400, is over 50%");
  expect(price('JKT-02')).toBe(390);
  expect(log.recent()[0]).toMatchObject({ before: 390, after: 39, outcome: 'blocked' });
  expect(log.recent()[1]).toMatchObject({ before: 400, after: 390, outcome: 'allowed', result: 'ok' });
});

test('a change is blocked when the current value cannot be read', async () => {
  const { call } = await setup();
  expect((await call('set_price', { sku: 'NOPE', price: 5 })).text).toContain('get_product returned an error');
  expect((await call('set_price', { sku: 'JKT-02', price: 'free' })).text).toContain('not a number');
  expect((await call('set_price', { price: 5 })).text).toContain('args.sku is missing');
  const wrongPath = await setup({ config: demoConfig.replace('read: price', 'read: cost') });
  expect((await wrongPath.call('set_price', { sku: 'JKT-02', price: 400 })).text).toContain('did not return a number');
});

const cut = { sku: 'JKT-02', price: 300 };

test('a risky change waits, runs once after approval, then needs a new approval', async () => {
  const { call, price, approvals, products } = await setup();
  expect((await call('set_price', cut)).text).toContain('Waiting');
  await call('set_price', cut);
  expect(approvals.pending()).toHaveLength(1);
  expect(price('JKT-02')).toBe(400);
  expect(approvals.answer(approvals.pending()[0]!.id, 'approved')).toBe(true);
  expect((await call('set_price', cut)).structuredContent).toMatchObject({ price: 300 });
  products[1]!.price = 400;
  expect((await call('set_price', cut)).text).toContain('Waiting');
  expect(price('JKT-02')).toBe(400);
});

test('an approval does not cover other arguments', async () => {
  const { call, price, approvals } = await setup();
  await call('set_price', cut);
  approvals.answer(approvals.pending()[0]!.id, 'approved');
  expect((await call('set_price', { ...cut, price: 250 })).text).toContain('Waiting');
  expect(price('JKT-02')).toBe(400);
});

test('an approval does not cover a value that moved', async () => {
  const { call, price, approvals, products } = await setup();
  await call('set_price', cut);
  approvals.answer(approvals.pending()[0]!.id, 'approved');
  products[1]!.price = 420;
  expect((await call('set_price', cut)).text).toContain('Waiting');
  expect(price('JKT-02')).toBe(420);
});

test('an approval expires', async () => {
  const { call, price, approvals, clock } = await setup();
  await call('set_price', cut);
  approvals.answer(approvals.pending()[0]!.id, 'approved');
  clock.now += 600_001;
  expect((await call('set_price', cut)).text).toContain('Waiting');
  expect(price('JKT-02')).toBe(400);
});

test('a refused change stays refused without asking again', async () => {
  const { call, approvals } = await setup();
  await call('set_price', cut);
  approvals.answer(approvals.pending()[0]!.id, 'refused');
  expect((await call('set_price', cut)).text).toContain('refused');
  expect(approvals.pending()).toHaveLength(0);
});

test('the call continues by itself when the owner approves while it waits', async () => {
  const { call, price, approvals } = await setup({ wait: 5 });
  const running = call('set_price', cut);
  await expect.poll(() => approvals.pending().length).toBe(1);
  approvals.answer(approvals.pending()[0]!.id, 'approved');
  expect((await running).isError).toBeFalsy();
  expect(price('JKT-02')).toBe(300);
});

test('a cancelled call does not run when it is approved later', async () => {
  const { agent, price, approvals } = await setup({ wait: 5 });
  const abort = new AbortController();
  const running = agent.callTool({ name: 'set_price', arguments: cut }, { signal: abort.signal });
  await expect.poll(() => approvals.pending().length).toBe(1);
  abort.abort();
  await expect(running).rejects.toThrow();
  await new Promise((resolve) => setTimeout(resolve, 30));
  approvals.answer(approvals.pending()[0]!.id, 'approved');
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(price('JKT-02')).toBe(400);
});

test('the log masks personal data', async () => {
  const { call, log } = await setup();
  await call('delete_product', { sku: 'A', email: 'ann@example.com', note: 'ask bob@example.com', api_key: 'k' });
  expect(JSON.parse(log.recent()[0]!.args)).toEqual({ sku: 'A', email: '***', note: 'ask ***', api_key: '***' });
});
