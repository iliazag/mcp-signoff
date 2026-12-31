import { readFileSync } from 'node:fs';
import { basename, dirname, extname, resolve } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';

const percent = z.number().nonnegative();
const reference = z.string().regex(/^args\.[^.]+(\.[^.]+)*$/, 'must look like args.name');

// Every object is strict: a misspelled or unsupported rule stops the gateway instead of being ignored.
const changeLimits = z.strictObject({
  drop_percent_over: percent.optional(),
  change_percent_over: percent.optional(),
  compare_to: z.enum(['current', 'start_of_day']).default('current'),
});
const shared = { other_args: z.array(z.string()).default([]), otherwise: z.enum(['allow', 'ask', 'block']) };

/** Compares a new value with the current one. */
const changeRule = z
  .strictObject({
    before: z.strictObject({
      tool: z.string(),
      with: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
      read: z.string(),
      id: z.string().optional(),
    }),
    after: reference,
    block_if: changeLimits.optional(),
    ask_if: changeLimits.optional(),
    ...shared,
  })
  // Without the record's own ID, the same product under another spelling would start a fresh day.
  .refine((rule) => rule.before.id || ![rule.block_if, rule.ask_if].some((l) => l?.compare_to === 'start_of_day'), {
    error: 'compare_to: start_of_day also needs before.id, the place of the record ID in the lookup answer',
  });

const amountLimits = z.strictObject({ under: z.number().optional(), over: z.number().optional() });

/** Limits an amount, per call and per day. */
const amountRule = z.strictObject({
  amount: reference,
  block_if: amountLimits.optional(),
  ask_if: amountLimits.optional(),
  daily_limit: z.number().nonnegative().optional(),
  ...shared,
});

const timeZone = z.string().refine(
  (zone) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  },
  { error: 'is not a known time zone' },
);

const schema = z.strictObject({
  server: z.strictObject({
    command: z.string(),
    args: z.array(z.string()).default([]),
    env: z.record(z.string(), z.string()).default({}),
  }),
  default: z.literal('block'),
  time_zone: timeZone.optional(),
  tools: z.record(z.string(), z.union([z.literal('allow'), z.literal('ask'), changeRule, amountRule])),
  approvals: z
    .strictObject({
      data_file: z.string().optional(),
      wait_seconds: z.number().min(0).max(300).default(30),
      expire_minutes: z.number().positive().max(1440).default(10),
    })
    .prefault({}),
});

export type ChangeRule = z.infer<typeof changeRule>;
export type AmountRule = z.infer<typeof amountRule>;
export type ToolRule = 'allow' | 'ask' | ChangeRule | AmountRule;
export type Config = z.infer<typeof schema> & { directory: string; dataFile: string };

/** The tool a rule reads the current value with, if it has one. */
export const lookupTool = (rule: ToolRule | undefined): string | undefined =>
  typeof rule === 'object' && 'before' in rule ? rule.before.tool : undefined;

export function parseConfig(text: string, path: string): Config {
  const result = schema.safeParse(parse(text));
  if (!result.success) throw new Error(`The config is not valid:\n${z.prettifyError(result.error)}`);
  const directory = dirname(path);
  // One data file per config, so two configs in a folder never share limits or approvals.
  const dataFile = resolve(directory, result.data.approvals.data_file ?? `${basename(path, extname(path))}.db`);
  return { ...result.data, directory, dataFile };
}

export function loadConfig(path: string): Config {
  const file = resolve(path);
  return parseConfig(readFileSync(file, 'utf8'), file);
}
