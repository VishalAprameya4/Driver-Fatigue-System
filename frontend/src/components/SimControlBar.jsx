import { useEffect, useState } from 'react'
import { AlertTriangle, BedDouble, Car, Compass, RefreshCw, Truck, UserCheck } from 'lucide-react'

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
    <div className="glass-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
      {/* Left: Traffic & CPS Demo Scenarios */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] uppercase tracking-widest text-cyan-400 font-semibold mr-1">
          HIL Simulation Controls
        </span>

        <button
          onClick={() => onSendCommand({ action: 'set_demo_sleep', enabled: !demoSleep })}
          className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-all ${
            demoSleep
              ? 'bg-red-500/25 border-red-400 text-red-200 shadow-lg shadow-red-500/20'
              : 'bg-white/5 border-white/15 text-text-secondary hover:text-text-primary hover:bg-white/10'
          }`}
        >
          <BedDouble className="w-3.5 h-3.5" />
          <span>{demoSleep ? 'Stop Sleep Demo' : 'Simulate Driver Sleep'}</span>
        </button>

        <button
          onClick={() => onSendCommand({ action: 'set_virtual_driver', enabled: !virtualDriver })}
          title="Supplies virtual awake eyes when testing without a webcam"
          className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-all ${
            virtualDriver
              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
              : 'bg-white/5 border-white/15 text-text-secondary hover:text-text-primary hover:bg-white/10'
          }`}
        >
          <UserCheck className="w-3.5 h-3.5" />
          <span>{virtualDriver ? 'Virtual Driver ON' : 'No-Cam Driver'}</span>
        </button>

        <button
          onClick={() => onSendCommand({ action: 'spawn_traffic_scenario', scenario: 'right_lane_blocker' })}
          className="px-2.5 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/30 text-xs text-amber-200 flex items-center gap-1.5"
        >
          <Truck className="w-3.5 h-3.5" />
          <span>Right-Lane Blocker</span>
        </button>

        <button
          onClick={() => onSendCommand({ action: 'spawn_traffic_scenario', scenario: 'slow_ahead' })}
          className="px-2.5 py-1.5 rounded-lg bg-orange-500/10 hover:bg-orange-500/20 border border-orange-400/30 text-xs text-orange-200 flex items-center gap-1.5"
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>Slow Ahead (AEB)</span>
        </button>

        <button
          onClick={() => onSendCommand({ action: 'spawn_traffic_scenario', scenario: 'clear_traffic' })}
          className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs text-text-secondary flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Reset Traffic</span>
        </button>
      </div>

      {/* Right: Physical Steering Status / Virtual Test Fallback */}
      <div className="flex items-center gap-2">
        {unoConnected ? (
          <div className="px-3 py-1 rounded-lg bg-safe/10 border border-safe/30 text-[11px] text-safe flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5" />
            <span>Physical MPU6050 Steering Active</span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 bg-white/[0.03] border border-white/10 rounded-lg px-2.5 py-1">
            <Car className="w-3.5 h-3.5 text-purple-400" />
            <span className="text-[10px] text-text-muted uppercase tracking-wider">Test Steer:</span>
            <button
              onClick={() => {
                setVirtualSteer(-0.6)
                onSendCommand({ action: 'set_virtual_steer', steer: -0.6 }, true)
              }}
              className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-text-secondary"
            >
              L
            </button>
            <input
              type="range"
              min="-1"
              max="1"
              step="0.05"
              value={virtualSteer}
              onChange={(e) => {
                const v = parseFloat(e.target.value)
                setVirtualSteer(v)
                onSendCommand({ action: 'set_virtual_steer', steer: v }, true)
              }}
              className="w-20 accent-cyan-400 cursor-pointer"
            />
            <button
              onClick={() => {
                setVirtualSteer(0.6)
                onSendCommand({ action: 'set_virtual_steer', steer: 0.6 }, true)
              }}
              className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-text-secondary"
            >
              R
            </button>
            <button
              onClick={() => {
                setVirtualSteer(0)
                onSendCommand({ action: 'set_virtual_steer', steer: 0 }, true)
              }}
              className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300"
            >
              Center
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
