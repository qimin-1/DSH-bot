# Context and memory design references

This plugin's context/memory design was derived from public, reputable agent
engineering sources — not from DSH's internal implementation. This file records
what was read, what was adopted, and what was deliberately left out, so the
choices can be audited later. It is a design note, not a dependency list; the
plugin has no runtime dependency on any of these projects.

Last reviewed: 2026-12-05 (plugin 0.49.2).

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

### 0.49 blocking questions, silent notes and cancellation

Reference: [DS-Bot](https://github.com/Fei-Craft/DS-Bot) (Apache-2.0), a public
DSH bot-team project. Three of its collaboration primitives were adapted to this
plugin's smaller room/work-order model.

| Decision | Why | Boundary |
| --- | --- | --- |
| A blocked work order becomes `waiting_input` instead of opening a new order | The question belongs to the work already in flight; a second id would split its history and let two writers claim the same deliverable. | The id never changes. `answer` resumes the same chief session, and a chief reply recorded while the question is open is context, not completion. |
| `ask_back` is expressed as `teamkit ask` → `supervisor answer` | DS-Bot pauses the worker and asks its caller. Here the caller of a supervisor order is Atlas, and a room bot already has a live turn; the tool moves the durable order into a waiting state and wakes Atlas with one question. | Only a bot inside a supervisor-issued work order can ask. Ordinary chat, peer relays and standalone bots are refused rather than inventing a caller. |
| Cancellation is a first-class terminal state | DS-Bot's `cancel_work` makes it possible to stop work without pretending it failed or deleting its record. | `cancelled` is closed: append/verify/deliver refuse it, queued turns are skipped, and a late reply emits `work-cancel` instead of reviving the order. |
| Notes are context, not messages | DS-Bot's `note_bot` lets one Bot leave information without waking another. Waking a Bot to read one line spends a full turn and can start an unintended reply. | A note is scoped to one room + bot, injected once at the next prompt, and marked read only after that prompt is accepted. It never queues a turn. |
| Deliberately not adopted | DS-Bot also has group goals, side chats, context stewards, IM bridges and per-bot permission presets. Those are product-scale features that need their own storage and UI; copying them into this plugin without those pieces would create dead controls. | 0.49 keeps the three primitives that fit the existing work-order ledger and room feed. |

### 0.48 supervisor-created standalone bots

The operator asked whether the global supervisor itself could create the standalone Bot
introduced in 0.47, not only the operator panel.

| Decision | Why | Boundary |
| --- | --- | --- |
| Add `bot-create` instead of reusing `room-create` | A room with one member still has room semantics: title, tasks, settings and a Chief injection path. The two shapes must stay distinct. | `bot-create` constructs a `standalone:true` record; `room-create` remains the room path. |
| Reuse the same template validator | The supervisor must not get a weaker creation path than the panel. | Name grammar, one-bot rule, persona requirement, model/budget validation and credential rejection all still apply. |
| Accept label/persona or a catalog role | Atlas should be able to create either a custom private assistant or a known specialist without inventing a 2,000-character persona. | A custom label still needs a persona; a catalog role supplies its own. |
| Audit like the other mutations | Creation from conversation must be visible where it happened. | `supervisor-bot-create` lands in the supervisor transcript; the rail refreshes on it. |
| Expose the result in `rooms` | Otherwise Atlas creates a Bot and immediately loses sight of it because standalone records are excluded from room lists. | A separate `standaloneBots` array, not a fake room row. |
| No delete | The chosen 0.46 policy applies equally. | Deletion stays operator-only. |

### 0.47 standalone bots

The operator asked for a single bot without a room. The existing 单 Bot creation mode
still produced a room with the fixed Chief plus the selected bot, so it did not answer
that request.

| Decision | Why | Boundary |
| --- | --- | --- |
| Reuse the room record with `standalone: true` | Session binding, queueing, model resolution, compacted memory, events and cancellation are already correct; a second runtime would duplicate them. | The panel, `/rooms` and supervisor room lists exclude it; `listStandalone()` and `/api/teamkit/standalone` are the only surfaces. |
| Exactly one bot, no Chief injection | A private bot is not a team; injecting a coordinator would make the chat two bots and contradict the request. | `validateRoom` rejects zero or multiple bots and the `chief` slug; store member mutations reject the record. |
| No team protocol in the prompt | Telling a private bot it is “one member of a team” would invite nonexistent handoffs. | The prompt keeps persona, discipline, compacted memory and the message; teamkit calls return an explicit refusal. |
| Separate rail section, not a hidden room row | The operator asked for “no room”; showing it among rooms would not satisfy that. | The room count stays room-only; members includes standalone bots. |
| Explicit create/edit/delete sheet | Creation by name collision or silent room conversion would be surprising. | Reuses the operator remove route; the member sheet exposes persona/model/run settings and a delete action. |

### 0.46 supervisor-created rooms

The operator asked why the global supervisor could dispatch work but not create a room
or a bot. The chosen scope was direct creation with an audit trail, not a silent
expansion of the supervisor's authority.

| Decision | Why | Boundary |
| --- | --- | --- |
| Reuse `parseTemplate` | Room creation must not bypass the import contract just because the caller is trusted. | Same name grammar, persona requirement, member ceiling and credential/address rejection. |
| Create only, never overwrite | A name collision could silently replace an existing room's roster or instructions. | Existing names and `supervisor` are refused; there is no upsert path. |
| Two explicit actions | `room-create` and `member-add` are visible in the schema and the activity label, so the operator can see what was invoked. | No generic “manage rooms” action and no raw store write. |
| Audit in the supervisor transcript | The mutation should be visible where the conversation happened, without a second activity surface. | One event per mutation with target room/member names, no credentials. |
| No delete or remove | Creation is reversible by the operator; deletion is destructive and has a wider blast radius. | The action enum has no delete/remove; the reserved room still refuses panel writes. |
| Bounded growth | With no supervisor deletion, an unbounded create loop would be a resource leak. | Ten members per call, 100 rooms per store, 200 members per room. |

### 0.45 generic CLI execution

The operator asked for CLI discovery and binding in addition to ACP. ACP remains the
preferred external contract because it carries sessions, streaming updates and
permission requests. Many agent CLIs have no ACP entry point, so the plugin adds a
second external mode rather than pretending those commands speak ACP.

| Decision | Why | Boundary |
| --- | --- | --- |
| Prompt only on stdin | A 20k user message in argv is visible in the process list and hits platform command-line limits; stdin also avoids shell interpolation. | The CLI must treat non-TTY stdin as its prompt, not as attached context only. |
| One process per turn | Interactive TUIs have no stable transcript protocol; keeping a PTY would make terminal rendering the source of truth. | No CLI session reuse; compacted memory is re-injected every turn. |
| stdout is the answer | This is the only cross-CLI contract that can be stated without vendor-specific parsers. | ANSI/control sequences are stripped and output is capped. |
| Non-zero exit is failure | A printed diagnostic must not become a delivered answer. | stderr is reduced to one redacted line. |
| Separate `cli` binding | ACP and CLI have different lifecycle, permission and test semantics. Reusing the `acp` record would make “test” mean two different things. | `agent` is `native|acp|cli`; only the authenticated bot route writes it. |
| No probe turn for CLI | Testing would spend provider credits and mutate the agent's own state. | ACP still handshakes without a model turn; CLI compatibility is proved by the first real message. |
| Scan profiles are recipes, not protocol claims | Stat-only discovery can prove a binary exists, not that its version accepts `-p`/`exec -`. | Rows are editable under 高级：手动绑定; wrapper scripts remain unbindable. |

The scan deliberately does not execute `--version` or `--help`: a panel GET must stay
side-effect free and bounded. The trade-off is that a known recipe can be stale after a
CLI upgrade, which surfaces as a redacted `CLI 退出` on the first turn rather than a false
success at bind time.

### 0.44 model configuration precedence

The operator's requirement is one installation-level default with explicit local
overrides. This follows the single-source/read-write audit in chapter C19 rather than
adding a browser-local selector.

| Concern | Source of truth | Read sites | Activation boundary |
| --- | --- | --- | --- |
| Global default model | `prefs.json` (`defaultProvider`, `defaultModel`) | settings form, new-room pickers, member labels, `resolveRun` | next model turn; inherited native children are reset, pinned bots untouched; no restart required |
| Per-bot override | `rooms.json` on each member | member sheet, member badge, `resolveRun` | next turn; a model change rebuilds only that child |
| Room fallback | live room-root route | `resolveRun` only when neither global nor bot route exists | next turn |

Precedence is deliberately `explicit bot → global → room`. Partial routes are rejected
at the HTTP boundary, so a provider without a model cannot silently select something
unexpected. Empty global fields explicitly clear the default. The speaker-routing model
is separate and unchanged.

The UI does not copy the global value into every member; blank members continue to
follow the global setting until pinned. This avoids a mass rewrite and preserves the
operator's explicit overrides. The member sheet re-syncs on room/persisted route changes,
which fixes stale local state when two rooms both contain a coordinator named `chief`.

### 0.43 durable work, background handoffs and memory provenance

The operator-supplied Muse architecture document was reviewed in full. Its useful parts
are executable lifecycle boundaries, not its product-specific catalog or persona text.

| Document mechanism | Adopted in this plugin | Boundary |
| --- | --- | --- |
| A task stays open until its result reaches the user | `delivered` is a host-owned state set only when a `supervisor-delivery` event reaches the supervisor transcript | Queue acceptance, a chief reply and a memory write are not delivery |
| New requirements update the existing task rather than starting a second writer | `append` keeps the work id and reuses the room's serial queue; queued text is revised, running work gets a serialized follow-up | A delivered order rejects append instead of being silently rewritten |
| Background results arrive as handoffs | Existing chief callbacks advance `reported`; Atlas must inspect evidence before `verified` and `delivered` | No polling loop and no fabricated progress |
| Unknown outcomes are not retried blindly | Restart recovery marks queued/running work `interrupted`; a late real callback may resolve it | No automatic replay of potentially completed work |
| Durable goals and tracking are distinct from notes | Work orders have objective, artifact, acceptance evidence, status and history | Notes are not used as proof of delivery |
| Memory has source and replacement history | Notes carry source, first/last confirmation and `supersedes`/`supersededBy` links | Active recall hides superseded conclusions; history is inspectable |

Not copied: Muse-specific connectors, wallet/payment flows, external account OAuth,
model identity, Feed/Ideas/Library tabs, browser/VM implementation, or a second runtime.
The plugin also does not invent hourly “self improvement” jobs. Existing room routines
remain the scheduling surface; a one-time work order never becomes recurring implicitly.

### 0.42 supervisor orchestration references

The supervisor-specific distillation combines the already adopted Anthropic
orchestrator/worker pattern above with the operator's Skill 1 rules. It does not add
another runtime or expose another UI surface.

| Source / rule | What was adopted | Concrete result |
| --- | --- | --- |
| Anthropic multi-agent orchestrator/worker | The lead owns the objective and synthesis; workers own bounded execution and return evidence. | Atlas still delegates only to each room's fixed chief; no direct member control or second supervisor. |
| Skill 1 C1/C2 | Answer first; split multi-step work into points and restate goal, approach and intent. | Atlas's `OPERATING LOOP`, without forcing ceremony onto a direct question. |
| Skill 1 C3/C5/C6 | Quantified completion accounting, sourced facts and self-verification before “done”. | `COMPLETION GATE` separates done / partial / waiting / blocked and reported / verified. |
| Skill 1 C19 | A current-state answer must read the current source, not a stale in-memory summary. | Every `brief` call rebuilds its snapshot from current rooms, events, work and native task boards; there is no brief cache. |
| Skill 1 C21 | A blocker names what is missing, why it stops progress and the next owner/action. | Task-read failures and dependency-blocked tasks remain visible instead of becoming zero/idle. |
| Skill 1 C16 | Next actions may be suggested with basis and confidence, never treated as facts or self-authorization. | Atlas may offer 2–5 options; destructive/external actions still require human approval. |

Deliberately not imported into Atlas: the private user framework, per-turn chat-file
archiving, repository-tier ceremonies unrelated to supervision, arbitrary shell/HTTP
access, and an always-on autonomous loop. The brief is bounded (200 events per room,
12 open tasks shown per room) while totals retain the full supplied snapshot. These
bounds are implementation limits, not claims that older history does not exist.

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

### 0.40 long-turn and live-work references

| Source | What it says | How it was used |
| --- | --- | --- |
| Temporal — durable execution | Record step history outside worker memory and restore state after a crash. | Native timeout keeps the child id and original task in a durable paused checkpoint; resume is explicit, never automatic replay. https://docs.temporal.io/temporal |
| Nielsen Norman Group — progress indicators | Give immediate feedback, show completed/current-step detail, and do not fabricate progress. | The in-chat work card uses real route/session/tool/reply events, elapsed time and real step counts; moving glyphs carry no invented percentage. https://www.nngroup.com/articles/progress-indicators/ |

For ACP, only the real `initialize` + `session/new` handshake proves protocol support.
A filename, known recipe or `--version` output proves neither ACP nor working
credentials. The 0.40 picker therefore labels real files as unverified candidates
until the bind handshake succeeds, and keeps arbitrary manual commands in 高级.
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

## Visible-work and motion references (0.33)

| Source | Finding used | Result in this plugin |
|---|---|---|
| Nielsen Norman Group — Response times: the 3 important limits | 0.1 s feels instant; 1 s keeps flow; 10 s is the attention limit. Feedback matters most when response time is variable. | The panel acknowledges a send immediately by showing the target's name and avatar in place; the header badge switches to `N 位在跑`, and no extra surface is opened over the conversation. |
| Nielsen Norman Group — Progress indicators | Indeterminate indicators suit ~2–10 s; a percent-done view suits 10 s+ or known steps; a static “Loading…” hides stalls. | The thought cloud scrolls actual reasoning when supplied; the paper plane orbits until the target's first thought/reply arrives. Neither invents a completion percentage or a fake status sentence. |
| Nielsen Norman Group — Animation purpose | Animation should give feedback, explain a state change, orient navigation, or signpost gestures; irrelevant or competing motion hurts. | The bloom cloud, working toolbench and flight are bound to real `thought` / `stage=tool` / target state. A relay carries the real sender. Reduced-motion disables the loops. |
| MDN — `prefers-reduced-motion` | Keep normal motion as the default, then replace or remove it inside the media query; scaling/panning is a vestibular trigger. | The 0.33 block has a full reduced-motion section covering every new selector; verified in a real browser (`animation-name: none`). |
| OpenAI Agents SDK — traces and spans | A run is a nested trace: agent turn, model generation, tool call, handoff, each with timing. | The host records every step as a work row (route → think → tool → reply, per-bot, with durations and queue position); the panel consumes those rows for the header badge, member rows and member rail instead of drawing its own copy of the trace. |
| Vercel AI SDK — chatbot status | `submitted`, `streaming`, `ready` and `error` are distinct states; the UI needs a loading state and a retry path. | Target presence row (submitted), live `preview` in place (best-effort streaming), reply (ready), failure row + retry (error). The host does not expose token streaming, so the preview is explicitly bounded and never presented as a complete reply. |
| OpenMausBot — activity/status panel | A live turn needs a visible actor, current step, elapsed time and recent activity; queueing should be visible. | Global live rail (one chip per running bot), queue chip, active/step/elapsed stats, 60-minute activity waveform. |

What was deliberately **not** done:

- No fake token stream and no invented percent complete; both would claim data
  the host does not provide.
- No cancel/stop control: the turn belongs to the DSH host and the panel cannot
  abort it, so a “stop” button would lie.
- No continuous full-screen animation: the aurora is a 2px band, the waveform
  lives in one card, and reduced motion removes both.
- No layout-property animation: the old glyph rail animated `left`; 0.33 moves
  it to an opacity/transform wave so the compositor can keep up.

## User-preference and adoption evidence (0.34)

`WebSearch` is not available in this environment (the provider rejects the
native search tool), so adoption signals were fetched directly from public
GitHub APIs and official feature pages on 2026-12-01. These are point-in-time
facts, not estimates.

| Repository | Stars | Forks | Open issues | Stack | Relevance |
|---|---:|---:|---:|---|---|
| open-webui/open-webui | 159,881 | 23,198 | 358 | Svelte | Broadest self-hosted chat surface: voice, RAG, folders, side-by-side, notifications, usage. |
| lobehub/lobe-chat | 86,289 | 16,374 | 1,355 | TypeScript | Agent/team framing with a very large feature backlog. |
| LibreChat-AI/LibreChat | 47,691 | 9,840 | 1,106 | TypeScript | Agents + MCP + skills; funding requests concentrate on organization, cost and approvals. |
| milind-soni/OpenMausBot | 29,303 | 4,162 | 1,500 | TypeScript | Closest analogue: rooms, responders, bot queue, live activity. |

Top community-requested features by GitHub reactions (public issue search):

| Request | Reactions | Decision in this plugin |
|---|---:|---|
| Chat folders / projects | 178 | Added **favorite/pinned rooms** (lighter than a folder tree; rooms already scope work). |
| Thinking-block rendering | 93 | The live card shows a bounded thought tail; durable chain-of-thought is deliberately not persisted. |
| Better RAG / URL collections | 71 / 62 | Not added: needs a vector/blob backend; a button without it would be fake. |
| Realtime voice API | 74 / 56 | Added **browser speech-to-text** as a no-backend first step; realtime duplex needs a provider contract. |
| Conversation cost display | 69 | Context budgets and reply-token estimates already exist; no fake billing numbers. |
| Tool-call approval | 51 | External actions remain approval-gated in the protocol; ACP permission steps are visible. |
| MCP apps / agent skills | 69 / 71 | Host-level capabilities; not a panel feature. |

What the feature pages added: mature chat UIs consistently ship message editing,
voice input, notifications, favorites/folders, search and keyboard navigation.
Four were missing here and are now implemented (edit-and-resend, voice,
notifications, favorites); search history and per-room scroll cover the
“organize and resume quickly” cluster.

Deliberately not integrated: image/video generation, OAuth/OIDC, RAG and the
Realtime API. Each needs new services, storage, credentials or a provider
contract; adding UI without the backend would violate the “no fake feature”
rule. Durable reasoning history would also contradict the 0.31 privacy decision.

0.34 UI items and their anchors are listed in `PRODUCT-0.34.md` §2. Parameters
chosen: edit keeps the original message (append-only transcript); voice uses
`navigator.language`, non-continuous; notifications are opt-in and only from the
settings click; favorites/search history keep 5 entries; context-scroll writes
debounce 250 ms; unsupported task transitions ask the user to reopen first.

## Bot Studio hierarchy and motion references (0.35)

| Source | Finding used | Result in this plugin |
|---|---|---|
| Linear — How we redesigned the Linear UI | Reduce visual noise, strengthen alignment/hierarchy, simplify headers and panels, and test split/fullscreen states instead of decorating a dense frame. | The admin-table shell becomes one command deck + conversation canvas + optional diagnostics. Focus mode removes the inverted-L instrumentation when reading matters more than monitoring. |
| Carbon Design System — Motion | Productive motion should be subtle and responsive; expressive motion belongs to significant transitions. Productive entrance easing `cubic-bezier(0,0,.38,.9)` and short 70–240 ms controls avoid decorative delay. | Buttons and acknowledgements stay short; the deck gets the only large entrance. `--tk5-ease` / `--tk5-enter` centralize the curves. |
| NN/g — Progress indicators | Acknowledge input immediately, show activity for longer waits, use measured steps rather than an unreliable percent or completion time. | Waiting, routing and work remain distinct. Task percent is literally completed/total; model work shows elapsed time and measured steps only. |
| OpenMausBot queue model + operator-priority requirement | Human instructions should not starve behind automation that has not started. | `queue-policy.js` inserts direct work before pending relay tasks, preserves both FIFO classes and never interrupts a running turn. |

Own design choices: warm-paper light surfaces, deep-navy dark surfaces, violet
for intent and cyan for live work, one deep command deck rather than many glowing
cards, rounded-square avatars, asymmetric bubbles, and a compact live deck. The
last choice came from measured browser geometry: a full idle deck is useful, but
while work runs it must yield vertical space to the current reply and composer —
live state belongs in the header and member rail, not in a block inserted above
the composer.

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