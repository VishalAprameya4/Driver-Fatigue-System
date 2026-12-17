import { Activity, BellRing, Camera, Cpu, Eye, Layers, Radio } from 'lucide-react'

function HealthTile({ label, ok, warn = false, sub, icon: Icon }) {
  const color = ok ? '#10715a' : warn ? '#8a5a11' : '#ae293b'
  return (
    <div className="health-item">
      <div className="flex items-center gap-2 min-w-0">
        <Icon className="w-4 h-4 flex-shrink-0" style={{ color }} />
        <div className="min-w-0">
          <div className="health-name">{label}</div>
          <div className="health-detail">{sub}</div>
        </div>
      </div>
      <span
        className="health-status"
        style={{ color, background: `${color}13` }}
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
    <section className="panel data-panel" aria-labelledby="hardware-title">
      <header className="data-heading">
        <h3 id="hardware-title">Hardware health</h3>
        <span className="metric-val">Port {s.port_name || '—'}</span>
      </header>

      <div className="health-grid">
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
        {s.ir_present != null && (
          <HealthTile
            label="IR Consensus"
            ok={irOk}
            warn={Boolean(s.ir_fault)}
            sub={s.ir_present ? 'Seat Active' : s.ir_fault ? 'Vision Override' : 'Vacant'}
            icon={Eye}
          />
        )}
      </div>

      {/* Latency & Buzzer Strip */}
      <div className="hardware-stats">
        <div >
          <div className="hardware-label">
            <Activity className="w-3 h-3" />
            <span>CV Proc</span>
          </div>
          <div className="metric-val hardware-number">
            {lat.cv_ms != null ? `${lat.cv_ms.toFixed(1)} ms` : '--'}
          </div>
        </div>
        <div >
          <div className="hardware-label">
            <Radio className="w-3 h-3" />
            <span>Uno RTT</span>
          </div>
          <div className="metric-val hardware-number">
            {lat.serial_rtt_ms != null ? `${lat.serial_rtt_ms.toFixed(1)} ms` : '--'}
          </div>
        </div>
        <div >
          <div className="hardware-label">
            <BellRing className="w-3 h-3" />
            <span>Buzzer</span>
          </div>
          <div className="metric-val hardware-number">
            {s.buzzer_mode || 'SAFE'}
          </div>
        </div>
      </div>
    </section>
  )
}
