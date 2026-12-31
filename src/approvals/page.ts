import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { DecisionLog, LogEntry } from '../lib/log.js';
import type { ChangedTool, ToolPins } from '../lib/pin.js';
import type { Approval, ApprovalStore } from './store.js';

const escapeHtml = (value: unknown) =>
  String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const change = (row: { before: number | null; after: number | null }) =>
  row.before === null ? '' : `<span class="old">${row.before}</span> → <b>${row.after}</b>`;

const card = (a: Approval) => `
  <article>
    <h2>${escapeHtml(a.tool)}</h2>
    ${a.before === null ? '' : `<p class="change">${change(a)}</p>`}
    <p>Asked because: ${escapeHtml(a.rule)}</p>
    <pre>${escapeHtml(JSON.stringify(JSON.parse(a.args), null, 2))}</pre>
    <form method="post" action="/answer">
      <input type="hidden" name="id" value="${escapeHtml(a.id)}">
      <button name="answer" value="approved" class="yes">Approve once</button>
      <button name="answer" value="refused">Refuse</button>
    </form>
  </article>`;

const changedTool = (t: ChangedTool) => `
  <article>
    <h2>${escapeHtml(t.tool)} changed</h2>
    <p>The tool server now describes this tool differently. It is blocked until you accept the new version.</p>
    <div class="versions">
      <div><b>Accepted before</b><pre>${escapeHtml(t.definition)}</pre></div>
      <div><b>New version</b><pre>${escapeHtml(t.new_definition)}</pre></div>
    </div>
    <form method="post" action="/accept">
      <input type="hidden" name="tool" value="${escapeHtml(t.tool)}">
      <button name="hash" value="${escapeHtml(t.new_hash)}" class="yes">Accept new version</button>
    </form>
  </article>`;

const row = (e: LogEntry) => `
  <tr><td>${escapeHtml(new Date(e.at).toLocaleTimeString())}</td><td>${escapeHtml(e.tool)}</td><td><code>${escapeHtml(e.args)}</code></td>
  <td>${change(e)}</td><td><span class="tag ${e.outcome}">${e.outcome}</span></td><td>${escapeHtml(e.rule)}</td></tr>`;

const STYLE = `
  :root { color-scheme: light dark; --line: light-dark(#ddd, #444); --quiet: light-dark(#666, #aaa); }
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 900px; margin: 2rem auto; padding: 0 1rem; }
  article { border: 1px solid var(--line); border-radius: 8px; padding: 1rem 1.25rem; margin: 1rem 0; }
  h2 { font-size: 1.1rem; margin: 0; } .change { font-size: 1.8rem; margin: .5rem 0; } .old { color: var(--quiet); }
  pre { overflow: auto; max-height: 20rem; padding: .75rem; border: 1px solid var(--line); border-radius: 6px; font-size: .85rem; }
  button { font: inherit; padding: .5rem 1rem; border-radius: 6px; border: 1px solid var(--line); cursor: pointer; }
  .yes { background: #1a6b3c; color: #fff; border-color: #1a6b3c; }
  .versions { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr)); gap: 1rem; } .versions > div { min-width: 0; }
  .log { overflow-x: auto; } table { border-collapse: collapse; width: 100%; font-size: .85rem; }
  td, th { text-align: left; padding: .4rem .6rem .4rem 0; border-bottom: 1px solid var(--line); vertical-align: top; }
  .empty { color: var(--quiet); } .tag { font-weight: 600; }
  .blocked, .refused { color: light-dark(#b3261e, #ff8a80); } .allowed, .approved { color: light-dark(#1a6b3c, #7bd99b); }`;

