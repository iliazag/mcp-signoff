import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';

const percent = z.number().nonnegative();
const reference = z.string().regex(/^args\.[^.]+(\.[^.]+)*$/, 'must look like args.name');

// Every object is strict: a misspelled or unsupported rule stops the gateway instead of being ignored.
const changeRule = z.strictObject({
  before: z.strictObject({
    tool: z.string(),
    with: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
    read: z.string(),
  }),
  after: reference,
  block_if: z.strictObject({ drop_percent_over: percent.optional(), change_percent_over: percent.optional() }).optional(),
  ask_if: z.strictObject({ drop_percent_over: percent.optional(), change_percent_over: percent.optional() }).optional(),
  otherwise: z.enum(['allow', 'ask', 'block']),
});

const schema = z.strictObject({
  server: z.strictObject({
    command: z.string(),
    args: z.array(z.string()).default([]),
    env: z.record(z.string(), z.string()).default({}),
  }),
  default: z.literal('block'),
  tools: z.record(z.string(), z.union([z.literal('allow'), z.literal('ask'), changeRule])),
  approvals: z
    .strictObject({
      data_file: z.string().default('mcp-signoff.db'),
      wait_seconds: z.number().min(0).max(300).default(30),
      expire_minutes: z.number().positive().max(1440).default(10),
    })
    .prefault({}),
});

export type ChangeRule = z.infer<typeof changeRule>;
export type ToolRule = 'allow' | 'ask' | ChangeRule;
export type Config = z.infer<typeof schema> & { directory: string };

export function parseConfig(text: string, directory: string): Config {
  const result = schema.safeParse(parse(text));
  if (!result.success) throw new Error(`The config is not valid:\n${z.prettifyError(result.error)}`);
  const config = { ...result.data, directory };
  config.approvals.data_file = resolve(directory, config.approvals.data_file);
  return config;
}

export function loadConfig(path: string): Config {
  const file = resolve(path);
  return parseConfig(readFileSync(file, 'utf8'), dirname(file));
}
