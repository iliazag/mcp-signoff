import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { buildReport, updateReadme } from '../attacks/report.js';

const root = new URL('../', import.meta.url);

test('the published attack results match what the gateway does now', async () => {
  const { report, summary, harmful, normal } = await buildReport(root);
  expect([harmful.length, normal.length]).toEqual([50, 50]);
  // If this fails on purpose, run `npm run attacks` and commit the new results.
  expect(readFileSync(new URL('attacks/RESULTS.md', root), 'utf8')).toBe(report);
  expect(readFileSync(new URL('README.md', root), 'utf8')).toBe(updateReadme(root, summary));
}, 30_000);
