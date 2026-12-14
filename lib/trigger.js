/**
 * Schedule gate with overlap-skip: a room routine fires at most once per
 * interval, and a tick that arrives while the previous run is still in flight
 * is skipped rather than queued (OpenMausBot's "skipping overlapping runs").
 * Pure and clock-injected so it is testable without timers.
 */
export class OverlapGate {
  constructor() {
    this.last = new Map()
    this.running = new Set()
  }

  /** Decide whether a tick at `now` may start. Does not mark running. */
  shouldRun(key, now, intervalMs) {
    if (this.running.has(key)) return { run: false, reason: 'overlap' }
    const last = this.last.get(key)
    if (last !== undefined && now - last < intervalMs) return { run: false, reason: 'interval' }
    return { run: true, reason: 'due' }
  }

  begin(key, now) {
    this.running.add(key)
    this.last.set(key, now)
  }

  end(key) {
    this.running.delete(key)
  }
}

/** Minimal 5-field cron matcher (minute hour dom month dow), supports * , - / and lists. */
const ranges = [[0,59],[0,23],[1,31],[1,12],[0,6]]
const cache = new Map()
function schedule(expr) {
  const raw = String(expr || '').trim()
  if (cache.has(raw)) return cache.get(raw)
  const fields=raw.split(/\s+/)
  if(raw.length>120 || fields.length!==5) return null
  const masks=fields.map((field,i)=>{
    const [lo,hi]=ranges[i]
    const pieces=field.split(',')
    if(pieces.some(p=>!Array.from({length:hi-lo+1},(_,k)=>lo+k).some(n=>fieldMatches(p,n,ranges[i]))))return []
    return Array.from({length:hi-lo+1},(_,k)=>lo+k).filter(n=>fieldMatches(field,n,ranges[i]))
  })
  if(masks.some(v=>!v.length))return null
  if(cache.size>=128)cache.clear()
  cache.set(raw,masks)
  return masks
}
function at(d,offset) {
  if(offset==null)return [d.getMinutes(),d.getHours(),d.getDate(),d.getMonth()+1,d.getDay()]
  const t=new Date(d.getTime()+offset*60000)
  return [t.getUTCMinutes(),t.getUTCHours(),t.getUTCDate(),t.getUTCMonth()+1,t.getUTCDay()]
}
export function cronMatches(expr,date,offset=null) {
  const masks=schedule(expr)
  return !!masks && at(date,offset).every((v,i)=>masks[i].includes(v))
}
// Jump over excluded dates and hours. Check each candidate against the
// original instant so a fixed UTC offset never inherits server daylight time.
export function nextCronRun(expr,from=Date.now(),maxDays=366,offset=null) {
  const masks=schedule(expr)
  if(!masks)return null
  const start=Number(from)
  const end=start+Math.min(3660,Math.max(1,Number(maxDays)||366))*86400000
  for(let t=Math.floor(start/60000)*60000+60000;t<=end;){
    const v=at(new Date(t),offset)
    if(!masks[2].includes(v[2])||!masks[3].includes(v[3])||!masks[4].includes(v[4])||!masks[1].includes(v[1])){
      t+=(60-v[0])*60000;continue
    }
    if(masks[0].includes(v[0])) return t
    t+=60000
  }
  return null
}

function fieldMatches(field, value, [lo, hi]) {
  for (const piece of field.split(',')) {
    const stepMatch = piece.match(/^(.+)\/(\d+)$/)
    const step = stepMatch ? Number(stepMatch[2]) : 1
    const base = stepMatch ? stepMatch[1] : piece
    if (!Number.isFinite(step) || step < 1) return false
    let start = lo
    let end = hi
    if (base !== '*') {
      const range = base.match(/^(\d+)-(\d+)$/)
      if (range) { start = Number(range[1]); end = Number(range[2]) }
      else if (/^\d+$/.test(base)) { start = Number(base); end = stepMatch ? hi : Number(base) }
      else return false
    }
    if (start < lo || end > hi || start > end) return false
    for (let v = start; v <= end; v += step) if (v === value) return true
  }
  return false
}