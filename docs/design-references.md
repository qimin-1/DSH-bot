# Context and memory design references

This plugin's context/memory design was derived from public, reputable agent
engineering sources — not from DSH's internal implementation. This file records
what was read, what was adopted, and what was deliberately left out, so the
choices can be audited later. It is a design note, not a dependency list; the
plugin has no runtime dependency on any of these projects.

Last reviewed: 2026-11-30 (plugin 0.29.0).

## Sources

| Source | What it says | Link |
| --- | --- | --- |
| Anthropic — Effective context engineering for AI agents | Context is a finite budget; prefer compaction, structured note-taking and just-in-time retrieval over dumping everything into the prompt. Long-horizon agents need durable notes outside the window. | https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents |
| Anthropic — How we built our multi-agent research system | Sub-agents return condensed 1–2k token summaries to the orchestrator; detail stays in the sub-agent's own context. | https://www.anthropic.com/engineering/built-multi-agent-research-system |
| Letta (MemGPT) — memory blocks | Small, always-in-context labeled blocks (persona/human) plus a larger archival store read on demand; blocks are editable by the agent and have a size budget. | https://docs.letta.com/concepts/memory-blocks |
| LangGraph / LangMem — memory concepts | Separate thread-scoped short-term state from long-term stores; long-term memory is namespaced (profile vs collection), with hot-path and background consolidation. | https://langchain-ai.github.io/langmem/concepts/conceptual_guide/ |
| Mem0 — scalable long-term memory | Extract candidate facts, deduplicate/merge against existing memories, and scope by user/agent/session instead of keeping raw transcripts. | https://arxiv.org/abs/2504.19413 |
| OpenAI Agents SDK — sessions | Conversation history is a session object with a history limit and optional compaction; the model receives a bounded recent window, not unbounded history. | https://openai.github.io/openai-agents-python/sessions/ |
| OpenMausBot — context budget / compaction / rebuild | Practical implementation: measure a context budget, compact near the limit, keep the most recent turns, rebuild the prompt from a summary, and cap per-bot memory. | https://github.com/milind-soni/OpenMausBot |
| ZCode — public agent runtime (v4.0.0, Apache-2.0) | Reserve the next output plus a safety buffer instead of a flat percentage; keep the last assistant round; bounded `<analysis>/<summary>` compaction; stable prompt prefix for provider caching; optional microcompact of old tool results. | https://github.com/zai-org/ZCode |
| CAMEL — role-playing agents | Role lock: a role prompt should define one job and stable boundaries, otherwise agents drift into each other's work. | https://arxiv.org/abs/2303.17760 |

The 2026-11-30 role-writing prompt pack (a distillation of public bot-authoring
guides) also informed the HANDOFF/owner/evidence rules in `lib/protocol.js`.
Those rules are behavioral, not memory storage; no third-party text is copied
verbatim.

## Adopted in this plugin

1. **Bounded raw window + durable summary** (`lib/context-memory.js`).
   Each room+bot keeps the last exchanges verbatim (default 2 after compaction,
   up to 40 before auto-fold) and folds older turns into a bounded summary
   (default 6,000 chars; the summarizer also truncates the middle of very long
   input). The prompt injects the summary and the recent exchanges, never the
   whole transcript. This is the Anthropic/OpenAI-SDK/OpenMausBot pattern.
2. **Reserve-based compact threshold with a ratio ceiling** (`lib/context-policy.js`).
   Rather than a flat percentage, the plugin follows ZCode's runtime: reserve room
   for the next model output and a prompt buffer, then compact at
   `threshold = min(window − reserve − buffer, window × contextCompactAt)`, with
   `reserve = min(maxOutputTokens, max(21K, 8%))`, `buffer = 13K`, and
   `contextCompactAt = 0.9`. The 21K/13K floors scale down for tiny team-bot budgets
   (a 1,600-token bot compacts at 1,216, not at a negative number). For the default
   1,000,000/110,000 bot this is 900,000 tokens; for a 200K/32K bot, 166,000.
   The operator ratio is therefore a hard ceiling, and the reserve guarantees the
   next reply still fits.
