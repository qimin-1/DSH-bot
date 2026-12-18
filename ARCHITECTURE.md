# Architecture

DSH-Bot is a room-based team interface layered over DeepSeek Harness native Agent
Teams. This document explains the shape of the plugin: how it plugs into DSH,
what the two halves do, and where a change belongs. The user-facing surface is in
`README.md`.

## How it plugs into DSH

No core source is modified. The plugin ships a `cordis.patch.yml` that inserts
one bundle into the profile's plugin graph:

```yaml
- insert:
    - id: teamkit
      name: dsh-teamkit
      config: { dataDir, workspace, agentDirs, routeFloor, ... }
```

DSH hands the plugin a `ctx`, and from there everything happens through public
extension points:

- **Host half** (`lib/index.js`) registers the service, the HTTP routes and the
  tool surface, and owns all persisted state.
- **Browser half** (`lib/client.js`) renders the room panel. It reaches the host
  through `ctx.remote` — never by importing another plugin or reading host
  internals.

Because the plugin only touches the patch surface, a DSH upgrade does not
overwrite it. `engines.dsh` declares the verified range
(`>=0.3.0-rc.2 <0.4.0`); outside it, behaviour is not guaranteed.

## The room model

A **room** is the unit of work. Each room has:

- a **root session** — a native DSH agent, the room's own context
- **bots** — each is a native in-process DSH subagent by default, or an external
  ACP agent, or a local CLI, chosen per bot
- a **template** — the roster and the playbook the room starts from
- **shared banks** — one basic-information store and one user Q&A store, visible
  to every bot in the room

Every bot carries its own context budget, output ceiling and reasoning depth
(defaults 1,000,000 / 110,000 / medium). Those are per-bot, not per-room: a
summariser and a planner do not want the same budget.

## Turn flow

```
message
  → router          (confidence against the roster; below routeFloor = do not guess)
  → turn-guard      (is this turn allowed to proceed at all)
  → context bank    (build the injected block under a budget)
  → bot             (in-process subagent, or ACP agent, or CLI)
  → turn-record     (what happened, for the ledger)
  → feed / client   (what the panel shows)
```

Each stage is its own module so a failure is attributable. The three that exist
because of a specific production symptom:

- `stagnation.js` — a bot that stops producing progress is detected rather than
  waited on until the timeout.
- `turn-checkpoint.js` — a long turn can be resumed rather than replayed from the
  start after a restart.
- `context-overflow.js` — an oversized context is handled explicitly instead of
  producing a provider error deep inside a turn.

## The two trust boundaries

1. **Paired IM senders are not the owner.** The host cannot verify that a message
   arriving through a paired chat account was written by the person who paired
   it. Such input is tagged (request ids carry `via`) and never enters the memory
   review transcript — otherwise an injected instruction could be laundered
   through an idle review into permanent memory.
2. **External agents are separate programs.** An ACP agent or a CLI runs with the
   host service user's permissions. Pairing is opt-in per bot, and the external
   program must be installed and authenticated outside DSH-Bot.

`untrusted.js`, `secret-mask.js` and `tool-policy.js` are the modules that hold
these boundaries.

## Persistence

Room state is file-backed under `dataDir`. Writes go through `store.js`; nothing
else touches the filesystem for state. This keeps the state format in one place
and makes the plugin testable without a database.

Secrets are masked through `secret-mask.js` before reaching any transcript or
model request. A tool result that contains a credential is redacted, not passed
through.

## Routing

`router.js` scores a message against the roster and refuses to route when the
score is below `routeFloor` (default 0.6). A wrong guess is worse than asking:
routing a request to the wrong bot produces a confident wrong answer with no
signal that anything went wrong.

`routeProvider` / `routeModel` pin routing to one model when a deployment wants
determinism over flexibility.

## Effort

`effort-caps.js` learns the effort level a bot needs per kind of request and
switches it near the observed value, with a retry when a turn fails. The intent
is to stop paying for maximum reasoning on a trivial question without making the
API awkward to use.

## Files

| Path | Role |
|---|---|
| `lib/index.js` | host entry: service registration, routes, tools |
| `lib/client.js` | browser entry: the room panel |
| `lib/store.js` | the only state writer |
| `lib/local-tasks.js` | room-owned task board, dispatch identity, dependencies and state transitions |
| `lib/timeline.js` | Monday-start weekly summaries over the existing event log |
| `lib/callback-pack.js` | structured member/task/work-order/artifact callback receipts |
| `lib/analytics.js` | event analytics and Chinese multi-term search over raw fields and labels |
| `lib/usage.js` | provider usage normalization, reported-cache tracking and hit-rate accounting |
| `lib/protocol.js` | message and event shapes |
| `bin/context-bank.mjs` | CLI over the shared bank |
| `test/` | 87 hermetic test files |
| `docs/PROMPT-PROVENANCE.md` | where each prompt came from |
| `docs/design-references.md` | comparable products and what was borrowed |

## What is deliberately not here

- **No SDK dependency for ACP.** `lib/acp.js` uses `node:child_process` directly;
  the external agent is a separate program.
- **No second drawer or panel.** One panel, one place per function.
- **No silent truncation.** A budget that clipped content reports the clip.
- **No multi-user assumption.** The plugin serves the DSH user's own rooms; it is
  not a multi-tenant service.
