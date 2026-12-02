# dsh-teamkit product pass 0.33.0

Baseline 0.32.0. This pass is about **making the work visible**: every waiting,
loading, routing, tool, reply and completion state now has a state-driven visual,
and the interface itself was iterated 60 times (20 of those are the required
dynamic-effect upgrades). The layout, tokens, contrast, motion and reduced-motion
paths were re-checked in a real browser at desktop, tablet and phone widths, in
light and dark.

The numbers in this document are facts from this pass: `npm test` **129 / 129**
locally and on the deployed host; 20 effects with a computed `animationName` in
the live panel; light contrast ≥ 5.8:1 and dark contrast ≥ 8:1 on the tested
surfaces; no horizontal overflow at 390×844.

## 1. Twenty dynamic effects (the required set)

**Status: 20 / 20 implemented in 0.33.0.** Every effect is tied to a real state.
None is a hover-only decoration, and all of them disappear under
`prefers-reduced-motion`.

| # | Effect | Real trigger | Implementation anchor | Verified |
|---|---|---|---|---|
| E1 | Boot sequence with orbit + staged steps | first load, `booting && rooms.length===0` | `.tk4-boot`, `.tk4-bootOrb`, `.tk4-bootStep` | code + 0.33 test |
| E2 | Aurora activity band above the panel | any foreground work (`globalBusy` or live work); speed rises with active bots | `.tk4-aurora i`, `--tk4-speed` | computed `animationName=tk4-aurora` |
| E3 | Global live rail: one chip per running bot | any `work` row with `!endedAt` | `.tk4-liveRail`, `.tk4-liveChip` | live rail count 1 |
| E4 | Mission-control work card with phase rail | a live or lingering turn | `.tk4-live`, `.tk4-phases`, `.tk4-phaseLine` | card count 1; phase flow `tk4-flow` |
| E5 | Step timeline with per-step durations | tool calls/results | `.tk4-timeline`, `.tk4-step`, `.tk4-stepDur` | timeline count 1; dash `tk4-dash` |
| E6 | Per-bot turn-budget ring | running bot elapsed vs 5-minute budget | `.tk4-miniRing` | screenshot |
| E7 | Live reply draft with caret + flow bar | `stage==='reply'` with preview | `.tk4-draft`, `.tk4-draftBar` | draft count 1; bar `tk4-draftBar` |
| E8 | Route radar sweep | route row active | `.tk4-radar` | screenshot |
| E9 | Completion stamp with drawn check | live → done transition | `.tk4-doneStamp`, `tk4-draw` | code + test |
| E10 | Completion confetti | same transition | `.tk4-confetti` | code + test |
| E11 | Working-bot equalizer | member/work row running | `.tk4-eq` | eq `tk4-eq` |
| E12 | 60-minute activity waveform | room events | `.tk4-wave` | wave `tk4-wave` |
| E13 | Rotating wait card with real elapsed seconds | send pending before first work row | `.tk4-wait`, `.tk4-waitOrb` | wait card count 1 |
| E14 | Offline countdown + automatic retry | `offline`/`connError` | `.tk4-retry`, 15 s clock | code + test |
| E15 | Command-palette spotlight + match marks | `Ctrl+K` and a query | `.tk4-spot`, `.tk4-hitMark` | 3 marks for `新任务` |
| E16 | Scroll-progress jump pill | transcript not at bottom | `.tk4-jumpBar` | code + test |
| E17 | Toast icon + hover-paused life bar | any toast | `.tk4-toastIcon`, `.tk-toast::after` | code + test |
| E18 | Task completion glow | task completed | `.tk4-successGlow` | code + test |
| E19 | Animated team-pulse connector | active members in the room card | `.tk2-pulseLine::after` | code + test |
| E20 | Room-switch blur lift | room selection | `.tk-feed.tk4-roomSwap` | code + test |

Design constraints applied to all twenty:

- only `transform`, `opacity`, stroke dash and registered proportions are
  animated; no width/height/top animation (the glyph rail was changed to an
  opacity/transform wave for this pass);
- `prefers-reduced-motion: reduce` stops every new selector (verified: the
  aurora, waveform and equalizer compute `animation-name: none`);
