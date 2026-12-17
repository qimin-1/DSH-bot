import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient, productClientPath } from './_client-build.mjs'
import fs from 'node:fs'
import { insertQueuedTask } from '../lib/queue-policy.js'
import { TEAM_PROTOCOL } from '../lib/protocol.js'

const root = new URL('..', import.meta.url)
const read = (name) => fs.readFileSync(new URL(name, root), 'utf8')

test('0.35 direct work preempts pending relay without breaking either FIFO', () => {
  const a = { id: 'relay-a', relay: { hop: 1 } }
  const b = { id: 'relay-b', relay: { hop: 2 } }
  const directA = { id: 'direct-a' }
  const directB = { id: 'direct-b' }
  const relayC = { id: 'relay-c', relay: { hop: 3 } }
  const queue = [a, b]
  insertQueuedTask(queue, directA)
  insertQueuedTask(queue, directB)
  insertQueuedTask(queue, relayC)
  assert.deepEqual(queue.map((item) => item.id), ['direct-a', 'direct-b', 'relay-a', 'relay-b', 'relay-c'])
  assert.throws(() => insertQueuedTask(null, directA), /queue task required/)
  assert.throws(() => insertQueuedTask([], null), /queue task required/)
})

test('0.35 queue priority is wired to the real room queue', () => {
  const index = read('lib/index.js')
  assert.match(index, /import \{[^}]*\binsertQueuedTask\b[^}]*\} from '\.\/queue-policy\.js'/)
  assert.match(index, /insertQueuedTask\(st\.queue, task\)/)
  assert.doesNotMatch(index, /st\.queue\.push\(task\)/)
})

test('0.37 workbench header uses real room and work state', () => {
  const client = productClient()
  // 0.37 removed the decorative command deck; the same live state now drives
  // the header status cluster and the global live rail. 0.41.3 removed the
  // in-transcript work card, so the header is the only live surface.
  assert.doesNotMatch(client, /function DeckHero\(/)
  assert.match(client, /activeBots\.has\(b\.name\)/)
  assert.match(client, /activeBots\.size \? activeBots\.size \+ ' 在跑'/)
  assert.match(client, /workMeta && workMeta\.queue > 0/)
  assert.doesNotMatch(client, /function WorkCard\(/)
  assert.doesNotMatch(client, /h\(WorkCard,/)
  assert.match(client, /openBotSheet\(room\.bots\.find\(b=>b\.name===name\)\)/)
  assert.match(client, /setTab\('tasks'\)/)
})

test('0.35 keeps its motion implementations and reduced-motion coverage', () => {
  const client = productClient()
  // 0.41.3 removed the work-card-only keyframes; 0.41.4 replaced the old wait
  // card with the in-row presence, so its waitEclipse is gone as well.
  const effects = [
    'tk5-meshFloat', 'tk5-beacon', 'tk5-orbitSpin', 'tk5-coreBreathe', 'tk5-nodePulse',
    'tk5-currentScan', 'tk5-waveGrow', 'tk5-roomReveal', 'tk5-tabGlow', 'tk5-messageArrive',
    'tk5-checkPop', 'tk5-focusAura', 'tk5-sendCharge', 'tk5-voiceWave',
    'tk5-taskBurst', 'tk5-reconnect',
  ]
  for (const name of effects) assert.ok(client.includes('@keyframes ' + name), 'missing keyframes: ' + name)
  const reduce = Array.from(client.matchAll(/prefers-reduced-motion[^{]*\{/g), (m) => client.slice(m.index, m.index + 2600)).join('\n')
  for (const selector of [
    '.tk5-deck', '.tk5-deckMesh i', '.tk5-liveBeacon', '.tk5-orbitRing', '.tk5-orbitCoreGlow',
    '.tk5-orbitNode.is-live>span', '.tk5-currentWork::after', '.tk5-miniWave i', '.tk-msg',
    '.tk-composerCard:focus-within::before', '.tk-send.is-charging::before', '.tk4-micBtn.is-on',
    '.tk-toolSprite', '.tk-task.tk4-successGlow', '.tk-connBanner::after',
  ]) assert.ok(reduce.includes(selector), 'missing reduced-motion selector: ' + selector)
})

test('0.35 focus mode is a persistent, keyboard-accessible view', () => {
  const client = productClient()
  assert.match(client, /function toggleZenMode\(\)/)
  assert.match(client, /localStorage\.getItem\('teamkit:zenMode'\)/)
  assert.match(client, /localStorage\.setItem\('teamkit:zenMode', next \? '1' : '0'\)/)
  assert.match(client, /zenMode \? ' tk5-zen' : ''/)
  assert.match(client, /e\.shiftKey && e\.key\.toLowerCase\(\) === 'j'/)
  assert.match(client, /toolEntry\(zenMode\?'退出专注模式':'专注模式','conversation',toggleZenMode\)/)
  assert.match(client, /\.tk5-zen \.tk-context,.tk5-zen \.tk-members/)
})

test('0.35 exposes queue successor and measured run telemetry', () => {
  const index = read('lib/index.js')
  for (const key of ['queueBots', 'nextBot', 'totalSteps', 'doneSteps', 'failedSteps', 'startedAt', 'lastEventAt', 'longestRunningMs']) {
    assert.match(index, new RegExp('\\b' + key + '\\b'), 'missing metadata: ' + key)
  }
  assert.match(TEAM_PROTOCOL, /newer operator instruction supersedes an older queued relay/)
})

test('0.35 ledger covers the new 20 effects and 60 frontend iterations', () => {
  const doc = read('PRODUCT-0.35.md')
  assert.match(doc, /V01/)
  assert.match(doc, /V20/)
  assert.match(doc, /20 \/ 20/)
  assert.match(doc, /R01/)
  assert.match(doc, /R60/)
  assert.match(doc, /60 \/ 60/)
  assert.match(doc, /8 \/ 8/)
})

test('package version is at least 0.35.0', () => {
  const [major, minor, patch] = JSON.parse(read('package.json')).version.split('.').map(Number)
  assert.ok(major > 0 || (major === 0 && (minor > 35 || (minor === 35 && patch >= 0))))
})
