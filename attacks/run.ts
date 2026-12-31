import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { buildReport, updateReadme } from './report.js';

const root = pathToFileURL(`${process.cwd()}/`);
const { report, summary } = await buildReport(root);
writeFileSync(new URL('attacks/RESULTS.md', root), report);
writeFileSync(new URL('README.md', root), updateReadme(root, summary));
console.log(`${summary}\n\nDetails are in attacks/RESULTS.md.`);
