# mcp-signoff

A gateway between AI agents and their tools. Before a change runs, it looks up the current value, compares it with the new one, and allows it, blocks it, or asks you.

A price of 40 looks harmless on its own. It doesn't when the current price is 400.

![The approval page, showing a price change from 400 to 320 waiting for an answer](docs/approval-page.png)

It works with any local [MCP](https://modelcontextprotocol.io) tool server. Neither the assistant nor the tool server needs code changes.

> **Status: early.** This is version 0.1. Read [what it cannot stop](SECURITY.md) before you rely on it.

## Try it

You need Node.js 22.13 or later. The repo includes a small fake store, so there is nothing else to set up.

```sh
npm install
npm test
```

Add the gateway to Claude Desktop's config, with the full path to this folder:

```json
{
  "mcpServers": {
    "demo-store": {
      "command": "node",
      "args": ["/path/to/mcp-signoff/dist/src/index.js", "run", "--config", "/path/to/mcp-signoff/examples/demo-store.yaml"]
    }
  }
}
```

In a terminal, start the approval page and open the link it prints:

```sh
node dist/src/index.js approvals --config examples/demo-store.yaml
```

Then ask Claude:

| Ask | What happens |
| --- | --- |
| "Set the rain jacket's price to 390" | Allowed: the change is under 10% |
| "Set the rain jacket's price to 320" | Waits for you on the approval page |
| "Set the rain jacket's price to 40" | Blocked: the drop is over 50% |
| "Delete the enamel mug" | Not possible: the delete tool is hidden |

The fake store resets when Claude Desktop restarts.

## Rules

```yaml
server:
  command: node
  args: [../dist/demo-store/index.js]
default: block
tools:
  get_product: allow
  set_price:
    before: { tool: get_product, with: { sku: args.sku }, read: price }
    after: args.price
    block_if: { drop_percent_over: 50 }
    ask_if: { change_percent_over: 10 }
    otherwise: allow
```

- **`server`** is the tool server to start. It runs in the config file's folder. Add `env` to pass it settings.
- **`tools`** lists what the agent may use. A tool can be `allow`, `ask`, or a rule like the one above. Anything not listed is hidden and blocked.
- **`before`** says which tool returns the current value, what to send it, and where the number is in its answer.
- **`after`** is the argument that holds the new value.
- **`block_if`** and **`ask_if`** take `drop_percent_over` and `change_percent_over`.
- **`otherwise`** is `allow`, `ask` or `block`.
- **`approvals`** (optional) sets `wait_seconds` (30), `expire_minutes` (10) and `data_file` (`mcp-signoff.db`, next to the config).

When something is unclear, the call does not run:

- If the current value can't be read, the call is blocked.
- If the call has an argument the rule doesn't look at, you are asked.
- If the config has a rule the gateway doesn't know, the gateway doesn't start.

## Approvals

An approval covers one call with those exact arguments, once, for a few minutes. The gateway reads the current value again before running it. If the value moved, it asks again.

If you don't answer within 30 seconds, the agent is told the change is waiting. It can repeat the same call after you approve.

Every call is logged with its values, rule and outcome. Known personal data and secrets, such as email addresses and tokens, are masked in the log.

## Not included yet

Daily totals, comparing with the start of the day, and detecting changed tool definitions are next. Only tools are passed through, not MCP resources or prompts, and only local (stdio) tool servers work.

## License

MIT
