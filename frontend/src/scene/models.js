import { useGLTF } from '@react-three/drei'

export const MODEL = (n) => `/assets/models/${n}.glb`
// Draco off, meshopt on: every model ships in the bundle, nothing is fetched online.
export const useModel = (n) => useGLTF(MODEL(n), false, true)
export const preloadModels = () => ['ego', 'sedan', 'hatch', 'suv', 'truck', 'trees'].forEach((n) => useGLTF.preload(MODEL(n), false, true))
