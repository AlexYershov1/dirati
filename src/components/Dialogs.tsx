import { useEffect, useState, type ReactNode } from 'react';
import { useStore } from '../store';
import { prepareFloorPlan, type PreparedImage } from '../lib/importPlan';
import { extractPlanFromImage, nameRooms } from '../lib/ai';
import { detectWalls, type DetectResult } from '../lib/detectWalls';
import { planFromDetection, type RoomLabel } from '../lib/planFromDetection';
import {
  addPerson, deleteTree, descendantsOf, forkProject, listPeople, listProjects, loadProject, mergeIntoParent, removePerson, saveProject,
  type AllowedPerson, type ProjectSummary,
} from '../lib/projects';
import { emptyPlan } from '../types';
import { samplePlan } from '../lib/sample';
import { requestFit } from '../three/sceneRefs';
import { useSession } from './AuthGate';

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="modal-bg" onMouseDown={onClose}>
      <div className={`modal ${wide ? 'wide' : ''}`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="btn icon" onClick={onClose}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Import
export function ImportDialog({ onClose }: { onClose: () => void }) {
  const { getToken } = useSession();
  const [img, setImg] = useState<PreparedImage | null>(null);
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState<string>('');
  const [err, setErr] = useState('');
  const [keep, setKeep] = useState(true);
  const hasModel = useStore((s) => s.plan.walls.length > 0);
  const [asNew, setAsNew] = useState(hasModel); // don't overwrite a design that already has walls unless asked
  const [poor, setPoor] = useState(false); // the walls couldn't be measured well → offer the AI guess instead

  const onFile = async (f?: File) => {
    if (!f) return;
    setErr('');
    setPoor(false);
    setBusy('Reading file…');
    try { setImg(await prepareFloorPlan(f)); } catch (e) { setErr((e as Error).message); }
    setBusy('');
  };

  /** Upload into a fresh design instead of replacing the open one. */
  const startTarget = () => {
    if (!asNew) return;
    const st = useStore.getState();
    st.load({ id: null, name: 'New floor plan', plan: emptyPlan(), underlay: null, chat: [] });
  };

  const buildWithAI = async (forceAI = false) => {
    if (!img) return;
    setErr('');
    setBusy(forceAI ? 'The AI is reading your floor plan (20–60 seconds)…' : 'Finding the walls…');
    await new Promise((r) => setTimeout(r, 30)); // let the message paint before the heavy work
    try {
      // 1. walls, doors, windows and rooms are measured by code from the drawing itself
      let det: DetectResult | null = null;
      if (img.analysis && !forceAI) {
        try { det = detectWalls(img.analysis); } catch { det = null; }
      }
      const detArea = det ? det.rooms.reduce((s, r) => s + r.area, 0) * det.metersPerPx ** 2 : 0;
      const good = !!det && det.walls.length >= 4 && det.rooms.length >= 2 && detArea >= 15;
      if (!good && !forceAI) {
        // photos of printed plans, sketches: the measurement is unreliable — don't silently build junk
        setPoor(true);
        setErr(
          "I couldn't find clear walls in this image, so a model from it would be wrong. " +
            'This happens with photos of printed plans (shadows, angle, hatched walls). Best: upload the architect\'s PDF, or a straight scan/screenshot of it. ' +
            'Or: "Trace it myself" (draw the walls over the image), or let the AI guess (rough).',
        );
        setBusy('');
        return;
      }
      startTarget();
      const st = useStore.getState();
      if (det && good) {
        const toStored = img.width / img.analysis!.width; // analysis px → stored image px
        const m = det.metersPerPx;
        // 2. the AI only names the rooms (best effort — the model is usable without it)
        let labels: (RoomLabel | undefined)[] = [];
        setBusy('Found the walls — asking the AI to name the rooms…');
        try {
          const req = det.rooms.map((rm, i) => {
            const xs = rm.polygon.map((p) => p.x), ys = rm.polygon.map((p) => p.y);
            return { n: i + 1, x: rm.center.x * toStored, y: rm.center.y * toStored, areaM2: rm.area * m * m, widthM: (Math.max(...xs) - Math.min(...xs)) * m, depthM: (Math.max(...ys) - Math.min(...ys)) * m };
          });
          const res = await nameRooms(img, req, hint, await getToken());
          labels = det.rooms.map((_, i) => res.rooms.find((x) => Number(x.n) === i + 1));
        } catch { /* keep "Room 1, 2, …" */ }
        const plan = planFromDetection(det, labels);
        st.dispatch([{ op: 'replacePlan', plan }]);
        st.setUnderlay({ dataUrl: img.dataUrl, widthPx: img.width, heightPx: img.height, metersPerPixel: m / toStored, originX: 0, originZ: 0, opacity: 0.5, visible: keep });
        const area = det.rooms.reduce((s, r) => s + r.area, 0) * m * m;
        st.pushChat({
          role: 'assistant',
          text: `I measured your plan: ${plan.walls.length} wall pieces, ${plan.openings.length} doors/windows and ${plan.rooms.length} spaces (~${Math.round(area)} m² of floor). ${det.scaleNote}\n\n` +
            `Check it against the plan image (toggle "Plan image"). Things worth fixing: building parts like the stairwell can be deleted, and door/window types can be switched by clicking them. Or just tell me, e.g. "delete the stairwell" or "the opening in the bedroom is a window".`,
        });
      } else {
        // 3. the user asked for the AI's rough guess
        const res = await extractPlanFromImage(img, hint, await getToken());
        st.dispatch([{ op: 'replacePlan', plan: res.plan }]);
        st.setUnderlay({ dataUrl: img.dataUrl, widthPx: img.width, heightPx: img.height, metersPerPixel: res.metersPerPixel, originX: 0, originZ: 0, opacity: 0.5, visible: keep });
        if (res.notes) st.pushChat({ role: 'assistant', text: `I built the model from your plan. ${res.notes}\n\nThis was an AI guess (the image had no clear wall fill), so check it against the plan image and tell me what to fix.` });
      }
      requestFit();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy('');
  };

  const traceOnly = () => {
    if (!img) return;
    startTarget();
    const mpp = parseFloat(prompt('How many meters wide is the whole image? (estimate — you can adjust later)', '15') || '15') / img.width;
    useStore.getState().setUnderlay({ dataUrl: img.dataUrl, widthPx: img.width, heightPx: img.height, metersPerPixel: mpp, originX: 0, originZ: 0, opacity: 0.6, visible: true });
    useStore.getState().setMode('wall');
    useStore.getState().toggle('topView');
    requestFit();
    onClose();
  };

  return (
    <Modal title="Upload a floor plan" onClose={onClose}>
      <p className="muted small">PDF (first page) or an image (PNG/JPG). A clean architect plan with dimensions works best.</p>
      <input type="file" accept="application/pdf,image/*" onChange={(e) => onFile(e.target.files?.[0])} />
      {img && <img className="preview" src={img.dataUrl} alt="floor plan preview" />}
      <label className="field">
        <span>Anything that helps the AI? (optional)</span>
        <textarea rows={2} dir="auto" value={hint} onChange={(e) => setHint(e.target.value)} placeholder="e.g. Apartment is about 95 m². The living room is 5.4 m wide. Ignore the furniture drawn in the plan." />
      </label>
      <label className="check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Show the plan image under the 3D model</label>
      {hasModel && (
        <label className="check"><input type="checkbox" checked={!asNew} onChange={(e) => setAsNew(!e.target.checked)} /> Replace the open design (otherwise a new design is made)</label>
      )}
      {busy && <p className="busy">{busy}</p>}
      {err && <p className="error">{err}</p>}
      <div className="row end">
        <button className="btn" disabled={!img || !!busy} onClick={traceOnly}>Trace it myself</button>
        {poor && <button className="btn" disabled={!img || !!busy} onClick={() => buildWithAI(true)}>Let the AI guess</button>}
        <button className="btn primary" disabled={!img || !!busy} onClick={() => buildWithAI()}>✨ Build 3D model</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- Projects
/** A design's current content: the in-memory state when it's the open one (saved first), otherwise from storage. */
async function contentOf(id: string) {
  const s = useStore.getState();
  if (s.projectId === id) {
    if (s.dirty) {
      await saveProject({ id, name: s.projectName, plan: s.plan, underlay: s.underlay, chat: s.chat });
      s.markSaved();
    }
    return { name: s.projectName, plan: s.plan, underlay: s.underlay, chat: s.chat };
  }
  return loadProject(id);
}

export function ProjectsDialog({ onClose, onOpened }: { onClose: () => void; onOpened: () => void }) {
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const currentId = useStore((s) => s.projectId);
  const refresh = () => listProjects().then(setList).catch((e) => setErr(e.message));
  useEffect(() => { refresh(); }, []);

  const open = async (id: string) => {
    try {
      const p = await loadProject(id);
      useStore.getState().load({ id: p.id, name: p.name, plan: p.plan, underlay: p.underlay, chat: p.chat });
      onOpened();
      onClose();
    } catch (e) { setErr((e as Error).message); }
  };
  const fresh = () => {
    const name = prompt('Name for the new design:', 'Our apartment');
    if (!name) return;
    useStore.getState().load({ id: null, name, plan: emptyPlan(), underlay: null });
    onClose();
  };
  const run = async (label: string, job: () => Promise<void>) => {
    setErr(''); setBusy(label);
    try { await job(); } catch (e) { setErr((e as Error).message); refresh(); } finally { setBusy(''); }
  };

  const byId = new Map((list ?? []).map((p) => [p.id, p]));
  const kids = (id: string) => (list ?? []).filter((c) => c.parentId === id).sort((a, b) => a.name.localeCompare(b.name));
  const roots = (list ?? []).filter((p) => !p.parentId || !byId.has(p.parentId));

  const fork = (p: ProjectSummary) => run(`Forking "${p.name}"…`, async () => {
    const name = prompt(`Name for the new sub design of "${p.name}":`, `${p.name} – option ${kids(p.id).length + 1}`);
    if (!name) return;
    const c = await contentOf(p.id);
    const id = await forkProject(p.id, name, c);
    useStore.getState().load({ id, name, plan: c.plan, underlay: c.underlay, chat: c.chat });
    onOpened(); onClose();
  });

  const merge = (p: ProjectSummary) => run(`Merging "${p.name}"…`, async () => {
    const parent = byId.get(p.parentId!)!;
    const all = descendantsOf(parent.id, list!);
    const others = all.length - 1;
    if (!confirm(`Keep "${p.name}" as "${parent.name}"?\n\n"${parent.name}" will be replaced by this version, and all its sub designs (${p.name}${others ? ` and ${others} other${others > 1 ? 's' : ''}` : ''}) will be deleted. This can't be undone.`)) return;
    const c = await contentOf(p.id);
    const id = await mergeIntoParent(p.id, c);
    const merged = await loadProject(id);
    useStore.getState().load({ id, name: merged.name, plan: merged.plan, underlay: merged.underlay, chat: merged.chat });
    onOpened(); onClose();
  });

  const remove = (p: ProjectSummary) => run(`Deleting "${p.name}"…`, async () => {
    const subs = descendantsOf(p.id, list!);
    if (!confirm(`Delete "${p.name}"${subs.length ? ` and its ${subs.length} sub design${subs.length > 1 ? 's' : ''}` : ''} permanently?`)) return;
    await deleteTree(p.id);
    const gone = new Set([p.id, ...subs.map((d) => d.id)]);
    if (currentId && gone.has(currentId)) {
      // the open design is gone: show its parent, or start fresh
      if (p.parentId && byId.has(p.parentId)) { const q = await loadProject(p.parentId); useStore.getState().load({ id: q.id, name: q.name, plan: q.plan, underlay: q.underlay, chat: q.chat }); }
      else useStore.getState().load({ id: null, name: 'New design', plan: emptyPlan(), underlay: null });
    }
    refresh();
  });

  const toggle = (id: string) => setCollapsed((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const node = (p: ProjectSummary, depth: number): ReactNode => {
    const children = kids(p.id);
    const closed = collapsed.has(p.id);
    const isChild = !!p.parentId && byId.has(p.parentId);
    return (
      <li key={p.id} className={depth ? 'sub' : ''}>
        <div className={`trow${p.id === currentId ? ' current' : ''}`}>
          {children.length ? (
            <button className="twisty" onClick={() => toggle(p.id)} aria-label={closed ? 'Expand' : 'Collapse'}>{closed ? '▸' : '▾'}</button>
          ) : <span className="twisty" aria-hidden>{depth ? '└' : '•'}</span>}
          <div className="tname">
            <button className="linklike" onClick={() => open(p.id)}>{p.name}</button>
            {p.id === currentId && <span className="tag">open</span>}
            {closed && <span className="muted small"> · {descendantsOf(p.id, list!).length} sub designs</span>}
            <div className="muted small">{p.updatedAt ? new Date(p.updatedAt).toLocaleString() : ''}{p.updatedBy ? ` · ${p.updatedBy}` : ''}</div>
          </div>
          <div className="tbtns">
            <button className="btn small" disabled={!!busy} onClick={() => fork(p)} title="Make a copy under this design to try another idea">⑂ Fork</button>
            {isChild && <button className="btn small primary" disabled={!!busy} onClick={() => merge(p)} title={`Use this version for "${byId.get(p.parentId!)?.name}" and drop the other options`}>⤴ Merge</button>}
            <button className="btn small danger" disabled={!!busy} onClick={() => remove(p)}>Delete</button>
          </div>
        </div>
        {children.length > 0 && !closed && <ul className="tree">{children.map((c) => node(c, depth + 1))}</ul>}
      </li>
    );
  };

  return (
    <Modal title="Designs" onClose={onClose}>
      <div className="row">
        <button className="btn primary" onClick={fresh}>+ New design</button>
        <button className="btn" onClick={() => {
          useStore.getState().load({ id: null, name: 'Sample apartment', plan: samplePlan(), underlay: null });
          onOpened();
          onClose();
        }}>Try the sample apartment</button>
      </div>
      <p className="muted small">⑂ <b>Fork</b> makes a sub design to try an idea. When you've picked the best option, <b>⤴ Merge</b> it: it replaces its parent and the other options are deleted.</p>
      {err && <p className="error">{err}</p>}
      {busy && <p className="muted">{busy}</p>}
      {!list && <p>Loading…</p>}
      {list && !list.length && <p className="muted">No saved designs yet.</p>}
      <ul className="tree root">{roots.map((p) => node(p, 0))}</ul>
    </Modal>
  );
}

// ---------------------------------------------------------------- People (admin)
export function PeopleDialog({ onClose }: { onClose: () => void }) {
  const [people, setPeople] = useState<AllowedPerson[]>([]);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  const refresh = () => listPeople().then(setPeople).catch((e) => setErr(e.message));
  useEffect(() => { refresh(); }, []);

  return (
    <Modal title="Who can use Dirati" onClose={onClose}>
      <p className="muted small">They sign in with this Google account. Nobody else can get in.</p>
      <ul className="plist">
        {people.map((p) => (
          <li key={p.email}>
            <span>{p.name ? `${p.name} — ` : ''}{p.email}</span>
            <span className="muted small">{p.role}</span>
            {p.role !== 'admin' && <button className="btn small danger" onClick={async () => { await removePerson(p.email); refresh(); }}>Remove</button>}
          </li>
        ))}
      </ul>
      <div className="row">
        <input placeholder="name" value={name} onChange={(e) => setName(e.target.value)} />
        <input placeholder="someone@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button className="btn primary" disabled={!/^\S+@\S+\.\S+$/.test(email)} onClick={async () => {
          try { await addPerson(email, 'member', name); setEmail(''); setName(''); refresh(); } catch (e) { setErr((e as Error).message); }
        }}>Add</button>
      </div>
      {err && <p className="error">{err}</p>}
    </Modal>
  );
}
