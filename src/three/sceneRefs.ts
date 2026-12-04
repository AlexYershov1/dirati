import * as THREE from 'three';

// Shared handles to the live three.js objects, so plain React UI (catalog drag-drop,
// "fit view" button) can talk to the 3D canvas without prop-drilling.
export const sceneRefs: {
  camera: THREE.Camera | null;
  dom: HTMLElement | null;
  controls: { target: THREE.Vector3; update: () => void; enabled: boolean } | null;
} = { camera: null, dom: null, controls: null };

const fitListeners = new Set<() => void>();
export const onFitRequest = (fn: () => void) => {
  fitListeners.add(fn);
  return () => void fitListeners.delete(fn);
};
export const requestFit = () => fitListeners.forEach((f) => f());

const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

/** Convert a screen point (clientX/Y) to a point on the floor (y=0). */
export function screenToFloor(clientX: number, clientY: number): { x: number; z: number } | null {
  const { camera, dom } = sceneRefs;
  if (!camera || !dom) return null;
  const rect = dom.getBoundingClientRect();
  const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  const ray = new THREE.Raycaster();
  ray.setFromCamera(ndc, camera);
  const hit = new THREE.Vector3();
  return ray.ray.intersectPlane(floorPlane, hit) ? { x: hit.x, z: hit.z } : null;
}

/** Where the camera is looking at (for click-to-add). */
export function viewCenter() {
  const t = sceneRefs.controls?.target;
  return t ? { x: t.x, z: t.z } : { x: 0, z: 0 };
}

export const snap = (v: number, step = 0.05) => Math.round(v / step) * step;
