import * as THREE from 'three';

function hash2D(ix: number, iy: number, seed = 1337): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function noise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = fade(x - ix);
  const fy = fade(y - iy);
  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

function fbm(x: number, y: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2D(x * freq, y * freq, seed + i * 71);
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return sum / norm;
}

export interface EarthTextureBundle {
  dayMap: THREE.Texture;
  nightMap: THREE.Texture;
  bumpMap: THREE.Texture;
  waterMap: THREE.Texture;
}

/**
 * Generates immediate procedural fallback textures so the globe never renders black.
 */
export function createProceduralEarthTextures(): EarthTextureBundle {
  const w = 512;
  const h = 256;

  const mkCanvas = () => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return [c, c.getContext('2d')!] as const;
  };

  const [dayC, dayCtx] = mkCanvas();
  const [nightC, nightCtx] = mkCanvas();
  const [bumpC, bumpCtx] = mkCanvas();
  const [waterC, waterCtx] = mkCanvas();

  const dayImg = dayCtx.createImageData(w, h);
  const nightImg = nightCtx.createImageData(w, h);
  const bumpImg = bumpCtx.createImageData(w, h);
  const waterImg = waterCtx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const v = y / h;
    const lat = (0.5 - v) * Math.PI;
    const absLat = Math.abs(lat) / (Math.PI / 2);

    for (let x = 0; x < w; x++) {
      const u = x / w;
      const lon = u * Math.PI * 2;
      const nx = Math.cos(lon) * Math.cos(lat) * 2.1 + 3.0;
      const ny = Math.sin(lon) * Math.cos(lat) * 2.1 + 1.4;
      const nz = Math.sin(lat) * 2.1;

      const cont = fbm(nx + nz * 0.6, ny - nz * 0.5, 5, 101);
      const moisture = fbm(nx * 2.5 + 5.1, ny * 2.5 - nz, 3, 202);
      const idx = (y * w + x) * 4;
      const seaLevel = 0.505;
      const isPolar = absLat > 0.84 + (cont - 0.5) * 0.1;

      let r = 8;
      let g = 32;
      let b = 72;
      let bumpVal = 20;
      let waterVal = 255;
      let cityGlow = 0;

      if (isPolar) {
        r = 225;
        g = 235;
        b = 245;
        bumpVal = 140;
        waterVal = 40;
      } else if (cont < seaLevel) {
        const shelf = Math.exp(-((seaLevel - cont) / 0.2) * 5.0);
        r = Math.round(7 + shelf * 22);
        g = Math.round(24 + shelf * 62);
        b = Math.round(58 + shelf * 80);
        bumpVal = 15;
        waterVal = 255;
      } else {
        waterVal = 0;
        const elev = Math.min(1, (cont - seaLevel) / 0.28);
        const aridity = Math.max(0, 1 - moisture * 1.65) * (1 - absLat * 0.5);
        r = Math.round(30 + aridity * 135 + elev * 50);
        g = Math.round(74 + aridity * 62 + elev * 35);
        b = Math.round(44 + aridity * 48 + elev * 45);
        bumpVal = Math.round(80 + elev * 170);

        const cluster = fbm(nx * 10.5, ny * 10.5 + nz * 3.5, 3, 707);
        if (cluster > 0.57) {
          cityGlow = Math.min(1, (cluster - 0.57) * 5.5) * Math.exp(-elev * 4);
        }
      }

      dayImg.data[idx] = r;
      dayImg.data[idx + 1] = g;
      dayImg.data[idx + 2] = b;
      dayImg.data[idx + 3] = 255;

      nightImg.data[idx] = Math.round(cityGlow * 255);
      nightImg.data[idx + 1] = Math.round(cityGlow * 190);
      nightImg.data[idx + 2] = Math.round(cityGlow * 90);
      nightImg.data[idx + 3] = 255;

      bumpImg.data[idx] = bumpImg.data[idx + 1] = bumpImg.data[idx + 2] = bumpVal;
      bumpImg.data[idx + 3] = 255;

      waterImg.data[idx] = waterImg.data[idx + 1] = waterImg.data[idx + 2] = waterVal;
      waterImg.data[idx + 3] = 255;
    }
  }

  dayCtx.putImageData(dayImg, 0, 0);
  nightCtx.putImageData(nightImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);
  waterCtx.putImageData(waterImg, 0, 0);

  const toTex = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    return t;
  };

  return {
    dayMap: toTex(dayC, true),
    nightMap: toTex(nightC, true),
    bumpMap: toTex(bumpC, false),
    waterMap: toTex(waterC, false),
  };
}

export const NASA_TEXTURE_URLS = {
  dayMap: 'https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg',
  nightMap: 'https://unpkg.com/three-globe/example/img/earth-night.jpg',
  bumpMap: 'https://unpkg.com/three-globe/example/img/earth-topology.png',
  waterMap: 'https://unpkg.com/three-globe/example/img/earth-water.png',
} as const;

export function loadNasaTextures(
  onUpdate: (key: keyof EarthTextureBundle, texture: THREE.Texture) => void
): void {
  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');

  (Object.keys(NASA_TEXTURE_URLS) as Array<keyof EarthTextureBundle>).forEach((key) => {
    loader.load(
      NASA_TEXTURE_URLS[key],
      (tex) => {
        tex.colorSpace =
          key === 'dayMap' || key === 'nightMap' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.anisotropy = 8;
        tex.needsUpdate = true;
        onUpdate(key, tex);
      },
      undefined,
      () => {
        // Keep procedural fallback silently if offline or blocked
      }
    );
  });
}
