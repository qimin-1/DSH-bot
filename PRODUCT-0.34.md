# dsh-teamkit product pass 0.34.0

Baseline 0.33.0. This pass answers the second reading of the request — **60
frontend iterations in addition to the 20 dynamic effects** — and adds the
user-preference evidence that the first pass could not gather (the web-search
endpoint was unavailable). It ships **UI61–UI100, 40 additional frontend
iterations**, so the total is now **20 effects + 80 front-end iterations**:
the earlier 40 (UI21–UI60 in `PRODUCT-0.33.md`) plus these 40. The requested 60
are exceeded.

## 1. User-preference research (adoption evidence, 2026-12-01)

`WebSearch` is not available in this environment (the provider rejects the
native search tool), so adoption signals were read directly from public GitHub
APIs and official feature pages. Numbers are point-in-time facts, not
estimates.

| Product | Stars | Forks | Open issues | Language | What it tells us |
|---|---:|---:|---:|---|---|
| open-webui/open-webui | 159,881 | 23,198 | 358 | Svelte | Self-hosted chat UI with the broadest feature surface (voice, RAG, folders, side-by-side, notifications, usage analytics). |
| lobehub/lobe-chat | 86,289 | 16,374 | 1,355 | TypeScript | Agent/team framing and a very large feature backlog; strong demand for team agents. |
| LibreChat-AI/LibreChat | 47,691 | 9,840 | 1,106 | TypeScript | Agents + MCP + skills; community votes concentrate on folders/projects, cost display and tool approval. |
| milind-soni/OpenMausBot | 29,303 | 4,162 | 1,500 | TypeScript | Closest product analogue: rooms, responders, bot queue and live activity. |

Top user-requested items by GitHub reactions (public issue search):

| Request | Reactions | Signal used here |
|---|---:|---|
| Chat folders / projects | 178 (LibreChat) | Users want organization above the conversation; we added **favorite/pinned rooms**. |
| Thinking-block rendering | 93 (Open WebUI) | Users want visible reasoning; we already show a bounded thought tail in the live card, and kept it memory-only (no durable chain-of-thought). |
| Better RAG / URL collections | 71 / 62 (Open WebUI) | Knowledge retrieval demand is high, but this needs a vector/blob backend; out of scope for a UI pass. |
| Real-time voice API | 74 (Open WebUI) / 56 (LibreChat) | Voice is high-demand; we added **browser speech-to-text** as a no-backend first step. |
| Conversation cost display | 69 (LibreChat) | Token/usage visibility matters; we already show context budgets and reply-token estimates. |
| Tool-call approval | 51 (LibreChat) | We keep external actions behind explicit approval in the protocol and surface ACP permission steps; no new UI claim. |
| MCP apps / agent skills | 69 / 71 (LibreChat) | Host-level capabilities; not a panel feature. |

Feature pages also show a consistent baseline for mature chat UIs: message
editing/regeneration, voice input, notifications, favorites/folders, keyboard
navigation and transcript search. Four of these were missing here and are now
implemented (editing, voice, notifications, favorites); task drag-and-drop and
search history cover the “organize and move work quickly” cluster.

What was deliberately **not** integrated, and why:

- **Image/video generation, RAG, OAuth/OIDC, Realtime API** — they need new
  services, credentials, storage or a provider contract; adding buttons without
  the backend would be a fake feature.
- **Durable chain-of-thought history** — the 0.31 privacy decision keeps
  reasoning memory-only and redacted; this pass does not persist it.

## 2. UI61–UI100 — 40/40 implemented

**Status: 40 / 40 implemented in 0.34.0.** Together with UI21–UI60 from 0.33,
the plugin now carries **80 front-end iterations beyond the 20 effects** —
above the requested 60. In exact terms: **UI21–UI60 (40) + UI61–UI80 (20) =
the requested 60**, and UI81–UI100 (20) are bonus iterations.

