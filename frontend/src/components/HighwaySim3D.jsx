import { useMemo, useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Environment, Lightformer, Sky } from '@react-three/drei'
import * as THREE from 'three'
import {
  AlertOctagon,
  Camera,
  Compass,
  Gauge,
  Radio,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'

const LANE_CENTERS = [-3.6, 0.0, 3.6, 7.4]

const MODE_BADGE = {
  PARKED_STANDBY:   { label: 'STANDBY (NO DRIVER)', color: '#cbd5e1', bg: 'rgba(15,23,42,0.85)' },
  MANUAL:           { label: 'MANUAL CONTROL',      color: '#00FF87', bg: 'rgba(6,40,28,0.86)' },
  ASSISTED_LKA:     { label: 'ASSISTED (LKA + CAP)',color: '#FB923C', bg: 'rgba(55,25,8,0.88)' },
  AUTONOMOUS_BRAKE: { label: 'AUTONOMOUS BRAKING',  color: '#F87171', bg: 'rgba(60,12,16,0.90)' },
  SAFE_PARK_SCAN:   { label: 'SAFE-PARK: YIELDING', color: '#F87171', bg: 'rgba(70,12,16,0.92)' },
  SAFE_PARK_MERGE:  { label: 'SAFE-PARK: MERGING',  color: '#FBBF24', bg: 'rgba(55,34,6,0.92)' },
  PARKED_SAFE:      { label: 'SAFELY PARKED',       color: '#34D399', bg: 'rgba(6,50,34,0.92)' },
  DEGRADED_ASSIST:  { label: 'DEGRADED ASSIST',     color: '#C084FC', bg: 'rgba(42,16,65,0.90)' },
}

// ── Procedural Canvas Textures (zero external asset failures) ─────────────────
function createAsphaltTexture() {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 512
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#363c46'
  ctx.fillRect(0, 0, 512, 512)

  // Subtle tire-wear bands across 3 lanes
  const bands = [85, 256, 427]
  bands.forEach((bx) => {
    const g = ctx.createLinearGradient(bx - 42, 0, bx + 42, 0)
    g.addColorStop(0, 'rgba(20,24,30,0)')
    g.addColorStop(0.5, 'rgba(18,22,28,0.34)')
    g.addColorStop(1, 'rgba(20,24,30,0)')
    ctx.fillStyle = g
    ctx.fillRect(bx - 42, 0, 84, 512)
  })

  // Aggregate stone speckle
  for (let i = 0; i < 6500; i++) {
    const x = (i * 73) % 512
    const y = (i * 199 + (i % 17) * 29) % 512
    const v = 42 + (i % 45)
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`
    ctx.fillRect(x, y, 2, 2)
  }

  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(1, 22)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function createShoulderTexture() {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 512
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#47505e'
  ctx.fillRect(0, 0, 256, 512)

  for (let i = 0; i < 2400; i++) {
    const x = (i * 53) % 256
    const y = (i * 149) % 512
    const v = 60 + (i % 34)
    ctx.fillStyle = `rgb(${v},${v + 4},${v + 8})`
    ctx.fillRect(x, y, 2, 2)
  }

  // Diagonal amber shoulder warning chevrons
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)'
  ctx.lineWidth = 10
  for (let y = -128; y < 640; y += 64) {
    ctx.beginPath()
    ctx.moveTo(28, y)
    ctx.lineTo(226, y + 48)
    ctx.stroke()
  }

  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(1, 22)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function createGrassTexture() {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 256
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#4d7c2b'
  ctx.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 3800; i++) {
    const x = (i * 61) % 256
    const y = (i * 173) % 256
    const g = 98 + (i % 46)
    ctx.fillStyle = `rgb(${Math.floor(g * 0.58)},${g},${Math.floor(g * 0.34)})`
    ctx.fillRect(x, y, 3, 3)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(16, 40)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function createGantrySignTexture() {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 220
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#065f46'
  ctx.fillRect(0, 0, 1024, 220)
  ctx.strokeStyle = '#ecfdf5'
  ctx.lineWidth = 10
  ctx.strokeRect(10, 10, 1004, 200)

  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 46px Inter, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('NH-48 SMART CPS EXPRESSWAY', 512, 86)

  ctx.fillStyle = '#fde68a'
  ctx.font = 'bold 34px Inter, sans-serif'
  ctx.fillText('3 DRIVING LANES   |   EMERGENCY SHOULDER PARKING  ->', 512, 154)

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

// ── Sculpted Automotive ExtrudeGeometry Builders ─────────────────────────────
// Convention: Shape +X -> Front (-Z after rotateY(+PI/2)), Shape +Y -> Up (+Y)
function buildExtrudedProfile(points, width, bevel = 0.08) {
  const shape = new THREE.Shape()
  shape.moveTo(points[0][0], points[0][1])
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1])
  }
  shape.closePath()
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: 4,
    curveSegments: 8,
  })
  geom.translate(0, 0, -width / 2)
  geom.rotateY(Math.PI / 2)
  geom.computeVertexNormals()
  return geom
}

function useVehicleGeometries() {
  return useMemo(() => {
    // Sleek sedan body silhouette
    const sedanBody = buildExtrudedProfile(
      [
        [-2.18, 0.24],
        [-2.24, 0.56],
        [-2.08, 0.84],
        [-1.42, 0.90],
        [-0.78, 1.38],
        [0.42, 1.40],
        [1.08, 0.90],
        [2.04, 0.75],
        [2.24, 0.52],
        [2.16, 0.22],
        [1.62, 0.22],
        [1.46, 0.44],
        [0.98, 0.44],
        [0.84, 0.22],
        [-0.96, 0.22],
        [-1.12, 0.44],
        [-1.60, 0.44],
        [-1.74, 0.22],
      ],
      1.74,
      0.09
    )

    // Tinted glasshouse slightly wider along X in cabin upper half so side/front/rear windows show crisply
    const sedanGlass = buildExtrudedProfile(
      [
        [-1.30, 0.92],
        [-0.75, 1.34],
        [0.39, 1.36],
        [1.02, 0.92],
      ],
      1.78,
      0.03
    )

    // SUV sculpted 2-box profile
    const suvBody = buildExtrudedProfile(
      [
        [-2.22, 0.28],
        [-2.26, 0.72],
        [-2.10, 1.56],
        [-0.70, 1.64],
        [0.46, 1.62],
        [1.10, 1.08],
        [2.08, 0.94],
        [2.26, 0.64],
        [2.18, 0.28],
        [1.66, 0.28],
        [1.48, 0.52],
        [0.98, 0.52],
        [0.82, 0.28],
        [-0.96, 0.28],
        [-1.14, 0.52],
        [-1.66, 0.52],
        [-1.80, 0.28],
      ],
      1.86,
      0.09
    )

    const suvGlass = buildExtrudedProfile(
      [
        [-2.04, 1.06],
        [-1.94, 1.50],
        [0.42, 1.56],
        [1.04, 1.06],
      ],
      1.90,
      0.03
    )

    // Truck cabover silhouette (positioned forward)
    const truckCab = buildExtrudedProfile(
      [
        [1.10, 0.35],
        [1.10, 2.38],
        [2.22, 2.38],
        [2.54, 1.55],
        [2.64, 0.95],
        [2.60, 0.38],
        [2.05, 0.38],
        [1.90, 0.65],
        [1.40, 0.65],
        [1.26, 0.35],
      ],
      2.12,
      0.08
    )

    const truckGlass = buildExtrudedProfile(
      [
        [1.40, 1.55],
        [1.40, 2.24],
        [2.20, 2.24],
        [2.48, 1.55],
      ],
      2.16,
      0.02
    )

    return { sedanBody, sedanGlass, suvBody, suvGlass, truckCab, truckGlass }
  }, [])
}

function AlloyWheel({ radius = 0.37, width = 0.26, wheelRef }) {
  return (
    <group ref={wheelRef}>
      {/* Rubber tire */}
      <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[radius, radius, width, 24]} />
        <meshStandardMaterial color="#18181b" roughness={0.85} metalness={0.1} />
      </mesh>
      {/* Metallic alloy barrel */}
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[radius * 0.64, radius * 0.64, width + 0.015, 20]} />
        <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.22} />
      </mesh>
      {/* Spokes on outer side */}
      {[0, 1, 2, 3, 4].map((s) => (
        <mesh key={s} rotation={[(s * Math.PI * 2) / 5, 0, 0]}>
          <boxGeometry args={[width + 0.025, radius * 1.12, 0.06]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.9} roughness={0.2} />
        </mesh>
      ))}
      {/* Center cap */}
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[radius * 0.2, radius * 0.2, width + 0.035, 12]} />
        <meshStandardMaterial color="#0ea5e9" metalness={0.8} roughness={0.2} />
      </mesh>
    </group>
  )
}

// ── Daylight Scenery & Highway Environment ────────────────────────────────────
function RoadsideTree({ x, z, variant, scale = 1 }) {
  if (variant === 'pine') {
    return (
      <group position={[x, 0, z]} scale={scale}>
        <mesh position={[0, 1.2, 0]} castShadow>
          <cylinderGeometry args={[0.16, 0.26, 2.4, 8]} />
          <meshStandardMaterial color="#5c3a21" roughness={0.9} />
        </mesh>
        <mesh position={[0, 3.0, 0]} castShadow>
          <coneGeometry args={[1.65, 2.8, 9]} />
          <meshStandardMaterial color="#1f5c28" roughness={0.85} />
        </mesh>
        <mesh position={[0, 4.4, 0]} castShadow>
          <coneGeometry args={[1.25, 2.4, 9]} />
          <meshStandardMaterial color="#2a7433" roughness={0.85} />
        </mesh>
        <mesh position={[0, 5.6, 0]} castShadow>
          <coneGeometry args={[0.8, 1.8, 9]} />
          <meshStandardMaterial color="#348a3f" roughness={0.85} />
        </mesh>
      </group>
    )
  }

  return (
    <group position={[x, 0, z]} scale={scale}>
      <mesh position={[0, 1.5, 0]} castShadow>
        <cylinderGeometry args={[0.18, 0.28, 3.0, 8]} />
        <meshStandardMaterial color="#6b4423" roughness={0.9} />
      </mesh>
      <mesh position={[0, 3.6, 0]} castShadow>
        <dodecahedronGeometry args={[1.65, 1]} />
        <meshStandardMaterial color="#2f7d32" roughness={0.85} />
      </mesh>
      <mesh position={[0.7, 3.1, 0.5]} castShadow>
        <dodecahedronGeometry args={[1.05, 1]} />
        <meshStandardMaterial color="#3f9142" roughness={0.85} />
      </mesh>
      <mesh position={[-0.65, 3.2, -0.45]} castShadow>
        <dodecahedronGeometry args={[1.1, 1]} />
        <meshStandardMaterial color="#256628" roughness={0.85} />
      </mesh>
    </group>
  )
}

function DaylightHighway({ telemetryRef }) {
  const roadTex = useMemo(() => createAsphaltTexture(), [])
  const shoulderTex = useMemo(() => createShoulderTexture(), [])
  const grassTex = useMemo(() => createGrassTexture(), [])
  const signTex = useMemo(() => createGantrySignTexture(), [])

  const dashesRef = useRef([])
  const sceneryRef = useRef([])
  const gantriesRef = useRef([])
  const scrollDistRef = useRef(0)

  const dashZ = useMemo(() => Array.from({ length: 24 }, (_, i) => -180 + i * 9), [])
  const scenerySlots = useMemo(
    () =>
      Array.from({ length: 18 }, (_, i) => ({
        z0: -180 + i * 12,
        leftVariant: i % 2 === 0 ? 'pine' : 'oak',
        rightVariant: i % 3 === 0 ? 'oak' : 'pine',
        leftScale: 0.9 + (i % 4) * 0.14,
        rightScale: 0.85 + ((i + 2) % 4) * 0.15,
      })),
    []
  )
  const gantryZ = useMemo(() => [-140, -20], [])

  useFrame((_, delta) => {
    const speedMps = (telemetryRef.current.vehicle?.speed_kmh || 0) / 3.6
    const ds = speedMps * delta
    scrollDistRef.current += ds

    // Scroll textures cleanly
    roadTex.offset.y = -(scrollDistRef.current / 10.5)
    shoulderTex.offset.y = -(scrollDistRef.current / 10.5)
    grassTex.offset.y = -(scrollDistRef.current / 5.5)

    // Scroll lane dash marks
    const dashOff = scrollDistRef.current % 9
    dashesRef.current.forEach((grp, idx) => {
      if (grp) grp.position.z = dashZ[idx] + dashOff
    })

    // Scroll trees, bushes & guardrail posts (wrap every 216m)
    const span = 216
    scenerySlots.forEach((slot, idx) => {
      const grp = sceneryRef.current[idx]
      if (!grp) return
      let z = ((slot.z0 + scrollDistRef.current) % span)
      if (z < -180) z += span
      if (z > 36) z -= span
      grp.position.z = z
    })

    // Scroll overhead highway sign gantries (wrap every 240m)
    const gSpan = 240
    gantryZ.forEach((z0, idx) => {
      const grp = gantriesRef.current[idx]
      if (!grp) return
      let z = (z0 + scrollDistRef.current) % gSpan
      if (z < -200) z += gSpan
      if (z > 40) z -= gSpan
      grp.position.z = z
    })
  })

  return (
    <group>
      {/* Rolling Countryside Terrain */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[2, -0.05, -70]} receiveShadow>
        <planeGeometry args={[220, 320]} />
        <meshStandardMaterial map={grassTex} roughness={0.95} />
      </mesh>

      {/* Distant Rolling Green Hills on Left & Right Horizon */}
      <mesh position={[-42, 4, -85]} scale={[1.2, 0.35, 3.2]}>
        <sphereGeometry args={[18, 16, 12]} />
        <meshStandardMaterial color="#3b6e28" roughness={1} />
      </mesh>
      <mesh position={[48, 5, -95]} scale={[1.4, 0.42, 3.5]}>
        <sphereGeometry args={[20, 16, 12]} />
        <meshStandardMaterial color="#346223" roughness={1} />
      </mesh>

      {/* Main 3-Lane Asphalt Carriageway (-5.4 to +5.4) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -70]} receiveShadow>
        <planeGeometry args={[10.8, 300]} />
        <meshStandardMaterial map={roadTex} roughness={0.82} metalness={0.05} />
      </mesh>

      {/* Paved Emergency Roadside Shoulder (+5.4 to +9.6) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[7.5, 0.005, -70]} receiveShadow>
        <planeGeometry args={[4.2, 300]} />
        <meshStandardMaterial map={shoulderTex} roughness={0.88} />
      </mesh>

      {/* Gravel Road Berm along edges */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-6.4, -0.015, -70]} receiveShadow>
        <planeGeometry args={[2.0, 300]} />
        <meshStandardMaterial color="#78716c" roughness={1} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[10.6, -0.015, -70]} receiveShadow>
        <planeGeometry args={[2.0, 300]} />
        <meshStandardMaterial color="#78716c" roughness={1} />
      </mesh>

      {/* Solid Road Edge Lines */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-5.2, 0.014, -70]}>
        <planeGeometry args={[0.18, 300]} />
        <meshBasicMaterial color="#f8fafc" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[5.4, 0.016, -70]}>
        <planeGeometry args={[0.20, 300]} />
        <meshBasicMaterial color="#fbbf24" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[9.45, 0.014, -70]}>
        <planeGeometry args={[0.16, 300]} />
        <meshBasicMaterial color="#f1f5f9" />
      </mesh>

      {/* Left Concrete Jersey Median Barrier */}
      <mesh position={[-5.95, 0.45, -70]} castShadow receiveShadow>
        <boxGeometry args={[0.55, 0.9, 300]} />
        <meshStandardMaterial color="#94a3b8" roughness={0.9} />
      </mesh>

      {/* Right Steel W-Beam Guardrail */}
      <mesh position={[9.95, 0.58, -70]} castShadow>
        <boxGeometry args={[0.14, 0.34, 300]} />
        <meshStandardMaterial color="#cbd5e1" metalness={0.65} roughness={0.35} />
      </mesh>

      {/* Scrolling Dashed Lane Dividers + Raised Shoulder Rumble Strips */}
      {dashZ.map((z, i) => (
        <group key={`dl-${i}`} ref={(el) => (dashesRef.current[i] = el)} position={[0, 0.016, z]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-1.8, 0, 0]}>
            <planeGeometry args={[0.16, 4.0]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[1.8, 0, 0]}>
            <planeGeometry args={[0.16, 4.0]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
          {/* Physical rumble bump along shoulder border */}
          <mesh position={[5.4, 0.02, 0]}>
            <boxGeometry args={[0.28, 0.04, 0.6]} />
            <meshStandardMaterial color="#f59e0b" roughness={0.7} />
          </mesh>
        </group>
      ))}

      {/* Scrolling Trees, Bushes, Guardrail Posts & Delineators */}
      {scenerySlots.map((slot, i) => (
        <group key={`sc-${i}`} ref={(el) => (sceneryRef.current[i] = el)} position={[0, 0, slot.z0]}>
          {/* Guardrail post + orange reflector */}
          <mesh position={[10.05, 0.42, 0]} castShadow>
            <boxGeometry args={[0.14, 0.85, 0.14]} />
            <meshStandardMaterial color="#475569" metalness={0.5} />
          </mesh>
          <mesh position={[9.88, 0.62, 0]}>
            <boxGeometry args={[0.04, 0.12, 0.08]} />
            <meshBasicMaterial color="#fb923c" />
          </mesh>
          {/* Left median reflector */}
          <mesh position={[-5.67, 0.72, 0]}>
            <boxGeometry args={[0.04, 0.12, 0.08]} />
            <meshBasicMaterial color="#fde047" />
          </mesh>

          {/* Left & Right Roadside Trees */}
          <RoadsideTree x={-10.5 - (i % 3) * 2.8} z={0} variant={slot.leftVariant} scale={slot.leftScale} />
          <RoadsideTree x={14.2 + ((i + 1) % 3) * 3.0} z={4} variant={slot.rightVariant} scale={slot.rightScale} />

          {/* Roadside Shrubs */}
          <mesh position={[-8.1, 0.45, 5]} castShadow>
            <dodecahedronGeometry args={[0.65, 1]} />
            <meshStandardMaterial color="#4d7c0f" roughness={0.9} />
          </mesh>
          <mesh position={[12.2, 0.45, 2]} castShadow>
            <dodecahedronGeometry args={[0.7, 1]} />
            <meshStandardMaterial color="#3f6212" roughness={0.9} />
          </mesh>
        </group>
      ))}

      {/* Scrolling Overhead Highway Truss Sign Gantries */}
      {gantryZ.map((z, i) => (
        <group key={`gan-${i}`} ref={(el) => (gantriesRef.current[i] = el)} position={[0, 0, z]}>
          <mesh position={[-6.1, 3.6, 0]} castShadow>
            <cylinderGeometry args={[0.18, 0.22, 7.2, 10]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.7} roughness={0.3} />
          </mesh>
          <mesh position={[10.2, 3.6, 0]} castShadow>
            <cylinderGeometry args={[0.18, 0.22, 7.2, 10]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.7} roughness={0.3} />
          </mesh>
          <mesh position={[2.05, 6.85, 0]} castShadow>
            <boxGeometry args={[16.8, 0.28, 0.32]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.75} roughness={0.28} />
          </mesh>
          {/* Green Highway Signboard */}
          <mesh position={[2.05, 6.45, 0.22]}>
            <boxGeometry args={[10.8, 2.1, 0.14]} />
            <meshStandardMaterial map={signTex} roughness={0.5} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

// ── Sculpted Ego Autonomous Safety Sedan ─────────────────────────────────────
function EgoCar({ telemetryRef, geos }) {
  const carRef = useRef()
  const wheelRefs = useRef([])
  const frontPivotRefs = useRef([])
  const blinkerLeftRef = useRef()
  const blinkerRightRef = useRef()
  const brakeLightRef = useRef()
  const radarFrontRef = useRef()
  const radarRightRef = useRef()
  const shoulderPadRef = useRef()
  const lkaGuidesRef = useRef()

  const smoothXRef = useRef(0)
  const smoothHeadingRef = useRef(0)
  const wheelSpinRef = useRef(0)

  useFrame((state, delta) => {
    const v = telemetryRef.current.vehicle
    if (!v || !carRef.current) return

    const alpha = Math.min(1, delta * 14)
    smoothXRef.current = THREE.MathUtils.lerp(smoothXRef.current, v.x_m || 0, alpha)
    smoothHeadingRef.current = THREE.MathUtils.lerp(smoothHeadingRef.current, v.heading_deg || 0, alpha)

    carRef.current.position.x = smoothXRef.current
    carRef.current.rotation.y = -THREE.MathUtils.degToRad(smoothHeadingRef.current)
    carRef.current.rotation.z = THREE.MathUtils.degToRad((v.steering_wheel_deg || 0) * 0.022)

    const speedMps = (v.speed_kmh || 0) / 3.6
    wheelSpinRef.current -= (speedMps * delta) / 0.37
    const frontYaw = -THREE.MathUtils.degToRad((v.steering_wheel_deg || 0) * 0.22)
    wheelRefs.current.forEach((w) => {
      if (w) w.rotation.x = wheelSpinRef.current
    })
    frontPivotRefs.current.forEach((p) => {
      if (p) p.rotation.y = frontYaw
    })

    const blinkOn = Math.floor(state.clock.elapsedTime * 4) % 2 === 0
    if (blinkerLeftRef.current) blinkerLeftRef.current.visible = blinkOn && Boolean(v.hazard_lights || v.left_blinker)
    if (blinkerRightRef.current) blinkerRightRef.current.visible = blinkOn && Boolean(v.hazard_lights || v.right_blinker)
    if (brakeLightRef.current) brakeLightRef.current.color.set(v.brake_lights ? '#ff1128' : '#7f1d1d')

    if (radarFrontRef.current) {
      const dist = v.front_clearance_m ?? 120
      const color = v.aeb_active || dist < 18 ? '#ef4444' : dist < 32 ? '#f59e0b' : '#0284c7'
      radarFrontRef.current.color.set(color)
      radarFrontRef.current.opacity = v.aeb_active ? 0.38 : 0.14
    }

    if (radarRightRef.current) {
      const showRight = Boolean(v.safe_park_active)
      radarRightRef.current.visible = showRight
      if (showRight) {
        radarRightRef.current.material.color.set(v.right_lane_clear ? '#10b981' : '#ef4444')
        radarRightRef.current.material.opacity = blinkOn ? 0.42 : 0.22
      }
    }

    if (shoulderPadRef.current) {
      const showPad = Boolean(v.safe_park_active || v.parked_safely)
      shoulderPadRef.current.visible = showPad
      if (showPad) shoulderPadRef.current.material.color.set(v.parked_safely ? '#10b981' : '#f59e0b')
    }

    if (lkaGuidesRef.current) {
      lkaGuidesRef.current.visible = v.control_mode === 'ASSISTED_LKA' || v.control_mode === 'DEGRADED_ASSIST'
      lkaGuidesRef.current.position.x = LANE_CENTERS[Math.min(2, v.current_lane ?? 1)]
    }
  })

  const wheelOffsets = [
    [-0.90, 0.37, -1.30, true],
    [0.90, 0.37, -1.30, true],
    [-0.90, 0.37, 1.35, false],
    [0.90, 0.37, 1.35, false],
  ]

  return (
    <group>
      {/* LKA Lane Highlight Rails */}
      <group ref={lkaGuidesRef} visible={false} position={[0, 0.03, -8]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-1.55, 0, 0]}>
          <planeGeometry args={[0.18, 26]} />
          <meshBasicMaterial color="#f97316" transparent opacity={0.8} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[1.55, 0, 0]}>
          <planeGeometry args={[0.18, 26]} />
          <meshBasicMaterial color="#f97316" transparent opacity={0.8} />
        </mesh>
      </group>

      {/* Shoulder Parking Zone Highlight Pad */}
      <mesh ref={shoulderPadRef} visible={false} rotation={[-Math.PI / 2, 0, 0]} position={[7.4, 0.025, 0]}>
        <planeGeometry args={[2.8, 6.4]} />
        <meshBasicMaterial color="#f59e0b" transparent opacity={0.34} />
      </mesh>

      <group ref={carRef}>
        {/* Sculpted Sedan Clearcoat Body */}
        <mesh geometry={geos.sedanBody} castShadow receiveShadow>
          <meshPhysicalMaterial
            color="#1d4ed8"
            metalness={0.55}
            roughness={0.18}
            clearcoat={1.0}
            clearcoatRoughness={0.1}
          />
        </mesh>

        {/* Tinted Cabin Glasshouse */}
        <mesh geometry={geos.sedanGlass} castShadow>
          <meshPhysicalMaterial
            color="#0f172a"
            metalness={0.25}
            roughness={0.06}
            clearcoat={1.0}
          />
        </mesh>

        {/* Front Grille & Aero Splitter */}
        <mesh position={[0, 0.42, -2.31]}>
          <boxGeometry args={[1.1, 0.24, 0.06]} />
          <meshStandardMaterial color="#0f172a" metalness={0.5} roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.22, -2.26]}>
          <boxGeometry args={[1.82, 0.06, 0.24]} />
          <meshStandardMaterial color="#111827" roughness={0.5} />
        </mesh>

        {/* Left & Right Side Wing Mirrors */}
        <mesh position={[-1.01, 0.96, -0.58]} castShadow>
          <boxGeometry args={[0.24, 0.12, 0.16]} />
          <meshStandardMaterial color="#1d4ed8" metalness={0.5} roughness={0.2} />
        </mesh>
        <mesh position={[1.01, 0.96, -0.58]} castShadow>
          <boxGeometry args={[0.24, 0.12, 0.16]} />
          <meshStandardMaterial color="#1d4ed8" metalness={0.5} roughness={0.2} />
        </mesh>

        {/* Rear Trunk Lip Spoiler & Diffuser */}
        <mesh position={[0, 0.92, 2.08]} castShadow>
          <boxGeometry args={[1.64, 0.06, 0.20]} />
          <meshStandardMaterial color="#0f172a" metalness={0.6} roughness={0.3} />
        </mesh>

        {/* Roof CPS LiDAR / Vision Pod */}
        <mesh position={[0, 1.50, 0.08]} castShadow>
          <cylinderGeometry args={[0.20, 0.24, 0.10, 16]} />
          <meshStandardMaterial color="#0f172a" metalness={0.8} roughness={0.2} />
        </mesh>
        <mesh position={[0, 1.51, 0.08]}>
          <cylinderGeometry args={[0.21, 0.21, 0.03, 16]} />
          <meshBasicMaterial color="#00d4ff" />
        </mesh>

        {/* Daytime LED Headlights */}
        <mesh position={[-0.66, 0.56, -2.30]}>
          <boxGeometry args={[0.42, 0.11, 0.06]} />
          <meshBasicMaterial color="#f0f9ff" />
        </mesh>
        <mesh position={[0.66, 0.56, -2.30]}>
          <boxGeometry args={[0.42, 0.11, 0.06]} />
          <meshBasicMaterial color="#f0f9ff" />
        </mesh>

        {/* Full-Width Rear Brake Light Bar */}
        <mesh position={[0, 0.72, 2.26]}>
          <boxGeometry args={[1.66, 0.11, 0.06]} />
          <meshBasicMaterial ref={brakeLightRef} color="#7f1d1d" />
        </mesh>

        {/* Left & Right Amber Turn / Hazard Signals (Front, Rear & Mirrors) */}
        <group ref={blinkerLeftRef} visible={false}>
          <mesh position={[-0.90, 0.72, 2.25]}><boxGeometry args={[0.26, 0.14, 0.08]} /><meshBasicMaterial color="#ff9900" /></mesh>
          <mesh position={[-0.90, 0.54, -2.29]}><boxGeometry args={[0.24, 0.13, 0.08]} /><meshBasicMaterial color="#ff9900" /></mesh>
          <mesh position={[-1.08, 0.96, -0.58]}><boxGeometry args={[0.10, 0.06, 0.14]} /><meshBasicMaterial color="#ff9900" /></mesh>
        </group>
        <group ref={blinkerRightRef} visible={false}>
          <mesh position={[0.90, 0.72, 2.25]}><boxGeometry args={[0.26, 0.14, 0.08]} /><meshBasicMaterial color="#ff9900" /></mesh>
          <mesh position={[0.90, 0.54, -2.29]}><boxGeometry args={[0.24, 0.13, 0.08]} /><meshBasicMaterial color="#ff9900" /></mesh>
          <mesh position={[1.08, 0.96, -0.58]}><boxGeometry args={[0.10, 0.06, 0.14]} /><meshBasicMaterial color="#ff9900" /></mesh>
        </group>

        {/* Forward Safety Radar Cone */}
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.36, -9.6]}>
          <coneGeometry args={[1.8, 14.5, 16, 1, true]} />
          <meshBasicMaterial ref={radarFrontRef} color="#0284c7" transparent opacity={0.14} side={THREE.DoubleSide} />
        </mesh>

        {/* Right Side Safe-Park Merge Clearance Radar */}
        <mesh ref={radarRightRef} visible={false} rotation={[-Math.PI / 2, 0, 0]} position={[2.75, 0.08, 0]}>
          <planeGeometry args={[4.2, 9.5]} />
          <meshBasicMaterial color="#ef4444" transparent opacity={0.35} side={THREE.DoubleSide} />
        </mesh>

        {/* 4 Detailed Alloy Wheels */}
        {wheelOffsets.map(([wx, wy, wz, isFront], idx) => (
          <group
            key={idx}
            position={[wx, wy, wz]}
            ref={(el) => {
              if (isFront) frontPivotRefs.current[idx] = el
            }}
          >
            <AlloyWheel
              radius={0.37}
              width={0.26}
              wheelRef={(el) => {
                wheelRefs.current[idx] = el
              }}
            />
          </group>
        ))}
      </group>
    </group>
  )
}

// ── Detailed Sculpted NPC Sedans, SUVs & Cargo Trucks ────────────────────────
function NpcTraffic({ telemetryRef, geos }) {
  const groupRefs = useRef({})
  const npcs = telemetryRef.current.vehicle?.npc_vehicles || []

  useFrame((_, delta) => {
    const list = telemetryRef.current.vehicle?.npc_vehicles || []
    const alpha = Math.min(1, delta * 14)
    list.forEach((npc) => {
      const grp = groupRefs.current[npc.id]
      if (!grp) return
      const targetZ = -npc.rel_z
      if (Math.abs(targetZ - grp.position.z) > 35 || grp.userData.init !== true) {
        grp.position.set(npc.x, 0, targetZ)
        grp.userData.init = true
      } else {
        grp.position.x = THREE.MathUtils.lerp(grp.position.x, npc.x, alpha)
        grp.position.z = THREE.MathUtils.lerp(grp.position.z, targetZ, alpha)
      }
    })
  })

  return (
    <group>
      {npcs.map((npc) => {
        const type = npc.vehicle_type
        const paint = npc.color || '#64748b'

        if (type === 'truck') {
          return (
            <group key={npc.id} ref={(el) => (groupRefs.current[npc.id] = el)}>
              {/* Cab */}
              <mesh geometry={geos.truckCab} castShadow receiveShadow>
                <meshPhysicalMaterial color={paint} metalness={0.35} roughness={0.3} clearcoat={0.6} />
              </mesh>
              <mesh geometry={geos.truckGlass}>
                <meshPhysicalMaterial color="#0f172a" metalness={0.3} roughness={0.08} clearcoat={1} />
              </mesh>
              {/* Chassis Frame & Cargo Box */}
              <mesh position={[0, 0.72, -0.35]} castShadow>
                <boxGeometry args={[1.95, 0.35, 5.9]} />
                <meshStandardMaterial color="#1e293b" roughness={0.8} />
              </mesh>
              <mesh position={[0, 2.02, -1.05]} castShadow receiveShadow>
                <boxGeometry args={[2.32, 2.28, 4.4]} />
                <meshStandardMaterial color="#f1f5f9" roughness={0.55} />
              </mesh>
              {/* Side Mirrors */}
              <mesh position={[-1.22, 1.85, -2.25]}><boxGeometry args={[0.16, 0.34, 0.14]} /><meshStandardMaterial color="#1e293b" /></mesh>
              <mesh position={[1.22, 1.85, -2.25]}><boxGeometry args={[0.16, 0.34, 0.14]} /><meshStandardMaterial color="#1e293b" /></mesh>
              {/* Taillights */}
              <mesh position={[0, 0.78, 2.62]}>
                <boxGeometry args={[1.95, 0.18, 0.06]} />
                <meshBasicMaterial color={npc.braking ? '#ff1128' : '#b91c1c'} />
              </mesh>
              {/* 6 Truck Wheels (Front + Dual Rear) */}
              {[[-1.08, 0.45, -1.65], [1.08, 0.45, -1.65], [-1.08, 0.45, 0.85], [1.08, 0.45, 0.85], [-1.08, 0.45, 1.9], [1.08, 0.45, 1.9]].map(([wx, wy, wz], idx) => (
                <group key={idx} position={[wx, wy, wz]}>
                  <AlloyWheel radius={0.45} width={0.30} />
                </group>
              ))}
            </group>
          )
        }

        const isSuv = type === 'suv'
        const bodyGeo = isSuv ? geos.suvBody : geos.sedanBody
        const glassGeo = isSuv ? geos.suvGlass : geos.sedanGlass
        const wheelR = isSuv ? 0.40 : 0.36

        return (
          <group key={npc.id} ref={(el) => (groupRefs.current[npc.id] = el)}>
            <mesh geometry={bodyGeo} castShadow receiveShadow>
              <meshPhysicalMaterial color={paint} metalness={0.5} roughness={0.22} clearcoat={0.9} clearcoatRoughness={0.12} />
            </mesh>
            <mesh geometry={glassGeo}>
              <meshPhysicalMaterial color="#0f172a" metalness={0.25} roughness={0.08} clearcoat={1} />
            </mesh>
            {isSuv && (
              <>
                <mesh position={[-0.64, 1.73, 0.25]}><boxGeometry args={[0.07, 0.07, 1.9]} /><meshStandardMaterial color="#334155" metalness={0.7} /></mesh>
                <mesh position={[0.64, 1.73, 0.25]}><boxGeometry args={[0.07, 0.07, 1.9]} /><meshStandardMaterial color="#334155" metalness={0.7} /></mesh>
              </>
            )}
            {/* Headlights & Taillights */}
            <mesh position={[-0.66, 0.62, -2.30]}><boxGeometry args={[0.38, 0.12, 0.06]} /><meshBasicMaterial color="#fef9c3" /></mesh>
            <mesh position={[0.66, 0.62, -2.30]}><boxGeometry args={[0.38, 0.12, 0.06]} /><meshBasicMaterial color="#fef9c3" /></mesh>
            <mesh position={[0, 0.74, 2.26]}>
              <boxGeometry args={[1.66, 0.13, 0.06]} />
              <meshBasicMaterial color={npc.braking ? '#ff1128' : '#b91c1c'} />
            </mesh>
            {[[-0.92, wheelR, -1.30], [0.92, wheelR, -1.30], [-0.92, wheelR, 1.35], [0.92, wheelR, 1.35]].map(([wx, wy, wz], idx) => (
              <group key={idx} position={[wx, wy, wz]}>
                <AlloyWheel radius={wheelR} width={0.25} />
              </group>
            ))}
          </group>
        )
      })}
    </group>
  )
}

function CameraRig({ telemetryRef, viewMode }) {
  const targetPos = useMemo(() => new THREE.Vector3(), [])
  const lookAtPos = useMemo(() => new THREE.Vector3(), [])

  useFrame((state, delta) => {
    const v = telemetryRef.current.vehicle
    const egoX = v?.x_m || 0
    const headingRad = THREE.MathUtils.degToRad(v?.heading_deg || 0)

    if (viewMode === 'hood') {
      targetPos.set(egoX, 1.65, -0.35)
      lookAtPos.set(egoX + Math.sin(headingRad) * 18, 1.05, -34)
    } else if (viewMode === 'top') {
      targetPos.set(1.6, 26.0, 5.5)
      lookAtPos.set(1.6, 0.0, -15.0)
    } else {
      targetPos.set(egoX * 0.55 + 0.5, 4.4, 9.8)
      lookAtPos.set(egoX * 0.70 + 0.6, 1.1, -20.0)
    }

    state.camera.position.lerp(targetPos, Math.min(1, delta * 8))
    state.camera.lookAt(lookAtPos)
  })

  return null
}

function SteeringWheelIcon({ angleDeg }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className="w-11 h-11 transition-transform duration-75"
      style={{ transform: `rotate(${angleDeg}deg)` }}
    >
      <circle cx="32" cy="32" r="26" fill="none" stroke="#00D4FF" strokeWidth="5" />
      <circle cx="32" cy="32" r="6" fill="#0F172A" stroke="#00FF87" strokeWidth="2.5" />
      <line x1="6" y1="32" x2="26" y2="32" stroke="#94A3B8" strokeWidth="4" strokeLinecap="round" />
      <line x1="38" y1="32" x2="58" y2="32" stroke="#94A3B8" strokeWidth="4" strokeLinecap="round" />
      <line x1="32" y1="38" x2="32" y2="57" stroke="#94A3B8" strokeWidth="4" strokeLinecap="round" />
      <rect x="29" y="3" width="6" height="6" rx="1" fill="#F59E0B" />
    </svg>
  )
}

function SceneWorld({ telemetryRef, viewMode }) {
  const geos = useVehicleGeometries()
  return (
    <>
      <color attach="background" args={['#b8dcf5']} />
      <fog attach="fog" args={['#c8e4f8', 75, 225]} />

      <Sky
        distance={450000}
        sunPosition={[60, 42, -90]}
        inclination={0.49}
        azimuth={0.22}
        turbidity={3.2}
        rayleigh={0.8}
        mieCoefficient={0.004}
        mieDirectionalG={0.82}
      />

      {/* Offline procedural sky/ground reflection environment for realistic car clearcoat */}
      <Environment resolution={256}>
        <Lightformer form="rect" intensity={2.2} color="#ffffff" position={[0, 12, -20]} rotation={[Math.PI / 2, 0, 0]} scale={[40, 40, 1]} />
        <Lightformer form="rect" intensity={1.4} color="#bae6fd" position={[-20, 6, 0]} rotation={[0, Math.PI / 2, 0]} scale={[30, 12, 1]} />
        <Lightformer form="rect" intensity={1.4} color="#fef3c7" position={[20, 6, 0]} rotation={[0, -Math.PI / 2, 0]} scale={[30, 12, 1]} />
        <Lightformer form="rect" intensity={0.6} color="#4d7c0f" position={[0, -8, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[50, 50, 1]} />
      </Environment>

      <hemisphereLight args={['#bae6fd', '#4d7c0f', 0.85]} />
      <directionalLight
        position={[32, 48, 24]}
        intensity={2.3}
        color="#fffbeb"
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-24}
        shadow-camera-right={24}
        shadow-camera-top={26}
        shadow-camera-bottom={-75}
        shadow-camera-near={5}
        shadow-camera-far={150}
        shadow-bias={-0.0004}
      />

      <CameraRig telemetryRef={telemetryRef} viewMode={viewMode} />
      <DaylightHighway telemetryRef={telemetryRef} />
      <EgoCar telemetryRef={telemetryRef} geos={geos} />
      <NpcTraffic telemetryRef={telemetryRef} geos={geos} />
    </>
  )
}

export default function HighwaySim3D({ data }) {
  const [viewMode, setViewMode] = useState('chase')
  const telemetryRef = useRef({ vehicle: {}, sensors: {} })

  telemetryRef.current.vehicle = data?.vehicle || {}
  telemetryRef.current.sensors = data?.sensors || {}

  const v = data?.vehicle || {}
  const s = data?.sensors || {}
  const mode = v.control_mode || 'MANUAL'
  const modeMeta = MODE_BADGE[mode] || MODE_BADGE.MANUAL
  const steerDeg = v.steering_wheel_deg || 0
  const mpuRoll = s.mpu_roll_deg || 0
  const laneLabels = ['LANE 1 (FAST)', 'LANE 2 (CENTER)', 'LANE 3 (RIGHT)', 'EMERGENCY SHOULDER']

  return (
    <div className="glass-card-bright relative overflow-hidden flex flex-col" style={{ height: '470px' }}>
      <div className="flex-1 relative">
        <Canvas
          shadows
          camera={{ position: [0.5, 4.4, 9.8], fov: 50, near: 0.2, far: 300 }}
          gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.08 }}
        >
          <SceneWorld telemetryRef={telemetryRef} viewMode={viewMode} />
        </Canvas>

        {/* Top-Left Control Mode & Safe-Park Status */}
        <div className="absolute top-3 left-3 z-10 flex flex-col gap-2 max-w-[68%] pointer-events-none">
          <div className="flex items-center gap-2 flex-wrap">
            <div
              className="px-3 py-1.5 rounded-lg border text-xs font-display font-bold tracking-wider flex items-center gap-2 backdrop-blur-md shadow-lg"
              style={{
                color: modeMeta.color,
                background: modeMeta.bg,
                borderColor: `${modeMeta.color}66`,
              }}
            >
              {v.safe_park_active || v.parked_safely ? (
                <AlertOctagon className="w-3.5 h-3.5 animate-pulse" />
              ) : mode === 'MANUAL' ? (
                <ShieldCheck className="w-3.5 h-3.5" />
              ) : (
                <ShieldAlert className="w-3.5 h-3.5" />
              )}
              <span>{modeMeta.label}</span>
            </div>

            {v.lka_active && (
              <span className="px-2.5 py-1 rounded-md text-[10px] font-bold tracking-wider bg-slate-950/85 text-orange-300 border border-orange-400/60 shadow">
                LKA ACTIVE
              </span>
            )}
            {v.aeb_active && (
              <span className="px-2.5 py-1 rounded-md text-[10px] font-bold tracking-wider bg-red-950/90 text-red-300 border border-red-400/70 animate-pulse shadow">
                AEB COLLISION GUARD
              </span>
            )}
            {v.hazard_lights && (
              <span className="px-2.5 py-1 rounded-md text-[10px] font-bold tracking-wider bg-amber-950/90 text-amber-300 border border-amber-400/70 animate-pulse shadow">
                HAZARDS ON
              </span>
            )}
          </div>

          {v.safe_park_status && (
            <div className="px-3 py-1.5 rounded-lg bg-slate-950/85 border border-amber-400/60 text-xs text-amber-200 font-medium backdrop-blur-md shadow-lg">
              {v.safe_park_status}
            </div>
          )}
        </div>

        {/* Top-Right Camera Angle Switcher */}
        <div className="absolute top-3 right-3 z-10 flex items-center gap-1 bg-slate-950/80 border border-cyan-500/30 rounded-lg p-1 backdrop-blur-md shadow-lg">
          {[
            { id: 'chase', label: 'Chase' },
            { id: 'hood',  label: 'Hood'  },
            { id: 'top',   label: 'Radar' },
          ].map((cam) => (
            <button
              key={cam.id}
              onClick={() => setViewMode(cam.id)}
              className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors flex items-center gap-1 ${
                viewMode === cam.id
                  ? 'bg-cyan-500/30 text-cyan-200 border border-cyan-400/50'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Camera className="w-3 h-3" />
              {cam.label}
            </button>
          ))}
        </div>

        {/* Bottom-Left Speedometer & Steering HUD */}
        <div className="absolute bottom-3 left-3 z-10 flex items-end gap-3 pointer-events-none">
          <div className="px-3.5 py-2.5 rounded-xl bg-slate-950/85 border border-cyan-400/35 backdrop-blur-md flex items-center gap-3 shadow-lg">
            <Gauge className="w-5 h-5 text-cyan-400" />
            <div>
              <div className="flex items-baseline gap-1">
                <span className="font-display text-2xl font-bold text-white tabular-nums">
                  {(v.speed_kmh ?? 0).toFixed(0)}
                </span>
                <span className="text-[10px] text-slate-400">km/h</span>
              </div>
              <div className="text-[10px] text-slate-300">
                {laneLabels[v.current_lane ?? 1]} · {((v.distance_m ?? 0) / 1000).toFixed(2)} km
              </div>
            </div>
          </div>

          <div className="px-3 py-2 rounded-xl bg-slate-950/85 border border-cyan-400/35 backdrop-blur-md flex items-center gap-3 shadow-lg">
            <SteeringWheelIcon angleDeg={steerDeg} />
            <div className="text-xs">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <Compass className="w-3 h-3 text-cyan-400" />
                <span>{s.virtual_steer_active ? 'Virtual Steer' : 'MPU6050 Steer'}</span>
              </div>
              <div className="metric-val font-bold text-cyan-300">
                {steerDeg > 0 ? '+' : ''}{steerDeg.toFixed(0)}°
              </div>
              <div className="text-[10px] text-slate-400 metric-val">
                IMU Roll: {mpuRoll > 0 ? '+' : ''}{mpuRoll.toFixed(1)}°
              </div>
            </div>
          </div>
        </div>

        {/* Bottom-Right Radar & Clearance Readout */}
        <div className="absolute bottom-3 right-3 z-10 px-3 py-2 rounded-xl bg-slate-950/85 border border-cyan-400/35 backdrop-blur-md text-[11px] pointer-events-none shadow-lg">
          <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-cyan-400 mb-1 font-semibold">
            <Radio className="w-3 h-3" />
            <span>Proximity &amp; Merge Radar</span>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 metric-val text-[11px]">
            <span className="text-slate-400">Front Gap:</span>
            <span className={(v.front_clearance_m ?? 120) < 25 ? 'text-red-400 font-bold' : 'text-emerald-400'}>
              {(v.front_clearance_m ?? 120).toFixed(0)} m
            </span>
            <span className="text-slate-400">Right Lane:</span>
            <span className={v.right_lane_clear ? 'text-emerald-400 font-semibold' : 'text-red-400 font-bold'}>
              {v.right_lane_clear ? 'CLEAR' : 'YIELDING'}
            </span>
            <span className="text-slate-400">R-Fwd / R-Rear:</span>
            <span className="text-slate-200">
              {(v.right_front_clearance_m ?? 120).toFixed(0)}m / {(v.right_rear_clearance_m ?? 120).toFixed(0)}m
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