function html(approvals: Approval[], changed: ChangedTool[], entries: LogEntry[], version: string, nonce: string): string {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${approvals.length + changed.length > 0 ? `(${approvals.length + changed.length}) ` : ''}mcp-signoff</title><style nonce="${nonce}">${STYLE}</style>
<h1>Waiting for you</h1>
${approvals.map(card).join('') + changed.map(changedTool).join('') || '<p class="empty">Nothing is waiting. New requests appear here by themselves.</p>'}
<h1>Recent decisions</h1>
<div class="log"><table><tr><th>Time</th><th>Tool</th><th>Arguments</th><th>Change</th><th>Outcome</th><th>Rule</th></tr>
${entries.map(row).join('')}</table></div>
<script nonce="${nonce}">
setInterval(async () => {
  const reply = await fetch('/version').catch(() => null);
  if (reply?.ok && (await reply.text()) !== '${version}') location.reload();
}, 1500);
</script></html>`;
}

async function readForm(request: IncomingMessage): Promise<URLSearchParams> {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 10_000) throw new Error('too large');
  }
  return new URLSearchParams(body);
}

/** Serves the approval page on this computer only. The link's token is needed to see or answer anything. */
export async function serveApprovalPage(
  { approvals, log, pins, port }: { approvals: ApprovalStore; log: DecisionLog; pins: ToolPins; port: number },
): Promise<{ url: string; server: Server }> {
  const token = randomBytes(24).toString('base64url');
  let host = '';
  const hash = (value: string) => createHash('sha256').update(value).digest();
  const matches = (value: string | null | undefined) => timingSafeEqual(hash(value ?? ''), hash(token));

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const nonce = randomBytes(16).toString('base64');
    response.setHeader('Content-Security-Policy', `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`);
    response.setHeader('Referrer-Policy', 'same-origin');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'no-store');
    const end = (status: number, text: string, type = 'text/plain') => {
      response.writeHead(status, { 'Content-Type': `${type}; charset=utf-8` }).end(text);
    };

    // Stops other websites from reaching the page through a name that points to 127.0.0.1.
    if (request.headers.host !== host) return end(403, 'Wrong host');
    const url = new URL(request.url ?? '/', `http://${host}`);

    if (request.method === 'GET' && url.pathname === '/' && matches(url.searchParams.get('token'))) {
      response.writeHead(303, { 'Set-Cookie': `mcp_signoff=${token}; HttpOnly; SameSite=Strict; Path=/`, Location: '/' }).end();
      return;
    }
    const cookie = /(?:^|; )mcp_signoff=([^;]+)/.exec(request.headers.cookie ?? '')?.[1];
    if (!matches(cookie)) return end(401, 'Open the full link that mcp-signoff printed in your terminal.');

    const waiting = approvals.pending();
    const changed = pins.changed();
    const entries = log.recent();
    const version = hash([...waiting.map((a) => a.id), ...changed.map((t) => t.new_hash), entries[0]?.id, entries[0]?.result].join()).toString('hex');
    if (request.method === 'GET' && url.pathname === '/version') return end(200, version);
    if (request.method === 'GET' && url.pathname === '/') return end(200, html(waiting, changed, entries, version, nonce), 'text/html');
    if (request.method === 'POST' && (url.pathname === '/answer' || url.pathname === '/accept')) {
      if (request.headers.origin !== `http://${host}`) return end(403, 'Wrong origin');
      const form = await readForm(request);
      if (url.pathname === '/accept') {
        if (!pins.accept(form.get('tool') ?? '', form.get('hash') ?? '')) return end(409, 'This tool changed again or was already accepted. Go back and reload.');
        response.writeHead(303, { Location: '/' }).end();
        return;
      }
      const answer = form.get('answer');
      if (answer !== 'approved' && answer !== 'refused') return end(400, 'Unknown answer');
      if (!approvals.answer(form.get('id') ?? '', answer)) return end(409, 'This request was already answered or has expired. Go back and reload.');
      response.writeHead(303, { Location: '/' }).end();
      return;
    }
    end(404, 'Not found');
  };

  const server = createServer((request, response) => {
    handle(request, response).catch(() => {
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const address = server.address();
  host = `127.0.0.1:${typeof address === 'object' ? address?.port : port}`;
  return { url: `http://${host}/?token=${token}`, server };
}
