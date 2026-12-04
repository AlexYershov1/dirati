import { useEffect, useRef, useState } from 'react';
import { AuthGate, useSession } from './components/AuthGate';
import { FurnitureSection, LeftPanel, ToolHint, ToolsSection } from './components/LeftPanel';
import { Properties } from './components/Properties';
import { ChatPanel } from './components/ChatPanel';
import { ImportDialog, PeopleDialog, ProjectsDialog } from './components/Dialogs';
import { Scene } from './three/Scene';
import { requestFit, screenToFloor, snap } from './three/sceneRefs';
import { useStore } from './store';
import { ConflictError, listProjects, loadProject, overrideRemote, saveProject, watchProject } from './lib/projects';
import { samplePlan } from './lib/sample';
import { aiConfigured } from './lib/ai';

const MOBILE_QUERY = '(max-width: 760px), (max-height: 500px) and (max-width: 1000px)';
function useIsMobile() {
  const [m, setM] = useState(() => window.matchMedia(MOBILE_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const f = () => setM(mq.matches);
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, []);
  return m;
}

type Sheet = 'tools' | 'furniture' | 'chat' | 'props';
const SHEETS: { id: Sheet; icon: string; label: string }[] = [
  { id: 'tools', icon: '🧱', label: 'Build' },
  { id: 'furniture', icon: '🛋️', label: 'Furniture' },
  { id: 'chat', icon: '✨', label: 'Ask AI' },
  { id: 'props', icon: '🎨', label: 'Edit' },
];

export default function App() {
  return (
    <AuthGate>
      <Workspace />
    </AuthGate>
  );
}

function Workspace() {
  const session = useSession();
  const [dialog, setDialog] = useState<'import' | 'projects' | 'people' | null>(null);
  const [rightTab, setRightTab] = useState<'chat' | 'props'>('chat');
  const mobile = useIsMobile();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const mode = useStore((s) => s.mode);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [conflict, setConflict] = useState<{ by?: string; deleted?: boolean } | null>(null);
  const [notice, setNotice] = useState('');
  const projectId = useStore((s) => s.projectId);
  const name = useStore((s) => s.projectName);
  const dirty = useStore((s) => s.dirty);
  const selection = useStore((s) => s.selection);
  const underlay = useStore((s) => s.underlay);
  const cutaway = useStore((s) => s.cutaway);
  const topView = useStore((s) => s.topView);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const st = useStore.getState;

  // on start: open the most recent design, or the sample apartment if there is none
  useEffect(() => {
    listProjects()
      .then(async (list) => {
        if (list.length) {
          const p = await loadProject(list[0].id);
          st().load({ id: p.id, name: p.name, plan: p.plan, underlay: p.underlay, chat: p.chat });
        } else {
          st().load({ id: null, name: 'Sample apartment', plan: samplePlan(), underlay: null });
        }
        requestFit();
      })
      .catch((e) => console.error(e));
  }, []);

  // switch to the properties tab when something is selected
  useEffect(() => {
    if (!selection) return;
    setRightTab('props');
    // phone: follow the selection only if the AI/edit sheet is already open (don't cover the thing being dragged)
    setSheet((cur) => (cur === 'chat' || cur === 'props' ? 'props' : cur));
  }, [selection]);

  const removeSelected = () => {
    const s = st();
    const sel = s.selection;
    if (!sel) return;
    const op = { wall: 'removeWall', opening: 'removeOpening', item: 'removeItem', room: 'removeRoom' }[sel.kind] as 'removeWall';
    s.dispatch([{ op, id: sel.id }]);
  };
  const rotateSelected = () => {
    const s = st();
    const it = s.selection?.kind === 'item' ? s.plan.items.find((i) => i.id === s.selection!.id) : null;
    if (it) s.dispatch([{ op: 'updateItem', id: it.id, changes: { rotation: (it.rotation + 90) % 360 } }]);
  };

  // ---- someone else saved this design (another person, phone or tab): follow along, or ask if we have edits too
  const who = (by?: string) => (by && by !== session.email ? by.split('@')[0] : 'Another device');
  const loadLatest = async () => {
    const id = st().projectId;
    if (!id) return;
    const p = await loadProject(id);
    st().load({ id: p.id, name: p.name, plan: p.plan, underlay: p.underlay, chat: p.chat });
    setConflict(null);
  };
  useEffect(() => {
    if (!projectId || session.localMode) return;
    return watchProject(projectId, (info) => {
      if (info.deleted) { setConflict(info); return; }
      if (!st().dirty && !saving.current) {
        loadLatest()
          .then(() => { setNotice(`${who(info.by)} just changed this design — showing the latest version.`); setTimeout(() => setNotice(''), 6000); })
          .catch(console.error);
      } else setConflict(info);
    });
  }, [projectId]);

  // ---- autosave, 2s after the last change
  const saving = useRef(false);
  useEffect(() => {
    if (!dirty || conflict) return;
    const t = setTimeout(async () => {
      if (saving.current) return;
      saving.current = true;
      setSaveState('saving');
      try {
        const s = st();
        const id = await saveProject({ id: s.projectId, name: s.projectName, plan: s.plan, underlay: s.underlay, chat: s.chat });
        if (!s.projectId) useStore.setState({ projectId: id });
        // only clear dirty if nothing changed while saving
        if (st().plan === s.plan && st().underlay === s.underlay && st().chat === s.chat && st().projectName === s.projectName) st().markSaved();
        setSaveState('saved');
      } catch (e) {
        if (e instanceof ConflictError) { setConflict({ by: e.by }); setSaveState('saved'); }
        else { console.error(e); setSaveState('error'); }
      } finally {
        saving.current = false;
      }
    }, 2000);
    return () => clearTimeout(t);
  });

  // ---- keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const s = st();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? s.redo() : s.undo(); return; }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); s.redo(); return; }
      if (e.key === 'Escape') { s.setWallDraft(null); s.setMode('select'); s.select(null); }
      const sel = s.selection;
      if (!sel) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const op = { wall: 'removeWall', opening: 'removeOpening', item: 'removeItem', room: 'removeRoom' }[sel.kind] as 'removeWall';
        s.dispatch([{ op, id: sel.id }]);
      }
      if (e.key.toLowerCase() === 'r' && sel.kind === 'item') {
        const it = s.plan.items.find((i) => i.id === sel.id);
        if (it) s.dispatch([{ op: 'updateItem', id: it.id, changes: { rotation: (it.rotation + (e.shiftKey ? 15 : 90)) % 360 } }]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---- drop furniture from the catalog onto the 3D view
  const onDrop = (e: React.DragEvent) => {
    const type = e.dataTransfer.getData('application/x-dirati-item');
    if (!type) return;
    e.preventDefault();
    const p = screenToFloor(e.clientX, e.clientY);
    if (!p) return;
    const s = st();
    s.dispatch([{ op: 'addItem', item: { type, x: snap(p.x), z: snap(p.z) } }]);
    const items = st().plan.items;
    s.setMode('select');
    s.select({ kind: 'item', id: items[items.length - 1].id });
  };

  const screenshot = () => {
    const c = document.querySelector('.viewport canvas') as HTMLCanvasElement | null;
    if (!c) return;
    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = `${name || 'dirati'}.png`;
    a.click();
  };

  return (
    <div className="app">
      <header className="top">
        <div className="brand">🏠<span className="lbl"> Dirati</span></div>
        <input className="pname" value={name} onChange={(e) => st().setName(e.target.value)} />
        <span className={`save ${saveState}`}>
          {saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Save failed' : dirty ? 'Unsaved' : session.localMode && !mobile ? 'Saved in this browser' : 'Saved'}
        </span>
        <div className="spacer" />
        <button className="btn" disabled={!canUndo} onClick={() => st().undo()} title="Undo (Ctrl+Z)">↶</button>
        <button className="btn" disabled={!canRedo} onClick={() => st().redo()} title="Redo">↷</button>
        <button className="btn" onClick={() => setDialog('projects')} title="Designs">📁<span className="lbl"> Designs</span></button>
        {session.isAdmin && <button className="btn" onClick={() => setDialog('people')} title="People">👥<span className="lbl"> People</span></button>}
        {!session.localMode && (
          <button className="btn" onClick={() => session.signOut()} title={`Sign out ${session.email ?? ''}`}>{mobile ? '⏏' : 'Sign out'}</button>
        )}
      </header>

      {session.localMode && (
        <div className="banner">Local mode — Firebase isn't configured, so there's no login and designs are saved only in this browser. See README to set it up.</div>
      )}
      {notice && <div className="banner info">{notice}</div>}
      {conflict && (
        <div className="banner conflict">
          {conflict.deleted ? (
            <span>This design was deleted on another device. Your copy here won't be saved unless you keep it.</span>
          ) : (
            <span><b>{who(conflict.by)}</b> changed this design while you were editing it here. Which version do you want?</span>
          )}
          {!conflict.deleted && <button className="btn small primary" onClick={() => loadLatest().catch(console.error)}>Load the latest</button>}
          <button className="btn small" onClick={() => {
            if (conflict.deleted) useStore.setState({ projectId: null, dirty: true });
            else { overrideRemote(st().projectId!); useStore.setState({ dirty: true }); }
            setConflict(null);
          }}>{conflict.deleted ? 'Keep it as a new design' : 'Keep mine (replaces theirs)'}</button>
        </div>
      )}
      {!aiConfigured && <div className="banner">The AI server isn't connected yet (VITE_AI_WORKER_URL). Manual editing works; see README step 4.</div>}

      <div className={`main ${mobile ? 'mobile' : ''}`}>
        {!mobile && <LeftPanel onImport={() => setDialog('import')} />}

        <div className="viewport" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
          <Scene />
          <div className="view-tools">
            <button className={`btn small ${!topView ? 'primary' : ''}`} onClick={() => topView && st().toggle('topView')}>3D</button>
            <button className={`btn small ${topView ? 'primary' : ''}`} onClick={() => !topView && st().toggle('topView')}>Top</button>
            <button className={`btn small ${cutaway ? 'primary' : ''}`} onClick={() => st().toggle('cutaway')} title="Lower the walls to see inside">Cut walls</button>
            <button className="btn small" onClick={() => requestFit()}>Fit</button>
            <button className="btn small" onClick={screenshot}>📷</button>
            {underlay && (
              <>
                <button className={`btn small ${underlay.visible ? 'primary' : ''}`} onClick={() => st().patchUnderlay({ visible: !underlay.visible })}>Plan image</button>
                {underlay.visible && (
                  <>
                    <input type="range" min={0.1} max={1} step={0.05} value={underlay.opacity} onChange={(e) => st().patchUnderlay({ opacity: parseFloat(e.target.value) })} title="Image opacity" />
                    <button className="btn small" title="Change the image scale (if the model and image don't line up)" onClick={() => {
                      const w = underlay.widthPx * underlay.metersPerPixel;
                      const v = parseFloat(prompt('Width of the whole image in meters:', w.toFixed(2)) || '');
                      if (v > 0) st().patchUnderlay({ metersPerPixel: v / underlay.widthPx });
                    }}>Scale image</button>
                  </>
                )}
              </>
            )}
            <button className="btn small" title="If the whole model is too big/small, scale it" onClick={() => {
              const f = parseFloat(prompt('Scale the whole model by (e.g. 1.1 = 10% bigger):', '1') || '');
              if (f > 0 && f !== 1) st().dispatch([{ op: 'scalePlan', factor: f }]);
            }}>Scale model</button>
          </div>
        </div>

        {!mobile && (
          <aside className="right">
            <div className="tabs">
              <button className={rightTab === 'chat' ? 'on' : ''} onClick={() => setRightTab('chat')}>✨ Ask AI</button>
              <button className={rightTab === 'props' ? 'on' : ''} onClick={() => setRightTab('props')}>🎨 Edit selected</button>
            </div>
            {rightTab === 'chat' ? <ChatPanel /> : <Properties />}
          </aside>
        )}

        {mobile && !sheet && mode !== 'select' && <div className="float-hint"><ToolHint compact /></div>}
        {mobile && !sheet && mode === 'select' && selection && (
          <div className="sel-bar">
            <span className="muted">{selection.kind === 'item' ? 'Furniture' : selection.kind === 'opening' ? 'Door / window' : selection.kind === 'room' ? 'Floor' : 'Wall'} selected</span>
            <button className="btn small primary" onClick={() => setSheet('props')}>🎨 Edit</button>
            {selection.kind === 'item' && <button className="btn small" onClick={rotateSelected}>↻</button>}
            <button className="btn small danger" onClick={removeSelected}>🗑</button>
            <button className="btn small" onClick={() => st().select(null)}>✕</button>
          </div>
        )}
        {mobile && sheet && (
          <div className={`sheet ${sheet === 'chat' ? 'tall' : ''}`}>
            <div className="sheet-head">
              <b>{SHEETS.find((x) => x.id === sheet)!.icon} {SHEETS.find((x) => x.id === sheet)!.label}</b>
              <button className="btn small" onClick={() => setSheet(null)} aria-label="Close">✕</button>
            </div>
            <div className="sheet-body">
              {sheet === 'tools' && <ToolsSection onImport={() => { setSheet(null); setDialog('import'); }} onPicked={() => setSheet(null)} />}
              {sheet === 'furniture' && <section><FurnitureSection onAdded={() => setSheet(null)} /></section>}
              {sheet === 'chat' && <ChatPanel />}
              {sheet === 'props' && <Properties />}
            </div>
          </div>
        )}
      </div>

      {mobile && (
        <nav className="bottom-nav">
          {SHEETS.map((x) => (
            <button key={x.id} className={sheet === x.id ? 'on' : ''} onClick={() => setSheet(sheet === x.id ? null : x.id)}>
              <span className="ic">{x.icon}</span>
              <span>{x.label}</span>
              {x.id === 'props' && selection && <i className="dot" />}
            </button>
          ))}
        </nav>
      )}

      {dialog === 'import' && <ImportDialog onClose={() => setDialog(null)} />}
      {dialog === 'projects' && <ProjectsDialog onClose={() => setDialog(null)} onOpened={() => requestFit()} />}
      {dialog === 'people' && <PeopleDialog onClose={() => setDialog(null)} />}
    </div>
  );
}
