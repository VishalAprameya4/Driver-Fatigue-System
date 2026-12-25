// Telemetry arrives about 20 times a second with network jitter. Drawing a
// moment in the past, between two real snapshots, gives motion that is smooth
// at any frame rate and never invents positions.
const DELAY = 0.11
const buf = []
let offset = null

export function pushSnapshot(s) {
  const last = buf[buf.length - 1]
  if (last && (last.session_active !== s.session_active || (s.vehicle?.distance_m ?? 0) < (last.vehicle?.distance_m ?? 0) - 1)) buf.length = 0
  const o = performance.now() / 1000 - s.timestamp
  // Track the fastest delivery seen, forgetting it slowly.
  offset = offset === null || Math.abs(o - offset) > 1 ? o : Math.min(o, offset + 0.0004)
  buf.push(s)
  if (buf.length > 16) buf.shift()
}

export function sample(now, out) {
  if (!buf.length) return null
  const t = now - offset - DELAY
  let i = buf.length - 1
  while (i > 0 && buf[i].timestamp > t) i--
  const a = buf[i]
  const b = buf[i + 1] ?? a
  out.a = a
  out.b = b
  out.k = b === a ? 0 : Math.min(1, Math.max(0, (t - a.timestamp) / (b.timestamp - a.timestamp)))
  return out
}
