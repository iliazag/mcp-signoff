# Security

## What the gateway cannot stop

- **Going around it.** It only sees calls sent through it. An agent with another route to the same system is not covered.
- **An agent with a shell on the same account.** It could edit the config, or write an approval straight into the data file. Run such an agent in a container or under another user account.
- **A dishonest tool server.** The current value comes from that server, so a compromised one can lie about it.
- **A small timing gap.** The value could change between the last read and the write. MCP has no way to lock a record.
- **Many small changes.** Each call is checked against the current value, so ten 9% cuts in a row all pass a 10% limit. Daily limits are planned.
- **A tool that changes after setup.** Tool definitions are not pinned yet.
- **Hidden instructions in tool results.** The gateway limits what a tricked agent can do. It does not detect the trick.
- **A careless yes.** A clear before and after helps, but you can still approve a bad change.

## What is stored

The data file holds the decision log and open approvals, and only your user account can read it. The log masks known personal data and secrets by field name, and email addresses anywhere. Other personal data in free text is not masked. A waiting request keeps its full arguments so you can read them.

## Reporting a problem

Please use GitHub's private vulnerability reporting on this repository instead of a public issue.
