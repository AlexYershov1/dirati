import { useRef } from 'react';
import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import { CATALOG_BY_KEY, itemSize, type Part } from '../catalog';
import { useStore } from '../store';
import type { Item } from '../types';
import { sceneRefs, snap } from './sceneRefs';

export function Items() {
  const items = useStore((s) => s.plan.items);
  return (
    <group>
      {items.map((i) => (
        <ItemMesh key={i.id} item={i} />
      ))}
    </group>
  );
}

const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

/** Height an item stands at: its fixed mount height, or the top of a surface (TV unit, dresser…) it's placed on. */
export function baseHeight(item: Item, items: Item[]): number {
  const entry = CATALOG_BY_KEY[item.type];
  if (item.elevation != null) return item.elevation;
  if (entry?.elevation != null) return entry.elevation;
  if (entry?.inNiche) {
    const host = nicheHost(item, items);
    if (host) return itemSize(host).h * CATALOG_BY_KEY[host.type].niche!.at;
  }
  if (!entry?.onSurface) return 0;
  let top = 0;
  for (const o of items) {
    if (o.id === item.id || !CATALOG_BY_KEY[o.type]?.surface) continue;
    const { w, d, h } = itemSize(o);
    // item centre in the other item's local (unrotated) frame
    const a = (o.rotation * Math.PI) / 180;
    const dx = item.x - o.x, dz = item.z - o.z;
    const lx = dx * Math.cos(a) + dz * Math.sin(a), lz = -dx * Math.sin(a) + dz * Math.cos(a);
    if (Math.abs(lx) <= w / 2 && Math.abs(lz) <= d / 2) top = Math.max(top, h);
  }
  return top;
}

/** The niche cabinet (tall oven / fridge cabinet) whose footprint contains this item's centre, if any. */
export function nicheHost(item: Item, items: Item[]): Item | undefined {
  return items.find((o) => {
    const fits = CATALOG_BY_KEY[o.type]?.niche?.fits;
    if (o.id === item.id || !fits || fits !== CATALOG_BY_KEY[item.type]?.inNiche) return false;
    const { w, d } = itemSize(o);
    const a = (o.rotation * Math.PI) / 180;
    const dx = item.x - o.x, dz = item.z - o.z;
    const lx = dx * Math.cos(a) + dz * Math.sin(a), lz = -dx * Math.sin(a) + dz * Math.cos(a);
    return Math.abs(lx) <= w / 2 && Math.abs(lz) <= d / 2;
  });
}

