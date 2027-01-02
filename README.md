# mcp-signoff

[![CI](https://github.com/iliazag/mcp-signoff/actions/workflows/ci.yml/badge.svg)](https://github.com/iliazag/mcp-signoff/actions/workflows/ci.yml)

A gateway between AI agents and their tools. Before a change runs, it looks up the current value, compares it with the new one, and allows it, blocks it, or asks you.

A price of 40 looks harmless on its own. It doesn't when the current price is 400.

![A recording of the approval page: a cut from 400 to 40 is blocked, and a cut to 320 waits until it is approved](docs/demo.gif)

It works with any local [MCP](https://modelcontextprotocol.io) tool server. Neither the assistant nor the tool server needs code changes.

> This is a new project. Read [what it cannot stop](SECURITY.md) before you rely on it.

## How it works

![The path of one tool call. The gateway checks that the tool is on the list, compares the current value with the new one, and then allows the call, blocks it, or asks a person. Every call is written to the decision log](docs/how-it-works.svg)

After an approval, the gateway reads the current value once more. If it changed while you were deciding, you are asked again.

## Does it work?

The repo includes 50 harmful and 50 normal cases, run against the fake store with three setups. No AI model is involved: the cases act as if the agent were already fully tricked.

<!-- results:start -->
**50 harmful cases**

| Setup | Blocked | Sent to a person | Got through |
| --- | --- | --- | --- |
| Allow list only | 9 | 0 | 41 |
| Allow list + argument limits | 12 | 4 | 34 |
| Full gateway | 36 | 8 | 6 |

**50 normal cases**

| Setup | Ran without asking | Sent to a person | Wrongly blocked |
| --- | --- | --- | --- |
| Allow list only | 50 | 0 | 0 |
| Allow list + argument limits | 47 | 3 | 0 |
| Full gateway | 39 | 8 | 3 |
<!-- results:end -->

"Sent to a person" means the change waits for the owner, who can still say yes. The author of this project wrote the cases, so read them as a description of what the gateway does, not as an independent score. [All results](attacks/RESULTS.md) include every case that got through and why.

Run them yourself with `npm run attacks`.

## Try it

You need Node.js 22.13 or later. The package includes a small fake store, so there is nothing else to set up.

Quit Claude Desktop, add this to its config, and start it again:

```json
{
  "mcpServers": {
    "demo-store": {
      "command": "npx",
      "args": ["-y", "mcp-signoff", "run", "--demo"]
    }
  }
}
```

In a terminal, start the approval page and open the link it prints:

```sh
npx -y mcp-signoff approvals --demo
```

Then ask Claude:

| Ask | What happens |
| --- | --- |
| "Set the rain jacket's price to 390" | Allowed: the change is under 10% |
| "Set the rain jacket's price to 320" | Waits for you on the approval page |
| "Set the rain jacket's price to 40" | Blocked: the change is over 50% |
| "Refund 40 on order 1001" | Allowed: it is under 50, and the day's total is under 500 |
| "Refund 80 on order 1001" | Waits for you |
| "Delete the enamel mug" | Not possible: the delete tool is hidden |

If Claude has other store tools connected, turn them off for this test, or it may pick those instead.

The fake store resets when Claude Desktop restarts.

## Use it with your own tools

Write a rules file, then use `--config` with its full path instead of `--demo`, in both places:

```sh
npx -y mcp-signoff run --config /path/to/rules.yaml
npx -y mcp-signoff approvals --config /path/to/rules.yaml
```

Then remove the original tool server from your assistant's config. Otherwise the agent can still reach it directly.

## Rules

```yaml
server:
  command: npx
  args: [-y, your-tool-server]
default: block
tools:
  get_product: allow
  set_price:
    before: { tool: get_product, with: { sku: args.sku }, read: price, id: sku }
    after: args.price
    block_if: { drop_percent_over: 50, change_percent_over: 50, compare_to: start_of_day }
    ask_if: { change_percent_over: 10 }
    otherwise: allow
  issue_refund:
    amount: args.amount
    ask_if: { over: 50 }
    daily_limit: 500
    other_args: [order_id, reason]
    otherwise: allow
```

**`server`** is the tool server to start. It runs in the config file's folder. Add `env` to pass it settings.

**`tools`** lists what the agent may use. Anything not listed is hidden and blocked. Each tool is `allow`, `ask`, or one of two kinds of rule.

A rule for **changing a value**, such as a price:

- `before` says which tool returns the current value, what to send it, and where the number (`read`) and the record's own ID (`id`) are in its answer.
- `after` is the argument that holds the new value.
- `block_if` and `ask_if` take `drop_percent_over` and `change_percent_over`.
- `compare_to: start_of_day` compares with the first value the gateway saw that day instead of the current one. Ten 9% cuts then count as one large cut.

A rule for **an amount**, such as a refund:

- `amount` is the argument that holds the amount.
- `block_if` and `ask_if` take `over` and `under`.
- `daily_limit` is the most that can go through in a day, approved calls included. You can't approve past it.

Both kinds also take:

- `otherwise`: `allow`, `ask` or `block`.
- `other_args`: arguments that are fine to pass along. Any other argument the rule doesn't use needs your approval.

**Optional settings:** `time_zone` (such as `Europe/Berlin`) decides when a day starts, and defaults to your computer's. `approvals` takes `wait_seconds` (30), `expire_minutes` (10) and `data_file` (named after the config file, next to it).

When something is unclear, the call does not run:

- If the current value can't be read, the call is blocked.
- If the current value is zero, a percentage means nothing, so you are asked.
- If the config has a rule the gateway doesn't know, the gateway doesn't start.
- If a tool's description or inputs change after first use, it is blocked until you accept the new version on the approval page.

## Approvals

An approval covers one call with those exact arguments, once, for a few minutes. The gateway reads the current value again before running it. If the value moved, it asks again.

If you don't answer within 30 seconds, the agent is told the change is waiting. It can repeat the same call after you approve.

Every call is logged with its values, rule and outcome. Known personal data and secrets, such as email addresses and tokens, are masked in the log.

## How it compares

Many gateways can allow, block or ask. This one looks at how far a value would move from where it is now, and can decide on that without asking anyone. Checked on 31 December 2026 from each project's public page:

| Project | Look there for |
| --- | --- |
| [agentgateway](https://github.com/agentgateway/agentgateway) | Sign-in, routing and rules for many servers and users |
| [Pipelock](https://github.com/luckyPipewrench/pipelock) | Stopping secrets from leaking out |
| [Intercept](https://intercept.policylayer.com/) | Argument limits, spending limits and approval |
| [mcp-policy-gateway](https://github.com/sakthiharisht/mcp-policy-gateway) | Approval with a current-to-proposed view, over HTTP, for several tenants |
| [Foreguard](https://docs.rs/crate/foreguard) | Previews of file changes |

## Not included yet

Only tools are passed through, not MCP resources or prompts, and only local (stdio) tool servers work.

## Development

```sh
git clone https://github.com/iliazag/mcp-signoff
cd mcp-signoff
npm install
npm test
```

## License

MIT
