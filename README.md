# DSH-Bot (dsh-teamkit)

[简体中文](README.zh.md) · [Contributing](CONTRIBUTING.md) · [Architecture](ARCHITECTURE.md) · [Security](SECURITY.md)

> Repository: `qimin-1/DSH-bot` on GitHub. The package/plugin id stays
> `dsh-teamkit` so existing installs, room data and API routes keep working;
> only the product name is DSH-Bot.

DSH-Bot is a room-based team interface over **DeepSeek Harness native Agent Teams**.
Every bot is an **in-process DSH subagent** (subagent provider `spawn`) by default. Any
bot can instead be paired with an **external ACP agent** (Hermes Agent, a ZCode ACP
bridge, Deep Agents, or any command that speaks ACP over stdio) or with a **local CLI**
that has no ACP endpoint; no third-party CLI is required for the native default, and
binding is opt-in per bot. Each bot carries its own context budget, output ceiling and reasoning
depth (defaults: 1,000,000 / 110,000 / medium).

**Streaming live feedback (0.49.2), negotiated effort (0.49.3), route recovery
(0.49.4), loop/overflow hardening (0.49.5), interim room lines (0.50.0),
Muse-style token streaming (0.50.1), the approval card (0.51.1) and a
resume-delivery watchdog that now reads the entry it actually recorded (0.51.3).** A working
bot's current step now fills a
live chat bubble while the model writes, the first settled text is published to
the room immediately — throttled, capped and de-duplicated — and a fresh turn
settles once instead of twice. A provider
rejection is parsed into its allowed reasoning tiers, cached per provider/model,
and the dead turn is retried once at the nearest accepted tier — up or down, with
an exact tie resolving to the lower tier. A child records the tier it was
created with, so a stale child is replaced instead of resuming an incompatible
route; there is no model-family table in the code. The router validates the room
root's model against the live provider catalogue (cached per provider): a retired
alias falls back to the operator's global default instead of failing every
classification, and a router that runs out of time falls back to the lead rather
than failing the send. A chain that repeats the same request and result emits
`chain-stagnant` and stops; a context-window overflow is classified (a rate
limit, a quota, an output ceiling and a byte-sized 413 are excluded), the bot's
window narrows and the turn is retried once. A context-overflow that used to
surface as an opaque error now carries a reason. Credentials are redacted by
span, so a PEM key, a JWT or a cloud access key can no longer be persisted
verbatim, and quoted, relayed and noted text is fenced so it cannot open or close
a prompt heading. The supervisor brief reports a stopped-without-reply turn as
`paused_turn`/`waiting` rather than idle, decides a pause against a later failure
by recency, and clears a pause only when the bot that paused answers. Reasoning
and answer deltas
now keep their
line structure and a longer bounded window (`thought` 1,200 chars, `preview`
1,500), with `thoughtChars` and a monotonic `rev`. The panel's `LiveText`
reconstructs the stream from the bounded tail and reveals it with a caret, so
the thought cloud scrolls continuously instead of changing once per poll; the
live answer grows in place instead of being clipped to 160 characters. Live
work is polled every 300 ms while a member runs and the transcript every 1.5 s
while busy, and a live row ending pulls the transcript immediately, so a
finished reply no longer waits for the 5 s idle poll.

**Release 0.52–0.66 (2026-12-14 → 12-19).** 0.52–0.53 rebuilt the conversation/sidebar UI, phone layouts and themes, and added parallel review, member status, lead summaries, routine-editor improvements and cross-room draft/attachment fixes. 0.58 adapted to DSH 0.3.0-rc.2 and added the member avatar registry, bot execution-permission presets and the supervisor plain-language report. 0.59–0.63 made bots full-permission by default with per-room/user presets, allowed dispatch to reuse existing standalone bots or rooms, added themed custom dropdowns, a global default workspace, a silent-model stall watchdog (alert → pause/checkpoint → retry), per-member usage and artifact panels, supervisor ask-user popups, structured ask cancellation, retryable approval cards, ACP permission routing into the approval center, a room task-board fallback, work-order resume, workspace-root-keyed artifact history and template re-import preservation. 0.64 synchronizes real bot dispatch to the task board with stable retry identity and failure reasons, adds a Monday-start weekly collaboration timeline, Chinese multi-term event search across event types and labels, and structured callback packs linking members, tasks, work orders and artifacts. 0.65 reports unreported provider cache fields as unknown instead of 0%, counts only calls with reported cache accounting in the hit-rate denominator, removes the input star quick-action popup and keeps the mobile composer on one line. 0.66 audits the delivery chain (visible send failures, settle-on-stop), caps request bodies and every store, routes shared-fact edits through an approval card, adds a host-facts snapshot tool, and fixes the weekly-timeline label, quote jumps, unread counts, markdown quote/table/link rendering, mobile popovers and the mobile workspace menu on narrow screens; read-only reviewers now receive a machine-readable turn action policy. See `CHANGELOG.md` for the full per-version list.

**Blocking questions, silent notes and cancellation (0.49.0).** A chief handling a
supervisor work order can call `teamkit ask` when it is blocked on a decision only the
global supervisor can make. The order moves to `waiting_input`, the supervisor is woken
with the one question, and `supervisor answer` resumes the **same** work id with a new
chief turn; a reply never quietly closes an open question. `supervisor cancel` stops an
open order, skips it if still queued and ignores a late reply. `supervisor note` leaves a
one-way note in one Bot's next prompt (room Chief or standalone Bot) under
`[SILENT NOTES — one-way context, do not reply]`: it starts no turn, and is consumed only
after the prompt is accepted. Work summaries expose `awaitingAnswer` and the open
question; the audit events appear in the supervisor transcript.

**Supervisor-created standalone Bots (0.48.0).** 总 Bot can create a standalone Bot
with `supervisor bot-create`, using a label and persona or a known catalog role, with an
optional model/budget. The result is the same 独立 Bot record as the panel path: exactly
one bot, no Chief, no room controls, its own session and compacted memory. The action
uses the template validator, refuses the `chief` slug, existing names and the 100-bot
ceiling, and writes a `supervisor-bot-create` audit event; `supervisor rooms` also returns
`standaloneBots` so Atlas can see what it created. There is still no supervisor delete
action.

**Standalone Bots (0.47.0).** The left rail now has an 独立 Bot section. Its `+`
creates one bot without a room: pick a role or write a persona, give it a display name,
and it opens as a one-to-one chat. No Chief is injected, and the chat hides task/team
tabs, room settings, the room overview, global send and the target picker. The record is
stored as `standalone` in the existing store so sessions, models, compacted memory, the
event feed and cancellation reuse the same machinery; `/api/teamkit/standalone` is the
operator surface and the room list never shows it. A standalone bot cannot use the
teamkit tool, add members or become a room lead. It can be edited from its member sheet
and deleted with `删除独立 Bot`; a room and a standalone bot can never be converted into
each other by name collision.

**Supervisor-created rooms (0.46.0).** 总 Bot can now create a normal room and add
members from the conversation instead of only reading and dispatching. `room-create`
takes a room name plus optional title/goal/instructions and up to ten members; with no
explicit members the room starts with the fixed Chief. `member-add` adds up to ten
catalog or custom members to an existing normal room. Both actions reuse the template
validator (name grammar, member/persona/model limits, no credentials), refuse the
reserved room and existing names, and write an audit event into the supervisor
transcript. The room rail picks that event up without a manual reload. There is no
supervisor delete or remove action: those remain operator-only, and the supervisor tool
is still authorized only against Atlas's live child session.

**Local CLI bots (0.45.0).** A bot's run mode now has three values: `原生子 agent`,
`第三方 ACP` and `本地 CLI`. The CLI binding stores a preset, an `argv` command,
arguments, an optional absolute working directory and environment-variable **names**;
the turn prompt is written to stdin only, never interpolated into the command line.
Each turn is a fresh process: stdout becomes the reply after ANSI/control-sequence
removal, with a 200,000-character cap, a 400,000-character prompt cap, and process-group
termination on cancel/timeout. The bot's compacted memory is re-injected every turn, so a
stateless CLI still keeps continuity. `扫描本机候选` now lists five known CLI one-shot
recipes (Claude Code, Codex, Gemini, Qwen, Goose) alongside the ACP recipes; ACP rows
still handshake before saving, while CLI rows save directly and are exercised by the
first real message. Any other executable whose one-shot contract reads stdin and writes
the answer to stdout can be bound through `高级：手动绑定`. Native remains the default,
no template or `member-add` call can choose an executable, and wrapper scripts are shown
but not bindable.

