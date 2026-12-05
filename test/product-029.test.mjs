import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { BOT_CATALOG, MAIN_BOT } from '../lib/catalog.js'
import { TEAM_PROTOCOL } from '../lib/protocol.js'
import { disciplineBlock } from '../lib/discipline.js'
import { botPrompt } from '../lib/index.js'

const CLIENT = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const CJK = /[\u3400-\u9fff]/

test('all 135 catalog personas are substantial, unique, native English briefs', () => {
  assert.equal(BOT_CATALOG.length, 135)
  assert.equal(new Set(BOT_CATALOG.map((b) => b.persona)).size, 135)
  for (const bot of BOT_CATALOG) {
    assert.doesNotMatch(bot.persona, CJK, bot.name + ' persona must be English')
    assert.ok(bot.persona.length >= 1200, bot.name + ' persona length ' + bot.persona.length)
    for (const section of ['MISSION', 'HOW YOU WORK', 'INPUTS YOU NEED', 'DELIVERABLE', 'QUALITY GATE', 'COLLABORATION', 'BOUNDARIES']) {
      assert.match(bot.persona, new RegExp(section), bot.name + ' missing ' + section)
    }
    assert.ok(bot.brief && !CJK.test(bot.brief), bot.name + ' brief must be English')
    assert.ok(!bot.brief.includes('MISSION'), bot.name + ' brief must not repeat the card')
  }
  assert.doesNotMatch(MAIN_BOT.persona, CJK)
  assert.match(MAIN_BOT.persona, /AUTHORITY/)
  assert.match(MAIN_BOT.persona, /CALLBACK DISCIPLINE/)
  assert.match(MAIN_BOT.persona, /never do the specialists' work yourself/)
  assert.match(MAIN_BOT.persona, /member-config/)
})

test('all prompt scaffolding around the persona is English', () => {
  assert.doesNotMatch(TEAM_PROTOCOL, CJK)
  assert.doesNotMatch(disciplineBlock('eng', 'backend'), CJK)
  assert.doesNotMatch(disciplineBlock('lead', 'chief'), CJK)
  const sre = BOT_CATALOG.find((b) => b.name === 'sre')
  const prompt = botPrompt(
    { name: 'ops', lead: 'chief', instructions: 'Room instruction stays as the operator wrote it.', bots: [] },
    sre.persona,
    'run the check',
    { who: 'Architect', text: 'quoted evidence' },
    { bot: 'sre', basicInfo: [{ content: 'A fact selected by the operator.' }], archive: { qa: 1, qaRooms: 1 } },
  )
  assert.doesNotMatch(prompt, CJK)
  assert.match(prompt, /\[USER BASIC INFORMATION/)
  assert.match(prompt, /\[USER ARCHIVE\]/)
  assert.match(prompt, /<<< QUOTED MESSAGE FROM Architect\nquoted evidence\n>>>/)
  assert.match(prompt, /\[ROOM INSTRUCTIONS/)
})

test('ACP and CLI discovery are one-click: handshake for ACP, direct save for CLI', () => {
  const start = CLIENT.indexOf('const bindDiscovered')
  assert.ok(start > 0, 'bindDiscovered exists')
  const section = CLIENT.slice(start, start + 5000)
  assert.match(section, /API \+ '\/acp\/test'/)
  assert.match(section, /await onSave\(/)
  assert.match(section, /agent: cli \? 'cli' : 'acp'/)
  assert.match(section, /setPermission\('reject'\)/)
  assert.match(section, /shellWrapper/)
  assert.doesNotMatch(CLIENT, /pickDiscovered/)
  assert.match(CLIENT, /个已知启动配方/)
  assert.match(CLIENT, /高级：手动绑定/)
  assert.match(CLIENT, /本地 CLI/)
  assert.match(CLIENT, /绑定 CLI/)
  assert.doesNotMatch(CLIENT, /aria-label': 'ACP 预设'/)
  assert.match(CLIENT, /data-binding/)
  assert.match(CLIENT, /tk-agentBindState/)
})

test('twenty visible state-driven motion effects are present and reduced-motion safe', () => {
  const effects = [
    ['activity rail', 'tkx-activityRail'],
    ['boot sequence', 'tkx-bootTrack'],
    ['room transition', 'tkx-roomSwap'],
    ['message arrival', 'tkx-arrive'],
    ['thinking bubble', 'tkx-thinking'],
    ['tool flow connector', 'tkx-flow'],
    ['work done stamp', 'tkx-stamp'],
    ['send ripple', 'tkx-ripple'],
    ['toast stack stagger', '--tk-i'],
    ['ACP radar scan', 'tkx-radar'],
    ['ACP cascade and bind progress', 'tk-agentBindState'],
    ['save progress fill', 'tkx-saveFill'],
    ['task completion burst', 'tkx-taskBurst'],
    ['context ring fill', 'tkx-ringIn'],
    ['sparkline draw', 'tkx-sparkLine'],
    ['error shake', 'tkx-shake'],
    ['offline beacon', 'tkx-beacon'],
    ['sheet spring', 'tkx-sheetSpring'],
    ['member avatar orbit', 'tkx-memberOrbit'],
    ['count-up numbers', 'AnimatedNumber'],
  ]
  assert.equal(effects.length, 20)
  for (const [name, token] of effects) {
    assert.ok(CLIENT.includes(token), name + ' missing ' + token)
  }
  assert.match(CLIENT, /@property --pct/)
  assert.match(CLIENT, /prefers-reduced-motion: reduce/)
  const reduced = CLIENT.slice(CLIENT.indexOf('@media (prefers-reduced-motion: reduce)'))
  for (const token of ['tkx-activityRail', 'tkx-roomSwap', 'tkx-thinking', 'tkx-radar', 'tkx-taskBurst', 'tkx-sparkLine', 'tkx-memberOrbit']) {
    assert.ok(reduced.includes(token), token + ' must be disabled under reduced motion')
  }
})