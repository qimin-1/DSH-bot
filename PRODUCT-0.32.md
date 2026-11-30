# dsh-teamkit product pass 0.32.0

Baseline 0.31.1. This pass moves the phone room tabs out of the top bar and
into a collapsed left drawer, so the chat no longer loses a full row on a
390px screen.

## 1. The phone top strip was stealing the chat's height

The room tabs were a full-width row under the top bar at `≤600px`:

- `.tk2-roomWrap { order:3; width:100%; flex:0 0 100% }`
- `.tk-roomStrip` held six 34px room buttons plus padding.

On a 390×844 screen the strip pushed the feed to `y=166.98` and left it
`635.24px` tall. The tabs were useful but their vertical cost was paid by the
conversation on every screen.

## 2. Room list is now a left drawer

- The top strip is hidden at `≤600px` (`.tk2-roomWrap { display:none }`).
- A compact pill in the brand row shows the active room and room count
  (`ops 6`, `research 6`) and toggles the drawer (`aria-controls="tkRoomDrawer"`,
  `aria-expanded`).
- `.tk-roomDrawer` is a root-level `position:fixed` panel (300px, full height)
  because the sticky top bar has `backdrop-filter`, which would otherwise
  become the containing block for a fixed child.
- It starts closed (`visibility:hidden`, `translateX(-104%)`), opens with a
  180–200ms slide, and closes on:
  - selecting a room,
  - the close button,
  - the backdrop,
  - `Escape`.
- The drawer reuses the same row renderer as the desktop strip, so labels,
  avatars, lead badges and the active dot stay identical. Rows are 46px tall,
  the room search field is included, and the list scrolls independently.

## 3. Measured result

**390×844 phone**

| | Before 0.31.1 | After 0.32.0 |
|---|---|---|
| top bar height | 80.1px (brand + actions + strip) | **43.1px** |
| feed starts at | `y=166.98` | **`y=125.02`** |
| feed height | `635.24px` | **`677.20px`** |
| room strip visible | yes, full row | no |
| drawer button | none | `research 6` pill |
| drawer width | — | 301px |
| drawer rows | — | 6 × 46px |
| horizontal overflow | none | none |

**Desktop 1440×900**: top strip still visible, drawer button hidden, drawer
hidden, feed `844×773` unchanged.

## 4. Verification

- `npm test`: **123 passed / 0 fail** (new `test/product-032.test.mjs` covers
  the default-closed state, phone-only hiding, shared row renderer, backdrop,
  Escape and the fixed-position drawer).
- Local and <host> both run 123/123.
- Real browser at 390: drawer closed by default, opens from the pill, current
  room `research` highlighted, selecting it closes the drawer and updates the
  pill; `Escape` closes it; no horizontal overflow.
- Desktop 1440: room strip, feed dimensions and layout unchanged.