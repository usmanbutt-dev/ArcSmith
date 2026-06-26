import { useEffect, useRef } from 'react';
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

    let unlistenFn: (() => void) | null = null;
    let unlistenActionFn: (() => void) | null = null;

    // Flag to suppress the echo-back sync when the store update was triggered
    // by an incoming API event (RACE-01: prevents write-back loop)
    const isApiUpdate = { current: false };
    let syncDebounceTimer: ReturnType<typeof setTimeout> | null = null;

    // Listen for project updates received via Rust TCP REST API
    listen<string>('load_project_api', (event) => {
      try {
        const parsed = JSON.parse(event.payload);
        // Mark next store mutation as API-originated so we skip the echo-sync
        isApiUpdate.current = true;
        store.loadProjectFromApi(parsed);
      } catch (e) {
        console.error("[ArcSmith API] Failed to parse API-received project payload:", e);
      }
    }).then((unsub) => {
      unlistenFn = unsub;
    });

    // Listen for specific editor actions (undo, redo, select_node, set_active_scene)
    listen<{action: string, payload?: any}>('execute_editor_action', (event) => {
      const { action, payload } = event.payload;
      if (action === 'undo') {
        store.undo();
      } else if (action === 'redo') {
        store.redo();
      } else if (action === 'new_project') {
        store.newProject();
      } else if (action === 'select_node') {
        store.setSelectedNodeId(payload?.nodeId || null);
      } else if (action === 'set_active_scene') {
        store.setActiveSceneId(payload?.sceneId || 'default');
      }
    }).then((unsub) => {
      unlistenActionFn = unsub;
    });

    // Synchronize initial project state
    invoke('sync_project_state', { projectJson: JSON.stringify(store.project) })
      .catch(err => console.error("[ArcSmith API] Initial sync failed:", err));

    // Subscribe to store updates to notify Rust backend Mutex.
    // Uses a debounce to prevent flooding Tauri IPC during rapid updates like
    // node dragging (IMPROVEMENT-03). Echo-back from API events is suppressed
    // via the isApiUpdate flag (RACE-01).
    const unsubStore = useProjectStore.subscribe(() => {
      if (isApiUpdate.current) {
        // Skip exactly one sync cycle — the API-triggered store mutation
        isApiUpdate.current = false;
        return;
      }
      // Debounce: coalesce rapid successive updates into a single IPC call
      if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
      syncDebounceTimer = setTimeout(() => {
        const currentProject = useProjectStore.getState().project;
        invoke('sync_project_state', { projectJson: JSON.stringify(currentProject) })
          .catch(err => console.error("[ArcSmith API] State sync failed:", err));
      }, 50);
    });

    return () => {
      if (unlistenFn) unlistenFn();
      if (unlistenActionFn) unlistenActionFn();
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
