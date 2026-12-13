/**
 * Which browser half a source-marker test reads.
 *
 * Two UI builds exist. `lib/client.js` is deployed; on the operator's host that
 * is the `teamkit-redesign` build (a wholesale visual redesign). The product
 * build this repo's UI tests describe is kept beside it as
 * `lib/client.product.js` on such a host, so those tests read the file that
 * actually holds the build they assert instead of silently skipping.
 */
import fs from 'node:fs'

const here = new URL('../lib/', import.meta.url)

/** The product (repo) browser build: the sidecar on a redesign host, else client.js. */
export function productClientPath() {
  const sidecar = new URL('client.product.js', here)
  try {
    if (fs.statSync(sidecar).size > 0) return sidecar
  } catch { /* not a redesign host */ }
  return new URL('client.js', here)
}

export function productClient() {
  return fs.readFileSync(productClientPath(), 'utf8')
}

/** The build actually deployed to the browser, whichever it is. */
export function deployedClient() {
  return fs.readFileSync(new URL('client.js', here), 'utf8')
}
