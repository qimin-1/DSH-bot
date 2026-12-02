# Bot Studio 0.35 — visible redesign ledger

This is a structural redesign, not a continuation of the 0.34 visual skin. The
baseline was captured at 1440×900, 1024×768 and 390×844 before editing. Its
main problem was a dense admin-table silhouette: tiny type, thin grey borders,
horizontal pills and a left-hand diagnostic stack hid the motion work.

## Product direction

**Bot Studio** uses a warm-paper / deep-navy shell, one dark command deck, a
separate conversation canvas, a quiet right-hand diagnostic rail and violet/cyan
only for real activity. References: Linear's hierarchy/noise-reduction redesign,
Carbon productive motion (70–240 ms controls, 400 ms significant entrances), and
NN/g honest progress (show measured steps, never an invented completion percent).

## Twenty state-driven motion effects — 20 / 20

| ID | Effect | Real trigger / anchor |
|---|---|---|
| V01 | Ambient mesh drift | `.tk5-deckMesh`; accelerates only while work is live |
| V02 | Live beacon ripple | `.tk5-deck.is-live .tk5-liveBeacon` |
| V03 | Dual orbital scanners | `.tk5-orbitSystem.is-live .tk5-orbitRing` |
| V04 | Core breathing | Active bot count drives `.tk5-orbitCoreGlow` |
| V05 | Member-node pulse | `activeBots` drives `.tk5-orbitNode.is-live` |
| V06 | Current-step scan | Real current tool/reply drives `.tk5-currentWork::after` |
| V07 | Activity waveform growth | Real 60-minute event buckets drive `.tk5-miniWave` |
| V08 | Room/deck reveal | Room selection mounts `.tk5-deck` |
| V09 | Active-room glow | `aria-current=true` drives `.tk-roomTab` |
| V10 | Message arrival | `data-fresh` and message mount drive `.tk-msg` |
| V11 | Delivery acknowledgement | Real delivery state drives `.tk2-delivery.sent` |
| V12 | Composer focus aura | Actual focus drives `.tk-composerCard:focus-within` |
| V13 | Send charge rotation | Non-empty draft drives `.tk-send.is-charging` |
| V14 | Voice-input pulse | Actual recognition state drives `.tk4-micBtn.is-on` |
| V15 | Work-card light sweep | Live work drives `.tk4-live.is-live::after` |
| V16 | Active-phase travelling light | Current phase drives `.tk4-phase[data-state=now]` |
| V17 | Current tool-step scan | `step.state=now` drives `.tk4-step::after` |
| V18 | Waiting eclipse | Pending send drives `.tk4-waitOrb::before` |
| V19 | Task-completion shockwave | Real completion burst drives `.tk-task.tk4-successGlow` |
| V20 | Reconnection sweep | Offline/connection state drives `.tk-connBanner::after` |
| Bonus | Toast countdown comet | Real toast lifetime drives `.tk4-toastIcon::after` |

All effects have a static reduced-motion representation. None displays a fake
percentage. The task ring is completed tasks / total tasks; the turn-budget ring
is elapsed time against the documented timeout, not model completion.

## Sixty new frontend iterations — 60 / 60

