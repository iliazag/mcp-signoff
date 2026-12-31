import type { ToolRule } from '../config.js';
import { argumentName } from './values.js';

export type Args = Record<string, unknown>;
export type Change = { before: number; after: number };
export type Decision = { action: 'allow' | 'ask' | 'block'; rule: string };

const round = (n: number) => (Number.isFinite(n) ? `${Math.round(n * 10) / 10}%` : 'a value of zero');

/** Size of a change against the current value. Any change from zero counts as unlimited. */
export function changePercent({ before, after }: Change): number {
  if (after === before) return 0;
  return before === 0 ? Math.sign(after) * Number.POSITIVE_INFINITY : ((after - before) / Math.abs(before)) * 100;
}

type Limits = { drop_percent_over?: number | undefined; change_percent_over?: number | undefined };

function exceeded(limits: Limits | undefined, percent: number): string | undefined {
  if (limits?.drop_percent_over !== undefined && -percent > limits.drop_percent_over) {
    return `drop of ${round(-percent)} is over ${limits.drop_percent_over}%`;
  }
  if (limits?.change_percent_over !== undefined && Math.abs(percent) > limits.change_percent_over) {
    return `change of ${round(Math.abs(percent))} is over ${limits.change_percent_over}%`;
  }
  return undefined;
}

/** Decides one call. Pure: no network, disk or clock, so every rule can be tested on its own. */
export function decide(rule: ToolRule | undefined, args: Args, change?: Change): Decision {
  if (rule === undefined) return { action: 'block', rule: 'tool is not on the allow list' };
  if (rule === 'allow') return { action: 'allow', rule: 'tool is on the allow list' };
  if (rule === 'ask') return { action: 'ask', rule: 'tool always needs approval' };
  if (!change) return { action: 'block', rule: 'current value is unknown' };

  const percent = changePercent(change);
  const blocked = exceeded(rule.block_if, percent);
  if (blocked) return { action: 'block', rule: blocked };

  // An argument the rule never looks at could carry a second change past it.
  const covered = new Set([rule.after, ...Object.values(rule.before.with)].map(argumentName));
  const extra = Object.keys(args).filter((name) => !covered.has(name));
  if (extra.length > 0 && rule.otherwise !== 'block') return { action: 'ask', rule: `rule does not cover: ${extra.join(', ')}` };

  const asked = exceeded(rule.ask_if, percent);
  if (asked) return { action: 'ask', rule: asked };
  return { action: rule.otherwise, rule: 'within the limits' };
}
