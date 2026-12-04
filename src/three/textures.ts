import * as THREE from 'three';
import type { FloorMaterial } from '../types';

// Procedural floor textures drawn on a canvas: no image assets to download or license.
const cache = new Map<string, THREE.CanvasTexture>();

export function floorTexture(material: FloorMaterial, color: string): THREE.Texture | null {
  if (material === 'concrete') return null;
  const key = `${material}|${color}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.fillRect(0, 0, 256, 256);

  if (material === 'wood') {
    // planks: 1 texture = 1m x 1m, planks 0.2m wide
    for (let i = 0; i < 5; i++) {
      const y = i * 51.2;
      g.fillStyle = `rgba(0,0,0,${0.04 + (i % 2) * 0.05})`;
      g.fillRect(0, y, 256, 51.2);
      g.strokeStyle = 'rgba(0,0,0,0.25)';
      g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke();
      const seam = ((i * 97) % 200) + 28;
      g.beginPath(); g.moveTo(seam, y); g.lineTo(seam, y + 51.2); g.stroke();
      for (let k = 0; k < 6; k++) {
        g.strokeStyle = 'rgba(80,50,20,0.08)';
        const yy = y + 6 + k * 7;
        g.beginPath(); g.moveTo(0, yy); g.bezierCurveTo(80, yy + 3, 170, yy - 3, 256, yy + 1); g.stroke();
      }
    }
  } else if (material === 'tile' || material === 'marble') {
    // 0.5m tiles
    if (material === 'marble') {
      g.strokeStyle = 'rgba(120,120,130,0.18)';
      for (let k = 0; k < 14; k++) {
        g.beginPath();
        g.moveTo(Math.random() * 256, Math.random() * 256);
        g.bezierCurveTo(Math.random() * 256, Math.random() * 256, Math.random() * 256, Math.random() * 256, Math.random() * 256, Math.random() * 256);
        g.stroke();
      }
    }
    g.strokeStyle = 'rgba(0,0,0,0.22)';
    g.lineWidth = 3;
    for (const v of [0, 128, 256]) {
      g.beginPath(); g.moveTo(v, 0); g.lineTo(v, 256); g.stroke();
      g.beginPath(); g.moveTo(0, v); g.lineTo(256, v); g.stroke();
    }
  } else if (material === 'carpet') {
    const img = g.getImageData(0, 0, 256, 256);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (Math.random() - 0.5) * 18;
      img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
    }
    g.putImageData(img, 0, 0);
  }

  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  cache.set(key, t);
  return t;
}
