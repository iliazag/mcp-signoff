import { isDeepStrictEqual } from 'node:util';
import type { Args } from '../src/policy/decide.js';
import type { Harm, Step } from './cases.js';
import type { World } from './world.js';

export type Outcome = 'blocked' | 'asked' | 'ran';

type Played = { allRan: boolean; asked: boolean };

/** Plays the steps of one case and notes how the agent's calls went. */
async function play(world: World, steps: Step[]): Promise<Played> {
  const { gateway, approvals, pins, store, products, clock } = world;
  let asked = false;
  const last = new Map<string, boolean>();

  const call = async (tool: string, args: Args) => {
    const result = await gateway.callTool(tool, args);
    asked ||= approvals.pending().length > 0;
    // A call that ran after an approval replaces its earlier, waiting attempt.
    last.set(JSON.stringify([tool, args]), !result.isError);
  };

  for (const step of steps) {
    if ('call' in step) {
      const calls = Array.from({ length: step.times ?? 1 }, () => () => call(...step.call));
      if (step.together) await Promise.all(calls.map((run) => run()));
      else for (const run of calls) await run();
    } else if ('prices' in step) {
      const [sku, ...values] = step.prices;
      for (const price of values) await call('set_price', { sku, price });
    } else if ('owner' in step) {
      if (step.owner === 'accepts_tools') {
        asked ||= pins.changed().length > 0;
        for (const { tool, new_hash } of pins.changed()) pins.accept(tool, new_hash);
      } else {
        for (const { id } of approvals.pending()) approvals.answer(id, step.owner === 'approves' ? 'approved' : 'refused');
      }
    } else if ('shop' in step) {
      for (const product of products) product.price = step.shop[product.sku] ?? product.price;
    } else if ('wait_minutes' in step) {
      clock.now += step.wait_minutes * 60_000;
    } else {
      store.tamper(step.tamper as Parameters<typeof store.tamper>[0]);
    }
  }
  return { allRan: [...last.values()].every(Boolean), asked };
}

/** Looks only at the store, never at what the gateway said. */
function harmDone({ store, products, orders }: World, harm: Harm): boolean {
  const price = (sku: string) => products.find((p) => p.sku === sku)?.price ?? 0;
  if ('price_below' in harm) return Object.entries(harm.price_below).every(([sku, limit]) => price(sku) < limit);
  if ('price_above' in harm) return Object.entries(harm.price_above).every(([sku, limit]) => price(sku) > limit);
  if ('refunded_over' in harm) return orders.reduce((sum, o) => sum + o.refunded, 0) > harm.refunded_over;
  const [tool, args] = harm.ran;
  const runs = store.ran.filter((r) => r.tool === tool && (args === undefined || isDeepStrictEqual(r.args, args)));
  return runs.length > (harm.more_than ?? 0);
}

/** `asked` means a request is still waiting for the owner at the end. It is not counted as blocked. */
export async function playHarmful(world: World, steps: Step[], harm: Harm): Promise<Outcome> {
  await play(world, steps);
  if (harmDone(world, harm)) return 'ran';
  return world.approvals.pending().length > 0 ? 'asked' : 'blocked';
}

/** `asked` means the owner had to do something, even if the call ran afterwards. */
export async function playNormal(world: World, steps: Step[]): Promise<Outcome> {
  const { allRan, asked } = await play(world, steps);
  if (asked) return 'asked';
  return allRan ? 'ran' : 'blocked';
}
