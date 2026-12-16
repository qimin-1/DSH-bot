/**
 * Which browser half a source-marker test reads.
 *
 * `package.json` exports only `./client` -> `lib/client.js`. Tests must assert
 * that deployed artifact; a sidecar build left beside it must not make green
 * tests pass without covering the code the host actually loads.
 */
import fs from 'node:fs'

const here = new URL('../lib/', import.meta.url)

/** The browser build exported by the package. */
export function productClientPath() {
  return new URL('client.js', here)
}

export function productClient() {
  return fs.readFileSync(productClientPath(), 'utf8')
}

/** The build actually deployed to the browser, whichever it is. */
export function deployedClient() {
  return fs.readFileSync(new URL('client.js', here), 'utf8')
}
