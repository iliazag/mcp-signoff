import type { CallToolResult, Client } from '@modelcontextprotocol/client';
import type { ChangeRule } from '../config.js';
import { hashOf } from '../lib/canonical.js';
import type { Args, Change } from './decide.js';
import type { DailyLimits } from './limits.js';
import { readPath, resolveReference, toNumber } from './values.js';

export class LookupError extends Error {}

function resultData(result: CallToolResult): unknown {
  if (result.structuredContent !== undefined) return result.structuredContent;
  const [first] = result.content;
  if (result.content.length !== 1 || first?.type !== 'text') return undefined;
  try {
    return JSON.parse(first.text);
  } catch {
    return undefined;
  }
}

/** Reads the current value through the tool server and pairs it with the requested one. */
export async function lookUpChange(upstream: Pick<Client, 'callTool'>, daily: DailyLimits, rule: ChangeRule, args: Args): Promise<Change> {
  const after = toNumber(resolveReference(rule.after, args));
  if (after === undefined) throw new LookupError(`${rule.after} is missing or is not a number`);

  const lookupArgs: Args = {};
  for (const [name, value] of Object.entries(rule.before.with)) {
    const resolved = resolveReference(value, args);
    if (resolved === undefined) throw new LookupError(`${value} is missing`);
    lookupArgs[name] = resolved;
  }

  let result: CallToolResult;
  try {
    // The value must be fresh, so this is always a new call.
    result = await upstream.callTool({ name: rule.before.tool, arguments: lookupArgs });
  } catch {
    throw new LookupError(`${rule.before.tool} failed`);
  }
  if (result.isError) throw new LookupError(`${rule.before.tool} returned an error`);
  const data = resultData(result);
  const before = toNumber(readPath(data, rule.before.read));
  if (before === undefined) throw new LookupError(`${rule.before.tool} did not return a number at "${rule.before.read}"`);
  if (!rule.before.id) return { before, after };

  const id = readPath(data, rule.before.id);
  if ((typeof id !== 'string' && typeof id !== 'number') || id === '') {
    throw new LookupError(`${rule.before.tool} did not return an ID at "${rule.before.id}"`);
  }
  const record = hashOf([rule.before.tool, rule.before.read, String(id)]);
  return { before, after, startOfDay: daily.firstValueToday(record, before) };
}