3. **Fresh child + re-injection, per-bot summary budget**.
   After compaction the native child session is recycled and the memory block
   is re-injected, so the bot keeps continuity without carrying a bloated
   transcript. The summary char budget is `min(contextSummaryChars, 25% of the
   window, 50% of maxOutputTokens)` with a 400-char floor, so a small bot does not
   receive a summary larger than its whole window. The `context-reset` event reports
   `used/budget`, `threshold/reserve/buffer`, `folded`/`kept` and the summary size.
4. **Stable prompt prefix across resumed turns** (`botPrompt` `resume`).
   A resumed child already has the team protocol and role discipline in its
   transcript; re-sending them every turn rewrites the prompt prefix and defeats
   provider prefix caching. Resumed turns therefore carry only the changing tail
   (live room instructions, selected facts, memory, quote, message); a new or
   compacted child receives the full prefix again. ZCode keeps a prompt snapshot
   frozen until compaction or a model change for the same reason.
5. **Always-in-context facts vs searchable archive** (`lib/library.js`).
   Selected 基础信息 facts are a small labeled block injected every turn
   (Letta-style memory block). The larger 用户信息库 is searched on demand via
   `archive-search` / `archive-fetch` (just-in-time retrieval), never injected
   wholesale.
6. **Scope and deduplication**.
   Memory is keyed by room+bot; the shared bank is keyed by fact/Q&A id and
   deduplicates Q&A by room+question (Mem0-style dedup, LangMem-style
   namespacing). A legacy per-plugin library is migrated by copy, leaving the
   source intact.
7. **Summary is explicitly not current truth**.
   Both the summary and archive carry a “history, may be incomplete” warning,
   matching the guidance that compacted memory must not be presented as live
   fact.
8. **One job per role** (`lib/protocol.js`, catalog personas).
   Role lock plus one owner per phase; handoffs use six fixed fields with
   evidence, so delegation does not collapse into narration.

### 0.29 prompt and motion references

| Source | What it says | How it was used |
| --- | --- | --- |
| Anthropic — prompt engineering for agents | A role prompt works better as concrete operating instructions than as adjectives; put stable rules in the system/role layer and the task in the user turn. | The 135 personas use Mission / How You Work / Inputs / Deliverable / Quality Gate / Collaboration / Boundaries; room instructions remain the changing layer. |
| CAMEL — role-playing agents | One role, one job, stable boundaries; role drift appears when a prompt mixes responsibilities. | Every persona states what it owns and explicitly forbids answering for another specialist. |
| OpenMausBot — team handoff discipline | A handoff is reviewable only when objective, artifact, evidence, status, blocker and next action are explicit. | The six-field HANDOFF is repeated in protocol, persona and discipline; empty evidence downgrades to partial. |
| MDN — CSS `@property` | Registering a custom property gives it a type and an initial value, so it can be interpolated or animated. | `@property --pct` makes the context/task ring fill animate when the real ratio changes. |
| MDN — `prefers-reduced-motion` | Non-essential motion should be removed or replaced; scale and translation are common vestibular triggers. | Every one of the 20 effects is disabled in the reduced-motion block; live status text and `aria-live` remain. |
| web.dev — animation performance | Prefer `transform`/`opacity`; avoid animating layout properties; keep the main thread free. | Effects animate transforms, opacity, stroke dash and registered custom properties; no width/height/top animation was added. |
| WAI-ARIA — live regions | Status changes that are not focus moves need a polite live region; decorative animation should be hidden from assistive tech. | Thinking bubble is `role=status`; motion layers are `aria-hidden`; existing activity/announcement regions were kept. |
| WCAG 2.2 SC 2.2.2 — Pause, Stop, Hide | Auto-updating or moving content that starts automatically and lasts more than five seconds needs a pause/stop/hide mechanism unless it is essential. | The effects are short state transitions, not persistent auto-playing loops; the reduced-motion path removes them. |

### 0.28 UI resilience references