| ID | Iteration | Implementation anchor |
|---|---|---|
| R01 | New warm-paper neutral palette | `.tk-root --tk5-bg` |
| R02 | Independent deep-navy dark palette | `body[data-ds-dark-theme] .tk-root` |
| R03 | Raise base type to 14px / 22px | `.tk-root` |
| R04 | Rebuild 66px product header | `.tk-top` |
| R05 | Distinct Bot Studio brand hierarchy | `.tk-topBrand`, `.tk-topTitle` |
| R06 | Larger, quieter room tabs | `.tk-roomTab` |
| R07 | Gradient active-room underline | `.tk-roomTab[aria-current]::after` |
| R08 | Rounded-square room avatars | `.tk-roomTabAvatar` |
| R09 | Semantic live/idle badge colors | `.tk2-badge.live/.ok` |
| R10 | Unified 11px-radius controls | `.tk2-toolBtn,.tk-iconBtn,.tk-btn` |
| R11 | Room search becomes a real input surface | `.tk-topSearch` |
| R12 | Add the large command deck | `DeckHero`, `.tk5-deck` |
| R13 | Low-contrast technical grid and mesh | `.tk5-deck::after`, `.tk5-deckMesh` |
| R14 | 30px room-title hierarchy | `.tk5-deckTitle` |
| R15 | Single-line room-goal truncation | `.tk5-deckGoal` |
| R16 | Working hero actions replace decoration | `.tk5-deckActions` |
| R17 | Orbit nodes open actual member settings | `.tk5-orbitNode onClick` |
| R18 | Current-work telemetry band | `.tk5-deckTelemetry` |
| R19 | Compact real activity waveform | `.tk5-miniWave` |
| R20 | Honest task-completion ring | `.tk5-metricRing` |
| R21 | Latest API round-trip indicator | `.tk5-deckMetric.latency` |
| R22 | Move diagnostics from left to right | `.tk-feedMain order:1`, `.tk-context order:2` |
| R23 | Put conversation in its own elevated canvas | `.tk-feedMain` |
| R24 | Remove heavy diagnostic-card elevation | `.tk-context .tk-card` |
| R25 | Rebuild member strip as 40px cards | `.tk-member` |
| R26 | Clear violet selected-target state | `.tk-member[data-target=true]` |
| R27 | Clear cyan working-member state | `.tk-member[data-working=true]` |
| R28 | Increase transcript rhythm to 13px gaps | `.tk-convo` |
| R29 | Larger rounded-square message avatars | `.tk-msgAvatar` |
| R30 | Stronger message-author hierarchy | `.tk-msgMeta`, `.tk-msgWho` |
| R31 | Asymmetric bot bubble with readable measure | `.tk-bubbleBot` |
| R32 | Distinct violet user bubble | `.tk-bubbleUser` |
| R33 | Quiet routing/system feedback | `.tk-routeChip,.tk-sysRow` |
| R34 | Pill date separators | `.tk-dateSep span` |
| R35 | Floating composer dock | `.tk-composerCard` |
| R36 | Restrained focus halo | `.tk-composerCard::before` |
| R37 | Neutral quick-action chips | `.tk2-quickChip` |
| R38 | Larger gradient send control | `.tk-send` |
| R39 | Honest recording-state feedback | `.tk4-micBtn.is-on` |
| R40 | Unified reply/edit/target ribbons | `.tk4-editRibbon,.tk2-targetRibbon,.tk-replyStrip` |
| R41 | Open live work details by default | `useState(true)` in `WorkCard` |
| R42 | Deep layered live-work surface | `.tk4-live` |
| R43 | Readable current-event ticker | `.tk4-tickerRow` |
| R44 | Per-step active scan | `.tk4-step[data-state=now]` |
| R45 | Larger waiting card and eclipse | `.tk4-wait`, `.tk4-waitOrb` |
| R46 | Separate global live rail | `.tk4-liveRail` |
| R47 | Warm queue-pressure chip | `.tk4-queueChip` |
| R48 | Toast countdown treatment | `.tk4-toastIcon::after` |
| R49 | Rounded kanban columns | `.tk-col` |
| R50 | Elevated, draggable task cards | `.tk-task` |
| R51 | Consistent form-control surfaces | `.tk-lineInput,.tk-select,.tk-code` |
| R52 | New sheet surface and border hierarchy | `.tk-sheet` |
| R53 | Blurred, readable modal scrim | `.tk-sheetMask` |
| R54 | Grouped settings cards and actions | `.tk-settingsSection,.tk-settingsAction` |
| R55 | Focus mode removes diagnostics/member noise | `.tk5-zen` |
| R56 | Persist focus mode + keyboard/command entry | `teamkit:zenMode`, Ctrl+Shift+J |
| R57 | Container-driven desktop reflow | `@container (max-width:1080px)` |
| R58 | Tablet-specific deck/canvas proportions | `@container (max-width:768px)` |
| R59 | Phone deck simplification and safe composer | `@container (max-width:600px)` |
| R60 | Reduced motion, forced colors, touch targets, safe areas | final media blocks |

