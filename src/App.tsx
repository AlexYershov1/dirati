import { useEffect, useRef, useState } from 'react';
import { AuthGate, useSession } from './components/AuthGate';
import { LeftPanel } from './components/LeftPanel';
import { Properties } from './components/Properties';
import { ChatPanel } from './components/ChatPanel';
import { ImportDialog, PeopleDialog, ProjectsDialog } from './components/Dialogs';
import { Scene } from './three/Scene';
import { requestFit, screenToFloor, snap } from './three/sceneRefs';
import { useStore } from './store';
import { listProjects, loadProject, saveProject } from './lib/projects';
import { samplePlan } from './lib/sample';
import { aiConfigured } from './lib/ai';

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
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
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
  useEffect(() => { if (selection) setRightTab('props'); }, [selection]);

  // ---- autosave, 2s after the last change
  const saving = useRef(false);
  useEffect(() => {
    if (!dirty) return;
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
        console.error(e);
        setSaveState('error');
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
        <div className="brand">🏠 Dirati</div>
        <input className="pname" value={name} onChange={(e) => st().setName(e.target.value)} />
        <span className={`save ${saveState}`}>
          {saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Save failed' : dirty ? 'Unsaved' : session.localMode ? 'Saved in this browser' : 'Saved'}
        </span>
        <div className="spacer" />
        <button className="btn" disabled={!canUndo} onClick={() => st().undo()} title="Undo (Ctrl+Z)">↶</button>
        <button className="btn" disabled={!canRedo} onClick={() => st().redo()} title="Redo">↷</button>
        <button className="btn" onClick={() => setDialog('projects')}>📁 Designs</button>
        {session.isAdmin && <button className="btn" onClick={() => setDialog('people')}>👥 People</button>}
        {!session.localMode && (
          <button className="btn" onClick={() => session.signOut()} title={session.email ?? ''}>Sign out</button>
        )}
      </header>

      {session.localMode && (
        <div className="banner">Local mode — Firebase isn't configured, so there's no login and designs are saved only in this browser. See README to set it up.</div>
      )}
      {!aiConfigured && <div className="banner">The AI server isn't connected yet (VITE_AI_WORKER_URL). Manual editing works; see README step 4.</div>}

      <div className="main">
        <LeftPanel onImport={() => setDialog('import')} />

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

        <aside className="right">
          <div className="tabs">
            <button className={rightTab === 'chat' ? 'on' : ''} onClick={() => setRightTab('chat')}>✨ Ask AI</button>
            <button className={rightTab === 'props' ? 'on' : ''} onClick={() => setRightTab('props')}>🎨 Edit selected</button>
          </div>
          {rightTab === 'chat' ? <ChatPanel /> : <Properties />}
        </aside>
      </div>

      {dialog === 'import' && <ImportDialog onClose={() => setDialog(null)} />}
      {dialog === 'projects' && <ProjectsDialog onClose={() => setDialog(null)} onOpened={() => requestFit()} />}
      {dialog === 'people' && <PeopleDialog onClose={() => setDialog(null)} />}
    </div>
  );
}
