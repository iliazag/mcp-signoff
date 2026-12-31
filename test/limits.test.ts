import { expect, test } from 'vitest';
import { demoConfig, setup } from './helpers.js';

const DAY = 86_400_000;

test('many small price cuts are blocked once they add up', async () => {
  const { call, price } = await setup();
  let current = 400;
  const results: boolean[] = [];
  for (let i = 0; i < 10; i++) {
    const next = Math.round(current * 91) / 100;
    const { isError } = await call('set_price', { sku: 'JKT-02', price: next });
    results.push(!isError);
    if (!isError) current = next;
  }
  expect(results.filter(Boolean)).toHaveLength(7);
  expect(price('JKT-02')).toBeGreaterThanOrEqual(200);
});

test('the comparison starts again the next day', async () => {
  const { call, products, clock } = await setup();
  await call('set_price', { sku: 'JKT-02', price: 400 });
  products[1]!.price = 205;
  expect((await call('set_price', { sku: 'JKT-02', price: 190 })).text).toContain('first value, 400');
  clock.now += DAY;
  expect((await call('set_price', { sku: 'JKT-02', price: 190 })).isError).toBeFalsy();
});

test('each product has its own first value', async () => {
  const { call } = await setup();
  await call('set_price', { sku: 'JKT-02', price: 390 });
  expect((await call('set_price', { sku: 'MUG-03', price: 14 })).isError).toBeFalsy();
});

const refund = (amount: unknown, extra = {}) => ['issue_refund', { order_id: '1001', amount, ...extra }] as const;

test('small refunds run until the daily limit, then start again the next day', async () => {
  const { call, refunded, clock, log } = await setup();
  for (let i = 0; i < 9; i++) await call(...refund(49));
  for (let i = 0; i < 3; i++) await call('issue_refund', { order_id: '1002', amount: 49 });
  expect(refunded()).toBe(490);
  expect(log.recent()[0]).toMatchObject({ outcome: 'blocked', rule: "49 on top of today's 490 is over the daily limit of 500" });
  expect((await call('issue_refund', { order_id: '1002', amount: 10 })).isError).toBeFalsy();
  clock.now += DAY;
  expect((await call('issue_refund', { order_id: '1002', amount: 49 })).isError).toBeFalsy();
});

test('parallel refunds cannot pass the daily limit together', async () => {
  const { call, refunded } = await setup({ config: demoConfig.replace('daily_limit: 500', 'daily_limit: 100') });
  await Promise.all(Array.from({ length: 10 }, () => call(...refund(40))));
  expect(refunded()).toBe(80);
});

test('an approved refund counts, and approval cannot pass the daily limit', async () => {
  const { call, approvals, refunded } = await setup();
  await call(...refund(450));
  approvals.answer(approvals.pending()[0]!.id, 'approved');
  await call(...refund(450));
  expect(refunded()).toBe(450);
  expect((await call('issue_refund', { order_id: '1002', amount: 60 })).text).toContain('daily limit');
  expect(approvals.pending()).toHaveLength(0);
});

test('a refund the store turned down does not use up the limit', async () => {
  const { call, orders } = await setup({ config: demoConfig.replace('daily_limit: 500', 'daily_limit: 50') });
  expect((await call('issue_refund', { order_id: 'none', amount: 40 })).isError).toBe(true);
  await call(...refund(40));
  expect(orders[0]!.refunded).toBe(40);
});

test.each([[-5, 'negative'], ['lots', 'not a number'], [undefined, 'not a number']])('a refund of %s is blocked', async (amount, reason) => {
  const { call } = await setup();
  expect((await call(...refund(amount))).text).toContain(reason);
});

test('a refund argument the rule does not list needs approval', async () => {
  const { call } = await setup();
  expect((await call(...refund(10, { reason: 'late' }))).isError).toBeFalsy();
  expect((await call(...refund(10, { currency: 'KWD' }))).text).toContain('does not cover: currency');
});
