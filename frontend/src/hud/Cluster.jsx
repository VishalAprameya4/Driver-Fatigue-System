import { memo } from 'react'
import { ArrowBigLeft, ArrowBigRight, TriangleAlert } from 'lucide-react'
import { BRAKE_GAP, LANES } from '../lanes'
import { MODE, STATE } from './ui'
import CameraFeed from './CameraFeed'

const X = (x) => 12 + ((x + 5.4) / 15) * 136
const Y = (z) => 96 - z * 0.92

const LaneMap = memo(function LaneMap({ v }) {
  const tone = v.aeb_active && v.front_clearance_m < BRAKE_GAP ? 'var(--red)' : v.lka_active ? 'var(--cyan)' : '#fff'
  const lane = v.target_lane ?? v.current_lane ?? 1
  return (
    <svg viewBox="0 0 160 132" className="lanemap" role="img" aria-label={`Lane ${v.current_lane + 1}, traffic around the car`}>
      <defs>
        <linearGradient id="fadeY" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".3" stopColor="#fff" /><stop offset=".88" stopColor="#fff" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <mask id="mapMask"><rect width="160" height="132" fill="url(#fadeY)" /></mask>
      </defs>
      <g mask="url(#mapMask)">
        <rect x={X(LANES[lane]) - 15} y="0" width="30" height="132" fill={tone} opacity=".09" />
        {[-5.4, 5.4, 9.35].map((x) => <line key={x} x1={X(x)} x2={X(x)} y1="0" y2="132" stroke="#fff" strokeOpacity=".55" strokeWidth="1.4" />)}
        {[-1.8, 1.8].map((x) => <line key={x} x1={X(x)} x2={X(x)} y1="0" y2="132" stroke="#fff" strokeOpacity=".35" strokeWidth="1.2" strokeDasharray="8 9" />)}
        {(v.npc_vehicles ?? []).filter((n) => n.rel_z < 110 && n.rel_z > -42).map((n) => {
          const long = n.vehicle_type === 'truck'
          return <rect key={n.id} x={X(n.x) - 6} y={Y(n.rel_z) - (long ? 12 : 8)} width="12" height={long ? 24 : 16} rx="3.5" fill={n.braking ? 'var(--red)' : '#aeb9c0'} />
        })}
      </g>
      <g transform={`translate(${X(v.x_m ?? 0)} ${Y(0)}) rotate(${v.heading_deg ?? 0})`}><rect x="-7" y="-10" width="14" height="20" rx="4.5" fill={tone} /></g>
    </svg>
  )
})

export function SpeedCluster({ v }) {
  const blink = v.hazard_lights
  const limited = !['MANUAL', 'PARKED_SAFE', 'PARKED_STANDBY'].includes(v.control_mode)
  return (
    <div className="speed">
      <div className="speed-row">
        <strong className="num">{Math.round(v.speed_kmh ?? 0)}</strong>
        <div className="speed-side">
          <span className="unit">km/h</span>
          {limited && <span className="num target is-cap">Limit {Math.round(v.target_speed_kmh ?? 0)}</span>}
        </div>
      </div>
      <div className="mode">
        <ArrowBigLeft size={20} className={v.left_blinker || blink ? 'blinker on' : 'blinker'} aria-label={v.left_blinker ? 'Left indicator on' : undefined} />
        <span>{MODE[v.control_mode] ?? v.control_mode}</span>
        <ArrowBigRight size={20} className={v.right_blinker || blink ? 'blinker on' : 'blinker'} aria-label={v.right_blinker ? 'Right indicator on' : undefined} />
        {blink && <span className="hazard"><TriangleAlert size={16} aria-hidden="true" /> Hazards</span>}
      </div>
    </div>
  )
}

export function RoadCluster({ v }) {
  const gap = v.front_clearance_m
  const clear = !Number.isFinite(gap) || gap > 120
  return (
    <div className="road glass">
      <LaneMap v={v} />
      <dl>
        <div className={!clear && gap < BRAKE_GAP ? 'tone-red' : ''}><dt>Gap ahead</dt><dd className="num">{clear ? 'Clear' : <>{Math.round(gap)}<small>m</small></>}</dd></div>
        <div><dt>Steering</dt><dd className="num">{Math.abs(Math.round(v.steering_wheel_deg ?? 0))}°<small>{(v.steering_wheel_deg ?? 0) < -2 ? 'left' : (v.steering_wheel_deg ?? 0) > 2 ? 'right' : ''}</small></dd></div>
        <div><dt>Lane</dt><dd className="num">{v.current_lane >= 3 ? 'Shoulder' : (v.current_lane ?? 0) + 1}</dd></div>
      </dl>
    </div>
  )
}

export function DriverCluster({ data, onOpen }) {
  const st = STATE[data.driver_state] ?? STATE.NO_DRIVER
  const m = data.metrics ?? {}
  const score = Math.round(data.fatigue_score ?? 0)
  const eyes = data.driver?.face_detected ? (data.driver.eyes_closed ? 'Closed' : 'Open') : '–'
  return (
    <div className={`driver glass tone-${st.tone}`}>
      <CameraFeed data={data} />
      <button type="button" className="driver-body" onClick={onOpen} aria-label="Open driver details">
        <span className="score"><strong className="num">{score}</strong><span className="score-txt"><b>{st.label}</b><span>Fatigue out of 100</span></span></span>
        <span className="score-bar"><i style={{ transform: `scaleX(${Math.min(1, score / 100)})` }} /></span>
        <span className="mini">
          <span><em>Eyes</em><b className={eyes === 'Closed' ? 'bad' : ''}>{eyes}</b></span>
          <span><em>Eyes shut, 60 s</em><b className="num">{(m.perclos ?? 0).toFixed(0)}%</b></span>
          <span><em>Blinks</em><b className="num">{(m.blink_rate ?? 0).toFixed(0)}/min</b></span>
        </span>
      </button>
    </div>
  )
}
