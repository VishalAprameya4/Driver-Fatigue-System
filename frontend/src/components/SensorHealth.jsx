import { Activity, BellRing, Camera, Cpu, Eye, Gauge, Layers, Radio } from 'lucide-react'

function HealthTile({ label, ok, warn = false, sub, icon: Icon }) {
  const color = ok ? '#00FF87' : warn ? '#F59E0B' : '#EF4444'
  return (
    <div
      className="rounded-xl p-2.5 border flex items-center justify-between gap-2"
      style={{ background: `${color}0D`, borderColor: `${color}35` }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Icon className="w-4 h-4 flex-shrink-0" style={{ color }} />
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-text-primary truncate">{label}</div>
          <div className="text-[10px] text-text-muted truncate">{sub}</div>
        </div>
      </div>
      <span
        className="text-[9px] font-bold tracking-widest px-1.5 py-0.5 rounded uppercase flex-shrink-0"
        style={{ color, background: `${color}22` }}
      >
        {ok ? 'OK' : warn ? 'WARN' : 'FAULT'}
      </span>
    </div>
  )
}

export default function SensorHealth({ data }) {
  const s = data?.sensors || {}
  const lat = data?.latency || {}

  const camOk = Boolean(s.camera_active && s.camera_usable)
  const unoOk = Boolean(s.uno_connected)
  const mpuOk = Boolean(s.uno_connected && s.mpu_healthy)
  const irOk = !s.ir_fault

  return (
    <div className="glass-card p-4 flex flex-col justify-between h-full gap-3">
      <div className="flex items-center justify-between">
        <h3 className="text-[11px] font-semibold tracking-widest uppercase text-cyan-400">
          Hardware Health &amp; CPS Latency
        </h3>
        <span className="text-[10px] metric-val text-text-muted">
          PORT: {s.port_name || 'NONE'}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <HealthTile
          label="Webcam CV"
          ok={camOk}
          warn={s.camera_active && !s.camera_usable}
          sub={camOk ? `${(s.fps ?? 0).toFixed(0)} FPS` : (s.camera_reason || 'Offline')}
          icon={Camera}
        />
        <HealthTile
          label="Arduino Uno"
          ok={unoOk}
          warn={!unoOk && !s.serial_fault}
          sub={unoOk ? '20Hz Serial' : (s.serial_fault ? 'Heartbeat lost' : 'Not connected')}
          icon={Cpu}
        />
        <HealthTile
          label="MPU6050 IMU"
          ok={mpuOk}
          warn={!unoOk}
          sub={mpuOk ? `Wobble ${(s.wobble_score ?? 0).toFixed(0)}` : 'I2C inactive'}
          icon={Layers}
        />
        <HealthTile
          label="IR Consensus"
          ok={irOk}
          warn={Boolean(s.ir_fault)}
          sub={s.ir_present ? 'Seat Active' : s.ir_fault ? 'Vision Override' : 'Vacant'}
          icon={Eye}
        />
      </div>

      {/* Latency & Buzzer Strip */}
      <div className="grid grid-cols-3 gap-2 pt-1 border-t border-white/10 text-center">
        <div className="rounded-lg bg-white/[0.03] px-2 py-1.5">
          <div className="text-[9px] text-text-muted uppercase flex items-center justify-center gap-1">
            <Activity className="w-3 h-3 text-cyan-400" />
            <span>CV Proc</span>
          </div>
          <div className="metric-val text-xs font-bold text-cyan-300 mt-0.5">
            {lat.cv_ms != null ? `${lat.cv_ms.toFixed(1)} ms` : '--'}
          </div>
        </div>
        <div className="rounded-lg bg-white/[0.03] px-2 py-1.5">
          <div className="text-[9px] text-text-muted uppercase flex items-center justify-center gap-1">
            <Radio className="w-3 h-3 text-cyan-400" />
            <span>Uno RTT</span>
          </div>
          <div className="metric-val text-xs font-bold text-cyan-300 mt-0.5">
            {lat.serial_rtt_ms != null ? `${lat.serial_rtt_ms.toFixed(1)} ms` : '--'}
          </div>
        </div>
        <div className="rounded-lg bg-white/[0.03] px-2 py-1.5">
          <div className="text-[9px] text-text-muted uppercase flex items-center justify-center gap-1">
            <BellRing className="w-3 h-3 text-amber-400" />
            <span>Buzzer</span>
          </div>
          <div className="metric-val text-xs font-bold text-amber-300 mt-0.5">
            {s.buzzer_mode || 'SAFE'}
          </div>
        </div>
      </div>
    </div>
  )
}