| Source | What it says | How it was used |
| --- | --- | --- |
| React — Error Boundaries | A class boundary with `getDerivedStateFromError` catches descendant render errors; fallback granularity should follow where an error message makes sense. | `PanelBoundary` wraps the main panel and offers retry/reload; it does not pretend to catch event-handler or async errors. |
| MDN — `prefers-reduced-motion` | Replace or remove non-essential motion; scale/pan animations are vestibular triggers. | The existing reduced-motion block already disables transitions/animations; kept as-is and re-checked in 0.28. |
| MDN — `forced-colors` | Forced colors replaces author colors; shadows disappear, so borders/outlines and system colors are the reliable state indicators. | A targeted `@media (forced-colors: active)` layer restores card/member/dialog borders, selected states and focus rings. |
| WCAG 2.2 SC 2.4.11 — Focus Not Obscured | Sticky headers/footers and non-modal overlays can obscure focus; modal dialogs should take and contain focus. | Topmost `[role="dialog"]` traps Tab and receives initial focus; `:focus-visible` uses a 2px token outline. |
| MDN — AbortController | A signal can cancel fetch and body consumption. | Not used for “stop run”: the send route is detached and the turn belongs to the host, so aborting the panel request would not cancel the bot. The UI does not claim to stop it. |

## Not adopted, and why

“Not adopted” is a design decision, not an oversight. Each row names the cost that
made it a bad fit and the condition that would make it worth revisiting.

| Option | Why not adopted | Cost / risk | Revisit when |
| --- | --- | --- | --- |
| Paste the whole Skill 1 (C1–C22) into every bot | Most rules target a general coding agent; a marketing or support bot does not need test-runner, tier-gate or architecture rules. A huge block also crowds out the actual task and makes every turn expensive. | Prompt bloat, contradictory local instructions, weaker role focus | Only if a bot is promoted to a general-purpose operator; then load the full skill on demand, not every turn |
| Per-bot user-framework prediction (C16) | The framework is personal, evidence-backed and privacy-sensitive; it belongs to the operator's own agent, not to 135 team personas. | Privacy leak, wrong predictions presented as facts | If the operator explicitly assigns one trusted bot as “chief of staff” and accepts a separate, consented memory scope |
| Per-bot chat archive duty (C15 / §10.4) | The team already archives answered turns into the shared Q&A bank; a second per-bot transcript is duplicate storage and another place to leak data. | Storage growth, duplicate retrieval, privacy surface | If a bot needs a private long-term notebook distinct from the shared bank |
| Script/tool/product tier gates for every bot | Tier gates are for development requests. Applying them to a copywriter or an on-call bot produces ceremony without a code change. | Slower replies, rules that do not apply | When a bot actually owns a repository and ships code |
| Embedding / vector retrieval for the bank | The bank is small, operator-curated and keyword-searchable; an embedding index adds a model dependency and an index lifecycle for little recall gain. | Extra service, re-embedding on every edit, new failure mode | Archive exceeds tens of thousands of entries, or semantic recall measurably beats keyword search |
| Automatic fact extraction from every turn | Extraction without an approval surface silently writes wrong “facts” and makes the bank untrustworthy. | Bad memory poisoning every later turn | A review queue exists and the operator can approve/reject extracted facts |
| Unbounded per-bot memory | An uncapped memory file eventually becomes another context problem and inflates every prompt. | Cost, latency, stale/contradictory memory | Never as an unbounded default; only as an explicit archive tier that is not injected |
| Model-generated summary instead of mechanical folding | A model call per compaction adds cost and a new failure path; the mechanical summary is predictable and cheap. | Extra latency, possible hallucinated summary | Post-compaction answers show real information loss in long decision threads |
| A second agent runtime inside the plugin | DSH already provides native subagents; shipping another orchestrator duplicates lifecycle, permissions and cancellation logic. | Two runtimes to secure and debug | DSH's native subagent API cannot express a required capability |
| Fixed department org chart / role-play decoration | The catalog is a menu, not a mandated hierarchy; rooms should be assembled per task. Decorative role-play adds tokens without changing behavior. | Rigid teams, bloated prompts | A specific recurring workflow proves a fixed roster is faster |
| Auto-publish / auto-send / full autonomy | External actions are irreversible and reputation-bearing; the plugin deliberately stops at approval. | Data loss, wrong public posts, payments, permission changes | Never as a default; only a narrow, allowlisted action with an explicit per-action approval |
| Loading all 135 bots into every room | Routing and prompt cost grow with roster size; most rooms need 3–8 roles. | Slow routing, diluted responsibility | A large room is explicitly needed and the operator accepts the cost |
| Every bot reading every other bot's full transcript | Raw transcripts are large and leak cross-role context; HANDOFF artifacts and the shared bank are the intended interfaces. | Context bloat, accidental disclosure | A specific audit/debug view, read-only and operator-initiated |
| ZCode's fixed 21K reserve / 13K buffer for every bot | Those constants assume a coding agent with a 32K–128K output budget. A team bot may have a 1,600-token window, where a fixed 21K reserve would exceed the whole window. | Compaction never triggers, or triggers immediately | Only if every bot is guaranteed a ≥100K window; the scaled floors already match ZCode there |
| ZCode's optional microcompact (clear old tool results, keep last 5 groups) | Teamkit's compaction already folds whole exchanges into a summary and keeps the last two exchanges; clearing tool results mid-child adds a second, partial eviction path and can erase evidence a QA/review bot still needs. | Lost tool evidence, two compaction mechanisms to reason about | A room runs long tool-heavy sessions and token cost from stale tool output is measured as material |
| Anthropic `cache_control` markers on every provider | Markers are provider-specific; DSH routes through multiple providers and the plugin cannot assume any of them accept Anthropic's cache schema. The portable win is keeping the prefix stable and letting the provider cache it. | Provider errors, false confidence in cache hits | The host exposes a provider-neutral cache API with hit/miss telemetry |
| ZCode's full event-sourced session store / session-memory compact | Teamkit already persists rooms, per-bot memory and a rotated NDJSON event feed; duplicating the whole session as a second source of truth adds storage and replay complexity without improving the prompt. | Two transcripts to reconcile, larger data surface | Audit/replay becomes a product requirement rather than a debugging aid |
| Model-generated compaction summary in ZCode's 9-section format | It costs a model call per compaction, can hallucinate, and assumes a strong summarizer; teamkit's deterministic fold is cheap and auditable. | Latency, cost, summary hallucination | Post-compaction continuity measurably fails on long decision threads |

