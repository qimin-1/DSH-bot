# dsh-Bot prompt provenance

This note answers one question directly: **where did the 135 Bot prompts come
from?**

## Short answer

They are **written for this project**, not copied or scraped from a website.
The role list, team shapes and writing rules were informed by public material;
the prose in `lib/catalog.js` is original. The 0.29 English pack is a native
English rewrite, not machine translation of Chinese duties.

## What is original

`lib/catalog.js` contains 135 roles in 11 groups (engineering 14, every other
group 12, content 13). Each entry is a structured working brief:

- `MISSION` — the one outcome this role owns;
- `HOW YOU WORK` — role-specific method and evidence rules;
- `INPUTS YOU NEED` — what the role must receive before acting;
- `DELIVERABLE` — the artifact a teammate can review;
- `QUALITY GATE` — mechanically checkable acceptance checks;
- `COLLABORATION` — the six-field handoff and one-owner-per-phase rule;
- `BOUNDARIES` — no fabrication, no unapproved external action.

The 0.29 pack measures **2,399–2,828 characters per persona**, with **zero CJK
characters** in any persona. The Chinese labels remain the UI names; the prompts
are English. `MAIN_BOT` (Chief of Staff) is written the same way and names the
real `member-add` and `member-config` tools.

## What informed the taxonomy and the writing rules

These are references for *role families, team composition and interaction
patterns* — not text sources:

| Source | What was used | What was not used |
|---|---|---|
| [OpenMausBot](https://github.com/milind-soni/OpenMausBot) (Apache-2.0), an independent open-source implementation explicitly modelled on Grok Bot | Room responder modes, `@everyone` / `@all`, mention chaining, one-owner handoff, room turn serialization, depth/request caps, context-budget practice | No prompt text was copied; its UI strings and code are not shipped here |
| [MetaGPT](https://github.com/geekan/MetaGPT) | The product-manager / architect / project-manager / engineer role decomposition as a sanity check on team shapes | No role prompt or code copied |
| [ChatDev](https://github.com/OpenBMB/ChatDev) | CEO / CTO / programmer / reviewer / tester / designer decomposition as a second sanity check | No role prompt or code copied |
| [AutoGen SelectorGroupChat](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/selector-group-chat.html) | Evidence that model-selected speakers need `selector_func`, `allow_repeated_speaker`, and a termination condition such as `MaxMessageTermination` | No code copied |
| [CrewAI processes](https://docs.crewai.com/en/concepts/processes) | Sequential vs hierarchical delegation as a comparison for the room lead | No code copied |

The public Grok Bot role-writing guidance supplied the operating principles
used in `lib/protocol.js` and the role cards: one bot one job; write executable
sentences rather than adjectives; keep durable rules in the persona and the
task instruction in the message; one owner per phase; hand off a reviewable
artifact; stop for approval instead of memorizing a permission.

## How the English was produced

The 0.29 rewrite was done section by section in English. Idioms were converted
to operational English rather than translated word for word. For example,
“先止血再定位” became “Stabilize before diagnosing”, and “不要空话” became the
concrete no-pleasantries / no-restating / no-narrating-tool-calls rule.

There was no bulk machine-translation pass. The test
`test/product-029.test.mjs` enforces that every persona is English, unique,
at least 1,200 characters, and contains all required sections.

## Limits

- A prompt is a brief, not a guarantee that a particular model follows it.
- The role taxonomy is a product choice, not an industry standard. The 135
  count is this project's roster size, not an official Grok Bot number.
- The references above are cited for method and comparison. If a future
  contribution copies text from another project, it must carry that project's
  license and attribution in the same change.

## Verification

```sh
npm test
```

The catalog/provenance tests are in `test/product-029.test.mjs`; room behavior
tests are in `test/room-chat.test.mjs` and `test/room-create.test.mjs`.