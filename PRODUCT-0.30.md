# dsh-teamkit product pass 0.30.0

Baseline 0.29.0. This pass closes the four gaps the operator named after comparing
Bot with Grok Bot's group-chat model:

1. one bot could not be created as its own chat without a synthetic team;
2. a room could not answer without an explicit `@`, and bots could not hand a
   turn to each other;
3. the room header had accumulated too many icon buttons;
4. the 135 prompts had no visible provenance statement.

## 1. Single Bot, group and custom creation

The create drawer (`新建`) has three modes:

| Mode | Members | Lead | Use |
|---|---|---|---|
| 单 Bot | exactly 1 | that bot | a one-to-one chat with one catalog or custom bot |
| 群聊 | 2+ (optional Chief) | first member or the Chief | a group chat with auto/lead/mentions/everyone policy |
| 自定义 | exactly 1 | that bot | name + free-form persona |

The drawer creates a room directly through
`POST /api/teamkit/import` with a JSON room body and `createOnly: true`. It does
not round-trip catalog personas through YAML: the JSON path preserves the full
2,399–2,828-character multi-line brief. A room-name collision is rejected with
409 instead of overwriting an existing room. `生成模板` remains for operators
who want to inspect or edit the generated template.

## 2. Responder policy and bounded relay

Each room now persists:

```json
{ "responder": "auto", "relayDepth": 4 }
```

`responder` is one of:

- `auto` — an un-mentioned message goes through the existing router (one fitting
  bot; below the 0.6 confidence floor it falls back to the lead). The router may
  answer `__all__` for a message that clearly needs the whole team.
- `lead` — an un-mentioned message goes to the room lead.
- `mentions` — no un-mentioned message gets an answer.
- `everyone` — every active member answers an un-mentioned message.

Explicit `@name` always overrides the policy. `@everyone` and `@all` expand to
the roster. The parser rejects `me@bot`, `/@bot` and `@bot中文` as mentions, and
ignores a token shared by two bots rather than guessing.

A bot reply that names a teammate becomes a relay turn:

- turns in a room are serialized by one queue;
- the sender and every bot that already spoke in the chain are excluded;
- a bot's `@everyone` is ignored (no room-wide stampede);
- the room's `relayDepth` (0–6, default 4) and an 8-turn cap end the chain;
- `relay` and `relay-queued` events show who handed to whom and at which hop;
- relay turns are not stored as fake user messages and are not written into the
  user Q&A archive; the bot's own memory still records the exchange.

The prompt of a relay turn carries a `[TEAMMATE MESSAGE FROM …]` block and a
`[RELAY RULES]` block telling the bot to mention only a concrete next owner and
to end with no mention when its part is done.

## 3. One room-settings entry

The room header now contains only the overview toggle, the 动态/任务板 tabs and
one **设置** button. The sheet contains:

- room title, goal and instructions;
- responder policy and relay depth;
- add member, basic-information/user library, work records, playbooks;
- density, Markdown/JSON/HTML export, duplicate, copy room link, refresh;
- delete room with an explicit second click, scoped away from other actions.

The top application bar no longer carries the separate import and refresh
buttons; both are in the `新建` menu / settings sheet.

## 4. Prompt provenance

`docs/PROMPT-PROVENANCE.md` now states plainly:

- all 135 prompts are written for this plugin, not copied or scraped;
- OpenMausBot, MetaGPT and ChatDev were used as role/team-shape checklists, not
  text sources;
- the 0.29 English pack was written natively, not machine-translated;
- the measured persona range is 2,399–2,828 characters with zero CJK;
- the 135 count is this project's roster size, not an official Grok Bot number.

`lib/catalog.js` carries the same statement at the top of the file.

## Verification

`npm test`: **107 passed / 0 failed** (was 93). New tests:

- `test/room-chat.test.mjs` (5): mention boundaries, `@everyone`/`@all`, all
  four policies, explicit override, relay depth/self/seen/@everyone, defaults.
- `test/room-create.test.mjs` (5): one-bot JSON room, YAML policy fields, store
  default/persistence/re-import preservation, one-bot store round-trip,
  router `__all__` confidence gate.
- `test/product-030.test.mjs` (4): create modes, settings sheet replaces the
  crowded header, host relay wiring, provenance statement, version.

Existing 0.23/0.28/0.29 ledgers still pass.

Browser verification against the deployed 0.30.0 build (<host>, 2026-11-30):

- a one-bot room created through the drawer held one member, the full 2,828
  character persona, `lead` policy and relay depth 4; its bot answered a
  message with no `@`;
- a two-bot room answered `@everyone` with one user bubble and one `dispatch`
  row, not one bubble per recipient;
- `@架构师 …点名后端工程师` produced architect → backend with exactly one
  `第 1/4 跳` row and no duplicate `relay-queued` row;
- saving room settings emitted `房间设置已更新 · 智能路由 · 接力 4 跳`; the raw
  `room-update` token no longer appears in the transcript;
- the room strip showed the six persisted rooms after refresh (the temporary
  verification room was deleted through `/api/teamkit/remove`);
- desktop 1440×900, tablet 820×1180 and phone 390×844 rendered without page
  horizontal overflow; the header kept only 动态 / 任务板 / 设置.

## Boundaries

- `auto` still depends on a live model route. Without the LLM service it falls
  back to the lead (or the first bot); it does not invent a specialist.
- `everyone` means every member gets the same message; that is intentionally
  expensive and is not the default for a large room.
- The relay is a bounded conversation, not autonomous goal pursuit. It stops on
  no mention, depth, or turn cap; it does not run until a task is complete.
- ACP bots participate in the same policy, but a third-party ACP agent may not
  follow the mention instruction. The host still parses only real roster names.
- No Gitee push is part of 0.30. The public tree remains at the last explicitly
  approved commit until a publication is requested and reviewed.