**One global model with per-bot overrides (0.44.0).** 房间设置 now includes a
全局模型 pair stored in the server-side preferences file. Every bot without its own
provider/model resolves model selection as: explicit bot route → global default → room
root route. New rooms and members therefore start on the global model while continuing
to follow it until individually pinned. Changing the global route resets only inherited
native children, so the next turn uses the new model; pinned bots are untouched. A pinned
model survives refresh, re-entry and service restart because it lives in `rooms.json`;
changing it rebuilds only that bot's child. 总 Bot can now set its own model and run budget through the same member sheet,
but its identity, persona, ACP mode and room policy remain immutable. The model picker
shows the effective global route instead of a blank/default-looking value after reload.

**Durable supervisor work orders (0.43.0).** Atlas's messages to room chiefs now create
persistent work orders with an objective, expected artifact and acceptance evidence.
The existing room queue drives `queued → running → reported → verified → delivered`;
`append` adds new requirements to the same id without a parallel writer, while a restart
marks in-flight work `interrupted` (unknown outcome) instead of replaying it. Failed,
interrupted and verified-but-undelivered orders remain open. `deliver` emits the result
into the supervisor transcript exactly once; writing a note is not delivery. Supervisor
notes also carry source, first/last confirmation and supersession links, so stale
conclusions stay in history but leave active recall. The existing overview shows these
real work-order states without adding an overlay or a second task runtime.

**Evidence-led global supervision (0.42.0).** 总 Bot now starts cross-room status
work with a read-only `supervisor brief`: one fresh snapshot of running and queued
work, task blockers and ownership, recent replies/failures, outstanding supervisor
receipts, and the timestamps behind every attention signal. Its completion gate
separates dispatched, reported and verified work, checks every request point, and
reports blocked or unreadable evidence instead of smoothing it into “done”. The
canonical supervisor prompt now replaces an old installed persona and retires only
its old child prefix; the isolated rolling memory and durable notes survive.

**Touch density (0.27.0).** Wide tablets report a desktop-sized viewport, so width-only
breakpoints never fired. Bot now detects touch capability (`any-pointer: coarse` or
touch points up to 1600px) and switches to a real compact density: 47px header, 32px
room tabs, 24px action buttons, 40px member pills, 106px composer with a one-line
32px input, 195px context cards. Below 730px the room becomes a full-screen sheet with
a back button; below 600px it uses a two-row header, a horizontally scrolling room
strip, avatar-only member chips and 19–28px touch controls, so the composer stays
reachable without horizontal page scroll. Context compaction follows ZCode's
reserve-based threshold; see “Per-bot run budget” below and
[`docs/design-references.md`](./docs/design-references.md).

**Single Bot, group chat and reply policy (0.30.0).** The create drawer now has
three first-class modes: **单 Bot** (a one-to-one room with exactly one catalog or
custom bot, no forced Chief), **群聊** (two or more members, optional Chief), and
**自定义** (name + persona). Each room stores a responder policy for un-mentioned
messages — `auto` (router picks one), `lead` (always the lead), `mentions` (only
explicit @), or `everyone` — and a relay depth 0–6. Explicit `@name`, `@everyone`
and `@all` always override the policy. A bot can hand a turn to a teammate by
mentioning it in its reply; the room serializes those turns, excludes the sender
and anyone who already spoke, and stops on the depth/turn cap, so two bots cannot
ping-pong forever. The crowded room-header buttons are now one **设置** sheet
(room info, policy, members, records, playbooks, exports, density, duplicate and
delete). Prompt provenance is documented in
[`docs/PROMPT-PROVENANCE.md`](./docs/PROMPT-PROVENANCE.md): all 135 prompts are
original, informed by public role catalogs and the Grok Bot/OpenMausBot room
model, not scraped or machine-translated. See
[`PRODUCT-0.30.md`](./PRODUCT-0.30.md).

**ACP scan, bot handoff and left rail (0.31.1).** The ACP scan results are no
longer flex-shrunk to a sliver: the list is `flex:none` with its own touch
scroll and shows every discovered agent, and the member-sheet footer keeps
profile actions in a scrollable row with Cancel/Save pinned on their own row on
phones. A bot that sends to another bot from inside its own turn no longer
deadlocks the room: the host returns `{ok:true, deferred:true}`, queues the
message and starts the teammate after the caller's turn ends, resolving both
stored names and display labels. The deferred receipt is a string-only target
list and the awaited result is JSON round-tripped, so DSH's lossless-JSON tool
boundary never sees an undefined `text`; both directions were verified
(`scout → chief` reply `B2B-FINAL-0311`). A running turn is reported in the header
(`N 位在跑`), on the member rows and in the member rail. From 0.41.4 the actual targets
also appear as member rows under the newest message: a comic thought cloud scrolls real
reasoning beside the name, a real tool call swaps the cloud for an animated workbench, and
one SVG paper plane per target leaves the sender and glides into the target avatar only
when that member's first thought/reply arrives. (0.31–0.41.2 also drew a standalone work
card there, removed in 0.41.3.) The
selected room no longer repeats its title and
`主 Bot · 值班协调 · 智能路由` header; room state and tools live in a left
context rail, with search + **全库** pinned at its top, larger/bolder card text,
a 34px member strip, a two-column scrolling live-activity list, and the
shortcut/version line at the rail foot. Own-message reaction popovers flip
right and sit above the rail (`z-index:1200`). Every delivery and resumed turn
is bounded by a hard abort race, hooks and routines share the room queue, each
queued chain has its own result set, quoted `@mentions` cannot redirect
routing, and a send finishing after a room switch no longer reopens typing in
the new room. See [`PRODUCT-0.31.md`](./PRODUCT-0.31.md).

**Phone room drawer (0.32.0).** On screens up to 600px the room tabs no longer
occupy a full row under the top bar. A compact pill in the brand row shows the
active room and room count; tapping it opens a 300px left drawer with the same
room rows, search, avatar, lead label and active dot. The drawer is closed by
default and closes on room selection, the close button, the backdrop or
`Escape`. At 390×844 the top bar drops from ~80px to ~43px and the chat grows
from 635px to 677px tall; desktop keeps the original top strip and 844×773
chat. See [`PRODUCT-0.32.md`](./PRODUCT-0.32.md).

**Visible work and the 0.33 UI pass.** Every waiting, loading, routing, tool,
reply and completion state now has a state-driven visual: boot sequence, aurora
activity band, a global live rail of running bots, a working equalizer, a 60-minute
activity waveform, a rotating wait card, an offline
retry countdown, a command-palette spotlight with match marks, a scroll-progress
jump pill and a room-switch blur lift. `GET /api/teamkit/work` now returns
queue/active metadata and per-step durations, and live polling runs at 1.2 s
while a turn is actually running. The interface was iterated 60 times in this
pass (the 20 dynamic effects plus 40 layout, typography and component items),
with light/dark contrast, phone/tablet reflow and reduced-motion verified in a
real browser. See [`PRODUCT-0.33.md`](./PRODUCT-0.33.md).

**Quiet top bar, settings-owned footer (0.36).** The header no longer carries a
room-filter input or the borrowed "Bot Studio" wordmark: it shows the current
room, then three icon actions (collapse room list, 全库搜索, 创建房间) followed by
the status cluster and 设置, all left aligned. Room creation is a single entry
labelled 创建房间. The bottom bar lost the shortcut hint and the version string;
both now live in 房间设置 under **快捷键与版本**, so a phone has no dead footer row.

On phones, the global panel is inset below the shell header
(`--tk-mobile-top-gap`) so the core sidebar opener stays reachable from inside
the panel. Settings sheets offset by the same inset and drop the legacy `88dvh`
cap, which used to cut off the last section. A phone type floor lifts the dense
9–10.5px micro tier to 11.5px; desktop typography is unchanged.

**Left-aligned top workflow (0.35.2).** The desktop and narrow headers now read
left-to-right as brand → status/search/new → room list. The **动态 / 任务板 /
团队 / 设置** action row is also left aligned, with no narrow-screen rule pushing
controls back to the right. Chat-first proportions are unchanged.

**Chat-first phone and tablet layouts (0.35.1).** At container widths up to
1080px the default **动态** page now removes the command deck, member strip and
hidden-rail controls entirely. A new compact-only **团队** tab owns the full deck,
members and diagnostic cards, while **任务板** remains separate. Tablet team
cards use a full-width two-column grid; phones use one scrolling column. The
desktop workbench is unchanged. Measured idle conversation heights are 355px at
1024×768 and 512px at 390×844; the phone layout keeps the conversation plus the
visible composer, with no work card taking a fixed slice of the screen.

