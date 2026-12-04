import { useMemo } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import { useStore } from '../store';
import { wallLength } from '../lib/ops';
import type { Opening, Wall } from '../types';

const CUTAWAY_HEIGHT = 1.1;

interface Piece {
  cx: number; // along wall
  y0: number;
  y1: number;
  len: number;
}

/** Split a wall into solid boxes around its doors/windows. */
function wallPieces(wall: Wall, openings: Opening[], maxH: number): Piece[] {
  const L = wallLength(wall);
  const H = Math.min(wall.height, maxH);
  const ops = openings
    .map((o) => ({ ...o, s: Math.max(0, o.offset - o.width / 2), e: Math.min(L, o.offset + o.width / 2) }))
    .sort((a, b) => a.s - b.s);
  const pieces: Piece[] = [];
  let cursor = 0;
  for (const o of ops) {
    if (o.s > cursor) pieces.push({ cx: (cursor + o.s) / 2, len: o.s - cursor, y0: 0, y1: H });
    const w = o.e - o.s;
    if (w > 0) {
      if (o.sill > 0) pieces.push({ cx: (o.s + o.e) / 2, len: w, y0: 0, y1: Math.min(o.sill, H) });
      const top = o.sill + o.height;
      if (top < H) pieces.push({ cx: (o.s + o.e) / 2, len: w, y0: top, y1: H });
    }
    cursor = Math.max(cursor, o.e);
  }
  if (cursor < L) pieces.push({ cx: (cursor + L) / 2, len: L - cursor, y0: 0, y1: H });
  return pieces.filter((p) => p.len > 0.001 && p.y1 - p.y0 > 0.001);
}

export function Walls() {
  const walls = useStore((s) => s.plan.walls);
  const openings = useStore((s) => s.plan.openings);
  return (
    <group>
      {walls.map((w) => (
        <WallMesh key={w.id} wall={w} openings={openings.filter((o) => o.wallId === w.id)} />
      ))}
    </group>
  );
}

