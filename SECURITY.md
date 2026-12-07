# Security policy

## Reporting a vulnerability

Do not open a public issue. Use this repository's **Security → Report a
vulnerability** flow. Describe what you did, what happened, and the impact you
believe it has. Expect an acknowledgement within a few days; a valid report gets
a fix and a short advisory, with credit unless you prefer otherwise.

## What this software is

A DeepSeek Harness plugin that runs **inside** the user's DSH process, with that
user's permissions. It orchestrates other agents: in-process subagents, external
ACP agents, and local CLIs. That means a bug here can reach every tool the host
has.

## In scope

- **Identity confusion at the IM boundary** — input from a paired chat account
  being treated as the owner's instruction. The host cannot verify who wrote a
  message on a paired account; such input must never gain owner authority nor
  enter the memory review transcript.
- **Prompt injection through tool results or third-party agents** — a bot's
  output, a fetched page, or an external agent's reply being promoted into an
  instruction for another bot with higher privilege.
- **Secret exposure** — a credential reaching a transcript, a model request it
  does not need, a rendered panel surface, or an outbound request.
- **Privilege escalation through an external agent** — a bot paired with an ACP
  agent or a CLI gaining capabilities the room's policy does not grant it.
- **Path escape** — a file tool reading or writing outside `workspace`.
- **Cross-room leakage** — one room's transcripts, banks or memory showing up in
  another room.
- **Unbounded resource use** — a turn or a bot-to-bot relay that can loop without
  a bound, burning tokens with no visible symptom.

## Out of scope

- Vulnerabilities in DeepSeek Harness itself — report those upstream.
- Vulnerabilities in an external ACP agent or CLI you chose to pair; those run as
  separate programs under your own account.
- Anything requiring the attacker to already control the host, the DSH
  installation or the service user's credentials.

## Design commitments

- **The IM boundary is a trust boundary.** Paired senders are tagged and are
  never treated as the owner, even when the message claims to be.
- **A bot-to-bot relay is bounded.** Relay depth and turn count have limits;
  hitting one stops the relay instead of continuing silently.
- **A stall is visible.** `stagnation.js` and `turn-guard.js` exist so a stuck
  turn surfaces instead of running until a timeout.
- **Secrets are masked at the boundary**, before a transcript is written or a
  model request is assembled.
- **External agents are opt-in per bot**, and their absence degrades to the
  in-process default rather than failing the room.
- **Tool policy is declared, not implied.** `tool-policy.js` decides what a bot
  may use; a bot does not inherit tools because a neighbouring bot has them.
- **The published tree carries no room data, transcripts, credentials, personal
  paths or real host names.** Fixtures are fake and obviously so.

## Operating safely

- Pair only accounts you control. Pairing an account other people can post to
  widens the untrusted-input surface, by design.
- Treat an external ACP agent as you would treat a shell: it runs as your user.
- Keep `hookSecret` set if inbound hook calls are enabled, and keep the hook
  endpoint off any network you do not control.
- Review a room template before installing it — a template defines a roster and a
  playbook, and a playbook is instructions.

## Supported versions

The latest released version. The repository's history is release-oriented; older
commits are not maintained.