## Function / backend / collaboration — 8 / 8

| ID | Change | Contract |
|---|---|---|
| F01 | Real command-deck data | Room, active work, queue, tasks, latency and event buckets; no decorative fake counters |
| F02 | Queue successor visibility | `meta.nextBot`, unique bounded `queueBots` |
| F03 | Aggregate progress telemetry | `totalSteps`, `doneSteps`, `failedSteps`, `startedAt`, `lastEventAt`, `longestRunningMs` |
| F04 | Human-priority scheduling | `lib/queue-policy.js`: direct work precedes pending relay, direct FIFO and relay FIFO preserved |
| F05 | Safe activation boundary | Running turns continue; priority applies to the next dequeued task only |
| F06 | Superseded-work prompt rule | TEAM_PROTOCOL rule 13 checks newer operator instructions before handoff |
| F07 | Persisted focus workflow | Button, settings, command palette and Ctrl+Shift+J share one local source of truth |
| F08 | Existing workflows retained | Rooms, bots, ACP, tasks, search, pins, reactions, export, edit, voice, notifications and preferences remain wired |

## 0.35.1 chat-first correction — passed

The first 0.35 verification checked overflow and composer bounds but missed
conversation proportion. The correction makes **动态** chat-only at container
widths up to 1080px. A compact-only **团队** tab owns the deck, members and
existing diagnostics; **任务板** remains independent. Desktop is unchanged.

- 1024×768 idle: conversation **355px**, deck/member strip absent, composer
  bottom **707 / 768px**.
- 390×844 idle: conversation **512px**, deck/member strip absent, composer
  bottom **793 / 844px**.
- 390×844 live: conversation **265px** + **190px** work card; deck/member strip
  still absent and composer remains visible.
- Tablet team page: full **712px** diagnostic area, two **350px** columns;
  content-sized row tracks **225 / 174 / 227px** match the actual cards.
- Phone team page: one full-width scrolling column; cards no longer overlap.
- Root causes fixed: legacy `280px` touch-rail width and auto grid rows shrinking
  `overflow:hidden` cards to fit the viewport. `max-content` rows are guarded by
  `test/product-035-1.test.mjs`.

## Verification record — passed

- 2026-12-01: **141 / 141 tests passed** locally, on the deployed host and from an isolated
  clean copy; syntax checks and `git diff --check` passed.
- Authenticated Chromium at **1440×900, 1024×768 and 390×844**: no horizontal
  overflow; light/dark and idle/wait/live/task screenshots visually inspected.
- Live desktop composer bottom **870 / 900px**, phone **793 / 844px**. The work
  header remains outside transcript auto-scroll; detail scrolls internally.
- Real `/status` reports 0.35.0 and real `/work` exposes all F02/F03 fields.
- Hero brief fills the composer; orbit opens actual member settings; queue shows
  the localized next member; focus mode survives a real page reload.
- Computed mesh/orbit/wait/live/phase/step animations run normally and become
  `none` under reduced motion. No new console/page errors were observed.
- Legacy browser checks passed for edit/cancel, favorites, settings, absolute
  time, notification opt-in (headless permission stub), reduce motion, toast
  dismissal, search history, context scroll, drag affordances and sticky dates.
- No model turn was spent: browser routes mocked send/work only; real status and
  work contracts were checked separately before mocking.

Private screenshots, deployment details and development records remain excluded
from distribution. The pre-change screenshots are retained only in the private
verification folder.
