import { CATALOG_BY_KEY, itemSize } from '../catalog';
import { useStore } from '../store';
import { wallLength } from '../lib/ops';
import type { FloorMaterial } from '../types';

const PALETTE = ['#f3f1ec', '#ffffff', '#e8e1d5', '#d9cbb5', '#c7b299', '#9fb1a3', '#7d9a8c', '#a9bccf', '#6f87a6', '#2f4858', '#e7c6b5', '#c98f7a', '#b55a4c', '#3b3b3b'];
// white quartz, light marble, beige stone, concrete grey, graphite, black, light oak, walnut
const COUNTERTOPS = ['#f7f6f2', '#ece9e2', '#d8cfc0', '#a3a29e', '#5c5c5c', '#1f1f1f', '#c9a46e', '#6b4a2e'];
const FLOORS: FloorMaterial[] = ['wood', 'tile', 'marble', 'concrete', 'carpet'];

function Num({ label, value, onChange, step = 0.05, min, max }: { label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type="number" step={step} min={min} max={max} value={Math.round(value * 100) / 100} onChange={(e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) onChange(v); }} />
    </label>
  );
}

function Swatches({ value, onPick, palette = PALETTE }: { value?: string; onPick: (c: string) => void; palette?: string[] }) {
  return (
    <div className="swatches">
      {palette.map((c) => (
        <button key={c} className={`swatch ${value === c ? 'on' : ''}`} style={{ background: c }} onClick={() => onPick(c)} title={c} />
      ))}
      <input type="color" value={value || '#ffffff'} onChange={(e) => onPick(e.target.value)} title="Custom color" />
    </div>
  );
}

