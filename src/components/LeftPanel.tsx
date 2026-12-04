import { useState } from 'react';
import { CATALOG, CATEGORIES } from '../catalog';
import { useStore, type Mode } from '../store';
import { viewCenter } from '../three/sceneRefs';

const TOOLS: { mode: Mode; label: string; hint: string }[] = [
  { mode: 'select', label: '👆 Select / move', hint: 'Click things to edit, drag furniture' },
  { mode: 'wall', label: '🧱 Draw walls', hint: 'Click to start, click to add corners. Right-click or Esc to stop.' },
  { mode: 'door', label: '🚪 Add door', hint: 'Click on a wall to put a door there' },
  { mode: 'window', label: '🪟 Add window', hint: 'Click on a wall to put a window there' },
];

export function LeftPanel({ onImport }: { onImport: () => void }) {
  return (
    <aside className="left">
      <ToolsSection onImport={onImport} />
      <section className="grow">
        <FurnitureSection />
      </section>
    </aside>
  );
}

/** Upload button + drawing tools. onPicked runs after a tool is chosen (the phone layout closes its sheet). */
export function ToolsSection({ onImport, onPicked }: { onImport: () => void; onPicked?: () => void }) {
  const mode = useStore((s) => s.mode);
  const setMode = useStore((s) => s.setMode);
  return (
    <>
      <section>
        <button className="btn primary block" onClick={onImport}>📄 Upload floor plan</button>
      </section>
      <section>
        <div className="label">Tools</div>
        {TOOLS.map((t) => (
          <button key={t.mode} className={`tool ${mode === t.mode ? 'on' : ''}`} onClick={() => { setMode(t.mode); onPicked?.(); }} title={t.hint}>
            {t.label}
          </button>
        ))}
        {mode !== 'select' && <ToolHint />}
      </section>
    </>
  );
}

/** What to do with the current tool, plus a Done button (there is no Esc / right-click on a phone). */
export function ToolHint({ compact }: { compact?: boolean }) {
  const mode = useStore((s) => s.mode);
  if (mode === 'select') return null;
  const t = TOOLS.find((x) => x.mode === mode);
  const hint = mode === 'wall' ? 'Tap/click to start a wall, then tap each corner.' : t?.hint;
  return (
    <div className={`hint tool-hint ${compact ? 'compact' : ''}`}>
      <span>{hint}</span>
      <button className="btn small" onClick={() => { const s = useStore.getState(); s.setWallDraft(null); s.setMode('select'); }}>Done</button>
    </div>
  );
}

/** Furniture catalog. onAdded runs after an item is placed (the phone layout closes its sheet so you can see it). */
export function FurnitureSection({ onAdded }: { onAdded?: () => void }) {
  const setMode = useStore((s) => s.setMode);
  const dispatch = useStore((s) => s.dispatch);
  const select = useStore((s) => s.select);
  const [cat, setCat] = useState<string>('Living');
  const [q, setQ] = useState('');

  const add = (type: string) => {
    const c = viewCenter();
    const errs = dispatch([{ op: 'addItem', item: { type, x: c.x, z: c.z } }]);
    if (!errs.length) {
      const items = useStore.getState().plan.items;
      select({ kind: 'item', id: items[items.length - 1].id });
      setMode('select');
      onAdded?.();
    }
  };

  const list = CATALOG.filter((c) => (q ? c.name.toLowerCase().includes(q.toLowerCase()) : c.category === cat));

  return (
    <>
      <div className="label">Furniture & decor <span className="muted small desktop-only">— drag into the room or click</span></div>
      <input className="search" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
      {!q && (
        <div className="chips">
          {CATEGORIES.map((c) => (
            <button key={c} className={`chip ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>{c}</button>
          ))}
        </div>
      )}
      <div className="catalog">
        {list.map((c) => (
          <button
            key={c.key}
            className="cat-item"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('application/x-dirati-item', c.key);
              e.dataTransfer.effectAllowed = 'copy';
            }}
            onClick={() => add(c.key)}
          >
            <span className="emoji">{c.emoji}</span>
            <span>{c.name}</span>
            <span className="muted tiny">{c.size.w}×{c.size.d} m</span>
          </button>
        ))}
      </div>
    </>
  );
}
