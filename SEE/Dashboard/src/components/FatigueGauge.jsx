import { useEffect, useRef, useState } from 'react'
import { motion, useSpring, useTransform } from 'framer-motion'

// Score → state threshold
function scoreToState(score) {
  if (score < 25) return 'SAFE'
  if (score < 50) return 'SUSPICIOUS'
  if (score < 75) return 'WARNING'
  return 'CRITICAL'
}

const STATE_COLORS = {
  SAFE:       { arc: '#00FF87', glow: 'rgba(0,255,135,0.5)',   text: '#00FF87' },
  SUSPICIOUS: { arc: '#F59E0B', glow: 'rgba(245,158,11,0.5)', text: '#F59E0B' },
  WARNING:    { arc: '#F97316', glow: 'rgba(249,115,22,0.5)',  text: '#F97316' },
  CRITICAL:   { arc: '#EF4444', glow: 'rgba(239,68,68,0.7)',   text: '#EF4444' },
}

// SVG arc helper
function describeArc(cx, cy, r, startAngle, endAngle) {
  const toRad = a => (a * Math.PI) / 180
  const x1 = cx + r * Math.cos(toRad(startAngle))
  const y1 = cy + r * Math.sin(toRad(startAngle))
  const x2 = cx + r * Math.cos(toRad(endAngle))
  const y2 = cy + r * Math.sin(toRad(endAngle))
  const largeArc = endAngle - startAngle > 180 ? 1 : 0
  return `M ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2}`
}

const START_ANGLE = 135   // degrees
const END_ANGLE   = 405   // 135 + 270
const CX = 130, CY = 130, R = 100

export default function FatigueGauge({ score = 0 }) {
  // Spring-animated score
  const springScore = useSpring(score, { stiffness: 60, damping: 18 })
  const [displayScore, setDisplayScore] = useState(score)
  const state = scoreToState(score)
  const cfg = STATE_COLORS[state]

  useEffect(() => {
    springScore.set(score)
  }, [score, springScore])

  useEffect(() => {
    const unsub = springScore.on('change', v => setDisplayScore(Math.round(Math.max(0, Math.min(100, v)))))
    return unsub
  }, [springScore])

  // Arc sweep from displayScore
  const fraction   = displayScore / 100
  const arcAngle   = START_ANGLE + fraction * 270
  const arcPath    = describeArc(CX, CY, R, START_ANGLE, Math.max(START_ANGLE + 0.01, arcAngle))

  // Tick marks
  const ticks = Array.from({ length: 21 }, (_, i) => {
    const a = START_ANGLE + (i / 20) * 270
    const r1 = i % 5 === 0 ? R + 10 : R + 6
    const r2 = R + 18
    const rad = a * Math.PI / 180
    const isMajor = i % 5 === 0
    const x1 = CX + r1 * Math.cos(rad)
    const y1 = CY + r1 * Math.sin(rad)
    const x2 = CX + r2 * Math.cos(rad)
    const y2 = CY + r2 * Math.sin(rad)
    return { x1, y1, x2, y2, isMajor, value: i * 5 }
  })

  // Needle angle
  const needleAngle = START_ANGLE + fraction * 270
  const needleRad = needleAngle * Math.PI / 180
  const NEEDLE_LEN = 78
  const nx = CX + NEEDLE_LEN * Math.cos(needleRad)
  const ny = CY + NEEDLE_LEN * Math.sin(needleRad)

  return (
    <div className="flex flex-col items-center">
      <svg
        viewBox="0 0 260 210"
        className="w-full max-w-[280px]"
        style={{ filter: `drop-shadow(0 0 24px ${cfg.glow})` }}
      >
        <defs>
          <radialGradient id="gaugeCenter" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={cfg.arc} stopOpacity="0.06" />
            <stop offset="100%" stopColor="transparent" />
          </radialGradient>
          <filter id="arcGlow">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
        </defs>

        {/* Glow backdrop */}
        <circle cx={CX} cy={CY} r={R + 30} fill="url(#gaugeCenter)" />

        {/* Tick marks */}
        {ticks.map((t, i) => (
          <line
            key={i}
            x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2}
            stroke={t.isMajor ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.1)'}
            strokeWidth={t.isMajor ? 1.5 : 0.8}
          />
        ))}

        {/* Track arc (bg) */}
        <path
          d={describeArc(CX, CY, R, START_ANGLE, END_ANGLE)}
          fill="none"
          stroke="rgba(255,255,255,0.07)"
          strokeWidth={10}
          strokeLinecap="round"
        />

        {/* Colored filled arc */}
        <motion.path
          d={arcPath}
          fill="none"
          stroke={cfg.arc}
          strokeWidth={10}
          strokeLinecap="round"
          filter="url(#arcGlow)"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
        />

        {/* Inner circle */}
        <circle cx={CX} cy={CY} r={78} fill="rgba(8,14,30,0.9)" stroke="rgba(255,255,255,0.04)" strokeWidth={1} />
        <circle cx={CX} cy={CY} r={68} fill="none" stroke={`${cfg.arc}22`} strokeWidth={1} />

        {/* Needle */}
        <motion.line
          x1={CX} y1={CY}
          x2={nx} y2={ny}
          stroke={cfg.arc}
          strokeWidth={2.5}
          strokeLinecap="round"
          style={{ filter: `drop-shadow(0 0 4px ${cfg.arc})` }}
        />
        <circle cx={CX} cy={CY} r={6} fill={cfg.arc} style={{ filter: `drop-shadow(0 0 6px ${cfg.arc})` }} />
        <circle cx={CX} cy={CY} r={3} fill="#040710" />

        {/* Score labels */}
        {[0, 25, 50, 75, 100].map((v, i) => {
          const a = (START_ANGLE + (v / 100) * 270) * Math.PI / 180
          const lr = R + 28
          const lx = CX + lr * Math.cos(a)
          const ly = CY + lr * Math.sin(a)
          return (
            <text key={i} x={lx} y={ly} textAnchor="middle" dominantBaseline="middle"
              fill="rgba(255,255,255,0.3)" fontSize="9" fontFamily="JetBrains Mono, monospace">
              {v}
            </text>
          )
        })}

        {/* Center score display */}
        <text x={CX} y={CY - 12} textAnchor="middle" dominantBaseline="middle"
          fill={cfg.arc} fontSize="38" fontWeight="700"
          fontFamily="Orbitron, sans-serif"
          style={{ filter: `drop-shadow(0 0 8px ${cfg.arc})` }}>
          {displayScore}
        </text>
        <text x={CX} y={CY + 18} textAnchor="middle" dominantBaseline="middle"
          fill="rgba(255,255,255,0.35)" fontSize="10" letterSpacing="3"
          fontFamily="Inter, sans-serif">
          FATIGUE SCORE
        </text>
      </svg>
    </div>
  )
}
