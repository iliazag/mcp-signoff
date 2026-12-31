# Security

## What the gateway cannot stop

- **Going around it.** It only sees calls sent through it. An agent with another route to the same system is not covered.
- **An agent with a shell on the same account.** It could edit the config, or write an approval straight into the data file. Run such an agent in a container or under another user account.
- **A dishonest tool server.** The current value comes from that server, so a compromised one can lie about it.
- **A small timing gap.** The value could change between the last read and the write. MCP has no way to lock a record.
- **Slow changes over several days.** Daily limits start again each day. The day's first value is the first one the gateway saw, not the value at midnight.
- **Small changes to many records.** Each product has its own limits. Nothing limits how many products change.
- **Steps that stay under every limit.** A change you refused can still be reached in smaller steps, up to the daily limit.
- **Refunds the tool server reports wrongly.** A refund that comes back as an error does not count toward the daily limit. If the server made it anyway, the total is too low. A call with no answer does count.
- **A tool that was bad from the start.** The gateway trusts each tool's definition on first use and reports later changes. It also can't see a change in what a tool does if its definition stays the same.
- **Hidden instructions in tool results.** The gateway limits what a tricked agent can do. It does not detect the trick.
- **A careless yes.** A clear before and after helps, but you can still approve a bad change.

## What is stored

The data file holds the decision log, open approvals, daily totals and accepted tool definitions, and only your user account can read it. The log masks known personal data and secrets by field name, and email addresses anywhere. Other personal data in free text is not masked. A waiting request keeps its full arguments so you can read them.

## Reporting a problem

Please use GitHub's private vulnerability reporting on this repository instead of a public issue.
