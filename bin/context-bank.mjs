#!/usr/bin/env node
/**
 * Shell entry point for the DSH-wide context bank.
 *
 * Some agents (notably the Super Agent main Session) run with a curated tool
 * list that does not include the plugin's `context_bank` tool. They do have a
 * shell, so this CLI lets them read and write the exact same store:
 *
 *   node /path/to/dsh-teamkit/bin/context-bank.mjs --action stats
 *   node ... --action facts --q 业务
 *   node ... --action archive --question "..." --answer "..."
 *
 * `DSH_CONTEXT_BANK_DIR` selects a different bank directory (tests).
 */

import { LibraryStore } from '../lib/library.js'
import { contextBankAction } from '../lib/context-bank.js'

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (!token.startsWith('--')) continue
    const eq = token.indexOf('=')
    if (eq > 2) {
      out[token.slice(2, eq)] = token.slice(eq + 1)
      continue
    }
    const key = token.slice(2)
    const next = argv[i + 1]
    if (next !== undefined && !next.startsWith('--')) {
      out[key] = next
      i++
    } else {
      out[key] = true
    }
  }
  return out
}

const cli = parseArgs(process.argv.slice(2))
const args = {
  action: cli.action || 'stats',
  q: cli.q,
  title: cli.title,
  content: cli.content,
  category: cli.category,
  id: cli.id,
  room: cli.room,
  roomTitle: cli['room-title'],
  question: cli.question,
  answer: cli.answer,
  bot: cli.bot,
  botLabel: cli['bot-label'],
  limit: cli.limit,
  offset: cli.offset,
  confirm: cli.confirm === true || cli.confirm === 'true',
}
for (const key of Object.keys(args)) {
  if (args[key] === undefined) delete args[key]
}

const dir = process.env.DSH_CONTEXT_BANK_DIR || undefined
const library = new LibraryStore(dir ? { dataDir: dir } : {})
const result = contextBankAction(library, args)
process.stdout.write(JSON.stringify(result, null, 2) + '\n')
process.exit(result && result.ok ? 0 : 1)