import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'

// Draws on every n-th screen refresh, so each frame stays up equally long.
// A 240 Hz panel fed 90 uneven frames looks like stutter; 60, 80 or 120 even ones do not.
const MAX_FPS = 125
const MIN_FPS = 58

export default function Pacer({ onSlow }) {
  const advance = useThree((s) => s.advance)
  useEffect(() => {
    let raf
    let last = 0
    let drawn = 0
    let tick = 0
    let hz = 0
    const probe = []
    let step = 1
    let fastest = 1
    let win = { t: 0, n: 0, late: 0 }
    let settle = 0
    let bad = 0
    let slow = 0
    let retry = 0
    let stalls = 0
    let stalledAt = -1e9

    const loop = (now) => {
      raf = requestAnimationFrame(loop)
      const gap = now - last
      last = now
      if (gap <= 0) return
      // A hidden or parked tab delivers rare frames that say nothing about speed.
      if (gap > 400) {
        drawn = now; win = { t: 0, n: 0, late: 0 }; settle = 0
        advance(now / 1000)
        // Repeated long stalls on a visible page mean the graphics chip is overloaded.
        if (hz && gap < 4000 && document.hasFocus()) stalls = now - stalledAt < 15000 ? stalls + 1 : 1
        stalledAt = now
        if (stalls >= 4) { stalls = 0; onSlow?.() }
        return
      }
      if (!hz) {
        probe.push(gap)
        if (probe.length < 90) { drawn = now; advance(now / 1000); return }
        const g = 1000 / [...probe].sort((a, b) => a - b)[6]
        // Snap to a real panel rate: timer noise must not invent a 169 Hz screen.
        hz = [60, 75, 90, 100, 120, 144, 165, 180, 240, 360].reduce((a, b) => (Math.abs(b - g) < Math.abs(a - g) ? b : a))
        fastest = Math.max(1, Math.ceil(hz / MAX_FPS))
        step = fastest
        if (import.meta.env.DEV) window.__pace = () => ({ hz: Math.round(hz), step, target: Math.round(hz / step) })
      }
      const period = 1000 / hz
      tick += Math.max(1, Math.round(gap / period))
      if (tick < step) return
      tick = 0
      const spent = now - drawn
      drawn = now
      advance(now / 1000)

      settle += spent
      if (settle < 3500) return
      win.t += spent
      win.n += 1
      if (spent > period * (step + 0.6)) win.late += 1
      if (win.t < 1500) return
      const late = win.late / win.n
      const fps = (win.n * 1000) / win.t
      win = { t: 0, n: 0, late: 0 }
      retry += 1
      const slowest = Math.max(1, Math.floor(hz / MIN_FPS))
      bad = late > 0.08 ? bad + 1 : 0
      if (bad >= 2 && step < slowest) { step += 1; bad = 0; retry = 0; return }
      if (step > fastest && late < 0.005 && retry > 40) { step -= 1; retry = 0 }
      slow = step >= slowest && fps < 48 ? slow + 1 : 0
      if (slow >= 3) { slow = 0; settle = 0; onSlow?.() }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [advance, onSlow])
  return null
}
