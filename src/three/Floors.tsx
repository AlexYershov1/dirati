import { useMemo, useState } from 'react';
import * as THREE from 'three';
import { useLoader, type ThreeEvent } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import { useStore } from '../store';
import type { Room } from '../types';
import { floorTexture } from './textures';
import { snap } from './sceneRefs';

export function Rooms() {
  const rooms = useStore((s) => s.plan.rooms);
  return <group>{rooms.map((r) => <RoomFloor key={r.id} room={r} />)}</group>;
}

function RoomFloor({ room }: { room: Room }) {
  const selected = useStore((s) => s.selection?.kind === 'room' && s.selection.id === room.id);
  const geom = useMemo(() => {
    const shape = new THREE.Shape(room.polygon.map((p) => new THREE.Vector2(p.x, -p.z)));
    return new THREE.ShapeGeometry(shape);
  }, [room.polygon]);
  const tex = floorTexture(room.floorMaterial, room.floorColor);

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    const st = useStore.getState();
    if (st.mode !== 'select' || e.delta > 4) return;
    e.stopPropagation();
    st.select({ kind: 'room', id: room.id });
  };

  return (
    <mesh geometry={geom} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, 0]} receiveShadow onClick={onClick}>
      <meshStandardMaterial
        map={tex}
        color={tex ? '#ffffff' : room.floorColor}
        roughness={room.floorMaterial === 'marble' || room.floorMaterial === 'tile' ? 0.35 : 0.85}
        emissive={selected ? '#3b82f6' : '#000'}
        emissiveIntensity={selected ? 0.2 : 0}
      />
    </mesh>
  );
}

/** The uploaded floor plan, laid on the floor to trace over / check the AI result. */
export function Underlay() {
  const u = useStore((s) => s.underlay);
  if (!u || !u.visible) return null;
  return <UnderlayInner />;
}

function UnderlayInner() {
  const u = useStore((s) => s.underlay)!;
  const tex = useLoader(THREE.TextureLoader, u.dataUrl);
  tex.colorSpace = THREE.SRGBColorSpace;
  const w = u.widthPx * u.metersPerPixel, h = u.heightPx * u.metersPerPixel;
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[u.originX + w / 2, 0.012, u.originZ + h / 2]} raycast={() => null}>
      <planeGeometry args={[w, h]} />
      <meshBasicMaterial map={tex} transparent opacity={u.opacity} depthWrite={false} />
    </mesh>
  );
}

/** Big ground plane: deselects on click, and handles wall drawing. */
export function Ground() {
  const mode = useStore((s) => s.mode);
  const draft = useStore((s) => s.wallDraft);
  const walls = useStore((s) => s.plan.walls);
  const [hover, setHover] = useState<{ x: number; z: number } | null>(null);

  const snapPoint = (x: number, z: number) => {
    // 1) snap to existing wall endpoints within 25cm
    let best: { x: number; z: number } | null = null, bestD = 0.25;
    for (const w of walls) for (const p of [w.a, w.b]) {
      const dd = Math.hypot(p.x - x, p.z - z);
      if (dd < bestD) { bestD = dd; best = p; }
    }
    if (best) return { ...best };
    // 2) keep walls straight (0/90°) when close to it
    if (draft) {
      const dx = x - draft.x, dz = z - draft.z;
      if (Math.abs(dx) > Math.abs(dz) * 6) z = draft.z;
      else if (Math.abs(dz) > Math.abs(dx) * 6) x = draft.x;
    }
    return { x: snap(x), z: snap(z) };
  };

  const onMove = (e: ThreeEvent<PointerEvent>) => {
    if (mode !== 'wall') return;
    setHover(snapPoint(e.point.x, e.point.z));
  };
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return; // it was an orbit drag, not a click
    const st = useStore.getState();
    if (st.mode === 'select') {
      st.select(null);
      return;
    }
    if (st.mode !== 'wall') return;
    const p = snapPoint(e.point.x, e.point.z);
    if (!st.wallDraft) {
      st.setWallDraft(p);
    } else {
      if (Math.hypot(p.x - st.wallDraft.x, p.z - st.wallDraft.z) > 0.05) {
        st.dispatch([{ op: 'addWall', wall: { a: st.wallDraft, b: p } }]);
      }
      st.setWallDraft(p); // keep drawing a chain; Esc or right-click to stop
    }
  };

  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow onPointerMove={onMove} onClick={onClick}
        onContextMenu={(e) => { e.nativeEvent.preventDefault(); useStore.getState().setWallDraft(null); }}>
        <planeGeometry args={[400, 400]} />
        <meshStandardMaterial color="#e9e7e2" roughness={1} />
      </mesh>
      {mode === 'wall' && draft && hover && (
        <Line points={[[draft.x, 0.05, draft.z], [hover.x, 0.05, hover.z]]} color="#2563eb" lineWidth={3} dashed dashSize={0.15} gapSize={0.08} />
      )}
      {mode === 'wall' && draft && hover && (
        <Html position={[(draft.x + hover.x) / 2, 0.3, (draft.z + hover.z) / 2]} center style={{ pointerEvents: 'none' }}>
          <div className="len-label">{Math.hypot(hover.x - draft.x, hover.z - draft.z).toFixed(2)} m</div>
        </Html>
      )}
      {mode === 'wall' && hover && (
        <mesh position={[hover.x, 0.05, hover.z]}>
          <sphereGeometry args={[0.07]} />
          <meshBasicMaterial color="#2563eb" />
        </mesh>
      )}
    </>
  );
}
