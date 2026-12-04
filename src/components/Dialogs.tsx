import { useEffect, useState, type ReactNode } from 'react';
import { useStore } from '../store';
import { prepareFloorPlan, type PreparedImage } from '../lib/importPlan';
import { extractPlanFromImage } from '../lib/ai';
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
    setBusy('The AI is reading your floor plan — this takes 20–60 seconds…');
    try {
      const res = await extractPlanFromImage(img, hint, await getToken());
      const st = useStore.getState();
      st.dispatch([{ op: 'replacePlan', plan: res.plan }]);
      st.setUnderlay({ dataUrl: img.dataUrl, widthPx: img.width, heightPx: img.height, metersPerPixel: res.metersPerPixel, originX: 0, originZ: 0, opacity: 0.5, visible: keep });
      if (res.notes) st.pushChat({ role: 'assistant', text: `I built the model from your plan. ${res.notes}\n\nTip: toggle "Plan image" to compare, and tell me what to fix.` });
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
        <button className="btn primary" disabled={!img || !!busy} onClick={buildWithAI}>✨ Build 3D with AI</button>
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