The same reasoning applies to the external references: Anthropic, Letta, LangMem,
Mem0, OpenAI Agents SDK, OpenMausBot and ZCode are used for **patterns**, not copied
as runtime dependencies. A pattern is adopted only when it fits this plugin's scale,
privacy boundary and failure modes.

## Group-chat response and relay references (0.30)

| Source | Finding used | Result in this plugin |
|---|---|---|
| OpenMausBot `docs/decision-model.md` | A room has a responder policy: `Auto (Jev)` routes an un-mentioned message, `@everyone` bypasses routing, a below-threshold answer falls back to the lead, and "several members" can answer. | `room.responder` = `auto` / `lead` / `mentions` / `everyone`; explicit `@name` and `@everyone` always override the policy; `auto` uses the existing router and falls back to the lead. |
| OpenMausBot `shared/new-room.ts` + tests | A new room can contain one bot; with one member the default responder is that member. | The create wizard has a dedicated **单 Bot** mode; a one-bot room uses `lead` and needs no synthetic Chief. |
| OpenMausBot `server/store.ts` `roomResponders` + `server/comms.test.ts` | Mentions override the default; `@all` aliases `@everyone`; mentions-only rooms answer nothing without a tag; email/local-part prefixes and Unicode word suffixes do not count. | `lib/room-chat.js` implements the same boundaries and tests (`me@bot`, `/@bot`, `@bot中文` are not mentions). |
| OpenMausBot `docs/verification/room-coordination.md` | Bot replies can @mention teammates; chained mentions are bounded by hop/depth and per-root request/execution caps; same-room speakers serialize. | A room fanout queue serializes turns; `relayTargets` excludes the sender and anyone who already spoke; `relayDepth` is 0–6 (default 4); max 8 turns per message. |
| AutoGen `SelectorGroupChat` | Model-selected speakers need a selector, a repeat-speaker rule, and an explicit termination condition such as `MaxMessageTermination`. | `auto` is model-selected one speaker; `__all__` is confidence-gated; relay stops on no mention, on depth, and on a turn cap. |
| AutoGen team tutorial | `RoundRobinGroupChat` broadcasts to all agents and runs until a termination condition; `Swarm` uses handoff messages. | `everyone` is the broadcast mode; bot-to-bot handoff is an explicit @mention, not an unbounded loop. |
| CrewAI processes | Sequential output feeds the next task; hierarchical work delegates through a manager. | The room lead is the fallback owner; the fanout queue is sequential per room so the next bot sees the previous reply in the same room context. |

