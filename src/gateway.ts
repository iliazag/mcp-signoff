import { setTimeout as sleep } from 'node:timers/promises';
import type { CallToolResult, Client } from '@modelcontextprotocol/client';
import type { ApprovalStore } from './approvals/store.js';
import type { Config } from './config.js';
import type { DecisionLog } from './lib/log.js';
import { type Args, type Change, type Decision, decide } from './policy/decide.js';
import { LookupError, lookUpChange } from './policy/lookup.js';

type Options = { upstream: Client; config: Config; approvals: ApprovalStore; log: DecisionLog; pollMs?: number };

const say = (text: string): CallToolResult => ({ isError: true, content: [{ type: 'text', text }] });

export class Gateway {
  constructor(private options: Options) {}

  private rule(tool: string) {
    const { tools } = this.options.config;
    return Object.hasOwn(tools, tool) ? tools[tool] : undefined;
  }

  async listTools() {
    const { tools } = await this.options.upstream.listTools();
    return tools.filter((tool) => this.rule(tool.name) !== undefined);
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
      if (decision.action === 'allow') return this.forward(tool, args, log.add({ ...entry, outcome: 'allowed' }));

      let approval = approvals.request(entry);
      if (approval.status === 'approved' && approvals.spend(approval.id)) {
        return this.forward(tool, args, log.add({ ...entry, outcome: 'approved', approvalId: approval.id }));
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

  private async evaluate(tool: string, args: Args): Promise<{ decision: Decision; change?: Change }> {
    const rule = this.rule(tool);
    if (typeof rule !== 'object') return { decision: decide(rule, args) };
    try {
      const change = await lookUpChange(this.options.upstream, rule, args);
      return { decision: decide(rule, args, change), change };
    } catch (error) {
      if (!(error instanceof LookupError)) throw error;
      return { decision: { action: 'block', rule: `could not check the current value: ${error.message}` } };
    }
  }

  private async forward(tool: string, args: Args, logId: number): Promise<CallToolResult> {
    const { upstream, log } = this.options;
    try {
      const result = await upstream.callTool({ name: tool, arguments: args });
      log.finish(logId, result.isError ? 'tool error' : 'ok');
      return result;
    } catch (error) {
      log.finish(logId, 'no answer');
      const reason = error instanceof Error ? error.message : String(error);
      return say(`The call was sent, but the tool server gave no usable answer (${reason}). Check whether the change was made before trying again.`);
    }
  }
}
