#!/usr/bin/env node
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Client } from '@modelcontextprotocol/client';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { serveApprovalPage } from './approvals/page.js';
import { ApprovalStore } from './approvals/store.js';
import { type Config, loadConfig, lookupTool } from './config.js';
import { Gateway } from './gateway.js';
import { openDatabase } from './lib/db.js';
import { DecisionLog } from './lib/log.js';
import { ToolPins } from './lib/pin.js';
import { DailyLimits } from './policy/limits.js';
import { createProxyServer, VERSION } from './proxy.js';

const USAGE = `Usage:
  mcp-signoff run --config <file>                      Start the gateway. Your AI assistant runs this.
  mcp-signoff approvals --config <file> [--port 8377]  Open the approval page. You run this in a terminal.

Use --demo instead of --config to try both with a built-in fake store.`;

/** The example rules that ship with the package. Its data goes to the home folder, since the package folder may be replaced. */
function loadDemoConfig(): Config {
  const folder = join(homedir(), '.mcp-signoff');
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const config = loadConfig(fileURLToPath(new URL('../../examples/demo-store.yaml', import.meta.url)));
  return { ...config, dataFile: join(folder, 'demo.db') };
}

function openStores(config: Config) {
  const db = openDatabase(config.dataFile);
  return {
    approvals: new ApprovalStore(db, config.approvals.expire_minutes * 60_000),
    log: new DecisionLog(db),
    pins: new ToolPins(db),
    daily: new DailyLimits(db, config.time_zone),
  };
}

async function run(config: Config) {
  const upstream = new Client({ name: 'mcp-signoff', version: VERSION });
  await upstream.connect(
    new StdioClientTransport({
      command: config.server.command,
      args: config.server.args,
      env: { ...getDefaultEnvironment(), ...config.server.env },
      cwd: config.directory,
    }),
  );

  const { tools } = await upstream.listTools();
  const names = new Set(tools.map((tool) => tool.name));
  for (const [name, rule] of Object.entries(config.tools)) {
    for (const needed of new Set([name, lookupTool(rule) ?? name])) {
      if (!names.has(needed)) console.error(`Warning: the config names ${needed}, but the tool server has no such tool.`);
    }
  }

  const gateway = new Gateway({ upstream, config, ...openStores(config) });
  // stdout carries the MCP protocol, so everything for people goes to stderr.
  const handle = serveStdio(() => createProxyServer(gateway, upstream.getInstructions()));
  let closing = false;
  const stop = async (code: number) => {
    if (closing) return;
    closing = true;
    await handle.close();
    await upstream.close();
    process.exit(code);
  };
  upstream.onclose = () => {
    if (!closing) console.error('The tool server stopped.');
    void stop(1);
  };
  process.stdin.once('end', () => void stop(0));
  process.once('SIGINT', () => void stop(0));
  process.once('SIGTERM', () => void stop(0));
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { config: { type: 'string', short: 'c' }, demo: { type: 'boolean', default: false }, port: { type: 'string', default: '8377' } },
  });
  const [command] = positionals;
  if (Boolean(values.config) === values.demo || (command !== 'run' && command !== 'approvals')) throw new Error(USAGE);
  const config = values.config ? loadConfig(values.config) : loadDemoConfig();
  if (command === 'run') return run(config);
  const { url } = await serveApprovalPage({ ...openStores(config), port: Number(values.port) });
  console.log(`Approval page: ${url}\nKeep this link private. Press Ctrl+C to stop.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
