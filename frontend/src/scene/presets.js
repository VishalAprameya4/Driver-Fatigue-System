// sunU / sunV: where the sun sits in each captured sky. `sun` is where we want it.
export const PRESETS = {
  golden: {
    label: 'Golden hour',
    sunU: 0.6, sunDir: [-0.42, 0.25, -0.87], cap: 4,
    sunColor: '#ff9d57', sunIntensity: 6.2, env: 0.6, sky: 0.36, exposure: 0.95,
    fog: '#cf8a62', fogDensity: 0.0021, rock: '#54464a', haze: 0.42,
    hemi: ['#a9b9dc', '#5b4a38', 0.3], lamps: 0.3, lite: 1.25, hemiFlat: 3.4, night: 0, wet: 0.0, bloom: 0.55,
  },
  day: {
    label: 'Clear day',
    sunU: 0.595, sunDir: [0.5, 0.74, 0.32], cap: 4,
    sunColor: '#fff3e0', sunIntensity: 4.2, env: 0.62, sky: 0.8, exposure: 0.92,
    fog: '#b9cfe2', fogDensity: 0.0017, rock: '#3f5058', haze: 0.22,
    hemi: ['#cfe4ff', '#59603f', 0.3], lamps: 0, lite: 0.75, hemiFlat: 2, night: 0, wet: 0, bloom: 0.25,
  },
  night: {
    label: 'Night',
    sunU: 0.558, sunDir: [-0.35, 0.55, -0.6], cap: 1,
    sunColor: '#93b4ff', sunIntensity: 0.32, env: 0.11, sky: 0.1, exposure: 1.15,
    fog: '#0d1420', fogDensity: 0.0032, rock: '#1a2233', haze: 0.35,
    hemi: ['#2b3a5c', '#0c0d10', 0.35], lamps: 1, lite: 1.7, hemiFlat: 3, night: 1, wet: 1, bloom: 0.9,
  },
}