**Bot Studio structural redesign (0.35.0).** This replaces the dense admin-table
silhouette rather than adding another layer of small effects. A large **Bot
Studio command deck** shows the room goal, real active-member orbit, current
step, queue successor, honest task completion and latest API latency. The
conversation is a separate rounded canvas and diagnostics move to a quiet right
rail. Twenty new/redesigned motion effects are tied to real state; the deck
contracts while work runs, and the live state sits in the header and the member rail
rather than in a card over the transcript. A persisted **focus mode** (button,
settings, command palette or Ctrl+Shift+J) removes diagnostics and member noise.
`lib/queue-policy.js` puts new direct work ahead of not-yet-started relay turns
without interrupting a running turn; `/work` metadata now includes `nextBot`,
`queueBots`, aggregate step counts and measured heartbeat/elapsed fields. Team
protocol rule 13 makes newer operator instructions supersede obsolete relay
plans. Sixty new frontend iterations and all eight function/backend items are
mapped in [`PRODUCT-0.35.md`](./PRODUCT-0.35.md).

**Humanization, preferences and 40 more iterations (0.34.0).** The panel now has
edit-and-resend on user messages, browser speech-to-text input, opt-in reply
notifications, favorite/pinned rooms, drag-and-drop across task columns, a
transcript skeleton, recent search queries, per-room context-rail scroll
restore, relative/absolute time, a local reduce-motion preference and a
notification toggle. Forty additional frontend iterations (UI61–UI100) complete
the “60 iterations after the 20 effects” reading — UI21–UI60 + UI61–UI80 = 60,
with UI81–UI100 as bonus. Adoption evidence for these choices is recorded in
[`PRODUCT-0.34.md`](./PRODUCT-0.34.md) and
[`docs/design-references.md`](./docs/design-references.md): Open WebUI
159,881 stars, LobeHub 86,289, LibreChat 47,691, OpenMausBot 29,303, plus the
top community-requested features by GitHub reactions. See
[`PRODUCT-0.34.md`](./PRODUCT-0.34.md).

**English prompts, one-click ACP and motion (0.29.0).** All 135 catalog roles are now
native English working briefs (Mission / How You Work / Inputs / Deliverable /
Quality Gate / Collaboration / Boundaries) instead of short Chinese duty lines; the
shared protocol, per-role discipline, fact/archive/quote/memory headers and the lead
prompt are English too, while Chinese stays the UI language. A scanned ACP agent now
binds with **one click**: the client runs the real `/acp/test` handshake and then
saves the member as `agent: 'acp'` with permission `reject`, so no command/args form
or Save press is needed; shell wrappers are refused before spawn. The panel also
gains 20 state-driven motion effects (activity rail, boot sequence, room transition,
arrival sweep, thinking bubble, tool-flow connector, done stamp, send ripple, toast
stagger, ACP radar/cascade, save fill, task burst, ring/sparkline draw, error shake,
offline beacon, sheet spring, member orbit, count-up numbers), each with a
`prefers-reduced-motion` fallback. See [`PRODUCT-0.29.md`](./PRODUCT-0.29.md).

**Resilience and collaboration (0.28.0).** The panel now has a render error boundary,
an offline/stale-data banner, a first-load retry card, high-contrast support and a real
modal focus trap. Members can be promoted to lead, duplicated with a fresh child, or
removed with confirmation; rooms can be duplicated without copying live sessions or
operator pins. A read-only prompt preview and long-term memory inspector expose what a
bot actually receives, the context card shows the last 12 compaction ratios, and a
message link (`#tk=<room>:<rowKey>`, never the auth query) opens the room and flashes
the target row. Alt+1…9 and `[`/`]` switch rooms. The 20-item ledger is
[`PRODUCT-0.28.md`](./PRODUCT-0.28.md); the 0.23 60-item ledger is now a
machine-checked regression surface in `test/product-ledger.test.mjs` (60/60 present).

## 0.23 product pass — 60 UI/UX and API improvements

0.23.0 is a deliberate product pass on top of 0.22.0. The full ledger with per-item
evidence is in [`PRODUCT-0.23.md`](./PRODUCT-0.23.md); all 60 items are implemented.

- **Visual system** — a second design layer (`tk2-*`) on top of the existing tokens:
  24 extra icons, five button variants (primary/secondary/ghost/danger/icon) with press
  scale and hover sheen, fields with focus glow and invalid borders, card heads with
  icon/action slots, badges (`live/ok/warn/err`), empty states with a CTA, four skeleton
  shapes, and toasts with a 5 s progress bar, an optional action button and a stack cap
  of four.
- **Top bar and rooms** — sticky glass header with a gradient edge; the horizontal room
  strip has edge fades, wheel-to-horizontal scrolling, a hidden scrollbar, collapse to
  the active room plus a room count, and hover preview cards (title/goal/members). The
  create menu now covers new task, template/room, add member and work log. Room search
  expands on focus, shows an `Esc` key hint, remembers the last five filters in
  `localStorage`, and restores them from a chips popover. The status cluster shows
  online/running bots, the pending queue and API latency.
- **Members** — lead crown and warm border, model badge, presence dot, last-active
  relative time, hover send/settings/reset, member search above 8 bots, and a compact
  active-ratio ring plus a green/blue native-vs-ACP composition ring in the rail.
- **Conversation** — icon toolbar with tooltips (copy/reply/resend/pin/task/handoff),
  local emoji reactions, persisted pins with a top pin bar and jump, same-author
  grouping, long-message collapse with fade, code blocks with language/line numbers/
  wrap/copy, Markdown quotes/tables/task lists, `Ctrl/Cmd+F` search with prev/next and
  hit indices, a new-message divider, jump-to-latest, clickable quote avatars, delivery
  states and retry.
- **Composer** — glass card and focus glow, floating tools, seven slash commands, five
  quick chips, per-room draft persistence with a saved badge, character ring with
  over-limit shake, send ring and success check morph, target picker with lead star and
  search, drag-to-resize (52–340 px) and double-click reset.
- **Live visualization** — a four-phase stepper (route → think → tool → reply), live
  elapsed/steps/active/token metadata, per-step durations, expandable tool details,
  per-bot context bars, team pulse, p50/p95/success-rate run analytics, a filterable
  activity ticker, a task completion ring and a mini burndown.
- **New APIs** — `/metrics` (per-bot runs, success rate, p50/p95, resets), `/routines`
  (cron validity + next run), `/health` (seams, ACP, library, event bytes, per-bot
  context), `/search` (bounded snippets over the full rotated log), `/pin`
  (GET/POST persisted pins, capped at 50), and `/export?format=md|json|html` with
  stable filenames. `store.pinMessage/unpinMessage` preserve operator pins across a
  template re-import; `nextCronRun` handles impossible dates; analytics and search are
  covered by `test/product.test.mjs`.

## What it adds

DSH already ships the team substrate: `ctx.agentTeams` (durable shared task board),
`ctx.subagents` (named in-process children), and the agent-preset registry. This plugin
is a thin kit on top:

- **A private workspace per room** — every room's root session runs in
  `<dataDir>/workspaces/<room>` with `artifacts/`, `uploads/` and `notes/`, and the
  prompt names that directory. A deliverable a bot writes is inside the room it was
  asked in, never in the host's source checkout. `workspace/file` and
  `workspace/files` read inside that tree only (403 before any filesystem access for
  an escaping path); the panel renders a bot's `./artifacts/x.md` link as a pill that
  opens the artifact sheet (Markdown, sandboxed HTML, JSON, text, binary notice,
  download).
- **Stop and approvals** — `POST /api/teamkit/stop` aborts a running turn and drops
  its queue (one member or the whole room). A bot that wants to do something risky
  calls `request-approval`; the request appears in the transcript at that point
  — who asked, what kind, the exact command or path, the impact and the rollback —
  with 批准 / 本会话允许 / 拒绝, and the same turn continues or stops. The rail
  marks a room with 待审批 while it waits. Read-only inspection inside the room's
  own workspace needs no card. ACP gains an `ask` policy that routes into the same
  ledger.
- **SSE instead of polling** — `GET /api/teamkit/stream` pushes work rows and events
  with heartbeats; the panel keeps the poll only as a reconnect fallback.
- **Parallel members** — independent recipients of one message run concurrently
  (bounded by `maxConcurrency`, one lock per member), while a relay, a receipt and an
  ordered broadcast stay strictly serial because each must see the previous turn.
- **Multimodal input** — paste a screenshot or drop a file; it is saved under the
  room's `uploads/` and, when the deployment has an attachment store, an image is also
  sent as a durable image block. `@` completes both members and workspace files. The
  send key is `Enter` or `Ctrl/Cmd+Enter`, chosen in settings, and the hint is derived
  from that same value.
