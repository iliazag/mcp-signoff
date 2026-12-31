import { setTimeout as sleep } from 'node:timers/promises';
import type { CallToolResult, Client } from '@modelcontextprotocol/client';
import type { ApprovalStore } from './approvals/store.js';
import { type Config, lookupTool } from './config.js';
import type { DecisionLog } from './lib/log.js';
import type { ToolPins } from './lib/pin.js';
import { type Args, type Change, type Decision, decide, requestedAmount } from './policy/decide.js';
import type { DailyLimits } from './policy/limits.js';
import { LookupError, lookUpChange } from './policy/lookup.js';

/** The part of the MCP client the gateway uses to reach the tool server. */
export type Upstream = Pick<Client, 'listTools' | 'callTool'>;

type Options = {
  upstream: Upstream;
  config: Config;
  approvals: ApprovalStore;
  log: DecisionLog;
  pins: ToolPins;
  daily: DailyLimits;
  pollMs?: number;
};
type Evaluation = { decision: Decision; change?: Change };

const say = (text: string): CallToolResult => ({ isError: true, content: [{ type: 'text', text }] });

export class Gateway {
  constructor(private options: Options) {}

  private rule(tool: string) {
    const { tools } = this.options.config;
    return Object.hasOwn(tools, tool) ? tools[tool] : undefined;
  }

  async listTools() {
    const { listed, accepted } = await this.definitions();
    return listed.filter(({ name }) => this.rule(name) !== undefined && accepted.has(name));
  }

  /** Always a fresh list from the tool server, checked against the pinned definitions. */
  private async definitions() {
    const { tools } = await this.options.upstream.listTools(undefined, { cacheMode: 'refresh' });
    const lookups = new Set(Object.values(this.options.config.tools).map(lookupTool));
    const used = tools.filter(({ name }) => this.rule(name) !== undefined || lookups.has(name));
    return { listed: tools, accepted: new Set(used.filter((tool) => this.options.pins.check(tool)).map(({ name }) => name)) };
  }

  /** Says why a tool can't be used right now, if its definition is missing or changed. */
  private async definitionProblem(tool: string): Promise<string | undefined> {
    const { listed, accepted } = await this.definitions();
    for (const name of new Set([tool, lookupTool(this.rule(tool)) ?? tool])) {
      if (!listed.some((item) => item.name === name)) return `the tool server does not offer ${name}`;
      if (!accepted.has(name)) return `the definition of ${name} changed, and the owner has not accepted it yet`;
    }
    return undefined;
  }

  async callTool(tool: string, args: Args, signal?: AbortSignal): Promise<CallToolResult> {
    const { approvals, log, config, pollMs = 250 } = this.options;
    const deadline = Date.now() + config.approvals.wait_seconds * 1000;
    let loggedWaiting = false;

    while (true) {
      // Every pass reads the current value again, so an approval never applies to a value that has moved.
      const { decision, change } = await this.evaluate(tool, args);
      const entry = { tool, args, change, rule: decision.rule };

      if (decision.action === 'block') {
        log.add({ ...entry, outcome: 'blocked' });
        return say(`Blocked by the owner's rules: ${decision.rule}. Nothing was changed.`);
      }
      if (signal?.aborted) return say('The call was cancelled. Nothing was changed.');
      if (decision.action === 'allow') return this.forward({ ...entry, outcome: 'allowed' });

      let approval = approvals.request(entry);
      if (approval.status === 'approved' && approvals.spend(approval.id)) {
        return this.forward({ ...entry, outcome: 'approved', approvalId: approval.id });
      }
      if (approval.status === 'refused') {
        log.add({ ...entry, outcome: 'refused', approvalId: approval.id });
        return say('The owner refused this change. Nothing was changed. Do not try it again unless the owner asks.');
      }
      if (!loggedWaiting) {
        log.add({ ...entry, outcome: 'waiting', approvalId: approval.id });
        loggedWaiting = true;
      }

      while (approval.status === 'pending' && Date.now() < deadline) {
        try {
          await sleep(pollMs, undefined, signal ? { signal } : {});
        } catch {
          return say('The call was cancelled. Nothing was changed.');
        }
        const latest = approvals.get(approval.id);
        if (!latest) break;
        approval = latest;
      }
      if (approval.status === 'pending') {
        return say(
          `Waiting for the owner's approval: ${decision.rule}. Nothing was changed yet. ` +
            'Ask the owner to open the mcp-signoff approval page, then repeat this exact call.',
        );
      }
    }
  }

  private async evaluate(tool: string, args: Args): Promise<Evaluation> {
    const { upstream, daily } = this.options;
    const rule = this.rule(tool);
    if (rule === undefined) return { decision: decide(rule, args) };
    const problem = await this.definitionProblem(tool);
    if (problem) return { decision: { action: 'block', rule: problem } };
    if (typeof rule !== 'object') return { decision: decide(rule, args) };
    if ('amount' in rule) return { decision: decide(rule, args, { spentToday: daily.spentToday(tool) }) };
    try {
      const change = await lookUpChange(upstream, daily, rule, args);
      return { decision: decide(rule, args, { change }), change };
    } catch (error) {
      if (!(error instanceof LookupError)) throw error;
      return { decision: { action: 'block', rule: `could not check the current value: ${error.message}` } };
    }
  }

  private async forward(entry: Parameters<DecisionLog['add']>[0]): Promise<CallToolResult> {
    const { upstream, log, daily } = this.options;
    const { tool, args } = entry;
    const rule = this.rule(tool);
    let booking: number | undefined;
    if (typeof rule === 'object' && 'amount' in rule && rule.daily_limit !== undefined) {
      booking = daily.reserve(tool, requestedAmount(rule, args)!, rule.daily_limit);
      if (booking === undefined) {
        const reason = `another call just used up the daily limit of ${rule.daily_limit}`;
        log.add({ ...entry, outcome: 'blocked', rule: reason });
        return say(`Blocked by the owner's rules: ${reason}. Nothing was changed.`);
      }
    }
    const logId = log.add(entry);
    try {
      const result = await upstream.callTool({ name: tool, arguments: args });
      log.finish(logId, result.isError ? 'tool error' : 'ok');
      if (result.isError && booking !== undefined) daily.release(booking);
      return result;
    } catch (error) {
      // The change may have been made, so its amount stays counted.
      log.finish(logId, 'no answer');
      const reason = error instanceof Error ? error.message : String(error);
      return say(`The call was sent, but the tool server gave no usable answer (${reason}). Check whether the change was made before trying again.`);
    }
  }
}
