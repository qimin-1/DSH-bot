# dsh-teamkit product pass 0.29.0

Baseline: 0.28.0. This pass answers three operator complaints about the surface, not
about the backend seams:

1. The 135 catalog bots still carried short Chinese duty lines, so the prompt was a
   few sentences and the model had little to work with.
2. ACP discovery filled five form fields and still required the operator to press
   Save, even though the row already knew the command and arguments.
3. Loading, scanning, saving and working states were technically visible but mostly
   static text or a small spinner.

## 1. English prompt pack

Every catalog role is now a native English working brief, not a translated Chinese
duty line. The Chinese **labels** remain the UI names; the prompts are English.

| Property | Before | After |
|---|---|---|
| Roles | 135 | 135 |
| Persona language | Chinese duty + Chinese role card | Native English |
| Persona shape | 7 short lines | Mission, method, inputs, deliverable, quality gate, collaboration, boundaries |
| Prompt scaffolding | Chinese protocol + Chinese discipline | English protocol + English discipline + English prompt headers |
| Brief used by the router | Chinese duty | First English mission sentence |

Design rules used for the rewrite:

- A role is an executable brief, not an adjective: it states what the role owns, how
  it works, what it must produce, how quality is checked, and where it stops.
- Category frames (engineering, operations, data, research, content, growth, design,
  product, security, business, personal) supply domain-specific inputs and proof.
- The shared sections are deliberately explicit about evidence, status
  (`done/partial/blocked`), the six-field HANDOFF, and the human-approval red line.
- No literal translation: idioms such as “先止血再定位” became operational English
  (“Stabilize before diagnosing”) rather than word-for-word text.
- `MAIN_BOT` (Chief of Staff) is English too, with the green/yellow/red authority
  model and the real `member-add` / `member-config` tool names.

The per-turn `lib/discipline.js` block was rewritten in English as well. It still
splits by group and role (QA repro, reviewer blocking-only, incident/release/backup,
architect/tech-lead trade-offs, mobile/platform checks) so a marketing bot does not
receive test-runner advice. Prompt headers for room instructions, selected facts,
archive hints, quoted messages and long-term memory are English. Stored conversation
content is unchanged; only the scaffolding is English.

Existing rooms are migrated conservatively in `lib/store.js`: the old Chinese role
card is detected by its deterministic header, and the earliest one-line Chinese duty
is detected by its seed shape (short, single line, Chinese, starts with 你) plus exact
hashes where available. A custom persona that does not match those shapes is left
alone. On a live install this upgraded catalog-seeded members from 27–47-character
Chinese lines to 2,468–2,697 character English cards; intentional custom personas
were preserved.

## 2. ACP one-click bind

Before: scan → click a discovered row → command/args/env fields are filled → press
Save. The row looked like a selection, but it only populated a form.

After: **scan → click a discovered agent once**. The client:

1. builds the binding from the discovered record (absolute command, args, env names,
   permission `reject`);
2. refuses a `.cmd/.bat/.ps1` shell wrapper before spawning;
3. calls `POST /api/teamkit/acp/test` to perform the real `initialize` +
   `session/new` handshake;
4. only on a successful handshake calls the member save path with `agent: 'acp'`;
5. shows `正在握手并保存绑定…` on the row, then closes the sheet with the normal
   member-updated toast.

A failed handshake keeps the sheet open, leaves the binding filled for inspection,
and shows the redacted error. The manual fields and `测试连接` remain for diagnosis;
the scan result no longer requires them. `pickDiscovered` (the fill-only path) is
gone.

## 3. Twenty visible motion effects

All effects are tied to real state or a real operation. None is hover-only decoration.
The implementation is in the `0.29 motion layer` in `lib/client.js`; every effect has
a `prefers-reduced-motion: reduce` fallback.