- **Team templates** — Markdown with YAML frontmatter (or JSON) describing a room, its
  bots (name / persona / model), a lead, cron routines and playbooks. Import validates
  and stores the room; a template never carries credentials or operator addresses.
- **Rooms** — each room materializes as a root DSH session with Team mode enabled; bots
  are spawned/resumed as named in-process subagents of that root. The room body's
  instructions are prepended to every bot turn (fresh or resumed), so editing them
  applies immediately instead of leaving a child on stale context.
- **A lead, not always a Chief** — every room has a lead, but a single-bot room's
  lead is its only bot. The group mode may include the catalog's `chief` (“主
  Bot”) or not; a template without `lead` falls back to the first bot. The lead's
  prompt states that it may add members with the `member-add` tool. Existing
  rooms are normalized on load, so an old `rooms.json` gains a lead instead of
  showing a room nobody owns.
- **Per-bot model route** — each bot (including the optional main bot) can pin
  `provider` + `model` at creation or later from its avatar. A blank pair inherits the room/session model, a model alone inherits
  the provider, and a provider without a model is rejected before it reaches DSH.
  Changing the persona or route clears that bot's stored child so the next turn spawns
  a fresh child with the new route; a label-only edit keeps the conversation. The
  picker reads `llm.listProviders()/listModels()` live but accepts a hand-typed model
  id, because the catalog is advisory.
- **Per-bot run budget** — `contextWindow` (1,000,000 default), `maxOutputTokens`
  (110,000 default) and `reasoningEffort` (`off|minimal|low|medium|high|max`, medium
  default) are stored per bot and editable from the avatar sheet, a template, the
  `member-add`/`member-config` tools, and `POST /api/teamkit/bot`. Output and effort are
  passed to DSH's child `agentOptions`; the effort is resolved against
  `llm.resolveModelInfo` and falls back to the nearest supported level (DeepSeek V4
  exposes off/low/high/max, so `medium` resolves to `high`, with a visible note).
  `contextWindow` is a **host-side memory budget**, not a model API field: the plugin
  estimates the bot's child transcript. It compacts at a ZCode-style threshold —
  `window − reserve − buffer`, where `reserve = min(maxOutputTokens, max(21K, 8%))` and
  `buffer = 13K` (both floors scale down for tiny budgets) — and never later than
  `contextCompactAt` (default 0.9). At that point it folds older exchanges into a
  durable per-bot summary (keeping the last two exchanges verbatim, with a summary
  budget scaled to the bot), recycles the child and re-injects that memory
  (`context-reset` with `compacted:true`, including `threshold/reserve/buffer`). This
  follows Anthropic's compaction guidance, ZCode's public compact policy and
  OpenMausBot's context implementation; the design notes live in
  `docs/design-references.md`. A resumed child receives only the changing tail (room
  instructions, facts, memory, message) instead of re-sending the protocol and role
  discipline, which keeps the provider's cached prompt prefix stable. A changed
  output/effort rebuilds the child; a budget-only change keeps the conversation. The
  lead may change any member's budget through `member-config`; no other bot can.
- **Per-role work discipline** — every bot turn carries a compact block adapted from the
  operator's Skill 1 (C1–C22): common evidence / self-verification / approval /
  quantified-delivery rules, plus a family block for engineering, ops, data, research,
  content, growth, design, product, security, business, personal or lead, and optional
  role extras (QA reproduction, review blocking-only, incident/release/backup rules,
  architect/tech-lead trade-offs, mobile/platform checks). It is not the whole skill:
  the personal prediction framework, chat-archive duty and script/tool/product tier
  gates stay out. Unknown custom bots receive the neutral `general` block. Implemented
  in `lib/discipline.js`; `botPrompt` injects it every turn for native, ACP and CLI bots.
- **Per-bot external ACP** — a bot's avatar sheet can switch its run mode from
  `原生子 agent` to `第三方 ACP`. The binding stores a preset, `argv` command, argument
  list, optional absolute working directory, environment-variable **names**, and the
  permission policy (`reject` by default / `allow`). The command is spawned directly
  (never through a shell), the process and ACP session are reused for later turns in
  that room+bot, and `测试连接` performs an initialize + `session/new` handshake without
  keeping the process. Changing the command/args/env/权限 or pressing `重置会话` closes
  the old process; an idle session is evicted after 30 minutes and at most 8 are kept.
  ACP output streams into the same live work strip (tool calls and permission decisions
  become steps), replies enter the transcript/archive, and a spawn/exit/protocol failure
  becomes a visible `send-failed` with a redacted one-line diagnostic.
- **Per-bot local CLI** — the same sheet's third mode, `本地 CLI`, binds a CLI that has
  no ACP endpoint. It stores `{ preset?, command, args?, cwd?, env? }`, launches the
  command directly with an argv array, writes the prompt to stdin, and reads the final
  answer from stdout. Every turn is a fresh process, so there is no session to reset;
  memory is compacted and re-injected each turn. Output is ANSI-stripped and bounded at
  200,000 chars; non-zero exit is a visible failure even if the CLI printed text.
  Cancellation/timeout closes the process group. Credentials are inherited by variable
  name only. `扫描本机候选` includes five known one-shot CLI recipes; a CLI row binds
  directly (no billed probe turn), while an ACP row still requires a successful
  handshake before it is saved.
- **Discovery** — templates and the `member-add` tool can never carry an executable:
  imported content is untrusted, so only the authenticated bot sheet/API may choose one.
  The sheet's `扫描本机候选` walks `PATH` plus common user/version-manager/global bin
  directories (bounded, non-recursive, plus the optional `agentDirs` config) and lists
  only known launch recipes that really exist as files for the DSH service user. It is
  stat-only: no `--version` probe, no generic `*acp*` filename matching, and no claim
  that a CLI will answer until its first real turn. ACP rows become `ACP 已验证` only
  after the click-to-bind handshake; CLI rows are `CLI 已绑定` immediately. Wrapper
  scripts (`.cmd`/`.bat`/`.ps1`) are shown but not bindable. The command/args/env form
  remains under `高级：手动绑定` for diagnosis and commands the scan cannot find.
  `agentDirs` adds deployment-specific non-recursive directories without widening the
  default scan.
- **DSH-wide shared context bank** — one bank for **every DSH agent**, not only team
  bots: normal conversations, the Super Agent and Bot rooms all read the same
  `$DSH_HOME/context-bank/library.json` (a legacy `teamkit/library.json` is copied once
  and left intact). Two stores: **基础信息** (durable facts about the user: business,
  assets, preferences, constraints) and **用户信息库** (answered question/answer pairs).
  Any agent can use the `context_bank` tool: `facts` / `fact-add` / `fact-update` /
  `fact-delete` / `search` / `fetch` / `archive` / `stats`; a neutral
  `/api/context-bank` route exposes the same actions to other plugins. Bot rooms
  additionally inject the facts selected for a room into every bot turn as a bounded
  “system announcement · facts” block (6,000 chars); the Q&A archive is deduplicated by
  room+question, grouped, searchable, paged and deletable. Both stores redact key-shaped
  strings before persisting, and basic info refuses a clear credential assignment. The
  archive is presented as history, never current truth.
- **Routing** — `route` asks the session model for one roster name plus a confidence;
  below `routeFloor` (default 0.6), an unknown name, or an unparsable answer all fall
  back to the lead. Routing never invents a member.
- **Routines** — 5-field cron with overlap-skip: a tick arriving while the previous run
  is in flight is skipped, not queued.
- **Webhook** — optional loopback-only `POST /api/teamkit/hook/<secret>` posts a message
  into a room (disabled unless `hookSecret` is set).
- **Task board** — the native Agent Teams board (`agentTeams.listTasks/createTask/
  updateTask`) is exposed as a room view: list, create, claim, complete, reopen, with
  compare-and-set revisions. Task deletion is not exposed by this plugin; destructive
  board maintenance stays with the native board.
- **Events** — every import/route/send/reply/routine/task change appends NDJSON to
  `<dataDir>/events.jsonl` and emits `teamkit/event`, so an orchestrator (e.g. the
  Super-agent butler) can react without merging code. Reads take the last 512 KiB,
  and the file rotates to `events.jsonl.1` at 5 MiB, so a long-lived room never makes
  the panel parse a whole log.

## Panel

A page in the main column plus a top-level row in the sidebar panel list (with a stack glyph, beside 插件 and 自动化任务; the More menu is no longer used):

