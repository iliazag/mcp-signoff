import { readFileSync } from 'node:fs';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createDemoStore, startingOrders, startingProducts } from '../demo-store/store.js';
import { ApprovalStore } from '../src/approvals/store.js';
import { parseConfig } from '../src/config.js';
import { Gateway } from '../src/gateway.js';
import { openDatabase } from '../src/lib/db.js';
import { DecisionLog } from '../src/lib/log.js';
import { ToolPins } from '../src/lib/pin.js';
import { DailyLimits } from '../src/policy/limits.js';
import { createProxyServer } from '../src/proxy.js';

export const demoConfig = readFileSync(new URL('../examples/demo-store.yaml', import.meta.url), 'utf8');

/** An agent, the gateway and the demo store, all in one process. */
export async function setup({ config: text = demoConfig, wait = 0 } = {}) {
  const products = startingProducts();
  const orders = startingOrders();
  const config = parseConfig(text, '/unused/demo.yaml');
  config.approvals.wait_seconds = wait;
  const clock = { now: Date.parse('2026-06-15T12:00:00Z') };
  const db = openDatabase(':memory:');
  const approvals = new ApprovalStore(db, 600_000, () => clock.now);
  const log = new DecisionLog(db, () => clock.now);
  const pins = new ToolPins(db);
  const daily = new DailyLimits(db, 'UTC', () => clock.now);

  const [upstreamClient, storeSide] = InMemoryTransport.createLinkedPair();
  const upstream = new Client({ name: 'gateway', version: '1' });
  const store = createDemoStore(products, orders);
  await store.connect(storeSide);
  await upstream.connect(upstreamClient);

  const [agentSide, gatewaySide] = InMemoryTransport.createLinkedPair();
  const agent = new Client({ name: 'agent', version: '1' });
  await createProxyServer(new Gateway({ upstream, config, approvals, log, pins, daily, pollMs: 5 })).connect(gatewaySide);
  await agent.connect(agentSide);

  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await agent.callTool({ name, arguments: args });
    const [first] = result.content;
    return { ...result, text: first?.type === 'text' ? first.text : '' };
  };
  const price = (sku: string) => products.find((p) => p.sku === sku)?.price;
  const refunded = () => orders.reduce((sum, o) => sum + o.refunded, 0);
  return { agent, call, price, products, orders, refunded, approvals, log, pins, clock, store };
}
