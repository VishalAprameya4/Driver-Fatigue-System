import { useEffect, useState } from 'react'
import { AlertTriangle, BedDouble, Compass, Gamepad2, RefreshCw, Truck, UserCheck } from 'lucide-react'

export default function SimControlBar({ data, onSendCommand }) {
  const [virtualSteer, setVirtualSteer] = useState(0)
  const sensors = data?.sensors || {}
  const unoConnected = Boolean(sensors.uno_connected && sensors.mpu_healthy)
  const demoSleep = Boolean(data?.demo_sleep_override)
  const virtualDriver = Boolean(data?.virtual_driver_mode)

  // Keyboard A/D virtual steering fallback when Uno/MPU is offline
  useEffect(() => {
    if (unoConnected) return
    const handleKeyDown = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return
      if (e.key === 'a' || e.key === 'A' || e.key === 'ArrowLeft') {
        setVirtualSteer(-0.65)
        onSendCommand({ action: 'set_virtual_steer', steer: -0.65 }, true)
      } else if (e.key === 'd' || e.key === 'D' || e.key === 'ArrowRight') {
        setVirtualSteer(0.65)
        onSendCommand({ action: 'set_virtual_steer', steer: 0.65 }, true)
      }
    }
    const handleKeyUp = (e) => {
      if (['a', 'A', 'd', 'D', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        setVirtualSteer(0)
        onSendCommand({ action: 'set_virtual_steer', steer: 0.0 }, true)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp)
    }
  }, [unoConnected, onSendCommand])

  return (
    <section className="panel controls-panel" aria-labelledby="sim-controls-title">
      <header className="panel-heading">
        <div className="panel-title">
          <span className="panel-icon"><Gamepad2 size={18} aria-hidden="true" /></span>
          <h2 id="sim-controls-title">Simulation controls</h2>
        </div>
      </header>

      <div className="control-groups">
        <div className="control-group" role="group" aria-label="Driver scenarios">
          <span className="control-label">Driver scenarios</span>
          <div className="control-buttons">
            <button type="button" aria-pressed={demoSleep}
              onClick={() => onSendCommand({ action: 'set_demo_sleep', enabled: !demoSleep })}
              className={`ui-button control-primary ${demoSleep ? 'control-stop' : ''}`}>
              <BedDouble size={16} aria-hidden="true" />
              {demoSleep ? 'Stop sleep demo' : 'Simulate driver sleep'}
            </button>
            <button type="button" aria-pressed={virtualDriver}
              onClick={() => onSendCommand({ action: 'set_virtual_driver', enabled: !virtualDriver })}
              title="Supplies virtual awake eyes when testing without a webcam" className="ui-button">
              <UserCheck size={16} aria-hidden="true" />
              {virtualDriver ? 'Virtual driver on' : 'No-cam driver'}
            </button>
          </div>
        </div>

        <div className="control-group" role="group" aria-label="Traffic scenarios">
          <span className="control-label">Traffic scenarios</span>
          <div className="control-buttons">
            <button type="button" className="ui-button"
              onClick={() => onSendCommand({ action: 'spawn_traffic_scenario', scenario: 'right_lane_blocker' })}>
              <Truck size={16} aria-hidden="true" /> Right-lane blocker
            </button>
            <button type="button" className="ui-button"
              onClick={() => onSendCommand({ action: 'spawn_traffic_scenario', scenario: 'slow_ahead' })}>
              <AlertTriangle size={16} aria-hidden="true" /> Slow ahead (AEB)
            </button>
            <button type="button" className="ui-button"
              onClick={() => onSendCommand({ action: 'spawn_traffic_scenario', scenario: 'clear_traffic' })}>
              <RefreshCw size={15} aria-hidden="true" /> Reset traffic
            </button>
          </div>
        </div>
      </div>

      <div className="steering-controls" role="group" aria-label="Steering input">
        <span className="control-label"><Compass size={16} aria-hidden="true" /> Steering input</span>
        {unoConnected ? (
          <span className="text-good">Physical MPU6050 steering active</span>
        ) : (
          <>
            <div className="steering-buttons">
              <button type="button" className="ui-button icon-button" aria-label="Steer left" onClick={() => {
                setVirtualSteer(-0.6)
                onSendCommand({ action: 'set_virtual_steer', steer: -0.6 }, true)
              }}>L</button>
              <input
                type="range"
                aria-label="Virtual steering"
                min="-1"
                max="1"
                step="0.05"
                value={virtualSteer}
                onChange={(e) => {
                  const v = parseFloat(e.target.value)
                  setVirtualSteer(v)
                  onSendCommand({ action: 'set_virtual_steer', steer: v }, true)
                }}
              />
              <button type="button" className="ui-button icon-button" aria-label="Steer right" onClick={() => {
                setVirtualSteer(0.6)
                onSendCommand({ action: 'set_virtual_steer', steer: 0.6 }, true)
              }}>R</button>
              <button type="button" className="ui-button" onClick={() => {
                setVirtualSteer(0)
                onSendCommand({ action: 'set_virtual_steer', steer: 0 }, true)
              }}>Center</button>
            </div>
            <span className="steering-keys"><kbd>A</kbd> <kbd>D</kbd> or arrow keys</span>
          </>
        )}
      </div>
    </section>
  )
}