- **Top bar** — the brand block keeps the room/member counts; the room list moved out
  of the left rail and became a horizontal tab strip in the same header, so switching
  rooms costs no vertical workspace. The left chevron collapses the strip to the active
  tab (remembered for the session). The right side keeps the room filter, a single
  `新建` menu (new task, new room/import, add member, work log, refresh) and no
  separate import/refresh icons; the drawer opens over the page.
- **Workspace** — the room display title + lead/member/policy line, the 动态/任务板
  tabs and one **设置** sheet. The sheet holds room title/goal/instructions, the
  responder policy, relay depth, add member, basic-info/user library, work records,
  playbooks, density, Markdown/JSON/HTML export, duplicate, copy link, refresh and
  delete (behind a second click). The old header icon row is gone.
  - *动态*: a conversation — your message on the right, the bot's answer on the left
    with avatar, routing decisions as centered chips, system changes as muted rows,
    and date separators. Type `@` to pick a teammate inline (↑/↓, Enter/Tab, Esc;
    Chinese labels with spaces work), or hover a message and choose 回复 to quote it;
    the quote travels into the bot prompt, the transcript and the Markdown export.
    Enter sends, Shift+Enter breaks the line, IME composition is respected; the view
    follows the bottom only when already near it.
  - *实时工作条*: while a turn runs, a live strip above the composer names the bot,
    shows its stage (思考 / 工具 / 回复), elapsed seconds and an animated progress bar,
    and lists the last tool calls as steps — `✓` done, `●` running, `✕` failed. An
    auto-routed send first shows a routing row (`分析消息与成员能力` →
    `已选择 <label>（<confidence>%）`, or `回退给 …`); it is a separate row, not a
    fake teammate. Steps come from DSH session events (`turn/start`, `tool/call`,
    `tool/result`, `assistant/message`, `turn/end`), are redacted server-side and
    are memory-only: they disappear ~12 s after the turn instead of entering the
    transcript. The working member's card also pulses, so the indication stays
    visible when the conversation is scrolled up. Sends are detached: the
    composer unlocks as soon as the target is resolved, so a second bot can be
    given work while the first is still running and both rows stay live.
  - *任务板*: the native shared board as a 待认领 / 进行中 / 已完成 kanban, with
    claim+complete and reopen over compare-and-set revisions.
- **Member cards** — clicking the avatar opens that bot's settings (label, persona,
  context window, max output, reasoning depth, run mode, provider/model for native,
  ACP command/env names/permission for external, CLI command/args/env names, a “reset
  conversation” action when a child or ACP session exists); clicking the body picks it
  as the send target. The native section shows the three run fields with the
  1,000,000 / 110,000 / 中 defaults, validates their ranges, and notes when the
  requested effort is not offered by the selected model. In ACP/CLI mode a
  `扫描本机候选` row lists what was actually found on the host, with a warning for
  shell-wrapper `.cmd` files; an ACP result performs the handshake and binds without a
  second Save, a CLI result saves directly. The card shows `跟随房间模型`,
  `provider / model`, `ACP · <preset>` or `CLI · <preset>` plus the matching badge; the
  lead carries a `主 Bot` badge (suppressed when the label itself is “主 Bot”, so it
  never reads “主 Bot 主 Bot”). The sheet's `测试连接` starts and immediately closes an
  ACP session so a mistyped command fails before a real turn; CLI has no probe because
  a probe would be a billed model turn.
- **Add member** — the header's add button opens the catalog drawer with search,
  category chips and multi-select over the 135-bot roster, excluding members already
  in the room; added members can pin a model by opening their avatar. The room lead
  can do the same through `member-add`, so the main bot really can grow its own team.
- **Information library** — the header's library button opens a two-tab drawer:
  *基础信息* creates/edits/deletes shared fact cards, chooses a category, and checks
  which cards are injected into this room; *用户信息库* searches archived Q&A, filters
  by room, shows per-room counts, pages 50 at a time, warns that history is not
  current truth, and deletes a pair after a two-click confirm. A per-turn “system
  announcement” block carries the selected facts; the archive is written only after a
  successful reply, so a failed/empty turn does not become a fake memory.
- **Context rail (collapsible)** — on wide panels the feed is a two-column layout: chat
  and composer in the main column, and a 320px rail with room facts (lead, members,
  session id with a copy button, deliveries), a task-progress bar with per-status
  counts and up to three open tasks, a **运行** card (last eight runs: sparkline,
  success rate, average duration, tool-step total, link to 工作记录), and the last four
  events. The work header's right chevron collapses/expands the rail (the chat takes
  the full width when collapsed), so the split is now an explicit operator choice
  instead of only a breakpoint. Below a 1080px panel the rail is still hidden by the
  container query (chat would fall under 440px); headers and the kanban stay full-width
  at every size.
- **History and export** — every room opens on the newest message (the empty-query search
  result never auto-focuses the oldest row); the transcript pages backwards through the
  room log while older records remain (`加载更早的消息`, scroll position preserved), and the settings
  sheet's export actions write the room as Markdown, JSON or HTML (rotated `.1`
  generation first, then the live log: metadata, room instructions, quoted messages,
  route decisions, system rows). The same Markdown action is in the command palette.
  The settings sheet's 工作记录 action opens each finished turn/routing step as one
  expandable row with member, status, duration, step count and the redacted step
  labels, newest first.
- **Density** — cozy/compact spacing for the top bar, bubbles, member cards, task cards,
  composer and kanban, persisted in localStorage and switched from the settings sheet.
- **Keyboard** — `Ctrl/⌘+K` command palette, `/` focuses the composer, `?` opens a
  shortcut sheet (also in the footer and palette), `Esc` closes overlays/reply, Enter
  sends and Shift+Enter breaks the line.
- **First-load skeleton** — the room strip/work geometry renders as placeholders until
  rooms resolve, so no empty frame or “no rooms” flash appears first.
