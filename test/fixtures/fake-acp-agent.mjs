/* Minimal ACP stdio agent used by test/acp.test.mjs. It speaks JSON-RPC 2.0
 * over newline-delimited JSON and never touches the network or the host's
 * files; prompts choose a deterministic behaviour from a marker word. */
import process from 'node:process'

let buffer = ''
let nextSession = 1
let sessionId = ''
let permissionId = 1
let pendingPermission = null
let cancelled = false
let wake = null

function send(message) {
  process.stdout.write(JSON.stringify(message) + '\n')
}

function result(id, value) {
  send({ jsonrpc: '2.0', id, result: value })
}

function error(id, message) {
  send({ jsonrpc: '2.0', id, error: { code: -32000, message } })
}

function notify(method, params) {
  send({ jsonrpc: '2.0', method, params })
}

function promptText(params) {
  const prompt = params && Array.isArray(params.prompt) ? params.prompt : []
  return prompt.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('\n')
}

function chunk(text) {
  notify('session/update', {
    sessionId,
    update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } },
  })
}

function finish(text, stopReason = 'end_turn') {
  if (text) {
    const middle = Math.floor(text.length / 2)
    chunk(text.slice(0, middle))
    chunk(text.slice(middle))
  }
  result(pendingPrompt, { stopReason })
  pendingPrompt = null
}

let pendingPrompt = null

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function onPrompt(message) {
  const text = promptText(message.params)
  const reply = (body, stopReason = 'end_turn') => {
    pendingPrompt = message.id
    finish(body, stopReason)
  }
  if (text.includes('CRASH')) {
    setTimeout(() => process.exit(2), 30)
    return
  }
  if (text.includes('ERROR')) {
    error(message.id, 'fake agent failure')
    return
  }
  if (text.includes('EMPTY')) {
    pendingPrompt = message.id
    finish('')
    return
  }
  if (text.includes('PERMISSION')) {
    pendingPermission = { promptId: message.id, sessionId }
    send({
      jsonrpc: '2.0',
      id: permissionId++,
      method: 'session/request_permission',
      params: {
        sessionId,
        toolCall: { toolCallId: 'perm-1', title: 'Run tests', kind: 'execute' },
        options: [
          { optionId: 'allow', name: 'Allow once', kind: 'allow_once' },
          { optionId: 'deny', name: 'Reject once', kind: 'reject_once' },
        ],
      },
    })
    return
  }
  if (text.includes('TOOL')) {
    notify('session/update', {
      sessionId,
      update: {
        sessionUpdate: 'tool_call',
        toolCall: { toolCallId: 'tool-1', title: 'pnpm test', kind: 'execute', status: 'pending' },
      },
    })
    notify('session/update', {
      sessionId,
      update: {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'tool-1',
        status: 'completed',
      },
    })
    reply('ACP-TOOL-DONE')
    return
  }
  if (text.includes('SLOW')) {
    cancelled = false
    pendingPrompt = message.id
    const stopped = new Promise((resolve) => { wake = resolve })
    await Promise.race([delay(1500), stopped])
    if (cancelled) {
      finish('', 'cancelled')
      return
    }
    finish('ACP-SLOW-DONE')
    return
  }
  if (text.includes('CWD')) {
    reply('CWD:' + process.cwd())
    return
  }
  if (text.includes('ENV')) {
    const inherited = process.env.TEST_ACP_SECRET ? 'yes' : 'no'
    const provider = process.env.OPENAI_API_KEY ? 'yes' : 'no'
    reply('ENV:' + inherited + ';OPENAI:' + provider)
    return
  }
  reply('ACP-ECHO:' + text.split('\n').pop().slice(0, 160))
}

function onLine(line) {
  if (!line.trim()) return
  let message
  try { message = JSON.parse(line) } catch { return }
  if (message.method === 'initialize') {
    result(message.id, {
      protocolVersion: 1,
      agentCapabilities: {},
      agentInfo: { name: 'fake-acp-agent', version: '1.0.0' },
    })
    return
  }
  if (message.method === 'session/new') {
    sessionId = 'fake-session-' + process.pid + '-' + nextSession++
    result(message.id, { sessionId })
    return
  }
  if (message.method === 'session/prompt') {
    void onPrompt(message)
    return
  }
  if (message.method === 'session/cancel') {
    cancelled = true
    if (wake) { wake(); wake = null }
    return
  }
  if (message.method === 'session/load' || message.method === 'session/set_model') {
    result(message.id, {})
    return
  }
  if (message.id !== undefined) {
    // A response to our permission request.
    if (pendingPermission) {
      const allowed = message.result && message.result.outcome
        && message.result.outcome.outcome === 'selected'
        && message.result.outcome.optionId === 'allow'
      const id = pendingPermission.promptId
      pendingPermission = null
      pendingPrompt = id
      finish(allowed ? 'PERMISSION-ALLOWED' : 'PERMISSION-DENIED')
      return
    }
    // Unknown client request: answer it rather than leaving the client waiting.
    if (message.result === undefined && message.error === undefined) error(message.id, 'unsupported')
  }
}

process.stdin.setEncoding('utf8')
process.stdin.on('data', (part) => {
  buffer += part
  let i
  while ((i = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, i).replace(/\r$/, '')
    buffer = buffer.slice(i + 1)
    onLine(line)
  }
})
process.stdin.on('end', () => process.exit(0))