| # | Effect | Trigger | Evidence token |
|---|---|---|---|
| 1 | Global activity rail | any send/save/import/task/scan/load in flight | `tkx-activityRail` |
| 2 | Boot sequence | first load with no rooms | `tkx-bootTrack` |
| 3 | Room scene transition | switching rooms (feed is keyed by room) | `tkx-roomSwap` |
| 4 | Message arrival sweep | a new transcript row after first paint | `data-fresh`, `tkx-arrive` |
| 5 | Thinking bubble | a bot is working before its reply lands | `tkx-thinking`, orbiting dots |
| 6 | Tool flow connector | live tool steps | `tkx-flow` dashed marching line |
| 7 | Work done stamp | the work strip ends without a failure | `tkx-stamp` |
| 8 | Send ripple burst | successful send (`sendDone`) | `tkx-ripple` |
| 9 | Toast stack stagger | each queued toast | `--tk-i`, `tkx-toastIn` |
| 10 | ACP radar scan | explicit local-agent scan | `tkx-radar` |
| 11 | ACP cascade + bind progress | discovered rows; click-to-bind | `tkx-cascade`, `tk-agentBindState` |
| 12 | Save progress fill | saving a member or a fact card | `tkx-saveFill` |
| 13 | Task completion burst | a task moves to completed | `tkx-taskBurst`, `data-burst` |
| 14 | Context ring fill | context ratio / task completion ring updates | `tkx-ringIn`, `@property --pct` |
| 15 | Sparkline draw | compaction trend appears/updates | `tkx-sparkLine` polyline |
| 16 | Error shake | form or API error alert | `tkx-shake` |
| 17 | Offline beacon ping | offline / stale-data banner | `tkx-beacon` |
| 18 | Sheet spring | opening any sheet | `tkx-sheetSpring` |
| 19 | Member avatar orbit | a member is actively working | `tkx-memberOrbit` |
| 20 | Count-up numbers | room/member/ACP and task counts change | `AnimatedNumber`, `tkx-num` |

Bonus, because the state already existed and the motion is cheap: the new-message
jump pill remounts on an unread-count change (`tk-jumpBtn` entrance).

## Verification

- `npm test`: **93 passed / 0 failed** locally, on the live host, and in a clean
  45-file export made with `git ls-files -co --exclude-standard` (was 89; new file
  `test/product-029.test.mjs`). The new tests enforce:
  - 135 personas, 135 unique cards, no CJK in a persona, ≥1200 chars each, all seven
    sections present, English briefs;
  - no CJK in the protocol, discipline blocks, or the full prompt assembled from a
    catalog persona + facts + archive + quote;
  - the one-click bind path calls `/acp/test` before `onSave`, uses `agent: 'acp'`,
    rejects shell wrappers, and the fill-only path is absent;
  - all 20 effect tokens exist and the reduced-motion block disables the key ones.
- Existing 0.23/0.28 ledger tests still pass (60/60 and all 0.28 surfaces).

Real browser (Chromium, <host> 0.29.0 build):

- `/api/teamkit/catalog`: 135 bots, no CJK persona, length 2,399–2,828.
- The add-member drawer rendered English briefs; opening a migrated member showed a
  2,657-character English card and the “载入角色库提示词” action.
- ACP scan returned four local candidates (known ACP presets plus generic
  `*acp*` executables). One click on a known ACP preset performed the handshake and
  persisted `agent: acp`, the discovered absolute command and args, and
  `permission: reject` with no Save press. One click on a generic candidate failed
  its handshake and kept the sheet open with the redacted error; no save occurred.
  The temporary verification room was deleted afterward.
- Computed styles confirmed `tkx-roomIn` on room switch, `tkx-sheetSpring`,
  `tkx-cascade` on scan rows, `tkx-ringIn`, `tkx-toastIn` with `--tk-i: 0`,
  `tkx-shake` on the empty-persona form error, and `tkx-ping` on the offline
  beacon.
- A delayed `/agents/scan` response made the ACP radar (`.tkx-radar`) and the
  global activity rail (`.tkx-activityRail`) visible at the same time.
- `prefers-reduced-motion: reduce` emulation set the room/ring animations and the
  ring transition to `none`.
- Layout screenshots at 1568×1063, 1024×768 and 390×844 showed the Bot panel,
  room strip, member rail, context rail/composer without horizontal overflow; the
  phone layout keeps the composer and header on screen.

## Boundaries

- English prompt quality is a content change, not a model guarantee. It gives every
  role a real brief; it does not prove a particular model follows it better.
- ACP one-click still requires a real ACP-speaking executable on the same host and a
  successful handshake. A shell wrapper is rejected rather than executed.
- The handshake test starts and closes a session; it is not a live task run.
- Motion is decorative only where the state is already visible; it does not replace
  the text status or the `aria-live` announcements.
- No Gitee push is part of 0.29. The public tree remains at the last explicitly
  approved commit until a publication is requested and its impact is reviewed.