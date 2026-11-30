# dsh-teamkit product pass 0.31.1

Baseline 0.30.0. This pass fixes the ACP scan panel, makes bot-to-bot messages
actually flow instead of deadlocking, turns the live work card into a compact
data-flow strip, and reworks the room layout around a left context rail.

## 1. ACP scan results were unreadable

**Symptom**: after scanning local agents, the results list showed only a few
pixels of content and could not be scrolled.

**Root cause**: `.tk-agentFound` was a flex child of `.tk-sheetBody` with
`max-height:190px` but no `flex:none`. The parent column was taller than its
box, so the list was shrunk to **4 px** (`clientHeight:4`, `scrollHeight:69` in
the browser measurement); its own `overflow:auto` existed but had no visible
area to scroll. The render also hid every result after the first 12.

**Fix**:

- `flex:none` on the result list, `max-height:min(42vh,360px)`, `touch-action:
  pan-y` and `overscroll-behavior:contain`;
- the sheet body scrolls normally (`-webkit-overflow-scrolling:touch`);
- every discovered result is rendered; the list itself owns the bounded scroll.

**Browser result**: 4 rows visible at 193px height; the sheet body scrolls
(611px viewport / 1,077px content); the result list can be scrolled into view
on a 390px phone.

## 2. Bot-to-bot messaging hung

**Correction from the operator**: the reported fault is not “资料员 does not
answer a user message”; it is **one bot sending to another bot and the whole
room freezing**. The first 0.31 attempt refused that send with an error, which
was the wrong fix: it stopped communication instead of making it work.

**Reproduction**: in `research-lab`, the lead bot was asked to send a distinct
token to `取证员`. It called `teamkit send` during its own turn. The tool then
waited for `取证员`'s turn, while the room queue waited for the lead's turn to
end — a circular wait. The UI stayed on “working” with no reply and no failure.

**Causal chain**:

1. The room queue serializes speakers and `await`s the current bot's turn.
2. The bot calls `teamkit send` for a teammate inside that same turn.
3. The tool's fan-out joins the same queue and waits for the teammate's turn.
4. The teammate's turn cannot start until the caller's turn ends, and the
   caller's turn cannot end until the tool returns: deadlock.

**Fix (root cause, not a refusal)**:

- `lib/turn-guard.js` recognises a live bot caller through `workBySession`
  (`activeCallerTurn`). A send from inside a bot turn is now a **deferred
  handoff**: the host queues the message, returns
  `{ok:true, deferred:true, queued:true, bots:[…]}` immediately, and starts the
  teammate only after the caller's turn ends. The two bots keep talking; the
  caller simply does not block on the reply.
- `queueFanout` canonicalises targets by bot **name or display label**, so a
  Chinese label such as `取证员` resolves to the stored English bot name
  instead of being filtered out.
- `TEAM_PROTOCOL` rule 11 and the tool description state the contract: a send
  from inside your turn is accepted and delivered after the turn; do not wait
  for the reply in the same turn; use `@Name` when the host should keep a
  bounded relay in the room timeline.
- Calls from outside a bot turn (operator, hook, routine, HTTP) still await the
  normal result and report failures.
- `raceAbort()` wraps `sendMessage`, `startActivation` and `act.result` with the
  turn budget; a provider/tool that never settles can no longer pin the queue.
  On timeout the child binding is cleared (`send-failed`) so the next send
  starts a fresh child instead of queueing behind the dead one.
- The resume watcher's late timeout also clears the binding and emits
  `send-failed`; start failures now emit `send-failed` instead of returning
  silently.

**End-to-end proof**: after the fix, a prompt asked the lead to relay a fresh
token to `取证员`. The event log showed `chain-start` → the lead's assistant
reply containing the deferred tool result → `dispatch` to `scout` → scout's
reply with `B2B-LABEL-2`. Both bots communicated; no queue stayed pinned.

The reverse direction was exercised too: `scout` was asked to send a fresh
token to `chief`; the tool returned the deferred receipt, then
`dispatch` → `chief` replied `B2B-FINAL-0311`. One earlier reverse attempt hit
DSH's `tool "teamkit" returned invalid output: value is not lossless JSON`
after the tool value was snapshotted. The deferred value is now normalised at
the boundary — a fresh string-only target list, and the awaited result is
JSON round-tripped — so an undefined `text` or a non-plain array cannot escape
to the tool boundary. The regression test asserts both normalisation points.