| # | Iteration | Implementation anchor |
|---|---|---|
| UI61 | Edit-and-resend on user messages, with an explicit “original retained” ribbon | `startEdit`, `tk4-editRibbon`, `onEdit` |
| UI62 | Voice input via browser speech recognition, graceful when unsupported | `toggleVoice`, `.tk4-micBtn` |
| UI63 | Browser notification for replies while the panel is in the background (opt-in, permission from the toggle) | `toggleNotify`, notification effect |
| UI64 | Favorite/pinned rooms, persisted, sorted first, star on the room tab | `toggleFav`, `.tk4-favStar`, `teamkit:favRooms` |
| UI65 | Drag-and-drop tasks across board columns using the same explicit ops | `dropTask`, `draggable`, `.tk-col[data-drop]` |
| UI66 | Transcript skeleton while the first event page loads | `.tk4-msgSkel`, `eventsLoading` |
| UI67 | Recent search queries in the full-library search | `.tk4-searchHistory`, `teamkit:searchHistory` |
| UI68 | Enter in full-library search locates the first hit | `SearchSheet` key handler |
| UI69 | Relative/absolute timestamp preference | `toggleTimeMode`, `teamkit:timeMode` |
| UI70 | Reduce-motion preference independent of the OS setting | `toggleReduce`, `.tk-root.tk-reduce` |
| UI71 | Context rail remembers scroll position per room | `teamkit:ctxScroll:*` |
| UI72 | Sticky date separators with blur | `.tk-dateSep` |
| UI73 | Transcript and context-rail scroll shadows | `.tk-convo`, `.tk-contextScroll` |
| UI74 | Per-step detail inline in the expanded work card | `.tk4-stepDetail` |
| UI75 | Failed-step chip instead of a long hint sentence | `.tk4-failChip` |
| UI76 | Queue chip bumps when the queue count changes | `.tk4-queueChip` key + `tk4-bump` |
| UI77 | Turn-budget ring color follows stage (tool/reply/done/error) | `ringColor` |
| UI78 | Live rail overflow `+N` chip | `.tk4-liveMore` |
| UI79 | Toast click-to-dismiss | toast `onClick` |
| UI80 | Toast countdown ring around the icon, pausable on hover | `.tk4-toastIcon::after`, `--tkp` |
| UI81 | Composer height transition | `.tk-composerInput` |
| UI82 | Activity-waveform tooltips show the real clock window | waveform title |
| UI83 | Activity card shows the relative time of the last real event | `relTime(health.lastEventAt)` |
| UI84 | Sticky board column headers | `.tk-colHead` |
| UI85 | Empty column has a “+ 新建任务” action | `tk-colEmpty` CTA |
| UI86 | Task cards carry a status-colored left stripe | `.tk-task::before` |
| UI87 | External links get an external-link glyph | `.tk4-ext` |
| UI88 | Code-copy success glow | `.tk-actionBtn.is-ok` |
| UI89 | Markdown table cells wrap long tokens | `.tk-mdTable td` |
| UI90 | Markdown task checkbox optical alignment | `.tk2-taskBox` |
| UI91 | Code-block scrollbars styled thin | `.tk-codePre::-webkit-scrollbar` |
| UI92 | Focus rings on live/queue chips | `.tk4-liveChip:focus-visible` |
| UI93 | Tabular numerals for metrics | `.tk-root` |
| UI94 | Consistent link underline offset/thickness | `.tk-link` |
| UI95 | Unified hairline color on sheet headers/cards/tasks | `--tk4-hair` |
| UI96 | Dark-theme badge weight | `body[data-ds-dark-theme] .tk2-badge` |
| UI97 | Disabled controls use `not-allowed` consistently | disabled rules |
| UI98 | Autofill background no longer breaks dark fields | `:-webkit-autofill` |
| UI99 | Selection color inside code blocks | `.tk-codePre ::selection` |
| UI100 | Tooltip delay + reduced-motion tooltip behavior | `.tk2-tip::before` |

All 40 are in the source; the ones that change behavior are covered by
`test/product-034.test.mjs`; the visual ones are exercised in the real-browser
pass below.

## 3. Verification

- `npm test`: **133 passed / 0 failed** locally (129 baseline + 4 new), and the
  same suite on the deployed host.
- Real browser (authenticated Chromium through the gate):
  - panel opens; edit button prefills the composer and shows the ribbon;
    favorite star toggles and persists after reload;
  - search history chip appears after an Enter search; context scroll restores
    after a room round-trip;
  - reduce-motion toggle adds `.tk-reduce` and computed animation names become
    `none`; time mode switches relative/absolute labels;
  - task drag handle is draggable and a drop target highlights (the actual
    status write was mocked so no real task was changed);
  - voice button renders only when the browser exposes speech recognition;
  - notification toggle is present and requests permission from the click
    (headless Chromium may deny; the UI reports it rather than pretending).
- No new console errors from teamkit; the host’s agent-teams 400 remains
  unrelated.

## 4. Parameters chosen

- Edit keeps the original message (the room transcript is append-only) and
  labels the action as “edit and resend”, never as a silent rewrite.
- Voice uses `navigator.language`, non-continuous, interim results appended to
  the draft; unsupported browsers do not show the button.
- Notifications are opt-in, requested only from the settings click, and only
  fire for `reply`/`send-failed` while the document is hidden or unfocused.
- Favorites and recent searches keep 5 entries in `localStorage`; context
  scroll writes are debounced 250 ms.
- Drag-and-drop supports pending→in-progress, pending/in-progress→completed,
  in-progress→pending and completed→pending; completed→in-progress asks the
  user to reopen first instead of chaining two mutations.
- Reduce-motion preference is local and explicit; it does not change the OS
  setting and can be reverted in the same sheet.
