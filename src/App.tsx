import { useEffect } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { useTheme } from './hooks/useTheme';
import { useProjectStore } from './store/projectStore.ts';
import GraphCanvas from './components/GraphCanvas.tsx';
import InspectorPanel from './components/InspectorPanel.tsx';
import { Moon, Sun, Sparkles } from 'lucide-react';
import { saveProject, loadProject } from './utils/fileSystem.ts';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

function App() {
  const { toggleTheme, isDark } = useTheme();
  const store = useProjectStore();

  // Synchronize store updates with the Rust background API server
  useEffect(() => {
    const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
    if (!isTauri) return;

    let unlistenFn:       (() => void) | null = null;
    let unlistenActionFn: (() => void) | null = null;
    let unlistenErrFn:    (() => void) | null = null;

    // Counter-based echo suppressor (RACE-A2).
    // Tracks how many load_project_api events are pending so that every
    // one of N queued events suppresses exactly one echo-sync, not just the first.
    const apiUpdatePending = { count: 0 };
    let syncDebounceTimer: ReturnType<typeof setTimeout> | null = null;

    // Listen for project state pushed from the Rust API server
    listen<string>('load_project_api', (event) => {
      try {
        const parsed = JSON.parse(event.payload);
        // Increment counter before the store mutation so the subscriber sees it
        apiUpdatePending.count++;
        store.loadProjectFromApi(parsed);
      } catch (e) {
        console.error('[ArcSmith API] Failed to parse API payload:', e);
      }
    }).then((unsub) => { unlistenFn = unsub; });

    // Listen for editor actions triggered via POST /api/actions
    listen<{ action: string; payload?: any }>('execute_editor_action', (event) => {
      const { action, payload } = event.payload;
      if      (action === 'undo')             store.undo();
      else if (action === 'redo')             store.redo();
      else if (action === 'new_project')      store.newProject();
      else if (action === 'select_node')      store.setSelectedNodeId(payload?.nodeId || null);
      else if (action === 'set_active_scene') store.setActiveSceneId(payload?.sceneId || 'default');
      // Unknown actions are validated in Rust before emission, but warn if one slips through (IMP-A7)
      else console.warn('[ArcSmith API] Unknown editor action received:', action);
    }).then((unsub) => { unlistenActionFn = unsub; });

    // Listen for API server startup errors emitted by Rust (IMP-A3)
    listen<string>('api_server_error', (event) => {
      console.error('[ArcSmith API] Server error:', event.payload);
    }).then((unsub) => { unlistenErrFn = unsub; });

    // Push initial project state into the Rust mutex + signal the startup Condvar
    invoke('sync_project_state', { projectJson: JSON.stringify(store.project) })
      .catch(err => console.error('[ArcSmith API] Initial sync failed:', err));

    // Subscribe to store updates and debounce-sync to Rust (50ms).
    // Echo-back suppression: if the mutation was API-originated, decrement the
    // counter and skip the sync instead of bouncing it back. (RACE-A2)
    const unsubStore = useProjectStore.subscribe(() => {
      if (apiUpdatePending.count > 0) {
        apiUpdatePending.count--;
        return;
      }
      if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
      syncDebounceTimer = setTimeout(() => {
        const currentProject = useProjectStore.getState().project;
        invoke('sync_project_state', { projectJson: JSON.stringify(currentProject) })
          .catch(err => console.error('[ArcSmith API] State sync failed:', err));
      }, 50);
    });

    return () => {
      if (unlistenFn)       unlistenFn();
      if (unlistenActionFn) unlistenActionFn();
      if (unlistenErrFn)    unlistenErrFn();
      if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
      unsubStore();
    };
  }, []);

  const handleNewProject = () => {
    if (confirm("Start a new project? Unsaved changes will be lost.")) {
      store.newProject();
    }
  };

  const handleLoad = async () => {
    await loadProject();
  };

  const handleSave = async () => {
    await saveProject();
  };

  return (
    <ReactFlowProvider>
      <div className="w-full h-full flex flex-col bg-background text-foreground transition-colors duration-200">
        
        {/* Top Navbar */}
        <header className="h-14 border-b border-border bg-card flex items-center justify-between px-4 shrink-0 z-10 shadow-[0_2px_8px_rgba(0,0,0,0.05)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.3)]">
          <div className="flex items-center gap-2">
            <div className="bg-primary/10 p-1.5 rounded-xl border border-primary/20 text-primary flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="flex flex-col">
              <span className="font-bold text-sm tracking-wide">ArcSmith</span>
              <span className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">Narrative Designer</span>
            </div>
          </div>

          {/* Project Title (Middle) */}
          <div className="text-center flex flex-col min-w-0 max-w-sm">
            <span className="text-xs font-semibold truncate text-foreground">{store.project.title}</span>
            <span className="text-[9px] text-muted-foreground truncate">{store.project.description || 'No description'}</span>
          </div>

          {/* Header Controls (Right) */}
          <div className="flex items-center gap-2">
            {/* Theme Toggle */}
            <button
              onClick={toggleTheme}
              className="p-2 rounded-xl border border-border bg-card hover:bg-secondary text-foreground transition-all duration-150 cursor-pointer shadow-sm"
              title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <div className="w-px h-6 bg-border mx-1" />

            {/* Project Buttons */}
            <button
              onClick={handleNewProject}
              className="px-3 py-1.5 rounded-xl border border-border bg-card hover:bg-secondary text-xs font-semibold text-foreground transition-all cursor-pointer shadow-sm"
            >
              New
            </button>
            <button
              onClick={handleLoad}
              className="px-3 py-1.5 rounded-xl border border-border bg-card hover:bg-secondary text-xs font-semibold text-foreground transition-all cursor-pointer shadow-sm"
            >
              Open
            </button>
            <button
              onClick={handleSave}
              className="px-3.5 py-1.5 rounded-xl bg-primary text-primary-foreground hover:opacity-90 text-xs font-semibold transition-all shadow-md shadow-primary/10 cursor-pointer"
            >
              Save
            </button>
          </div>
        </header>

        {/* Main Layout Area */}
        <div className="flex-1 flex min-h-0 overflow-hidden relative">
          {/* Main Canvas Workspace */}
          <main className="flex-1 min-w-0 h-full relative bg-background">
            <GraphCanvas />
          </main>

          {/* Right Inspector Panel */}
          <InspectorPanel />
        </div>
      </div>
    </ReactFlowProvider>
  );
}

export default App;