## 3. Live work card: compact, informative, and honest about stalls

The old card always rendered phases, metadata, a route row and a card per bot,
so even a one-line turn occupied a large block. The new card:

- **defaults to an ~85px strip**: orb, title, member count, elapsed time,
  a **详情** toggle, a moving glyph rail from `你` to the active target, and a
  one-line stage ticker;
- **keeps the detail view** (phase rail, steps, route, per-bot tool spans)
  behind **详情**;
- **shows thinking/reply previews** from DSH `assistant/message` content,
  including a bounded `reasoning` block tail, redacted with `safeWorkText`;
- **detects silence**: after 20 s without a work update the card sets
  `data-stalled="1"`, pauses the glyph rail, and prints
  `已 N 秒无新事件 · 仍在等待模型/工具`; the next event clears it;
- **animates without lying**: flow direction reverses during reply, the
  heartbeat and dots stop under `prefers-reduced-motion`, and there is no
  invented percentage.

Browser checks: compact card 85px at 390px and 87px at 1440px; expanded detail
350px; the stall state appeared at 21s and cleared when a reasoning update
arrived.

## 4. Member-sheet footer on phones

The profile action row could wrap the primary Save button to the left edge of a
second line, looking like a floating duplicate. The BotSheet footer is now
split: profile actions scroll horizontally, Cancel/Save stay pinned in a
right-aligned commit row on phones. Measured at 390px: Save at x=300 (right
edge), Cancel at x=246, no overlap.

## 5. Concurrency and routing audit (same pass)

A read-only review of the queue, resume watcher, routing and panel state found
seven connected defects; all are fixed in 0.31.0:

- **Pre-aborted race.** `raceAbort` rejected before attaching a handler to the
  wrapped promise, so a DSH rejection after cancellation became an
  `unhandledRejection`. It now normalises the promise and observes a late
  rejection even on the already-aborted branch; the test covers that case.
- **One watcher slot, several entry points.** `/api/teamkit/hook` and the
  routine loop called `sendToBot` directly. If the target was already speaking,
  they overwrote `resumeWatch`, mis-recorded the answer and lost the queued
  waiter for ~5 minutes. Both now use `queueFanout(..., {maxTurns:1})`; the
  queue is the only caller of `sendToBot`.
- **Per-chain results.** `queueFanout` used to return one shared drain promise
  and one shared `results` array. A second message queued behind a running
  chain received the first chain's results. Each chain now owns `pending`,
  `results`, `failures` and its own completion promise; `ok` is false when any
  task failed.
- **Quote mentions.** The quote text was concatenated into `resolveRoomTargets`,
  which re-ran `staticTargets`; an `@Name` inside the quoted bot reply could
  redirect an auto-routed user message. Mentions are now parsed from the user
  message only; the quote is router context.
- **Abort during routing.** A cancelled request was converted into an
  `llm-error` lead fallback and the detached turn started anyway. Abort now
  rethrows, the route row is marked failed, and the handler returns
  `request aborted` before queueing. Routing itself has a 45 s ceiling
  (`routeTimeoutMs`, capped by `sendTimeoutMs`), so a hung provider/model
  lookup falls back to the lead instead of pinning `/send`.
- **Live row leaks.** `materialize`, `resolveRun`, `prepareContext` and
  `bindChild` failures could leave an unended work row; early failures emitted
  no `send-failed`, and the child's `act.result` could reject unobserved. Every
  post-`beginWork` failure now emits one terminal event and finishes the row;
  `workSnapshot` also expires an unended row past the turn budget as a last
  resort.
- **Room-switch races.** A send that resolved after switching rooms reopened
  pending/typing in the new room, and a slow `/tasks` response replaced the new
  room's board with the old room's tasks. Both post-await updates are guarded by
  `selRef`/the originating room, and the board is cleared on switch.

## 6. 0.31.1 layout pass: left rail owns room state and tools

The selected room repeated its own name, status, `主 Bot · 值班协调 · 2 位成员`
and `智能路由` in a header row while the chat lost vertical space and the
search tools sat in a separate strip. This pass removes the duplication and
gives the space back to the conversation:

