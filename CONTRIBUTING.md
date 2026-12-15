# Contributing to dsh-Bot (dsh-teamkit)

dsh-Bot is a DeepSeek Harness plugin: a room-based team interface over DSH's native
Agent Teams. This document covers how to build on it and how to change it. The
product surface (rooms, bots, templates, tools, routes) is documented in
`README.md`; read that first if you have not.

## Prerequisites

| Item | Version | Notes |
|---|---|---|
| DeepSeek Harness | `>=0.2.3-alpha.2 <0.3.0` | declared in `engines.dsh`; needs native Agent Teams and in-process subagents |
| Node.js | the version your DSH runs | the plugin is an in-process module, not a standalone program |

There is **no build step** and **no runtime dependency**: `lib/` is plain ESM,
the ACP client uses only `node:child_process`. The plugin is loaded by DSH from
this directory.

## Install locally for development

Copy or link the directory into the profile's `plugins/`, then add the bundle
row:

```json
"dsh-teamkit": "link:/path/to/dsh-teamkit"
```

and add `dsh-teamkit` to `dsh.profile.bundles`. The bundled `cordis.patch.yml`
inserts the plugin with defaults:

| Key | Default | Meaning |
|---|---|---|
| `dataDir` | `''` | where room state is persisted; empty means the host default |
| `workspace` | `''` | working directory for bots that use file tools |
| `agentDirs` | `[]` | extra directories to discover ACP agents in |
| `routeFloor` | `0.6` | minimum routing confidence; below this the message is not routed on a guess |
| `routeProvider` / `routeModel` | `''` | pin routing to one model |
| `sendTimeoutMs` | `3600000` | a long-running turn is not killed early |
| `tickMs` | `60000` | scheduler tick |
| `routinesEnabled` | `true` | scheduled routines |
| `hookSecret` | `''` | shared secret for inbound hook calls |
| `agentPreset` | `standard` | applied when a room's root session is created; `''` inherits the host default |

## The one command that matters

```bash
npm test
```

That is `node --test test/*.test.mjs` over 54 test files. Tests are hermetic:
no network, no real model call, no real agent process — ACP and model calls are
faked at the port. A test that needs a live agent belongs in a manual runbook,
not in `test/`.

## Where a change belongs

`lib/` is one module per concern, and the split is deliberate — a room feature
should not need to edit the router, and the router should not need to know about
memory formatting:

| Area | Modules |
|---|---|
| Room and turn lifecycle | `room-chat.js`, `turn-guard.js`, `turn-checkpoint.js`, `turn-record.js`, `queue-policy.js` |
| Routing and discovery | `router.js`, `discover.js`, `catalog.js`, `models.js` |
| Context and memory | `context-bank.js`, `context-memory.js`, `context-overflow.js`, `context-policy.js`, `discipline.js` |
| Effort and stagnation | `effort-caps.js`, `stagnation.js`, `super-work.js` |
| Bot identity and notes | `bot-notes.js`, `library.js`, `template.js`, `prefs.js` |
| External agents | `acp.js`, `cli.js` |
| Protocol and safety | `protocol.js`, `untrusted.js`, `secret-mask.js`, `tool-policy.js` |
| Presentation | `client.js`, `feed.js`, `narration.js`, `export.js`, `analytics.js` |
| Entry points | `index.js` (host), `client.js` (browser half), `bin/context-bank.mjs` (CLI) |

Adding a capability means adding a module plus a registration, not adding a case
to `index.js`. If a change would touch more than two of these areas, it is worth
checking whether the seam is in the wrong place before writing the code.

## Changing behaviour that has a test

Any change to routing, context budgeting, effort caps, queueing or the
untrusted-input boundary needs a test that fails before the change. Those are the
parts where a regression is invisible in normal use and expensive in production.

Specific invariants that must not be relaxed without a deliberate decision:

- **Untrusted input never gains authority.** A message from a paired IM sender,
  whose identity the host cannot verify, never enters the memory review
  transcript and never becomes an instruction to a bot.
- **The context bank is bounded.** A bot's injected block has a budget; an
  oversized entry is truncated and the truncation is reported, not silently
  dropped.
- **A stalled turn is detected, not waited on forever.** `stagnation.js` and
  `turn-guard.js` exist because a silent stall burns tokens with no visible
  symptom.
- **A secret is masked before it reaches a transcript or a model request.**
  `secret-mask.js` is not an optional layer.

## Commit conventions

Conventional Commit prefixes (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`,
`chore:`). The repository's history is release-oriented — one commit per released
version is acceptable, but each must state the version.

## Prompts and provenance

If you change a prompt, record where it came from and why it has its current
shape in `docs/PROMPT-PROVENANCE.md`. That file exists so a later reader can tell
a deliberate instruction from an accident.

## Security and privacy

Never commit room data, user transcripts, credentials, personal paths or real
host names. Test fixtures use fake senders and obviously fake tokens. Report a
vulnerability privately — see [SECURITY.md](SECURITY.md).

## License

MIT (see [LICENSE](LICENSE)).
