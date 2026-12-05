import { test } from 'node:test'
import assert from 'node:assert/strict'
import { redactSecrets, looksSecretLike } from '../lib/library.js'
import { detectSecrets, maskSecrets, hasSecret } from '../lib/secret-mask.js'

/**
 * These shapes were all persisted verbatim before the span detector existed.
 * The list is deliberately made of real credential formats, not of the
 * plugin's own vocabulary, because the point is what a user pastes into a
 * room: the event feed, the library, the work orders and the bot notes all
 * write that text to disk.
 */

const SHAPES = {
  pem: 'deploy key:\n-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEArandomsecretmaterial\n-----END RSA PRIVATE KEY-----\ndone',
  jwt: 'auth eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk',
  aws: 'AKIAIOSFODNN7EXAMPLE is the access key id',
  alibaba: 'LTAI5tAbCdEfGhIjKlMnOp is the access key id',
  tencent: 'AKIDabcdefghijklmnopqrstuvwxyz0123456789 is the id',
  githubClassic: 'ghp_abcdefghijklmnopqrstuvwxyz0123456789',
  githubFine: 'github_pat_11ABCDEFG0abcdefghijklmnopqrstuvwxyz',
  gitlab: 'glpat-abcdefghijklmnopqrst',
  npm: 'npm_abcdefghijklmnopqrstuvwxyz0123456789',
  huggingface: 'hf_abcdefghijklmnopqrstuvwxyz012345',
  google: 'AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz012345678',
  slack: 'xoxb-123456789012-abcdefghijkl',
  stripe: 'sk_live_abcdefghijklmnop1234',
  webhook: 'whsec_abcdefghijklmnopqrstuvwx12',
  urlPassword: 'postgres://admin:hunter2@db.example:5432/app',
  openai: 'sk-proj-abc123def456ghi789jkl012',
}

test('every known credential shape is masked, and none of its material survives', () => {
  for (const [name, text] of Object.entries(SHAPES)) {
    const masked = maskSecrets(text)
    assert.ok(hasSecret(text), name + ' is detected')
    assert.notEqual(masked, text, name + ' is masked')
    for (const span of detectSecrets(text)) {
      assert.ok(!masked.includes(span.raw), name + ' leaves no raw credential behind')
    }
  }
  // The specific material, not just "something changed".
  assert.ok(!maskSecrets(SHAPES.pem).includes('MIIEowIBAAKCAQEArandomsecretmaterial'))
  assert.ok(!maskSecrets(SHAPES.urlPassword).includes('hunter2'))
  assert.ok(!maskSecrets(SHAPES.aws).includes('AKIAIOSFODNN7EXAMPLE'))
  // The PEM markers stay, so a reader can see what was removed.
  const pem = maskSecrets(SHAPES.pem)
  assert.match(pem, /-----BEGIN RSA PRIVATE KEY-----/)
  assert.match(pem, /-----END RSA PRIVATE KEY-----/)
})

test('prose that merely looks key-shaped is not redacted', () => {
  const prose = 'sk-learn-more is a package name, and tokenization is a topic'
  assert.equal(maskSecrets(prose), prose)
  assert.equal(hasSecret(prose), false)
  assert.equal(maskSecrets('a short line'), 'a short line')
  // A URL with no userinfo is not a credential.
  assert.equal(hasSecret('https://example.com/some/path'), false)
  // An unknown scheme that still carries userinfo is masked: erring toward
  // redaction is the safe direction for text that is about to be persisted.
  assert.ok(!maskSecrets('xpostgres://admin:hunter2@db.example/app').includes('hunter2'))
})

test('overlapping spans merge so nothing is left half-visible', () => {
  // The JWT contains segments that also match shorter token rules; the merged
  // region must be masked once, in full.
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk'
  const spans = detectSecrets(jwt)
  assert.equal(spans.length, 1)
  assert.equal(spans[0].raw, jwt)
  assert.equal(maskSecrets(jwt), '*'.repeat(jwt.length))
})

test('redactSecrets keeps the assignment rules and adds the span detector', () => {
  assert.equal(redactSecrets('password=hunter2'), 'password=[redacted]')
  assert.match(redactSecrets('Authorization: Bearer abcdefghijklmnop'), /Bearer \[redacted\]/)
  assert.ok(!redactSecrets(SHAPES.pem).includes('MIIEowIBAAKCAQEArandomsecretmaterial'))
  assert.ok(!redactSecrets(SHAPES.githubFine).includes('github_pat_11ABCDEFG0abcdefghijklmnopqrstuvwxyz'))
  assert.ok(!redactSecrets(SHAPES.urlPassword).includes('hunter2'))
})

test('looksSecretLike now refuses a pasted private key or cloud key', () => {
  assert.equal(looksSecretLike(SHAPES.pem), true)
  assert.equal(looksSecretLike(SHAPES.aws), true)
  assert.equal(looksSecretLike(SHAPES.jwt), true)
  assert.equal(looksSecretLike('a normal sentence about tokens and keys'), false)
})