- **No room header.** The work head now contains only the compact icon
  actions (context toggle, 动态, 任务板, 设置), right-aligned. The room title and
  the responder/member sentence are gone.
- **Context rail moved to the left**, `320px minmax(0,1fr)`; the chat is the
  second grid column and grows to the remaining width. Measured at 1440px:
  rail 280px at x=294, chat 844px at x=582, no gap from the old
  touch-breakpoint override.
- **Search + 全库 pinned at the rail top.** `renderSearchTools` is rendered
  inside `.tk-contextTools` (`flex:none`), above the scrolling cards; the old
  conversation-bar search is hidden on wide screens. Ctrl+F focuses this input.
- **Rail typography is bolder and larger.** Card titles 12.5/700, key/value
  rows 13px/600, keys 700, legend 11.5/600, hints 12/500, badges 10.5/600,
  count pills 11/700. The previous 10px secondary style is gone.
- **Member chips shrink to a 34px strip** (`min-height:34px`, 26px avatar,
  12px name, 9.5px role, 22px gauge) after the room strip, instead of the old
  40px pills.
- **Live activity flows into a second column.** `.tk2-tickerList` is a
  column-flow grid with four rows per column, `grid-auto-columns:
  minmax(180px,1fr)`, `max-height:146px` and `overflow:auto`, so long event
  text wraps and scrolls sideways instead of stretching one narrow list.
  Measured at 1440px: client 246px, scroll 370px, two 180px columns.
- **Shortcut hint and version move to the rail foot.** `.tk-contextFoot`
  (`flex:none`) holds the `快捷键 ?` button, the seam legend and
  `版本 · 发送数`; the desktop page-bottom footer no longer reserves an empty
  band. When the rail is collapsed (`is-contextHidden`), the search row and
  footer return to the chat so no control is lost.
- **Reaction popover escapes the message box.** `.tk-msg` is
  `overflow:visible`, `.tk2-reactPop` uses `z-index:1200`, and
  `.tk-msgUser .tk2-reactPop` flips to `right:0`, so the four reaction buttons
  on a right-side own message are no longer covered by the left rail.
  Measured: x=1311–1421, y=458–490, visible above the rail.

Mobile/tablet behaviour is unchanged by design: below 1081px the rail starts
hidden, search sits above the chat, the footer is visible, and the feed keeps
one column with no horizontal page scroll.

## Verification

- `npm test`: **121 passed / 0 failed** (new `test/turn-guard.test.mjs` cases
  plus `test/product-031.test.mjs` 8 cases, including the 0.31.1 layout
  markers).
- Local and <host> both run 121/121.
- <host> `/api/teamkit/status` = 0.31.1; `dsh-web` active.
- Real browser: ACP list height/scroll measured; bot-to-bot deferred handoff
  proven end-to-end (`dispatch` → `reply B2B-LABEL-2`); compact/expanded/
  stalled live card; left rail/search/footer/activity/member/popover measured
  at 1440px; phone/tablet layouts have no horizontal overflow.
- `PRODUCT-0.30.md` remains the 0.30 ledger; this file is the 0.31 delta.

## Boundaries

- A bot-to-bot `teamkit send` is **accepted and delivered after the caller's
  turn**. The tool result does not contain the teammate's answer; a bot that
  needs a reply in the same turn must use the normal `@Name` relay, which the
  host schedules after the current turn.
- The room queue is process-local. Two DSH server processes sharing one
  `DSH_HOME` would still serialize only within each process; the supported
  deployment is one host process.
- A hook or routine now waits behind the room queue. Its HTTP wait can approach
  the turn budget when a bot is slow; the queue still bounds each turn.
- `raceAbort` relies on DSH honoring its abort signal for cancellation; the
  host stops waiting and clears the binding even if the provider ignores it,
  but a truly uncooperative provider may still run in the background until its
  process/turn ends.
- The thought tail is a provider-specific `reasoning` block preview; some
  providers expose none, in which case the ticker falls back to stage/text.
- The live work state is memory-only and expires 12s after the turn; no
  reasoning text is written to the transcript or the event log.
- 0.31 does not change the 0.30 responder/relay model, nor does it push to
  Gitee. The public tree remains at the last explicitly approved commit.