- **Bot library and new-room modes** — the drawer has a 135-bot roster across 11
  categories (engineering, ops, data, research, content, growth/marketing, design,
  product, security, business, personal). Search, filter and pick; a room accepts up
  to 200 bots and the counter warns above 20, where the router prompt keeps names but
  drops personas (the peer roster's full-line cut-off). `单 Bot` creates a one-member
  room immediately, `群聊` creates a group with an optional Chief, and `自定义` creates
  one bot from a name and persona. The first selected bot is the lead. `生成模板`
  remains for review/editing. Bots have a Chinese `label` for every panel surface
  while the internal `name` stays an ASCII slug for DSH's agent grammar.
- **Playbooks** — when a room was imported with playbooks, the settings sheet exposes
  流程: numbered steps plus `交给 <lead>`. Running one sends a bounded structured prompt
  to the lead (step list, per-step reporting, human-confirmation boundary); delivery
  is detached and the live strip opens immediately. Rooms without playbooks do not
  show the action.
- **Seam footer** — live dots for llm / subagents / agentTeams / sessionController /
  workspaceRegistry.

The event log keeps the message and reply text (`send.message`, `reply.text`) so the
conversation survives reloads; it stays local in `<dataDir>/events.jsonl`. A finished
turn also appends one `work-run` row (bot, duration, status, redacted step labels,
never full arguments), which powers 工作记录 but is skipped by the conversation and
the Markdown export.

Styling uses only DSH semantic tokens (`--dsw-alias-*`, `--dsw-radius-*`,
`--dsw-elevation-*`, `--dsw-font-family`), so light/dark follow the app theme with no
local palette; narrow containers wrap the top bar and its room strip instead of
stacking a side rail. No component
library, no hardcoded palette, hover only under `(hover: hover)`, and reduced-motion
turns off transitions and every animation. Buttons carry icons, a soft gradient,
a hover sheen, a 1px lift and a press scale; room/member/template/bot/task cards lift
and warm their border on hover; room switches and the live strip animate in; the
send button grows a pulsing ring while sending; search, line inputs and the template
editor get an inset shadow and a 3px focus glow; the active tab pill is tinted and
lifted; the empty-state orb floats with a slow ring.

Approvals are **not** reimplemented: native bots run under DSH's normal permission/
approval subsystems, and destructive room removal requires an explicit confirm. An
external ACP agent runs in its own process; its `session/request_permission` calls are
answered by the binding's policy (default `reject`), not by DSH's approval UI. Bind a
command you trust, keep the default, and use `allow` only for an agent whose tool work
you have reviewed.

## Install

Copy the directory into the profile's `plugins/` and add the bundle row, or link it:

```json
"dsh-teamkit": "link:/path/to/dsh-teamkit"
```

and add `dsh-teamkit` to `dsh.profile.bundles`. The bundled `cordis.patch.yml` inserts the
plugin with defaults. `agentPreset` (default `standard`) is applied when a room's root
session is created — set it to `''` to inherit the host default. Requires DSH
`>=0.3.0-rc.2` (native Agent Teams + in-process subagents). The ACP client uses
only Node built-ins (`node:child_process`, no SDK dependency); the external agent is a
separate program that must be installed and authenticated by the host's service user.

## Template shape

```markdown
---
name: ops-room
title: 运维值班
goal: 接收告警、定位变更、按回滚方案处置
lead: chief
bots:
  - name: chief
    label: 值班协调
    persona: You coordinate the room and delegate.
    provider: x
    model: deepseek-v4.1-flash-1017
    contextWindow: 1000000
    maxOutputTokens: 110000
    reasoningEffort: medium
  - name: reviewer
    persona: You review diffs and flag risk.
    model: deepseek-chat
    contextWindow: 500000
    maxOutputTokens: 64000
    reasoningEffort: high
routines:
  - cron: "*/30 * * * *"
    prompt: summarize open work
playbooks:
  - name: incident
    steps:
      - triage
      - assign
---
Room instructions live in the Markdown body.
```

Names are 1–32 lower-case letters/digits/hyphens starting with a letter; `lead` is
reserved. `label` is the optional human-facing name (Chinese is fine, ≤24 chars) and
never replaces `name` in the native catalog. `title` (≤80) is the display name and
`goal` (≤300) is shown in the workspace/export; both default from `name`/blank. A bot's
`provider` + `model` are optional: both blank inherit the room route, a model alone
inherits the provider, and a provider without a model is invalid. `contextWindow`
(1,000–10,000,000, default 1,000,000), `maxOutputTokens` (256–1,000,000, default
110,000) and `reasoningEffort` (`off|minimal|low|medium|high|max`, default `medium`)
are optional per-bot run settings; out-of-range values reject the template instead of
being silently clamped. The lead is always the fixed coordinator `chief`, inserted first when absent; its canonical
coordinator-only persona is shared by every room and an old custom chief child is reset on
migration. Only the YAML subset above
is accepted (scalar maps, lists, lists of maps); anchors/flow collections are rejected.
Templates are always imported as **native** bots; any `agent`/`acp` keys in a file are
ignored. Re-importing the same room name preserves an operator-set ACP binding on the
matching bot instead of silently unbinding it.

## Tool

`teamkit` with `action`: `import`, `list`, `catalog`, `route`, `send`, `member-add`,
`member-config`, `member-prompt`, `basic-info`, `basic-info-set`, `archive-search`, `archive-fetch`,
`tasks`, `task-create`, `task-update`, `remove`. A live room bot is bound to its own room for
every action: naming another room is denied, `list`/archive reads are room-scoped, and
`import`/`remove` remain operator-only. A dispatched member's success or failure returns to
chief as a bounded completion-callback turn. `send` without `bot` uses the router;
`catalog` returns the 135-bot roster plus `mainBot`; `member-add` takes `bot` (catalog
slug or a custom slug with `persona`) plus optional
`label`/`provider`/`model`/`contextWindow`/`maxOutputTokens`/`reasoningEffort`, or a
`bots` array for several members, and rejects duplicates/reserved names;
`member-config` is lead-only (the calling session must be the lead's child) and patches
another member's `contextWindow`/`maxOutputTokens`/`reasoningEffort`; `member-prompt` is
also lead-only and rewrites another member's instructions (chief itself is fixed);
`basic-info` lists
facts and a room's selection; `basic-info-set` takes `ids`; `archive-search`/`archive-fetch`
take `q`/`room`/`offset`/`limit`; `task-update` takes `taskId`, `revision` and `op`
(claim / release / complete / reopen); `remove` requires `confirm: true`. `send` works
for both native and ACP-bound bots; `member-add` always creates a native bot, because
choosing an executable is an operator action and not a tool capability.

`context_bank` is a separate tool available to every DSH session whose host exposes
plugin tools — not only team bots — with `action`: `stats`, `facts`, `fact-add`,
`fact-update`, `fact-delete`, `search`, `fetch`, `archive`. It points at the shared
`$DSH_HOME/context-bank/library.json`
(override with `contextBankDir`); `archive` defaults to room `dsh` / “DSH 全局对话”.
`fact-delete` is denied to tools and the CLI — only the authenticated operator HTTP
route may delete a shared fact. A normal chat or the Super Agent can therefore
read and grow the same 基础信息 / 用户信息库 without creating a Bot room.

`supervisor` is the third tool and exists only for the single global supervisor bot
(`atlas`). It lives in one reserved room, shown to the operator as the first, highlighted
room row named 总 Bot and rendered by the ordinary room surface (transcript, composer,
task board, exports); its overview column carries the cross-room totals, per-room
in-progress counts and its isolated notes. Edits and deletion of the reserved room
itself are not offered because the reserved-room guard refuses them. The tool can build
a fresh cross-room `brief`, inspect durable `work` orders, `message` a chief with an
objective/artifact/evidence contract, `append` to the same order, `verify` concrete
evidence, `deliver` the result into the transcript, `room-create` a normal room,
`bot-create` a standalone one-to-one Bot, `member-add` to a normal room, and manage
isolated long-term notes under `~/.dsh/teamkit/superbot/` via `remember` / `recall` /
`forget`. All three mutations use the template validator and are audited in the
supervisor transcript; none can target the reserved room. `rooms` also returns
`standaloneBots` so Atlas can see the private Bots it created. Notes may carry a source
and `supersedes` link; `recall` can include
that history explicitly. A task-read failure is explicitly unknown rather than an empty
board. The action set has no delete, remove, shell, credential or arbitrary-HTTP
capability, and every call is authorized against atlas's live child session. The
supervisor's own completion gate never treats dispatch as completion or a chief's report
as independent verification.


`/api/teamkit/rooms` keeps its historical contract (user rooms only). The panel passes
`?includeSuper=1` to append the reserved row; a composer target of 全局 sends
`{all:true}` so every member of the room receives the message and answers, while an
explicit `@member` in the text still wins.

An agent whose host exposes a curated tool list (the Super Agent main Session exposes
its `orchestrator_*` tools plus bash/job/file tools, not plugin tools) reaches the same
store through `bin/context-bank.mjs`, which uses the identical action layer and file:

```bash
node /path/to/dsh-teamkit/bin/context-bank.mjs --action stats
node .../bin/context-bank.mjs --action facts --q 业务
node .../bin/context-bank.mjs --action archive --question "..." --answer "..."
```

It prints the same JSON as the tool and exits non-zero when `ok` is false. This is the
bridge for shell-only agents; it is not a second store.

## Routes

`GET /api/teamkit/rooms`, `GET /api/teamkit/catalog`, `GET /api/teamkit/models`,
`GET /api/teamkit/agents`, `POST /api/teamkit/agents/scan`, `GET|POST /api/teamkit/model`,
`GET /api/teamkit/status`, `GET /api/teamkit/work?room=`,
`POST /api/teamkit/import`, `POST /api/teamkit/preview`,
`POST /api/teamkit/room`, `POST /api/teamkit/bot`, `POST /api/teamkit/acp/test`,
`POST /api/teamkit/member`, `POST /api/teamkit/prompt`, `GET /api/teamkit/memory`,
`GET|POST /api/teamkit/basic-info`, `GET|POST /api/teamkit/archive`,
`POST /api/teamkit/send`, `POST /api/teamkit/stop`, `POST /api/teamkit/remove`,
`GET /api/teamkit/events`, `GET /api/teamkit/stream?room=`,
`GET /api/teamkit/approvals`, `POST /api/teamkit/approval`,
`GET /api/teamkit/workspace/files?room=`, `GET /api/teamkit/workspace/file?room=&path=`,
`GET /api/teamkit/export?format=md|json|html`, `GET /api/teamkit/metrics`,
`GET|POST /api/teamkit/routines`, `GET /api/teamkit/health`,
`GET /api/teamkit/search?room=&q=`, `GET|POST /api/teamkit/pin`,
`GET /api/teamkit/tasks`, `POST /api/teamkit/task`,
`POST /api/teamkit/task/update`, `GET|POST /api/context-bank`, and the optional
loopback hook. All routes sit behind the host's session auth.

`/stream` is a `text/event-stream` of `hello`, `work`, `event` and `heartbeat`
frames with `x-accel-buffering: no`; `/stop` takes `{ room, bot? }` and aborts the
running turn plus (per bot, or for the room) its queued work; `/approvals` lists the
ledger and `/approval` takes `{ room, id, decision }` where decision is
`approve|deny|allow-session`. `/workspace/file` answers 403 for a path outside the
room's tree before touching the filesystem, and `/routines` accepts `op` as a synonym
for `action` (`add|update|toggle|delete|run-now`).

`/events` takes `room` and `limit`; adding `offset` pages backwards from the newest
record and returns `{events, total, hasMore, start}`. The default page is 50 and the
hard cap is 200. The next page can pass `before=<start>` (an index cursor), which stays
correct when events are appended between polls; without either parameter it keeps the
latest-tail shape. `/export?room=` returns `text/markdown` as an attachment;
`format=json` returns `dsh-teamkit/transcript@1` and `format=html` a self-contained,
escaped printable page, each with a `teamkit-<room>-<date>.<ext>` filename. `/metrics`
aggregates every bot run (success rate, p50/p95, tool steps, resets/sends/replies) over
the full rotated log; `/routines` adds `nextRun` and `valid`; `/health` reports seams,
ACP sessions, library counts, event bytes, context resets and per-bot context ratios;
`/search?q=` returns bounded snippets and conversation keys; `/pin` persists at most 50
operator pins per room and is idempotent by message key. `/status` includes the plugin
`version` and the live seam booleans. `/send` accepts
`{ room, bot?, message, replyTo?, detached? }`; `replyTo` is `{ bot, text }`
(quoted context, bounded to 1,000 chars). `detached: true` returns once the target
is resolved and lets the turn run under the 5-minute budget, so the panel can
dispatch to another bot immediately; a late failure appears as a `send-failed`
event. `/send` and the tool's `send`/`route` actions accept at most 20,000
characters per message. A spawned child that returns no text, `stopReason: error` or a
diagnostic is reported as `send-failed` (with the bot's `provider/model` when pinned)
and its stored child id is cleared, so the next send starts fresh instead of resuming
a dead session.

`/bot` accepts `{ room, bot, label?, persona?, provider?, model?, contextWindow?,
maxOutputTokens?, reasoningEffort?, agent?, acp?, cli?, reset? }`; a persona
or route change, an output/effort change, a run-mode/binding change, or `reset: true`
clears that bot's child, closes its ACP process, and returns `{ ok, room, bot, reset }`.
A budget-only change keeps the child. A provider without a
model is rejected. `agent` is `native`, `acp` or `cli`; `acp` is
`{ preset?, command, args?, cwd?, env?, permission? }` and `cli` is
`{ preset?, command, args?, cwd?, env? }`, where `env` is an array of variable **names**
(values are read from the host environment, never stored), `cwd` must be absolute, and
ACP `permission` defaults to `reject`. `/api/teamkit/agents`
returns the built-in presets, the live session count, and a cached/passive `discovered`
list of executables already found on the host; each row carries `protocol: 'acp'|'cli'`.
`POST /api/teamkit/agents/scan`
re-walks `PATH` and the common install directories and probes `--version` only for known
adapter names. `/api/teamkit/model?provider=&model=` reads
`llm.resolveModelInfo` and returns `contextWindow`, `maxOutputTokens`,
`reasoningEfforts` and the default effort, or a generic failure. `/api/teamkit/acp/test`
takes `{ acp }` and performs only the initialize +
`session/new` handshake. `/member` accepts
`{ room, bots: [{ bot|name, label?, persona?, provider?, model? }] }` (or one `bot`) for
`op: 'add'`; `op: 'lead' | 'duplicate' | 'remove'` takes one `bot` and returns the
updated room (the last member cannot be removed). `/room` accepts
`{ room, instructions?, title?, goal? }`; `{ room, op: 'duplicate' }` copies the room's
structure without live sessions or pins. `/prompt` takes `{ room, bot, message? }` and
returns the exact `botPrompt` text plus lengths; `/memory?room=&bot=` returns the
read-only per-bot summary, up to 10 recent exchanges, folded and compaction counts. `/basic-info` GET takes an
optional `room`; POST uses `op: 'add' | 'update' | 'delete' | 'select'` with
`id`/`title`/`content`/`category`/`ids`, and `delete` requires `confirm: true`.
`/archive` GET takes `q`/`room`/`offset`/`limit` (50 default, 200 hard cap); POST uses
`{ op: 'delete', id, confirm: true }`. `/models` live-lists `llm.listProviders()` and
each provider's `listModels()` in parallel with a bounded timeout and generic failure
text — an unavailable catalog never blocks a hand-typed model id.

### Context library bounds (plugin guards)

| Knob | Value | Why |
|---|---|---|
| Basic-info entries | 500 | Keeps a shared fact store browsable; newest-first list |
| Basic title / content / category | 80 / 4,000 / 32 chars | Card-sized facts, not documents |
| Injected basic-info block | 6,000 chars per turn | Bounded prompt cost; truncated with `…` |
| Archived Q&A pairs | 10,000 | Enough history for search without unbounded growth |
| Q&A question / answer | 20,000 chars each | Same ceiling as a room message |
| Archive page / hard cap | 50 / 200 | Same page shape as the transcript |
| Model catalog wait | 5 s | One parallel round-trip, so opening the picker stays snappy |
| Context budget | 1,000–10,000,000 (default 1,000,000) | 1M matches the live DeepSeek V4 catalog; the lower bound avoids a child recycled every turn |
| Max output tokens | 256–1,000,000 (default 110,000) | Above 110k is for long deliverables; clamped to the model's own `maxOutputTokens` at send time |
| Reasoning effort | `off`, `minimal`, `low`, `medium`, `high`, `max` (default medium) | Resolved against the model catalog; nearest supported level is used and disclosed |
| Context compact point | ZCode-style threshold, capped at 90% | `min(window − reserve − buffer, window × contextCompactAt)`; reserve keeps room for the next output and buffer for prompt overhead, so a long reply is never cut off by compaction |
| ACP command / argument | 500 / 1,000 chars, ≤32 args | argv is stored in one room record; no shell means no need for a command string |
| ACP inherited env names | 16 | Values stay in the host env; only names are persisted |
| ACP live sessions | 8, idle 30 min | Bounds orphaned agent processes and memory |
| ACP output | 200,000 chars | Streaming guard before the transcript's 20,000-char reply cut |
| ACP handshake test | 3–30 s (15 s default) | Long enough for a cold CLI start, short enough for a panel click |
| CLI command / argument | 500 / 1,000 chars, ≤32 args | Same argv-only shape as ACP; no shell and no prompt in argv |
| CLI inherited env names | 16 | Values stay in the host env; only names are persisted |
| CLI prompt / output | 400,000 / 200,000 chars | Leaves room for persona, facts and memory; caps a runaway CLI |
| CLI process | One per turn | Cancellation/timeout kills its process group; the next turn starts clean |

## Parameter provenance

These values are compared against the peer implementation
([OpenMausBot](https://github.com/milind-soni/OpenMausBot), the open-source Grok Bot
alternative) and public design systems, rather than picked by feel:

| Knob | Value | Evidence |
|---|---|---|
| Room bot ceiling | 200 | OpenMausBot `BOT_LIBRARY_MAX = 200`; team catalog rejects `members > 200` |
| Router full-line cut-off / warning | 20 | OpenMausBot `ROSTER_FULL_MAX = 20` (names for all, personas for the first 20) |
| Message length | 20,000 chars | OpenMausBot `BOT_API_MAX_MESSAGE_CHARS = 20,000` |
| Page size / hard cap | 50 / 200 | OpenMausBot `DEFAULT_PAGE = 50`, `MESSAGE_PAGE_MAX = 200` |
| Native/ACP turn timeout | 1 h default, 1 min–4 h configurable | Temporal-style durable pause: budget expiry preserves the child and original task for explicit resume instead of replaying automatically |
| Toast duration | 5 s | OpenMausBot `NoticeCard` 5 s, `ShareBotButton` 6 s |
| Context rail width | 320 px | OpenMausBot side panels are designed at 320 px beside a 440 px chat |
| Narrow layout | 768 px | Tailwind `md` breakpoint (768 px), used by the peer phone layout |
| Rail hide threshold | 1080 px panel | 252 px room rail + 48 px padding + 18 px gap + 320 px rail + 442 px chat; the peer's 1040 px includes its own 280 px sidebar, so the plugin threshold must include the room rail |
| Router persona / instruction cap | 200 / 4,000 chars | OpenMausBot `ROSTER_ABOUT_MAX = 200`, `ABOUT_ME_MAX = 4,000` |
| Event page clamp | 200 | OpenMausBot `MESSAGE_PAGE_MAX = 200` |
| Route floor | 0.6, configurable | No universal similarity cut-off: semantic-router v1 ships calibrated confidence; a weak pick falls back to the lead |
| Context sparkline window | 12 compactions | One quarter of the 50-row event page, enough to show direction without crowding the card; a UI trend display, not an all-time metric |
| Memory inspector recent rows | 10 | The API returns at most 10 recent exchanges for a readable drawer; storage keeps up to 40 (`contextKeepExchanges` still controls what is injected) |
| Toast bottom offset | `max(18px, env(safe-area-inset-bottom))` | iOS/Android safe-area convention; keeps the last toast above the home indicator |
| Dialog focus scope | topmost `[role="dialog"]` | WCAG 2.2 SC 2.4.11 (focus not obscured) and the React dialog focus pattern; Tab is trapped, Shift+Tab wraps |
| Forced-colors borders | 1px `CanvasText` / 2px `Highlight` | MDN forced-colors guidance: shadows are removed, so borders/outlines and system colors carry state |

### Bot roster provenance

The roster was checked against the peer's **public team library** (72 catalog
entries, 121 bots when departments/teams are expanded; 54 single bots, 10
departments, 8 curated teams) and the role decks of two widely used multi-agent
frameworks:

- OpenMausBot curated teams expose **Tech Lead, Backend, Frontend, QA**;
  **SEO Strategist, Keyword Researcher, Technical SEO Auditor, Content Editor**;
  **Growth/Creative/Distribution leads**; **Competitive Researcher, Strategy
  Analyst**; **Sales Operations Analyst, Follow-up Writer**; **Producer, Clip
  Editor, Motion & Brand Finisher**.
- MetaGPT names **product manager, architect, project manager, engineer**;
  ChatDev names **CEO, CTO, programmer, reviewer, tester, designer**.

Changes made from that comparison: added `architect` and `tech-lead` to
engineering; added the **市场与增长** category (`growth-lead`, `seo-strategist`,
`keyword-research`, `technical-seo`, `distribution`, `paid-ads`, `lifecycle`,
`community`, `sales-ops`, `outbound`, `publisher`, `conversion`); added
`video-editor`; renamed overlapping roles (`产品增长`, `搜索内容编辑`,
`客户关系`, `商务合作`). Every persona now states the job **and** a hard boundary
(“never invent”, “verify before claiming”, “human approval for destructive
actions”), matching the peer's persona pattern; the catalog is 135 bots / 11
categories, audited by a test that checks uniqueness, slugs, category coverage,
role presence and the boundary sentence.

The task dependency input keeps a defensive 50-id cap and scrolls its chips; that is a
plugin input guard, not a peer-derived product limit.

## Limits / next

- Personas are carried by the spawn prompt and model override. Tool-subset presets per
  bot would need a managed profile patch (the preset registry refuses runtime writes);
  that is a deliberate v2, not a silent gap.
- The model catalog is advisory, not a guarantee: DSH can list a provider/model whose
  upstream credential or route still fails. The failure is surfaced with the pinned
  route and the native child/checkpoint are paused for explicit resume; pick another
  id or clear the route deliberately rather than losing the old session on timeout.
- The user-information library is deterministic substring search over room/question/
  answer, not embeddings or semantic recall. That keeps the plugin dependency-free and
  the archive inspectable; a room's prompt gets only counts plus an instruction to
  query, never the whole archive.
- Basic-info selection is stored per room; deleting a library entry leaves an id that
  simply resolves to nothing, so a stale selection never breaks a turn.
- `sendTimeoutMs` (default 1 hour, allowed 1 minute–4 hours) bounds each native/ACP/CLI
  turn end to end. The same effective value is returned by `/status` and drives the
  panel's pending/progress display. On timeout the native child is not discarded:
  the original task, error, timestamps and child id become a durable paused
  checkpoint in `rooms.json`. `POST /api/teamkit/resume` (or the member sheet's
  继续任务 button) explicitly queues a continuation prompt on that child; success
  clears the checkpoint. Startup never auto-replays a paused side-effecting task.
  ACP cancellation still closes its process, so ACP resume means a new process with
  the original task/artifacts, not a promise of agent-specific transcript loading.
- **CLI mode is one process per turn and has no protocol-level resume.** The bot's
  compacted memory is re-injected, but the CLI's own interactive history is not reused.
  A CLI that only reads a prompt from argv (not stdin), or that opens a TUI, will fail
  visibly; edit its args in `高级：手动绑定` or keep using its ACP entry when it has one.
  ACP `测试连接` has no CLI equivalent because it would spend provider credits.
- **ACP needs a real agent on the same machine and a working login for the host's
  service user.** Hermes Agent (`hermes acp`) and the other presets are commands, not
  bundled runtimes. If DSH runs as a service user that differs from the one holding
  the agent's credentials, that user's `$HOME` must carry the provider credentials and
  usable quota (or the binding must name the env variables that do); another user's
  protected home is not readable. The preset only supplies the argv; `测试连接` and
  `send-failed` show the actual handshake/exit diagnostic.
- A CLI binding is **also process-local**, but in the opposite direction: the process
  exits after every turn, so cancellation simply kills it and the next turn starts from
  the re-injected prompt. The scan only proves the executable exists; the first real
  message is the compatibility test.
- An ACP process/session is **process-local**: it is reused across turns and closed on
  binding change, reset, room removal, idle eviction or plugin unload, but a DSH
  restart starts a fresh ACP session. Resume/load is agent-specific and is not assumed.
  The client speaks ACP v1 (`initialize`, `session/new`, `session/prompt`,
  `session/cancel`, `session/request_permission`) and streams
  `agent_message_chunk`/`tool_call` updates; an agent that requires a different
  extension handshake fails visibly rather than being silently downgraded.
- **Per-bot context is a host budget, not a model field.** DSH exposes
  `contextWindow` as model-catalog metadata; the subagent `agentOptions` shape accepts
  `provider/model/reasoningEffort/maxTokens` but not a context override. The plugin
  therefore estimates the child transcript from the room's own send/reply records. It
  compacts at the earlier of the ZCode-style threshold (window − output reserve − 13K
  buffer) and the `contextCompactAt` ceiling (default 0.9), folds older exchanges into a
  bounded, per-bot-sized summary, keeps the last two exchanges, starts a fresh child and
  re-injects the memory block, emitting `context-reset` (used/budget/threshold/reserve/
  buffer, folded/kept) first. The same policy applies at the 40-exchange memory cap. A
  resumed child is sent only the changing tail, so the prefix cache survives between
  turns; a new child or compacted child receives the full protocol again. This is the
  same compaction pattern used by Anthropic's long-running agents, ZCode's public
  compact policy and OpenMausBot; it cannot make an upstream model accept more than its
  real window, and the estimate is character-based (not tokenizer-exact).
- **Effort fallback is disclosed, not hidden.** The live DeepSeek V4 family offers
  off/low/high/max, so the product default `medium` is sent as `high`; the sheet and the
  send's `runDetail` say so. Picking a model without reasoning support sends no effort
  and reports `effortUnverified`.
- ACP tool permissions default to **reject** (`session/request_permission` gets
  `cancelled`); `allow` selects an `allow_once`/`allow_always` option when the agent
  offers one. There is no per-tool allowlist in v0.22; bind a trusted agent and keep
  `reject` unless the work genuinely needs tool execution.
- On Windows the no-shell spawn cannot execute an npm `.cmd` shim directly; point
  `command` at the real executable (`.exe`) or a native wrapper. On POSIX the preset
  command works as installed. This is a deliberate trade for never interpolating
  message text into a shell.
- The plugin degrades gracefully: without `sessionController`/`subagents` the store,
  importer, router and panel still work and `status` reports the missing seam. ACP
  delivery itself is independent of those seams.
- A corrupt `rooms.json` is never overwritten: at startup it is moved to
  `rooms.json.corrupt-<ts>` and the store starts empty; a corrupting external edit
  during a run keeps the last good in-memory rooms and the next write repairs the file.
- Prompt preview (`/prompt`) renders the same `botPrompt` inputs with the message you
  type (empty by default); it is not a live model call and does not show an in-flight
  turn's exact prompt. Memory inspection (`/memory`) is read-only; deleting a member
  leaves its memory file on disk for audit.
- Duplicating a room copies bots, instructions, routines, playbooks and selected facts,
  but not pins, live child/session ids or transcripts. Duplicating a member copies
  persona and run settings but starts with a fresh child, zero context usage, no
  inherited token-usage totals and no artifact history attributed to the copy.
  Re-importing a template refreshes the plan but keeps each surviving bot's cumulative
  usage and artifact history. Artifact history is keyed by workspace root and relative
  path, so changing workspaces does not overwrite an older same-named deliverable.
- The context sparkline uses the current event window (last 12 `context-reset` rows),
  so it is a recent trend, not an all-time history chart. The render boundary catches
  render errors only; event-handler and async failures are handled by the connection
  banner and form errors instead.
