import { useEffect, useState } from 'react'
import {
  Activity,
  AudioLines,
  ClipboardList,
  Clock,
  FileDown,
  LayoutDashboard,
  List,
  PhoneCall,
  RotateCcw,
  Sliders,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react'

const SECTIONS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'driver-signals', label: 'Driver signals', icon: AudioLines },
  { id: 'trip-activity', label: 'Trip activity', icon: List },
]

function formatDuration(sec = 0) {
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':')
}

export default function Header({
  data,
  wsConnected,
  muted,
  onToggleMute,
  onOpenCalibration,
  onOpenQuestionnaire,
  onOpenTripModal,
  onOpenSosConfig,
  onResetTrip,
}) {
  const [now, setNow] = useState(new Date())
  const [section, setSection] = useState(() => window.location.hash.slice(1) || 'overview')

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    const syncSection = () => setSection(window.location.hash.slice(1) || 'overview')
    window.addEventListener('hashchange', syncSection)
    return () => {
      clearInterval(timer)
      window.removeEventListener('hashchange', syncSection)
    }
  }, [])

  return (
    <>
      <aside className="dashboard-rail">
        <a className="dashboard-brand" href="#overview">
          <div className="brand-mark"><Activity size={23} /></div>
          <span><strong>SEE <small>CPS</small></strong><span>Driver Safety System</span></span>
        </a>

        <nav className="rail-group" aria-label="Dashboard">
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <a key={id} href={`#${id}`} className="rail-item" aria-current={section === id ? 'location' : undefined}>
              <Icon size={17} aria-hidden="true" /> {label}
            </a>
          ))}
        </nav>

        <div className="rail-group rail-tools" role="group" aria-label="Session tools">
          <h2>Session tools</h2>
          <button type="button" className="rail-item" onClick={onOpenCalibration}>
            <Sliders size={17} aria-hidden="true" /> Calibrate
          </button>
          <button type="button" className="rail-item" onClick={onOpenQuestionnaire}>
            <ClipboardList size={17} aria-hidden="true" /> KSS <span className="rail-value">{data?.questionnaire?.kss ?? 3}/9</span>
          </button>
          <button type="button" className="rail-item" onClick={onOpenTripModal}>
            <FileDown size={17} aria-hidden="true" /> Black box
          </button>
          <button type="button" className="rail-item" onClick={onOpenSosConfig}>
            <PhoneCall size={17} aria-hidden="true" /> SOS setup
          </button>
        </div>

        <div className={`rail-status ${wsConnected ? 'is-connected' : ''}`} role="status">
          <span className="status-dot" aria-hidden="true" />
          <div>
            <strong>{wsConnected ? 'Telemetry connected' : 'Reconnecting'}</strong>
            <span>WebSocket</span>
          </div>
        </div>
      </aside>

      <header className="dashboard-top">
        <div>
          <h1>Driver safety</h1>
        </div>
        <div className="session-toolbar">
          <div className="session-times">
            <div title="Local time">
              <Clock size={15} aria-hidden="true" />
              <span className="metric-val">{now.toLocaleTimeString('en-IN', { hour12: false })}</span>
            </div>
            <div title="Trip duration">
              <Timer size={15} aria-hidden="true" />
              <span className="metric-val">{formatDuration(data?.trip_duration_s ?? 0)}</span>
            </div>
          </div>
          <button type="button" className="ui-button icon-button" onClick={onToggleMute}
            aria-label={muted ? 'Unmute voice alerts' : 'Mute voice alerts'}
            title={muted ? 'Unmute voice alerts' : 'Mute voice alerts'}>
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <button type="button" className="ui-button icon-button" onClick={onResetTrip} aria-label="Reset trip" title="Reset trip">
            <RotateCcw size={17} />
          </button>
        </div>
      </header>
    </>
  )
}