function ItemMesh({ item }: { item: Item }) {
  const entry = CATALOG_BY_KEY[item.type];
  const selected = useStore((s) => s.selection?.kind === 'item' && s.selection.id === item.id);
  const drag = useRef<{ dx: number; dz: number; moved: boolean } | null>(null);
  const base = useStore((s) => baseHeight(item, s.plan.items));
  if (!entry) return null;
  const { w, d, h } = itemSize(item);
  const main = item.color || entry.color;
  const accent = item.accent || entry.accent || '#444444';

  const onDown = (e: ThreeEvent<PointerEvent>) => {
    const st = useStore.getState();
    if (st.mode !== 'select') return;
    e.stopPropagation();
    st.select({ kind: 'item', id: item.id });
    const hit = new THREE.Vector3();
    if (!e.ray.intersectPlane(floor, hit)) return;
    drag.current = { dx: item.x - hit.x, dz: item.z - hit.z, moved: false };
    (e.target as Element).setPointerCapture(e.pointerId);
    if (sceneRefs.controls) sceneRefs.controls.enabled = false;
    st.beginLive();
  };
  const onMove = (e: ThreeEvent<PointerEvent>) => {
    if (!drag.current) return;
    e.stopPropagation();
    const hit = new THREE.Vector3();
    if (!e.ray.intersectPlane(floor, hit)) return;
    drag.current.moved = true;
    useStore.getState().live([{ op: 'updateItem', id: item.id, changes: { x: snap(hit.x + drag.current.dx), z: snap(hit.z + drag.current.dz) } }]);
  };
  const onUp = (e: ThreeEvent<PointerEvent>) => {
    if (!drag.current) return;
    e.stopPropagation();
    (e.target as Element).releasePointerCapture(e.pointerId);
    drag.current = null;
    if (sceneRefs.controls) sceneRefs.controls.enabled = true;
    // an oven or fridge dropped onto a niche cabinet slides right into the niche
    const st = useStore.getState();
    const me = st.plan.items.find((i) => i.id === item.id);
    const host = me && entry.inNiche ? nicheHost(me, st.plan.items) : undefined;
    if (host) {
      const a = (host.rotation * Math.PI) / 180, { d } = itemSize(host), my = itemSize(me!).d;
      const fwd = (d - my) / 2; // front faces flush with the cabinet front
      st.live([{ op: 'updateItem', id: item.id, changes: { x: host.x - Math.sin(a) * fwd, z: host.z + Math.cos(a) * fwd, rotation: host.rotation } }]);
    }
    st.endLive();
  };

  return (
    <group
      position={[item.x, base, item.z]}
      rotation={[0, (-item.rotation * Math.PI) / 180, 0]}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onClick={(e) => e.stopPropagation()} // keep the floor underneath from taking the selection
    >
      <group scale={[item.flip ? -1 : 1, 1, 1]}>
        {(entry.partsFor ? entry.partsFor(item, { w, d, h }) : entry.parts).map((part, i) => (
          <PartMesh key={i} part={part} w={w} d={d} h={h} main={main} accent={accent} selected={selected} />
        ))}
      </group>
      {selected && (
        <mesh position={[0, 0.01 - base, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[w + 0.1, d + 0.1]} />
          <meshBasicMaterial color="#3b82f6" transparent opacity={0.25} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

function PartMesh({ part, w, d, h, main, accent, selected }: { part: Part; w: number; d: number; h: number; main: string; accent: string; selected: boolean }) {
  const color = part.c === 'accent' ? accent : !part.c || part.c === 'main' ? main : part.c;
  const pos: [number, number, number] = [part.p[0] * w, part.p[1] * h, part.p[2] * d];
  const sx = part.d[0] * w, sy = part.d[1] * h, sz = part.d[2] * d;
  const mat = <meshStandardMaterial color={color} roughness={0.75} emissive={selected ? '#3b82f6' : '#000'} emissiveIntensity={selected ? 0.18 : 0} />;
  if (part.s === 'box')
    return (
      <mesh position={pos} castShadow receiveShadow>
        <boxGeometry args={[sx, sy, sz]} />
        {mat}
      </mesh>
    );
  if (part.s === 'cyl')
    return (
      <mesh position={pos} scale={[1, 1, sz / Math.max(sx, 1e-4)]} castShadow receiveShadow>
        <cylinderGeometry args={[sx / 2, sx / 2, sy, 48]} />
        {mat}
      </mesh>
    );
  if (part.s === 'pill') {
    const r = Math.min(sx, sz) * 0.4, ix = sx / 2 - r, iz = sz / 2 - r;
    return (
      <group position={pos}>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[sx - 2 * r, sy, sz]} />
          {mat}
        </mesh>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[sx, sy, sz - 2 * r]} />
          {mat}
        </mesh>
        {[[-ix, -iz], [ix, -iz], [-ix, iz], [ix, iz]].map(([x, z]) => (
          <mesh key={`${x},${z}`} position={[x, 0, z]} castShadow receiveShadow>
            <cylinderGeometry args={[r, r, sy, 48]} />
            {mat}
          </mesh>
        ))}
      </group>
    );
  }
  return (
    <mesh position={pos} scale={[sx / 2, sy / 2, sz / 2]} castShadow>
      <sphereGeometry args={[1, 20, 14]} />
      {mat}
    </mesh>
  );
}