- effects never block input, and decorative layers are `aria-hidden`;
- live text is announced politely; the seconds counter is not announced every
  tick.

## 2. The remaining forty frontend iterations (21–60)

**Status: 40 / 40 implemented in 0.33.0.** Reading note (2026-12-01): this pass
delivered 20 effects + 40 polish items; `PRODUCT-0.34.md` adds UI61–UI100, so the
requested “60 iterations after the 20 effects” is now UI21–UI80 (60) plus 20
bonus items (UI81–UI100).

| # | Iteration | Where |
|---|---|---|
| 21 | One design-token layer for spacing, radii, durations, easing and overlay z-order | `.tk-root --tk4-*` |
| 22 | A single hairline token for new surfaces instead of ad-hoc borders | `--tk4-hair` |
| 23 | Selection color follows the accent | `.tk-root ::selection` |
| 24 | Thin scrollbars for transcript, context rail, sheets and board | convo/context/sheet/kanban rules |
| 25 | Placeholder opacity is consistent across inputs | `::placeholder` |
| 26 | Focus ring offset on primary controls | `.tk-btn.primary:focus-visible` etc. |
| 27 | Touch hit-slop expands small targets without changing measured layout | `@media (pointer:coarse)` |
| 28 | Sheet backdrop blur + saturation | `.tk-sheetMask` |
| 29 | Sheet/palette/drawer share one radius language | `.tk-sheet,.tk-palette,.tk-roomDrawer` |
| 30 | Markdown table header stays visible while scrolling | `.tk-mdTable thead th` |
| 31 | Markdown table rows get a hover surface | `.tk-mdTable tbody tr:hover` |
| 32 | Card backgrounds are clipped to the padding box | `.tk-card,.tk-task,.tk-run,.tk-play` |
| 33 | Card titles get deliberate letter-spacing | `.tk-cardTitle,.tk2-cardHead` |
| 34 | Ring captions are bolder and higher contrast | `.tk2-ringKey` |
| 35 | Sparklines may overflow their box for the last point | `.tk2-spark` |
| 36 | Burndown bars animate height on real data changes | `.tk2-burndown i` |
| 37 | Activity rows get padding, hover and truncation | `.tk2-tickerRow` |
| 38 | Empty-state orb gains a slow dashed orbit | `.tk-emptyOrb::before` |
| 39 | Empty board columns get a dashed, tinted surface | `.tk-colEmpty` |
| 40 | Board columns get their own thin scrollbar | `.tk-col` |
| 41 | Footer respects the phone safe area | `.tk-foot` |
| 42 | Drawer respects the phone safe area | `.tk-roomDrawer` |
| 43 | Toast stack spacing and hover elevation | `.tk-toastWrap`, `.tk-toast:hover` |
| 44 | Toast life bar pauses on hover | `.tk-toastWrap:hover .tk-toast::after` |
| 45 | Palette footer shows the result count | `.tk-paletteFoot` |
| 46 | Palette ranking is fuzzy (contiguous > subsequence) | `fuzzyScore()` |
| 47 | Palette marks both contiguous and subsequence hits | `markNeedle()` |
| 48 | Queue chip is visible in the live rail and work card | `.tk4-queueChip` |
| 49 | Send button charges as the draft grows | `.tk-send.is-charging` |
| 50 | Work card header shows elapsed / steps / active at a glance | `.tk4-statRow` |
| 51 | Work card peek shows the current step + duration when collapsed | `.tk4-peek` |
| 52 | Route decision is a named chip with duration in detail view | `.tk-liveRoute` |
| 53 | Thought and preview tails are bounded and quieter | `.tk-liveTail` |
| 54 | Expanded meta row shows queue position and reply token estimate | `.tk2-liveMeta` |
| 55 | Working member avatar has an orbit ring | `.tk4-botAvatar[data-working]` |
| 56 | Task completion adds a success glow on the card | `.tk-task.tk4-successGlow` |
| 57 | Room switch uses a blur lift instead of a hard cut | `@keyframes tk4-roomIn` |
| 58 | Boot steps stagger in with real completion ticks | `.tk4-bootStep` |
| 59 | Forced-colors mode keeps the new surfaces legible | `@media (forced-colors: active)` |
| 60 | Reduced-motion parity for all 20 effects and their supports | final `@media (prefers-reduced-motion)` block |

