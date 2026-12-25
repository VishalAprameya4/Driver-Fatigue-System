import { useCallback, useEffect, useState } from 'react'

// A/D or arrow keys steer whenever the physical wheel (Uno + MPU6050) is offline.
export function useSteering(physical, send) {
  const [steer, setSteer] = useState(0)
  const apply = useCallback((v) => { setSteer(v); send({ action: 'set_virtual_steer', steer: v }, true) }, [send])
  useEffect(() => {
    if (physical) return
    const dir = (e) => (['a', 'A', 'ArrowLeft'].includes(e.key) ? -0.65 : ['d', 'D', 'ArrowRight'].includes(e.key) ? 0.65 : 0)
    const typing = (e) => ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)
    const down = (e) => { if (dir(e) && !typing(e) && !e.ctrlKey && !e.metaKey && !e.altKey) apply(dir(e)) }
    const up = (e) => { if (dir(e) && !typing(e)) apply(0) }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up) }
  }, [physical, apply])
  return [steer, apply]
}
