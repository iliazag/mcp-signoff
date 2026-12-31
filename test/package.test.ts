import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { VERSION } from '../src/proxy.js';

const read = (file: string) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));

test('every file names the same version and registry name', () => {
  const pkg = read('package.json');
  const server = read('server.json');
  expect([VERSION, server.version, server.packages[0].version]).toEqual([pkg.version, pkg.version, pkg.version]);
  expect(server.name).toBe(pkg.mcpName);
});