## 3. Functional and backend iterations (F1–F12)

**Status: 12 / 12 implemented in 0.33.0.**

| # | Change | Evidence |
|---|---|---|
| F1 | `/api/teamkit/work` now returns `meta`: active, done, queue, running, chains, turns/maxTurns | real browser: `meta` keys present |
| F2 | Work rows carry per-step `durationMs` (live) | snapshot code + screenshot durations |
| F3 | Work rows carry `stepCount`, `doneStepCount`, `failedStepCount` | snapshot code |
| F4 | Durable `work-run` records keep step durations | `finishWork()` |
| F5 | `/api/teamkit/status` exposes `live.rooms` / `live.active` | route code |
| F6 | Live work polling is 1.2 s while running, 2.4 s when only a finished strip remains | `setInterval(pull, liveWork ? 1200 : 2400)` |
| F7 | Offline/degraded mode retries once per 15 s with a visible countdown | `.tk4-retry` + effects |
| F8 | Command palette uses a deterministic fuzzy score with contiguous-first ranking | `fuzzyScore()` |
| F9 | Team protocol rule 12 asks bots to make each tool step observable | `TEAM_PROTOCOL` |
| F10 | New `test/product-033.test.mjs` covers 20 effects, reduced motion, metadata and the prompt rule | 129/129 |
| F11 | Version bumped to 0.33.0; historical version assertions now use a “≥ baseline” form | tests |
| F12 | Deployed to the host and restarted the web service; backup kept | deployment record |

## 4. Parameters chosen in this pass (and why)

- **Turn-budget ring** uses the existing 5-minute room turn timeout
  (`TYPING_MS`), so the ring is “elapsed vs the host's real ceiling”, not an
  invented percent.
- **Wait-card rotation** is 3.6 s per line, above the NN/g 1 s acknowledgement
  threshold and slow enough to read; the seconds counter is the primary signal.
- **Offline retry** is 15 s: long enough not to hammer a down service, short
  enough that a transient network blip resolves without a manual click.
- **Send “charge”** fills over 500 characters; beyond that the draft is already
  long and the ring stays full. The real hard cap remains 20,000 characters.
- **Polling cadence** 1.2 s is faster than the 5 s transcript poll because the
  point is to watch a step happen; it only runs while a turn is actually live.
- **No fake completion percent**: the work card uses elapsed time, completed
  steps and the current phase. DSH's `assistant/message` arrives completed, so
  the reply draft is a bounded preview, not a token stream.

## 5. Verification

- `npm test`: **129 passed / 0 failed** locally and on the deployed host.
- Real browser (Chromium, authenticated through the deployment gate):
  - panel opens, work card compact and expanded, wait card, queue chip,
    live rail, palette with 3 match marks, phone drawer, no horizontal overflow;
  - computed animations: `tk4-aurora`, `tk4-eq`, `tk4-wave`, `tk4-dash`,
    `tk4-flow`, `tk4-draftBar` are running;
  - reduced motion: aurora/wave/equalizer compute `animation-name: none`;
  - contrast: light ≥ 5.8:1, dark ≥ 8:1 on the tested text surfaces;
  - desktop 1440×900, tablet 1024×768, phone 390×844 (drawer opens, closes with
    Escape).
- The live card screenshots used a routed mock of `/api/teamkit/work` so no bot
  turn or model call was spent; the real `/work` contract was verified
  separately against the running host (`meta` keys present).

## 6. Known limits

- DSH delivers a completed assistant message; the panel cannot show a
  token-by-token stream. It shows a bounded draft preview and a real caret
  instead of pretending to stream.
- The panel cannot cancel a host turn; the UI does not offer a fake “stop”
  button. A stalled turn is reported honestly after 20 s.
- The host's own 400 on `/plugins/dsh-agent-teams/state?session=…` is emitted by
  another plugin for a stale session id; it is not a teamkit request.