What was deliberately **not** copied:

- No autonomous "everyone talks forever" loop. A reply with no recognized
  mention ends the relay.
- No `@everyone` from a bot: that would let one reply fan out the whole room and
  create a stampede.
- No hidden recursion: a bot cannot re-enter the same chain; the room queue and
  turn cap are visible in the event feed.
- No claim that the router is calibrated for every model; the floor remains 0.6
  and an unsure answer falls back to the lead.

## Live progress visualization references (0.31)

| Source | Finding used | Result in this plugin |
|---|---|---|
| OpenAI Agents SDK tracing (`Traces and spans`, `Default tracing`) | A run is a trace of nested spans: agent turn, model generation, tool call, and handoff, each with start/end time and parent. | The live card models route → think → tool → reply as a compact phase rail; expanded detail lists the redacted tool spans per bot with duration. |
| Vercel AI SDK UI chatbot `Status` | `submitted` (waiting for the stream), `streaming` (chunks arriving), `ready` (done), `error` (failed) are distinct states; the UI should show a loading state and a stop/retry path. | The compact card distinguishes waiting, thinking, tool, reply, stalled, done, and error; `send-failed` is a visible terminal state, and the stall rule fires after 20 s without a work update. |
| OpenMausBot activity/status panel | A live turn needs a visible actor, current step, elapsed time, and recent activity rather than a frozen spinner. | The default card is an ~85 px strip with a moving glyph rail (user → target), a stage ticker, elapsed time, and a pulsing heartbeat; details are behind **详情** so the transcript does not grow per turn. |

What was deliberately **not** copied:

- No full trace tree or nested span explorer in the chat: it would dominate the
  conversation and duplicate the work-record drawer.
- No streaming token-by-token transcript: DSH's `assistant/message` arrives as a
  completed message; the card shows a bounded preview/thought tail instead.
- No fake progress percentage: elapsed time and "no new event" are facts; a
  made-up percent would claim knowledge the host does not have.
- No raw chain-of-thought persistence: the thought tail is memory-only, redacted,
  bounded to 240 characters and disappears with the live card.

## Configuration surface

| Option | Default | Meaning |
| --- | --- | --- |
| `contextCompactAt` | `0.9` | Ratio ceiling for compaction + child recycle (clamped 0.5–0.98). The ZCode-style reserve threshold usually fires first; this value only prevents compacting too late. |
| `contextKeepExchanges` | `2` | Verbatim exchanges kept after compaction. |
| `contextSummaryChars` | `6000` | Upper cap for the durable summary; the effective budget is `min(cap, 25% of window, 50% of maxOutputTokens)` with a 400-char floor. |
| `contextBankDir` | `$DSH_HOME/context-bank` | Shared bank location; empty means the default. |

Per-bot `contextWindow` remains a host-side budget, not a model API field; see
the README “Limits and known constraints” section.

## Storage layout

```
$DSH_HOME/context-bank/library.json          # shared 基础信息 + 用户信息库
$DSH_HOME/teamkit/memory/<room>/<bot>.json    # per-bot durable summary + recent exchanges
$DSH_HOME/teamkit/rooms.json                 # rooms, bots, run settings
$DSH_HOME/teamkit/events.jsonl               # rotated event log (context-reset, route, ...)
```

The shared bank is readable/writable by every DSH agent: sessions that expose plugin
tools call the `context_bank` tool, the Super Agent main Session uses
`bin/context-bank.mjs` through its shell, and other plugins use the
`/api/context-bank` route. All three go through the same action layer and file; the
per-bot memory files are internal to the team plugin.