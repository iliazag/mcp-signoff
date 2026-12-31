import type { AmountRule, ChangeRule, ToolRule } from '../config.js';
import { argumentName, resolveReference, toNumber } from './values.js';

export type Args = Record<string, unknown>;
export type Change = { before: number; after: number; startOfDay?: number };
export type Facts = { change?: Change; spentToday?: number };
export type Decision = { action: 'allow' | 'ask' | 'block'; rule: string };

const round = (n: number) => `${Math.round(n * 10) / 10}%`;

/** Size of a change in percent. Any change from zero counts as unlimited. */
export function changePercent(before: number, after: number): number {
  if (after === before) return 0;
  return before === 0 ? Math.sign(after) * Number.POSITIVE_INFINITY : ((after - before) / Math.abs(before)) * 100;
}

function exceeded(limits: ChangeRule['block_if'], change: Change): string | undefined {
  if (!limits) return undefined;
  const daily = limits.compare_to === 'start_of_day';
  const from = daily ? change.startOfDay : change.before;
  if (from === undefined) return 'the first value of the day is unknown';
  const percent = changePercent(from, change.after);
  // Nothing can be measured against zero. The owner is asked instead, so a new product can still get its first price.
  if (!Number.isFinite(percent)) return undefined;
  const since = daily ? ` since the day's first value, ${from},` : '';
  if (limits.drop_percent_over !== undefined && -percent > limits.drop_percent_over) {
    return `drop of ${round(-percent)}${since} is over ${limits.drop_percent_over}%`;
  }
  if (limits.change_percent_over !== undefined && Math.abs(percent) > limits.change_percent_over) {
    return `change of ${round(Math.abs(percent))}${since} is over ${limits.change_percent_over}%`;
  }
  return undefined;
}

/** True when a limit applies but its starting value is zero. */
const fromZero = ({ block_if, ask_if }: ChangeRule, { before, after, startOfDay }: Change): boolean =>
  [block_if, ask_if].some((limits) => limits && (limits.compare_to === 'start_of_day' ? startOfDay : before) === 0 && after !== 0);

/** An argument the rule never looks at could carry a second change past it. */
function uncovered(rule: ChangeRule | AmountRule, args: Args): string | undefined {
  const used = 'before' in rule ? [rule.after, ...Object.values(rule.before.with)] : [rule.amount];
  const covered = new Set([...used.map(argumentName), ...rule.other_args]);
  const extra = Object.keys(args).filter((name) => !covered.has(name));
  return extra.length > 0 ? `rule does not cover: ${extra.join(', ')}` : undefined;
}

function outside(limits: AmountRule['block_if'], amount: number): string | undefined {
  if (limits?.over !== undefined && amount > limits.over) return `amount ${amount} is over ${limits.over}`;
  if (limits?.under !== undefined && amount < limits.under) return `amount ${amount} is under ${limits.under}`;
  return undefined;
}

export const requestedAmount = (rule: AmountRule, args: Args): number | undefined => toNumber(resolveReference(rule.amount, args));

function limitsHit(rule: ChangeRule | AmountRule, args: Args, facts: Facts): { block?: string | undefined; ask?: string | undefined } {
  if ('before' in rule) {
    if (!facts.change) return { block: 'current value is unknown' };
    const ask = fromZero(rule, facts.change) ? 'a change from zero has no percentage' : exceeded(rule.ask_if, facts.change);
    return { block: exceeded(rule.block_if, facts.change), ask };
  }
  const amount = requestedAmount(rule, args);
  if (amount === undefined) return { block: `${rule.amount} is missing or is not a number` };
  // A negative amount would also give the daily limit room it should not have.
  if (amount < 0) return { block: 'amount is negative' };
  const block = outside(rule.block_if, amount);
  if (block) return { block };
  if (rule.daily_limit !== undefined) {
    if (facts.spentToday === undefined) return { block: "today's total is unknown" };
    if (facts.spentToday + amount > rule.daily_limit + 1e-9) {
      return { block: `${amount} on top of today's ${Math.round(facts.spentToday * 100) / 100} is over the daily limit of ${rule.daily_limit}` };
    }
  }
  return { ask: outside(rule.ask_if, amount) };
}

/** Decides one call. Pure: no network, disk or clock, so every rule can be tested on its own. */
export function decide(rule: ToolRule | undefined, args: Args, facts: Facts = {}): Decision {
  if (rule === undefined) return { action: 'block', rule: 'tool is not on the allow list' };
  if (rule === 'allow') return { action: 'allow', rule: 'tool is on the allow list' };
  if (rule === 'ask') return { action: 'ask', rule: 'tool always needs approval' };

  const { block, ask } = limitsHit(rule, args, facts);
  if (block) return { action: 'block', rule: block };
  const reason = ask ?? (rule.otherwise === 'block' ? undefined : uncovered(rule, args));
  if (reason) return { action: 'ask', rule: reason };
  return { action: rule.otherwise, rule: 'within the limits' };
}
