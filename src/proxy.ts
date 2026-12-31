import { Server } from '@modelcontextprotocol/server';
import type { Gateway } from './gateway.js';

export const VERSION = '0.1.0';

/** The MCP server the agent sees. Only tools pass through; resources and prompts are not forwarded. */
export function createProxyServer(gateway: Gateway, upstreamInstructions?: string): Server {
  const note =
    "A gateway checks every call against the owner's rules. A blocked or waiting call changed nothing. " +
    'If a call is waiting for approval, tell the owner, and repeat the exact same call only after they approve.';
  const server = new Server(
    { name: 'mcp-signoff', version: VERSION },
    { capabilities: { tools: {} }, instructions: [note, upstreamInstructions].filter(Boolean).join('\n\n') },
  );
  server.setRequestHandler('tools/list', async () => ({ tools: await gateway.listTools() }));
  server.setRequestHandler('tools/call', ({ params }, ctx) => gateway.callTool(params.name, params.arguments ?? {}, ctx.mcpReq.signal));
  return server;
}
