# dsh-teamkit product pass 0.28.0

Baseline: 0.27.0. This pass first re-audited the 0.23 ledger, then added 20 new
items. It is not a re-count of the old 60.

## 0.23 ledger audit

`test/product-ledger.test.mjs` maps all 60 rows to a source surface and fails if a
later refactor removes one. It passes against 0.28.0, so the earlier product work is
still present in the current tree (the test is a presence contract; behavior is
covered by the other tests and the real-browser pass).

## New items

| ID | Category | Item | Status | Evidence |
|---|---|---|---|---|
| N01 | Resilience | Render error boundary with retry/reload instead of a blank panel | Done | `PanelBoundary` in `lib/client.js`; wraps the `main` slot in `apply` |
| N02 | Resilience | Offline / stale-data banner with retry | Done | `.tk-connBanner`; `online` + `connError` state; offline mode verified in browser |
| N03 | Resilience | First-load failure card with retry | Done | `.tk-bootErrorCard`; `bootError` set by `refresh` |
| N04 | Accessibility | Forced-colors (Windows high contrast) layer | Done | `@media (forced-colors: active)` block; browser-emulated and screenshotted |
| N05 | Accessibility | Focus-visible ring and modal focus trap | Done | global `:focus-visible`; Tab trap effect over `[role="dialog"]`; palette tab cycle tested |
| N06 | Navigation | Alt+1…9 room select and `[`/`]` previous/next | Done | keyboard effect in `TeamPage`; browser tested `Alt+2`, `]`, `Alt+1` |
| N07 | Collaboration | Set another member as lead | Done | `RoomStore.setLead`; `POST /api/teamkit/member` op `lead`; member-sheet action |
| N08 | Collaboration | Duplicate a member with a fresh child/context | Done | `RoomStore.duplicateBot`; op `duplicate`; childId deleted, contextUsed reset |
| N09 | Collaboration | Remove a member with confirm; keep at least one and repair lead | Done | `RoomStore.removeBot`; op `remove`; unit test and browser confirm |
| N10 | Collaboration | Duplicate a room without live sessions or pins | Done | `RoomStore.duplicateRoom`; `POST /api/teamkit/room` op `duplicate`; header button |
| N11 | Observability | Read-only prompt preview per bot | Done | `POST /api/teamkit/prompt`; `InspectSheet`; browser opened for lead |
| N12 | Observability | Read-only long-term memory inspector | Done | `GET /api/teamkit/memory`; summary/recent/folded/compactions; browser opened |
| N13 | Observability | Context-compaction occupancy sparkline | Done | `contextTrend` from `context-reset` events; `.tk2-spark` in context card |
| N14 | Navigation | Copy a message deep link without the auth query | Done | `MessageActions` link action; hash `#tk=<room>:<rowKey>`; browser verified room + row |
| N15 | Feedback | Flash the deep-linked / jumped-to message | Done | `.tk2-flash` animation + `data-focus` marker in `scrollToKey` |
| N16 | Responsive | Phone action row no longer squeezes 动态/任务板 | Done | ≤600/≤768 `flex:none` on direct children plus `white-space:nowrap`; 390 screenshot |
| N17 | Feedback | Toast stack respects the phone safe area | Done | `bottom:max(...,env(safe-area-inset-bottom))` in the 0.28 layer |
| N18 | Discoverability | Command-palette entries for room duplicate, prompt/memory, room link | Done | `commands` additions in `TeamPage` |
| N19 | Sharing | Copy the current room link | Done | palette command; same local-hash scheme as N14 |
| N20 | Engineering | 0.23 ledger and 0.28 surfaces are machine-checked | Done | `test/product-ledger.test.mjs`, `test/client-surface.test.mjs`, product store test |

## Verification

- `npm test`: **89 passed / 0 failed** locally, on <host>, and in a clean 43-file copy
  exported with `git ls-files -co --exclude-standard` (no node_modules or caches).
- `/api/teamkit/status`: `version: 0.28.0`; all six seams true.
- Real browser, 1568×1063: v0.28 footer, room copy button, prompt sheet, memory sheet,
  member lead/duplicate/remove, room duplicate then delete, deep link.
- Real browser, 390×844: header controls fit on one scrollable row; 动态/任务板 no
  longer wrap into a two-line sliver; member sheet footer wraps without overflow.
- Browser emulation: offline banner appeared and disappeared on reconnect; forced
  colors kept borders/selected tab/focus visible; Ctrl+K palette kept Tab focus inside
  the dialog for 8 consecutive presses.
- Memory inspector non-empty path: `eng-squad/tech-lead` returned one recent exchange
  from `GET /api/teamkit/memory` and rendered it in the sheet; the empty path was
  checked on `ops` members.

## Boundaries

- Prompt preview is a rendering of the same `botPrompt` inputs, not a live model call;
  it shows the empty-message prompt, not an in-flight turn's exact prompt.
- Memory inspector is read-only. Deleting a member leaves its memory file on disk for
  audit; it is not silently erased.
- Room duplicate copies structure and selected facts, not pins, child sessions or
  transcripts. Member duplicate copies persona/settings, not the old child session.
- The context sparkline reads the current event window (50 rows / 12 compactions), so
  it is a recent trend, not an all-time chart.
- No Gitee push is part of 0.28; the public tree remains at the last explicitly
  approved commit until the user asks for another publication.