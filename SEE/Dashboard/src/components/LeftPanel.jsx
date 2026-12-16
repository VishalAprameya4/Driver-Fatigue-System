import { motion } from 'framer-motion'
import {
  User, Eye, Navigation, HandMetal, Mic2, MinusCircle,
  AlertOctagon, Scan, Wind, EyeOff, CheckCircle2, XCircle, AlertTriangle
} from 'lucide-react'

const BEHAVIOURS = [
  { key: 'present',               label: 'Driver Present',           icon: User,         alertOn: false },
  { key: 'face_detected',         label: 'Face Detected',            icon: Eye,          alertOn: false },
  { key: 'Normal Blink',          label: 'Normal Blink',             icon: Navigation,   alertOn: false },
  { key: 'Eye Rub',               label: 'Eye Rub',                  icon: HandMetal,    alertOn: true  },
  { key: 'Yawning',               label: 'Yawning',                  icon: Mic2,         alertOn: true  },
  { key: 'Long Blink',            label: 'Long Blink',               icon: MinusCircle,  alertOn: true  },
  { key: 'Microsleep',            label: 'Microsleep',               icon: AlertOctagon, alertOn: true  },
  { key: 'Looking Away',          label: 'Looking Away',             icon: Scan,         alertOn: true  },
  { key: 'Head Nod',              label: 'Head Nod',                 icon: Wind,         alertOn: true  },
  { key: 'Side Head Tilt',        label: 'Side Head Tilt',           icon: AlertTriangle,alertOn: true  },
  { key: 'Continuous Eye Closure',label: 'Continuous Eye Closure',   icon: EyeOff,       alertOn: true  },
]

function BehaviourRow({ behaviour, value, index }) {
  const Icon = behaviour.icon
  // Determine status display
  // For "present", "eyes_open", "looking_forward": true = good, false = alert
  // For alert behaviours: true = bad, false = ok
  const isAlert = behaviour.alertOn ? value === true : value === false
  const isPositive = !behaviour.alertOn && value === true

  let statusColor, dotColor, textColor
  if (isAlert) {
    statusColor = 'text-critical'
    dotColor = '#EF4444'
    textColor = 'text-red-400'
  } else if (isPositive) {
    statusColor = 'text-safe'
    dotColor = '#00FF87'
    textColor = 'text-emerald-400'
  } else {
    statusColor = 'text-text-muted'
    dotColor = '#4A6070'
    textColor = 'text-text-muted'
  }

  return (
    <motion.div
      initial={{ opacity: 0, x: -12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: index * 0.04, duration: 0.3 }}
      className="flex items-center justify-between py-2 px-3 rounded-lg hover:bg-white/[0.02] transition-colors group"
    >
      <div className="flex items-center gap-2.5">
        <Icon className="w-3.5 h-3.5 flex-shrink-0" style={{ color: dotColor }} />
        <span className="text-xs text-text-secondary group-hover:text-text-primary transition-colors">
          {behaviour.label}
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        <div
          className={`w-1.5 h-1.5 rounded-full ${isAlert ? 'animate-pulse' : ''}`}
          style={{ background: dotColor, boxShadow: `0 0 4px ${dotColor}` }}
        />
        {value ? (
          <CheckCircle2 className="w-3.5 h-3.5" style={{ color: isAlert ? '#EF4444' : '#00FF87' }} />
        ) : (
          <XCircle className="w-3.5 h-3.5" style={{ color: isAlert ? '#4A6070' : '#EF4444' }} />
        )}
      </div>
    </motion.div>
  )
}

export default function LeftPanel({ data }) {
  const driver = data?.driver || {}
  const camera = data?.camera || {}

  return (
    <div className="flex flex-col gap-4 h-full">

      {/* ── Camera Feed ─────────────────────────────── */}
      <div className="glass-card corner-bracket overflow-hidden relative flex-shrink-0 bg-[#000]" style={{ aspectRatio: '16/10' }}>
        {/* Scan line overlay */}
        <div className="scan-line z-30 pointer-events-none" />

        {/* Video stream from Python Flask (if running) */}
        <img 
          src="http://127.0.0.1:5000/video_feed" 
          alt="Camera Feed"
          className="absolute inset-0 w-full h-full object-cover z-20"
          onError={(e) => e.target.style.display = 'none'} // Hide if Python server isn't running
        />

        {/* Background grid (Fallback if video fails) */}
        <div className="absolute inset-0 bg-grid-pattern bg-grid opacity-30 z-0" />

        {/* Camera preview area fallback */}
        <div className="absolute inset-0 flex flex-col items-center justify-center z-10">
          <div className="relative">
            <div className="w-20 h-20 rounded-full border-2 border-cyan-500/30 flex items-center justify-center relative bg-[#080E1E]">
              <div className="absolute inset-0 rounded-full border border-cyan-500/20 animate-ping" style={{ animationDuration: '2s' }} />
              <User className="w-10 h-10 text-cyan-500/40" />
            </div>
            {/* Corner targets */}
            {['top-1 left-1','top-1 right-1','bottom-1 left-1','bottom-1 right-1'].map((pos, i) => (
              <div key={i} className={`absolute ${pos} w-4 h-4`}>
                <div className="absolute top-0 left-0 w-2 h-px bg-cyan-400/70" />
                <div className="absolute top-0 left-0 w-px h-2 bg-cyan-400/70" />
              </div>
            ))}
          </div>
          <p className="text-text-muted text-xs tracking-widest uppercase mt-4">MJPEG Feed</p>
          <p className="text-text-muted/50 text-[10px] tracking-wide mt-1">Awaiting video source (http://127.0.0.1:5000/video_feed)</p>
        </div>

        {/* Camera info bar */}
        <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent px-3 py-2 z-20 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <div className={`w-1.5 h-1.5 rounded-full ${camera.active ? 'bg-safe animate-pulse' : 'bg-red-500'}`}
              style={{ boxShadow: camera.active ? '0 0 6px #00FF87' : '0 0 6px #EF4444' }} />
            <span className="text-[10px] metric-val text-text-muted uppercase tracking-wider">
              {camera.active ? 'LIVE' : 'OFFLINE'}
            </span>
          </div>
          <span className="text-[10px] metric-val text-text-muted">{camera.resolution || '--'} · {camera.fps || '--'}fps</span>
        </div>
      </div>

      {/* ── Driver Behaviour ─────────────────────────── */}
      <div className="glass-card p-4 flex-1 min-h-0">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[11px] font-semibold tracking-widest uppercase text-cyan-400">
            Driver Behaviour
          </h2>
          <div className="h-px flex-1 mx-3 bg-gradient-to-r from-cyan-500/20 to-transparent" />
        </div>
        <div className="space-y-0.5 overflow-y-auto max-h-full" style={{ maxHeight: '280px' }}>
          {BEHAVIOURS.map((b, i) => {
            let val = data?.[b.key]
            if (b.key === 'present') val = data?.IR?.driver_present
            if (b.key === 'face_detected') val = data?.driver?.face_detected
            return (
              <BehaviourRow
                key={b.key}
                behaviour={b}
                value={val}
                index={i}
              />
            )
          })}
        </div>
      </div>

    </div>
  )
}
