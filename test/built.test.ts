import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { demoConfig } from './helpers.js';

// Runs the built programs as separate processes, the way an assistant and an owner run them.
const entry = resolve('dist/src/index.js');
const folder = mkdtempSync(join(tmpdir(), 'signoff-'));
const config = join(folder, 'rules.yaml');
const agent = new Client({ name: 'agent', version: '1' });
let owner: ChildProcess;
let link: string;

beforeAll(async () => {
  writeFileSync(config, `${demoConfig.replace('../dist', resolve('dist'))}\napprovals: { wait_seconds: 10 }\n`);
  owner = spawn(process.execPath, [entry, 'approvals', '--config', config, '--port', '0']);
  link = await new Promise((done) => {
    let output = '';
    owner.stdout!.on('data', (chunk) => {
      output += chunk;
      const found = /http:\S+/.exec(output);
      if (found) done(found[0]);
    });
  });
  await agent.connect(new StdioClientTransport({ command: process.execPath, args: [entry, 'run', '--config', config], stderr: 'ignore' }));
});
afterAll(async () => {
  await agent.close();
  owner.kill();
  rmSync(folder, { recursive: true });
});

test('an approval on the page releases the waiting call', async () => {
  const running = agent.callTool({ name: 'set_price', arguments: { sku: 'JKT-02', price: 300 } });
  const cookie = (await fetch(link, { redirect: 'manual' })).headers.get('set-cookie')!.split(';')[0]!;
  const { origin } = new URL(link);
  let id: string | undefined;
  await expect.poll(async () => {
    id = /name="id" value="([^"]+)"/.exec(await (await fetch(origin, { headers: { cookie } })).text())?.[1];
    return id;
  }, { timeout: 5000 }).toBeDefined();
  await fetch(`${origin}/answer`, { method: 'POST', headers: { cookie, origin }, body: new URLSearchParams({ id: id!, answer: 'approved' }) });
  expect((await running).structuredContent).toMatchObject({ sku: 'JKT-02', price: 300 });
});

test('the data file is readable by its owner only', () => {
  expect(statSync(join(folder, 'mcp-signoff.db')).mode & 0o777).toBe(0o600);
});