export function Properties() {
  const sel = useStore((s) => s.selection);
  const plan = useStore((s) => s.plan);
  const dispatch = useStore((s) => s.dispatch);

  if (!sel) {
    return (
      <div className="panel-body muted small">
        Click a wall, door, window, floor or piece of furniture to edit it.
        <ul>
          <li>Drag furniture to move it · <kbd>R</kbd> rotates</li>
          <li><kbd>Delete</kbd> removes · <kbd>Ctrl/⌘+Z</kbd> undo</li>
          <li>Left-drag rotates the view, right-drag pans, scroll zooms</li>
        </ul>
        <button className="btn small" onClick={() => {
          const c = prompt('Paint ALL walls — color (e.g. #e8e1d5):', '#e8e1d5');
          if (c) dispatch([{ op: 'paintWalls', wallIds: 'all', color: c }]);
        }}>Paint all walls…</button>
      </div>
    );
  }

  if (sel.kind === 'wall') {
    const w = plan.walls.find((x) => x.id === sel.id);
    if (!w) return null;
    const upd = (changes: object) => dispatch([{ op: 'updateWall', id: w.id, changes }]);
    const len = wallLength(w);
    return (
      <div className="panel-body">
        <h4>Wall <span className="muted small">{len.toFixed(2)} m</span></h4>
        <div className="row">
          <Num label="Height" value={w.height} onChange={(height) => upd({ height })} />
          <Num label="Thickness" value={w.thickness} onChange={(thickness) => upd({ thickness })} step={0.01} />
        </div>
        <Num label="Length" value={len} onChange={(L) => {
          if (L <= 0.05) return;
          const f = L / len;
          upd({ b: { x: w.a.x + (w.b.x - w.a.x) * f, z: w.a.z + (w.b.z - w.a.z) * f } });
        }} />
        <div className="label">Paint</div>
        <Swatches value={w.color} onPick={(color) => upd({ color })} />
        <div className="row wrap">
          <button className="btn small" onClick={() => dispatch([{ op: 'addOpening', opening: { wallId: w.id, type: 'door' } }])}>+ Door</button>
          <button className="btn small" onClick={() => dispatch([{ op: 'addOpening', opening: { wallId: w.id, type: 'window' } }])}>+ Window</button>
          <button className="btn small" onClick={() => dispatch([{ op: 'addOpening', opening: { wallId: w.id, type: 'opening', width: Math.min(1.6, len * 0.8) } }])}>+ Opening</button>
          <button className="btn small danger" onClick={() => dispatch([{ op: 'removeWall', id: w.id }])}>Take down wall</button>
        </div>
      </div>
    );
  }

  if (sel.kind === 'opening') {
    const o = plan.openings.find((x) => x.id === sel.id);
    const w = o && plan.walls.find((x) => x.id === o.wallId);
    if (!o || !w) return null;
    const upd = (changes: object) => dispatch([{ op: 'updateOpening', id: o.id, changes }]);
    return (
      <div className="panel-body">
        <h4>{o.type === 'door' ? 'Door' : o.type === 'window' ? 'Window' : 'Opening'}</h4>
        <label className="field">
          <span>Type</span>
          <select value={o.type} onChange={(e) => upd({ type: e.target.value, ...(e.target.value === 'window' ? { sill: 0.9, height: 1.3 } : { sill: 0, height: 2.1 }) })}>
            <option value="door">Door</option>
            <option value="window">Window</option>
            <option value="opening">Empty opening</option>
          </select>
        </label>
        <div className="row">
          <Num label="Width" value={o.width} onChange={(width) => upd({ width })} />
          <Num label="Height" value={o.height} onChange={(height) => upd({ height })} />
        </div>
        <div className="row">
          <Num label="From wall start" value={o.offset} onChange={(offset) => upd({ offset })} />
          <Num label="Sill" value={o.sill} onChange={(sill) => upd({ sill })} />
        </div>
        <input type="range" min={o.width / 2} max={wallLength(w) - o.width / 2} step={0.01} value={o.offset} onChange={(e) => upd({ offset: parseFloat(e.target.value) })} />
        <button className="btn small danger" onClick={() => dispatch([{ op: 'removeOpening', id: o.id }])}>Remove (close the wall)</button>
      </div>
    );
  }

  if (sel.kind === 'item') {
    const it = plan.items.find((x) => x.id === sel.id);
    if (!it) return null;
    const entry = CATALOG_BY_KEY[it.type];
    const size = itemSize(it);
    const upd = (changes: object) => dispatch([{ op: 'updateItem', id: it.id, changes }]);
    return (
      <div className="panel-body">
        <h4>{entry?.emoji} {it.label || entry?.name}</h4>
        <div className="row">
          <Num label="Width" value={size.w} onChange={(w) => upd({ size: { ...size, w } })} />
          <Num label="Depth" value={size.d} onChange={(d) => upd({ size: { ...size, d } })} />
          <Num label="Height" value={size.h} onChange={(h) => upd({ size: { ...size, h } })} />
        </div>
        {entry?.hasSeatDepth && (
          <div className="row">
            <Num label="Seat depth" value={it.seatDepth ?? +(size.d / 2).toFixed(2)} onChange={(seatDepth) => upd({ seatDepth })} />
            <span style={{ fontSize: 12, color: "#777", alignSelf: "end" }}>Depth = length of the L's short side</span>
          </div>
        )}
        <div className="row">
          <Num label="Rotation°" value={it.rotation} step={15} onChange={(rotation) => upd({ rotation })} />
          <button className="btn small" onClick={() => upd({ rotation: (it.rotation + 90) % 360 })}>↻ 90°</button>
          <button className="btn small" title="Mirror left-right" onClick={() => upd({ flip: !it.flip })}>⇋ Mirror</button>
        </div>
        <div className="row">
          <Num label="Above floor" value={it.elevation ?? entry?.elevation ?? 0} onChange={(elevation) => upd({ elevation })} />
        </div>
        <div className="label">Color</div>
        <Swatches value={it.color || entry?.color} onPick={(color) => upd({ color })} />
        {entry?.accent && (
          <>
            <div className="label">{entry.accentLabel || 'Second color'}</div>
            <Swatches value={it.accent || entry.accent} onPick={(accent) => upd({ accent })} palette={entry.accentLabel === 'Countertop' ? COUNTERTOPS : undefined} />
          </>
        )}
        <div className="row wrap">
          <button className="btn small" onClick={() => dispatch([{ op: 'addItem', item: { ...it, id: undefined, x: it.x + 0.3, z: it.z + 0.3 } }])}>Duplicate</button>
          <button className="btn small danger" onClick={() => dispatch([{ op: 'removeItem', id: it.id }])}>Remove</button>
        </div>
      </div>
    );
  }

  const r = plan.rooms.find((x) => x.id === sel.id);
  if (!r) return null;
  const upd = (changes: object) => dispatch([{ op: 'updateRoom', id: r.id, changes }]);
  return (
    <div className="panel-body">
      <h4>Room</h4>
      <label className="field"><span>Name</span><input value={r.name} onChange={(e) => upd({ name: e.target.value })} /></label>
      <div className="label">Floor</div>
      <div className="row wrap">
        {FLOORS.map((f) => (
          <button key={f} className={`btn small ${r.floorMaterial === f ? 'primary' : ''}`} onClick={() => upd({ floorMaterial: f })}>{f}</button>
        ))}
      </div>
      <Swatches value={r.floorColor} onPick={(floorColor) => upd({ floorColor })} />
      <button className="btn small" onClick={() => {
        const ids = wallsAroundRoom(plan, r.polygon);
        const c = prompt(`Paint the ${ids.length} walls around "${r.name}" — color:`, '#e8e1d5');
        if (c) dispatch([{ op: 'paintWalls', wallIds: ids, color: c }]);
      }}>Paint this room's walls…</button>
      <button className="btn small danger" onClick={() => dispatch([{ op: 'removeRoom', id: r.id }])}>Remove floor</button>
    </div>
  );
}

/** Walls whose midpoint lies on/near the room's outline. */
function wallsAroundRoom(plan: { walls: { id: string; a: { x: number; z: number }; b: { x: number; z: number } }[] }, poly: { x: number; z: number }[]) {
  const distToSeg = (p: { x: number; z: number }, a: { x: number; z: number }, b: { x: number; z: number }) => {
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
  };
  return plan.walls
    .filter((w) => {
      const m = { x: (w.a.x + w.b.x) / 2, z: (w.a.z + w.b.z) / 2 };
      return poly.some((p, i) => distToSeg(m, p, poly[(i + 1) % poly.length]) < 0.3);
    })
    .map((w) => w.id);
}
