import { useState } from 'react'
import {
  AlertOctagon,
  AlertTriangle,
  Camera,
  CameraOff,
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
  const [streamReady, setStreamReady] = useState(false)

  const sensors = data?.sensors || {}
  const metrics = data?.metrics || {}
  const claheOn = Boolean(sensors.show_normalized)
  const cameraActive = Boolean(sensors.camera_active) && streamReady && !streamError
  const simulated = sensors.camera_reason === 'Virtual Driver Active' || sensors.camera_reason === 'Demo sleep simulation'
  const waiting = Boolean(sensors.camera_active) && !streamError && !streamReady
  const cameraStatus = simulated ? 'Simulated CV' : cameraActive ? 'Live CV' : waiting ? 'Waiting' : 'Offline'

  function refreshFeed() {
    setStreamError(false)
    setStreamReady(false)
    setStreamNonce((n) => n + 1)
  }

  return (
    <section className="panel camera-panel" aria-labelledby="camera-title">
      <header className="panel-heading">
        <div className="panel-title">
          <span className="panel-icon"><Camera size={18} aria-hidden="true" /></span>
          <h2 id="camera-title">Driver camera</h2>
        </div>
        <span className={`camera-status ${cameraActive && !simulated ? 'is-live' : ''}`}>
          <span className="status-dot" aria-hidden="true" />
          {cameraStatus}
        </span>
      </header>

      <div className="camera-stage">
        {!streamError && (
          <img
            key={streamNonce}
            src={`/video_feed?n=${streamNonce}`}
            alt="Annotated driver camera"
            className={cameraActive ? undefined : 'invisible'}
            onError={() => setStreamError(true)}
            onLoad={() => setStreamReady(true)}
          />
        )}
        {!cameraActive && (
          <div className="camera-placeholder">
            <span aria-hidden="true"><CameraOff size={24} strokeWidth={1.65} /></span>
            <strong>{streamError ? 'Feed unavailable' : waiting ? 'Waiting for camera' : 'Camera offline'}</strong>
            <p>{data?.virtual_driver_mode ? 'Virtual driver is enabled.' : 'Connect a camera to monitor the driver.'}</p>
            {streamError && <button type="button" className="camera-retry" onClick={refreshFeed}>Retry feed</button>}
          </div>
        )}
      </div>

      <div className="camera-utilities">
        <button type="button" className="ui-button" onClick={() => onSendCommand({ action: 'toggle_normalized_view' })}
          title="Toggle CLAHE/Gamma normalized camera frame" aria-pressed={claheOn}>
          <SunMoon size={15} aria-hidden="true" /> CLAHE {claheOn ? 'on' : 'off'}
        </button>
        <button type="button" className="ui-button icon-button" onClick={refreshFeed}
          title="Refresh video stream" aria-label="Refresh video stream">
          <RefreshCw size={15} />
        </button>
      </div>
      <dl className="camera-stats">
        <div><dt>Brightness</dt><dd className="metric-val">{(metrics.brightness ?? 0).toFixed(0)}</dd></div>
        <div><dt>Blur score</dt><dd className="metric-val">{(metrics.blur_score ?? 0).toFixed(0)}</dd></div>
        <div><dt>Frame rate</dt><dd className="metric-val">{(sensors.fps ?? 0).toFixed(0)} FPS</dd></div>
      </dl>
    </section>
  )
}

export function DriverBehaviour({ data }) {
  const driver = data?.driver || {}

  return (
    <section className="panel data-panel" aria-labelledby="behaviour-title">
      <header className="data-heading">
        <h3 id="behaviour-title">Driver behaviour</h3>
        <span>{data?.calibration?.calibrated ? 'Adaptive' : 'Default'}</span>
      </header>
      <ul className="behaviour-grid">
        {BEHAVIOUR_ITEMS.map(({ key, label, icon: Icon, alertOn }) => {
          const detected = Boolean(driver[key])
          const tone = alertOn === detected ? 'danger' : detected ? 'good' : 'quiet'
          const DetectionIcon = detected ? CheckCircle2 : XCircle

          return (
            <li key={key} className={`behaviour-item tone-${tone}`}>
              <Icon size={15} aria-hidden="true" />
              <span>{label}<span className="sr-only">, {detected ? 'detected' : 'not detected'}</span></span>
              <DetectionIcon size={15} aria-hidden="true" />
            </li>
          )
        })}
      </ul>
    </section>
  )
}
