import { useEffect, useRef, useState } from 'react'
import { BRAKE_GAP, LANES } from '../lanes'

export const laneName = (i) => (i >= 3 ? 'shoulder' : `lane ${i + 1}`)
const num = (v, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : '–')

// Turns raw telemetry into "what the car is doing for you right now".
function activeAssists(d) {
  const v = d.vehicle ?? {}
  const mode = v.control_mode
  const lane = v.target_lane ?? v.current_lane ?? 1
  const off = (v.x_m ?? 0) - (LANES[lane] ?? 0)
  const out = {}
  if (mode === 'PARKED_SAFE') {
    out.parked = { rank: 9, tone: 'good', title: 'Parked on the shoulder', detail: 'Hazards on, car stopped' }
    return out
  }
  if (mode === 'SAFE_PARK_MERGE') {
    const settling = lane === 3 && Math.abs(off) < 0.5
    out[`merge${lane}`] = { rank: 8, tone: 'amber', title: settling ? 'Stopping on the shoulder' : `Moving to ${lane === 3 ? 'the shoulder' : laneName(lane)}`, detail: settling ? `${num(v.speed_kmh)} km/h and slowing` : 'Gap is clear' }
  }
  if (mode === 'SAFE_PARK_SCAN') {
    out.scan = { rank: 8, tone: 'amber', title: 'Waiting for a gap on the right', detail: `${num(v.right_front_clearance_m)} m ahead, ${num(v.right_rear_clearance_m)} m behind` }
  }
  if (v.aeb_active && (v.front_clearance_m ?? 0) < BRAKE_GAP) out.aeb = { rank: 7, tone: 'red', title: 'Braking for traffic ahead', detail: `Gap ${num(v.front_clearance_m)} m, ${num(v.speed_kmh)} km/h` }
  if (mode === 'AUTONOMOUS_BRAKE') out.critical = { rank: 6, tone: 'red', title: 'Slowing the car down', detail: 'Fatigue is critical' }
  if (mode === 'SLEEP_ASSIST') {
    out.pilot = v.safe_park_status?.includes('waiting')
      ? { rank: 6, tone: 'amber', title: 'Autopilot waiting for a safe gap', detail: `${num(v.speed_kmh)} km/h` }
      : { rank: 6, tone: 'cyan', title: `Autopilot steering in ${laneName(lane)}`, detail: Math.abs(off) > 0.12 ? `${num(Math.abs(off), 1)} m off centre` : 'Centred, driver asleep' }
  } else if (v.lka_active) {
    out.lka = { rank: 5, tone: 'cyan', title: `Steering back to ${laneName(lane)}`, detail: `Drifted ${num(Math.abs(off), 1)} m ${off > 0 ? 'right' : 'left'}` }
  }
  if (mode === 'MANUAL' && v.x_m > 4.6 && v.steering_wheel_deg < -5 && (d.sensors?.steering_input ?? 0) > 0) {
    out.edge = { rank: 5, tone: 'cyan', title: 'Keeping you off the shoulder', detail: 'Steering left' }
  }
  if (mode === 'ASSISTED_LKA') out.cap = { rank: 2, tone: 'amber', title: 'Speed reduced', detail: `Limited to ${num(v.target_speed_kmh)} km/h, driver tired` }
  if (mode === 'DEGRADED_ASSIST') out.degraded = { rank: 2, tone: 'amber', title: 'Speed reduced', detail: 'Driver monitoring is unavailable' }
  return out
}

const DONE = {
  edge: 'Back in your lane', lka: 'Back in the lane centre', aeb: 'Safe gap restored', scan: 'Gap found', pilot: 'Autopilot handed over',
  cap: 'Speed limit lifted', degraded: 'Monitoring restored', critical: 'Braking complete', parked: 'Driver back in control',
}
const HOLD = { cap: 4500, degraded: 6000 } // announcements that shouldn't linger

export function useAssistFeed(data) {
  const live = useRef(new Map())
  const [log, setLog] = useState([])
  const [current, setCurrent] = useState(null)
  const finished = useRef(null)
  const seq = useRef(0)
  const on = data?.session_active

  useEffect(() => {
    if (!on) { live.current.clear(); finished.current = null; setLog([]); setCurrent(null); return }
    const now = performance.now()
    const found = activeAssists(data)
    const map = live.current
    for (const [key, a] of Object.entries(found)) {
      const e = map.get(key)
      if (e) { Object.assign(e, a); e.seen = now }
      else {
        const entry = { ...a, key, id: ++seq.current, start: now, seen: now }
        map.set(key, entry)
        setLog((l) => [{ id: entry.id, title: a.title, detail: a.detail, tone: a.tone, time: new Date() }, ...l].slice(0, 60))
      }
    }
    for (const [key, e] of map) {
      if (now - e.seen < 700) continue
      map.delete(key)
      if (DONE[key]) finished.current = { ...e, title: DONE[key], detail: '', tone: 'good', done: true, until: now + 2200 }
    }
    let best = null
    for (const e of map.values()) {
      if (HOLD[e.key] && now - e.start > HOLD[e.key]) continue
      if (!best || e.rank > best.rank) best = e
    }
    if (!best && finished.current && finished.current.until > now) best = finished.current
    setCurrent(best ? { ...best } : null)
  }, [data, on])

  return { current, log }
}
