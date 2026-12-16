import { motion } from 'framer-motion'
import { Camera, Cpu, Layers, FileJson, Wifi, WifiOff } from 'lucide-react'

const SENSORS = [
  { key: 'camera', label: 'Camera',  icon: Camera   },
  { key: 'esp32',  label: 'ESP32',   icon: Cpu      },
  { key: 'mpu',    label: 'MPU',     icon: Layers   },
  { key: 'json',   label: 'JSON',    icon: FileJson  },
]

function SensorPill({ label, icon: Icon, connected, index }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ delay: index * 0.05, duration: 0.3 }}
      className="flex flex-col items-center gap-2 p-3 rounded-xl border flex-1 min-w-[80px] relative overflow-hidden"
      style={{
        background: connected ? 'rgba(0,255,135,0.05)' : 'rgba(239,68,68,0.05)',
        borderColor: connected ? 'rgba(0,255,135,0.2)' : 'rgba(239,68,68,0.2)',
      }}
    >
      {/* Glow */}
      <div
        className="absolute inset-0 opacity-0 hover:opacity-100 transition-opacity duration-500 pointer-events-none"
        style={{ background: connected ? 'radial-gradient(circle at 50% 0%, rgba(0,255,135,0.08), transparent 60%)' : 'radial-gradient(circle at 50% 0%, rgba(239,68,68,0.06), transparent 60%)' }}
      />

      {/* Icon */}
      <div className="relative">
        <Icon
          className="w-5 h-5"
          style={{ color: connected ? '#00FF87' : '#EF4444', filter: `drop-shadow(0 0 6px ${connected ? '#00FF87' : '#EF4444'})` }}
        />
        {connected && (
          <div className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-safe animate-pulse"
            style={{ boxShadow: '0 0 4px #00FF87' }} />
        )}
      </div>

      {/* Label */}
      <span className="text-[10px] font-semibold tracking-widest uppercase text-text-secondary">{label}</span>

      {/* Status */}
      <div className="flex items-center gap-1">
        {connected
          ? <Wifi className="w-3 h-3 text-safe" />
          : <WifiOff className="w-3 h-3 text-critical" />
        }
        <span
          className="text-[9px] font-bold tracking-widest uppercase"
          style={{ color: connected ? '#00FF87' : '#EF4444' }}
        >
          {connected ? 'Connected' : 'Offline'}
        </span>
      </div>
    </motion.div>
  )
}

export default function SensorStatus({ cameraActive, esp32Connected, mpuActive, jsonConnected }) {
  const statuses = {
    camera: !!cameraActive,
    esp32:  !!esp32Connected,
    mpu:    !!mpuActive,
    json:   !!jsonConnected,
  }

  const connectedCount = Object.values(statuses).filter(Boolean).length

  return (
    <div className="glass-card p-4 h-full flex flex-col">
      <div className="flex items-center justify-between mb-3 flex-shrink-0">
        <h2 className="text-[11px] font-semibold tracking-widest uppercase text-cyan-400">Sensor Status</h2>
        <span className="metric-val text-[10px] text-text-muted">
          <span className="text-cyan-400 font-bold">{connectedCount}</span>/{SENSORS.length} online
        </span>
      </div>

      <div className="flex gap-2 flex-1">
        {SENSORS.map((s, i) => (
          <SensorPill
            key={s.key}
            label={s.label}
            icon={s.icon}
            connected={statuses[s.key]}
            index={i}
          />
        ))}
      </div>

      {/* Status bar */}
      <div className="mt-3 flex-shrink-0">
        <div className="flex justify-between text-[9px] text-text-muted mb-1">
          <span>System Health</span>
          <span>{Math.round((connectedCount / SENSORS.length) * 100)}%</span>
        </div>
        <div className="h-1 rounded-full bg-white/5 overflow-hidden">
          <motion.div
            className="h-full rounded-full"
            style={{
              background: connectedCount >= 3
                ? 'linear-gradient(90deg, #00FF87, #00D4FF)'
                : connectedCount >= 2
                ? 'linear-gradient(90deg, #F59E0B, #F97316)'
                : 'linear-gradient(90deg, #EF4444, #DC2626)'
            }}
            animate={{ width: `${(connectedCount / SENSORS.length) * 100}%` }}
            transition={{ duration: 0.8, ease: 'easeOut' }}
          />
        </div>
      </div>
    </div>
  )
}
