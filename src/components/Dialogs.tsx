import { useEffect, useState, type ReactNode } from 'react';
import { useStore } from '../store';
import { prepareFloorPlan, type PreparedImage } from '../lib/importPlan';
import { extractPlanFromImage, nameRooms } from '../lib/ai';
import { detectWalls, type DetectResult } from '../lib/detectWalls';
import { planFromDetection, type RoomLabel } from '../lib/planFromDetection';
import { addPerson, deleteProject, listPeople, listProjects, loadProject, removePerson, type AllowedPerson, type ProjectSummary } from '../lib/projects';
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

  const onFile = async (f?: File) => {
    if (!f) return;
    setErr('');
    setBusy('Reading file…');
    try { setImg(await prepareFloorPlan(f)); } catch (e) { setErr((e as Error).message); }
    setBusy('');
  };

  const buildWithAI = async () => {
    if (!img) return;
    setErr('');
    setBusy('Finding the walls…');
    await new Promise((r) => setTimeout(r, 30)); // let the message paint before the heavy work
    try {
      // 1. walls, doors, windows and rooms are measured by code from the drawing itself
      let det: DetectResult | null = null;
      if (img.analysis) {
        try { det = detectWalls(img.analysis); } catch { det = null; }
      }
      const st = useStore.getState();
      if (det && det.walls.length >= 4 && det.rooms.length >= 1) {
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
        // 3. hand sketches / photos without filled walls: fall back to letting the AI draw everything
        setBusy("Couldn't measure walls in this image — letting the AI read it instead (20–60 seconds)…");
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
      {busy && <p className="busy">{busy}</p>}
      {err && <p className="error">{err}</p>}
      <div className="row end">
        <button className="btn" disabled={!img || !!busy} onClick={traceOnly}>Trace it myself</button>
        <button className="btn primary" disabled={!img || !!busy} onClick={buildWithAI}>✨ Build 3D model</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- Projects
export function ProjectsDialog({ onClose, onOpened }: { onClose: () => void; onOpened: () => void }) {
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  const [err, setErr] = useState('');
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
      {err && <p className="error">{err}</p>}
      {!list && <p>Loading…</p>}
      {list && !list.length && <p className="muted">No saved designs yet.</p>}
      <ul className="plist">
        {list?.map((p) => (
          <li key={p.id}>
            <button className="linklike" onClick={() => open(p.id)}>{p.name}</button>
            <span className="muted small">{p.updatedAt ? new Date(p.updatedAt).toLocaleString() : ''}{p.updatedBy ? ` · ${p.updatedBy}` : ''}</span>
            <button className="btn small danger" onClick={async () => { if (confirm(`Delete "${p.name}" permanently?`)) { await deleteProject(p.id); refresh(); } }}>Delete</button>
          </li>
        ))}
      </ul>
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
