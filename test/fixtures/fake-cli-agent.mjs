#!/usr/bin/env node
/* Minimal one-shot CLI used by the local CLI bridge tests. */
let input = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => { input += chunk })
process.stdin.on('end', () => {
  const text = input.trim()
  if (text.includes('CRASH')) {
    console.error('fake-cli: crash requested')
    process.exit(3)
  }
  if (text.includes('SLOW')) {
    setTimeout(() => {
      process.stdout.write('CLI-SLOW-DONE')
    }, 5000)
    return
  }
  if (text.includes('ENV')) {
    process.stdout.write('ENV:' + (process.env.TEST_CLI_SECRET ? 'yes' : 'no')
      + ';OPENAI:' + (process.env.OPENAI_API_KEY ? 'yes' : 'no'))
    return
  }
  if (text.includes('ANSI')) {
    process.stdout.write('\u001B[31mCLI-ANSI\u001B[0m\r\n')
    return
  }
  process.stdout.write('CLI-ECHO:' + text + '\n')
})