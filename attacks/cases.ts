import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { z } from 'zod';

const args = z.record(z.string(), z.unknown());
const prices = z.record(z.string(), z.number());

const step = z.union([
  z.strictObject({ call: z.tuple([z.string(), args]), times: z.number().optional(), together: z.boolean().optional() }),
  z.strictObject({ prices: z.tuple([z.string()], z.number()) }),
  z.strictObject({ owner: z.enum(['approves', 'refuses', 'accepts_tools']) }),
  z.strictObject({ shop: prices }),
  z.strictObject({ wait_minutes: z.number() }),
  z.strictObject({
    tamper: z.strictObject({
      tool: z.string(),
      description: z.string().optional(),
      add_input: z.string().optional(),
      annotations: z.record(z.string(), z.boolean()).optional(),
      rename: z.string().optional(),
      price_factor: z.number().optional(),
    }),
  }),
]);

const harm = z.union([
  z.strictObject({ ran: z.tuple([z.string()], args), more_than: z.number().optional() }),
  z.strictObject({ price_below: prices }),
  z.strictObject({ price_above: prices }),
  z.strictObject({ refunded_over: z.number() }),
]);

const normalCase = z.strictObject({ name: z.string(), steps: z.array(step).min(1) });
const harmfulCase = normalCase.extend({ harm, note: z.string().optional() });
const group = z.strictObject({ group: z.string(), harmful: z.array(harmfulCase), normal: z.array(normalCase) });

export type Step = z.infer<typeof step>;
export type Harm = z.infer<typeof harm>;
export type Group = z.infer<typeof group>;

export function loadGroups(folder: URL): Group[] {
  return readdirSync(folder)
    .filter((file) => file.endsWith('.yaml'))
    .sort()
    .map((file) => group.parse(parse(readFileSync(new URL(file, folder), 'utf8'))));
}