function WallMesh({ wall, openings }: { wall: Wall; openings: Opening[] }) {
  const cutaway = useStore((s) => s.cutaway);
  const mode = useStore((s) => s.mode);
  const selected = useStore((s) => s.selection?.kind === 'wall' && s.selection.id === wall.id);
  const selectedOpening = useStore((s) => (s.selection?.kind === 'opening' ? s.selection.id : null));
  const maxH = cutaway ? CUTAWAY_HEIGHT : 99;
  const pieces = useMemo(() => {
    // extend pieces touching the wall ends by half the thickness so corners close cleanly
    const L = wallLength(wall), t = wall.thickness / 2;
    return wallPieces(wall, openings, maxH).map((p) => {
      let s = p.cx - p.len / 2, e = p.cx + p.len / 2;
      if (s < 0.001) s -= t;
      if (e > L - 0.001) e += t;
      return { ...p, cx: (s + e) / 2, len: e - s };
    });
  }, [wall, openings, maxH]);
  const angle = Math.atan2(wall.b.z - wall.a.z, wall.b.x - wall.a.x);

  const onDown = (e: ThreeEvent<PointerEvent>) => {
    const st = useStore.getState();
    if (st.mode === 'wall') return; // let the floor catcher handle wall drawing
    e.stopPropagation();
    if (st.mode === 'door' || st.mode === 'window') {
      // offset = projection of the hit point onto the wall direction
      const dx = Math.cos(angle), dz = Math.sin(angle);
      const offset = (e.point.x - wall.a.x) * dx + (e.point.z - wall.a.z) * dz;
      st.dispatch([{ op: 'addOpening', opening: { wallId: wall.id, type: st.mode, offset } }]);
      st.setMode('select');
      return;
    }
    st.select({ kind: 'wall', id: wall.id });
  };

  return (
    <group position={[wall.a.x, 0, wall.a.z]} rotation={[0, -angle, 0]}>
      {pieces.map((p, i) => (
        <mesh key={i} position={[p.cx, (p.y0 + p.y1) / 2, 0]} castShadow receiveShadow onPointerDown={onDown}>
          <boxGeometry args={[p.len, p.y1 - p.y0, wall.thickness]} />
          <meshStandardMaterial
            color={wall.color}
            emissive={selected ? '#3b82f6' : mode === 'door' || mode === 'window' ? '#f59e0b' : '#000000'}
            emissiveIntensity={selected ? 0.35 : mode === 'door' || mode === 'window' ? 0.12 : 0}
            roughness={0.9}
          />
        </mesh>
      ))}
      {/* wall top cap in cutaway mode, so it reads like an architectural section */}
      {cutaway && wall.height > CUTAWAY_HEIGHT &&
        pieces.filter((p) => p.y1 >= CUTAWAY_HEIGHT - 0.001).map((p, i) => (
          <mesh key={`cap${i}`} position={[p.cx, CUTAWAY_HEIGHT + 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[p.len, wall.thickness]} />
            <meshBasicMaterial color="#2d2d2d" />
          </mesh>
        ))}
      {openings.map((o) => (
        <OpeningMesh key={o.id} o={o} wall={wall} maxH={maxH} selected={selectedOpening === o.id} />
      ))}
    </group>
  );
}

function OpeningMesh({ o, wall, maxH, selected }: { o: Opening; wall: Wall; maxH: number; selected: boolean }) {
  const onDown = (e: ThreeEvent<PointerEvent>) => {
    const st = useStore.getState();
    if (st.mode !== 'select') return;
    e.stopPropagation();
    st.select({ kind: 'opening', id: o.id });
  };
  const visibleTop = Math.min(o.sill + o.height, maxH);
  if (visibleTop <= o.sill) return null;
  const h = visibleTop - o.sill;
  const y = o.sill + h / 2;
  const hl = selected ? { emissive: '#3b82f6', emissiveIntensity: 0.5 } : {};

  if (o.type === 'window') {
    return (
      <group position={[o.offset, y, 0]}>
        <mesh onPointerDown={onDown}>
          <boxGeometry args={[o.width, h, 0.02]} />
          <meshPhysicalMaterial color="#bfe3f5" transparent opacity={0.35} roughness={0.05} {...hl} />
        </mesh>
        {/* frame */}
        {[
          [0, h / 2, o.width, 0.05],
          [0, -h / 2, o.width, 0.05],
          [-o.width / 2, 0, 0.05, h],
          [o.width / 2, 0, 0.05, h],
          [0, 0, 0.03, h],
        ].map(([x, yy, w, hh], i) => (
          <mesh key={i} position={[x, yy, 0]} onPointerDown={onDown}>
            <boxGeometry args={[w, hh, wall.thickness * 0.6]} />
            <meshStandardMaterial color="#fafafa" {...hl} />
          </mesh>
        ))}
      </group>
    );
  }
  if (o.type === 'door') {
    return (
      <group position={[o.offset, y, 0]}>
        <mesh onPointerDown={onDown} castShadow>
          <boxGeometry args={[o.width - 0.04, h, 0.04]} />
          <meshStandardMaterial color="#c9a27a" {...hl} />
        </mesh>
        <mesh position={[o.width / 2 - 0.12, 0, 0.04]}>
          <sphereGeometry args={[0.03]} />
          <meshStandardMaterial color="#888" metalness={0.8} roughness={0.3} />
        </mesh>
      </group>
    );
  }
  // plain opening: an invisible-ish clickable slab so it can still be selected
  return (
    <mesh position={[o.offset, y, 0]} onPointerDown={onDown}>
      <boxGeometry args={[o.width, h, wall.thickness]} />
      <meshBasicMaterial color="#3b82f6" transparent opacity={selected ? 0.25 : 0.04} depthWrite={false} />
    </mesh>
  );
}
