import { expect, test } from 'vitest';
import { type ChangeRule, parseConfig } from '../src/config.js';
import { changePercent, decide } from '../src/policy/decide.js';
import { toNumber } from '../src/policy/values.js';
import { demoConfig } from './helpers.js';

const rule = parseConfig(demoConfig, '/').tools.set_price as ChangeRule;
const run = (before: number, after: number, extra = {}) => decide(rule, { sku: 'A', price: after, ...extra }, { change: { before, after, startOfDay: before } }).action;

test.each([
  [400, 400, 'allow'],
  [400, 440, 'allow'],
  [400, 360, 'allow'],
  [400, 441, 'ask'],
  [400, 359, 'ask'],
  [400, 200, 'ask'],
  [400, 199, 'block'],
  [400, 0, 'block'],
  [0, 5, 'ask'],
])('a price going from %d to %d gives %s', (before, after, expected) => {
  expect(run(before, after)).toBe(expected);
});

test('an unlisted tool is blocked', () => expect(decide(undefined, {}).action).toBe('block'));
test('an unknown current value is blocked', () => expect(decide(rule, { sku: 'A', price: 1 }).action).toBe('block'));
test('an argument the rule does not look at needs approval', () => expect(run(400, 400, { special_price: 1 })).toBe('ask'));
test('a blocked change stays blocked with extra arguments', () => expect(run(400, 1, { note: 'x' })).toBe('block'));
test('percentages work below zero', () => expect(changePercent(-10, -20)).toBe(-100));

test.each([[Number.NaN], ['1e3'], ['0x10'], [''], [' 5'], [null], [[5]], [true]])('%j is not a usable number', (value) => {
  expect(toNumber(value)).toBeUndefined();
});
test('plain decimal text is a number', () => expect(toNumber('12.50')).toBe(12.5));

test.each([
  ['a misspelled rule', demoConfig.replace('block_if', 'blok_if')],
  ['a rule that is not supported yet', demoConfig.replace('otherwise: allow', 'weekly_limit: 5\n    otherwise: allow')],
  ['a daily comparison without a record ID', demoConfig.replace(', id: sku', '')],
  ['an unknown time zone', `${demoConfig}\ntime_zone: Mars/Base`],
  ['allowing unlisted tools', demoConfig.replace('default: block', 'default: allow')],
])('the config refuses %s', (_name, text) => {
  expect(() => parseConfig(text, '/')).toThrow(/not valid/);
});
