import { useState } from 'react'
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  HandMetal,
  Mic2,
  MinusCircle,
  Navigation,
  RefreshCw,
  Scan,
  SunMoon,
  User,
  Wind,
  XCircle,
} from 'lucide-react'

const BEHAVIOUR_ITEMS = [
  { key: 'present',       label: 'Driver Present',    icon: User,          alertOn: false },
  { key: 'face_detected', label: 'Face Tracked',      icon: Eye,           alertOn: false },
  { key: 'normal_blink',  label: 'Normal Blink',      icon: Navigation,    alertOn: false },
  { key: 'long_blink',    label: 'Long Blink',        icon: MinusCircle,   alertOn: true  },
  { key: 'microsleep',    label: 'Microsleep',        icon: AlertOctagon,  alertOn: true  },
  { key: 'yawning',       label: 'Yawning',           icon: Mic2,          alertOn: true  },
  { key: 'eye_rub',       label: 'Eye Rubbing',       icon: HandMetal,     alertOn: true  },
  { key: 'head_nod',      label: 'Drowsy Head Nod',   icon: Wind,          alertOn: true  },
  { key: 'side_tilt',     label: 'Side Head Tilt',    icon: AlertTriangle, alertOn: true  },
  { key: 'looking_away',  label: 'Looking Away',      icon: Scan,          alertOn: true  },
  { key: 'eyes_closed',   label: 'Eyes Closed',       icon: EyeOff,        alertOn: true  },
]

export default function CameraFeedPanel({ data, onSendCommand }) {
  const [streamNonce, setStreamNonce] = useState(0)
  const [streamError, setStreamError] = useState(false)

  const driver = data?.driver || {}
  const sensors = data?.sensors || {}
  const metrics = data?.metrics || {}
  const claheOn = Boolean(sensors.show_normalized)

  return (
    <div className="flex flex-col gap-3 h-full">
      {/* Live Annotated MJPEG Webcam Feed */}
      <div className="glass-card overflow-hidden relative bg-black" style={{ height: '220px' }}>
        {!streamError ? (
          <img
            key={streamNonce}
            src={`/video_feed?n=${streamNonce}`}
            alt="Annotated Driver Camera"
            className="w-full h-full object-cover"
            onError={() => setStreamError(true)}
            onLoad={() => setStreamError(false)}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-center p-4">
            <User className="w-9 h-9 text-cyan-400/50" />
            <p className="text-xs text-text-secondary">Camera feed waiting for FastAPI stream (/video_feed)</p>
            <button
              onClick={() => {
                setStreamError(false)
                setStreamNonce((n) => n + 1)
              }}
              className="px-3 py-1 rounded bg-cyan-500/20 border border-cyan-400/40 text-[11px] text-cyan-300 hover:bg-cyan-500/30"
            >
              Retry Feed
            </button>
          </div>
        )}

        {/* Top-right stream controls */}
        <div className="absolute top-2 right-2 flex items-center gap-1.5">
          <button
            onClick={() => onSendCommand({ action: 'toggle_normalized_view' })}
            title="Toggle CLAHE/Gamma Normalized CV Frame"
            className={`px-2 py-1 rounded-md border text-[10px] flex items-center gap-1 transition-colors ${
              claheOn
                ? 'bg-cyan-500/35 border-cyan-300 text-white font-semibold'
                : 'bg-[#080E1E]/85 border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/20'
            }`}
          >
            <SunMoon className="w-3 h-3" />
            <span>CLAHE {claheOn ? 'ON' : 'OFF'}</span>
          </button>
          <button
            onClick={() => {
              setStreamError(false)
              setStreamNonce((n) => n + 1)
            }}
            title="Refresh Video Stream"
            className="p-1 rounded-md bg-[#080E1E]/85 border border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/20"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        </div>

        {/* Bottom Status Strip */}
        <div className="absolute bottom-0 left-0 right-0 px-3 py-1.5 bg-gradient-to-t from-black/85 to-transparent flex items-center justify-between text-[10px] metric-val">
          <div className="flex items-center gap-1.5">
            <span
              className={`w-2 h-2 rounded-full ${sensors.camera_active ? 'bg-safe animate-pulse' : 'bg-critical'}`}
            />
            <span className={sensors.camera_active ? 'text-safe' : 'text-critical'}>
              {sensors.camera_active ? 'LIVE CV' : 'CAM OFFLINE'}
            </span>
          </div>
          <span className="text-text-secondary">
            Bright: {(metrics.brightness ?? 0).toFixed(0)} · Blur: {(metrics.blur_score ?? 0).toFixed(0)} · {(sensors.fps ?? 0).toFixed(0)} FPS
          </span>
        </div>
      </div>

      {/* Behavioural Detection Matrix */}
      <div className="glass-card p-3.5 flex-1 flex flex-col min-h-0">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-[11px] font-semibold tracking-widest uppercase text-cyan-400">
            Driver Behaviour Indicators
          </h3>
          <span className="text-[10px] text-text-muted metric-val">
            {data?.calibration?.calibrated ? 'ADAPTIVE' : 'DEFAULT'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-x-2 gap-y-1 overflow-y-auto">
          {BEHAVIOUR_ITEMS.map((item) => {
            const Icon = item.icon
            const val = Boolean(driver[item.key])
            const isBad = item.alertOn ? val : !val
            const isGood = !item.alertOn && val

            const textColor = isBad ? 'text-red-400' : isGood ? 'text-emerald-400' : 'text-text-muted'
            const dotColor = isBad ? '#EF4444' : isGood ? '#00FF87' : '#475569'

            return (
              <div
                key={item.key}
                className={`flex items-center justify-between px-2 py-1.5 rounded-lg border ${
                  isBad
                    ? 'bg-red-500/10 border-red-500/30'
                    : isGood
                    ? 'bg-emerald-500/5 border-emerald-500/20'
                    : 'bg-white/[0.02] border-white/[0.04]'
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <Icon className="w-3.5 h-3.5 flex-shrink-0" style={{ color: dotColor }} />
                  <span className={`text-[11px] truncate ${textColor}`}>{item.label}</span>
                </div>
                {val ? (
                  <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" style={{ color: isBad ? '#EF4444' : '#00FF87' }} />
                ) : (
                  <XCircle className="w-3.5 h-3.5 flex-shrink-0" style={{ color: isBad ? '#EF4444' : '#475569' }} />
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
