import { useEffect, useState } from 'react'
import { CameraOff } from 'lucide-react'

export const refreshCamera = () => window.dispatchEvent(new Event('camera:refresh'))

export default function CameraFeed({ data }) {
  const [nonce, setNonce] = useState(0)
  const [error, setError] = useState(false)
  const [ready, setReady] = useState(false)
  const s = data.sensors ?? {}
  const simulated = s.camera_reason === 'Virtual Driver Active' || s.camera_reason === 'Demo sleep simulation'
  const showing = Boolean(s.camera_active) && ready && !error

  useEffect(() => {
    const again = () => { setError(false); setReady(false); setNonce((n) => n + 1) }
    window.addEventListener('camera:refresh', again)
    return () => window.removeEventListener('camera:refresh', again)
  }, [])

  return (
    <div className="cam">
      {!error && <img key={nonce} src={`/video_feed?n=${nonce}`} alt="Driver camera" className={showing ? '' : 'is-hidden'} onError={() => setError(true)} onLoad={() => setReady(true)} />}
      {!showing && (
        <div className="cam-off">
          <CameraOff size={20} aria-hidden="true" />
          <span>{s.camera_active && !error ? 'Starting camera' : 'Camera off'}</span>
          {error && <button type="button" onClick={refreshCamera}>Retry</button>}
        </div>
      )}
      <span className={`cam-tag ${showing && !simulated ? 'live' : ''}`}>{simulated ? 'Simulated driver' : showing ? 'Live' : 'Offline'}</span>
    </div>
  )
}
