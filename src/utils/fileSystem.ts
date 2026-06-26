import { useProjectStore } from '../store/projectStore.ts';
import type { ProjectData } from '../types/project.ts';

// Check if we are running in Tauri environment
const isTauri = () => {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
};

// Lazy dynamic imports for Tauri to prevent load errors in browser
async function getTauriModules() {
  if (!isTauri()) return null;
  const dialog = await import('@tauri-apps/plugin-dialog');
  const fs = await import('@tauri-apps/plugin-fs');
  const path = await import('@tauri-apps/api/path');
  return { dialog, fs, path };
}

// Global variable to keep track of the current project file path
let currentFilePath: string | null = null;

// Re-entrancy guard to prevent concurrent saves from racing (RACE-02)
let isSaving = false;

export const getCurrentFilePath = () => currentFilePath;

export async function saveProject(saveAs = false): Promise<boolean> {
  // Prevent concurrent save calls from racing on the same file (RACE-02)
  if (isSaving) {
    console.warn('[ArcSmith] saveProject() called while a save is already in progress. Skipping.');
    return false;
  }
  isSaving = true;
  try {
    return await _doSaveProject(saveAs);
  } finally {
    isSaving = false;
  }
}

async function _doSaveProject(saveAs = false): Promise<boolean> {
  const store = useProjectStore.getState();
  const data = JSON.stringify(store.project, null, 2);

  const tauri = await getTauriModules();
  if (tauri) {
    let targetPath = currentFilePath;
    if (saveAs || !targetPath) {
      const selected = await tauri.dialog.save({
        title: "Save ArcSmith Project",
        filters: [{ name: "ArcSmith Project", extensions: ["arcsmith", "json"] }]
      });
      if (!selected) return false;
      targetPath = selected;
    }

    try {
      await tauri.fs.writeTextFile(targetPath, data);
      currentFilePath = targetPath;
      
      // Auto-configure the project title if default
      if (store.project.title === "Untitled Narrative") {
        const filename = await tauri.path.basename(targetPath);
        if (filename) {
          const title = filename.replace(/\.(arcsmith|json)$/i, '');
          store.updateProjectMeta(title, store.project.description);
        }
      }
      return true;
    } catch (err) {
      console.error("Failed to save via Tauri:", err);
      alert("Error saving project: " + err);
      return false;
    }
  } else {
    // Fallback: Browser file download
    try {
      const blob = new Blob([data], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${store.project.title.toLowerCase().replace(/\s+/g, '-') || 'narrative'}.arcsmith`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      return true;
    } catch (err) {
      console.error("Failed to save via Browser:", err);
      return false;
    }
  }
}

export async function loadProject(fileBlob?: Blob): Promise<boolean> {
  const store = useProjectStore.getState();
  const tauri = await getTauriModules();

  if (tauri) {
    try {
      const selected = await tauri.dialog.open({
        title: "Open ArcSmith Project",
        multiple: false,
        filters: [{ name: "ArcSmith Project", extensions: ["arcsmith", "json"] }]
      });
      if (!selected || typeof selected !== 'string') return false;

      const content = await tauri.fs.readTextFile(selected);
      const parsed = JSON.parse(content) as ProjectData;
      
      // Validate schema — environments is included (EDGE-23)
      if (parsed.scenes && parsed.nodes && parsed.characters && parsed.variables && parsed.environments !== undefined) {
        store.loadProject(parsed);
        currentFilePath = selected; // Update currentFilePath on load for correct asset resolution (EDGE-24)
        return true;
      } else {
        alert("Invalid project format: Missing core structure keys (scenes, nodes, characters, variables, environments).");
        return false;
      }
    } catch (err) {
      console.error("Failed to load via Tauri:", err);
      alert("Error loading project: " + err);
      return false;
    }
  } else if (fileBlob) {
    // Browser FileReader loading path
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const content = e.target?.result as string;
          const parsed = JSON.parse(content) as ProjectData;
          if (parsed.scenes && parsed.nodes && parsed.characters && parsed.variables && parsed.environments !== undefined) {
            store.loadProject(parsed);
            resolve(true);
          } else {
            alert("Invalid project format: Missing core structure keys.");
            resolve(false);
          }
        } catch (err) {
          console.error("Failed to load JSON file:", err);
          resolve(false);
        }
      };
      reader.readAsText(fileBlob);
    });
  } else {
    // Browser fallback: open a hidden <input type="file"> picker (IMPROVEMENT-07)
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.arcsmith,.json';
      input.style.display = 'none';
      document.body.appendChild(input);
      input.onchange = async () => {
        const file = input.files?.[0];
        document.body.removeChild(input);
        if (!file) { resolve(false); return; }
        const result = await loadProject(file);
        resolve(result);
      };
      input.oncancel = () => {
        document.body.removeChild(input);
        resolve(false);
      };
      input.click();
    });
  }
}

export async function importAsset(): Promise<string | null> {
  const store = useProjectStore.getState();
  const tauri = await getTauriModules();

  if (tauri) {
    if (!currentFilePath) {
      alert("Please save your project first before importing assets. This enables self-contained relative asset pathing.");
      const saved = await saveProject();
      if (!saved) return null;
    }

    try {
      const selected = await tauri.dialog.open({
        title: "Import Storyboard or Portrait Asset",
        multiple: false,
        filters: [{ name: "Image Files", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }]
      });
      if (!selected || typeof selected !== 'string') return null;

      // Extract original file name natively
      const fileName = await tauri.path.basename(selected);
      if (!fileName) return null;

      // Get project parent directory natively
      const projectDir = await tauri.path.dirname(currentFilePath!);
      const assetsDir = await tauri.path.join(projectDir, 'assets');
      
      // Ensure assets folder exists
      try {
        await tauri.fs.mkdir(assetsDir, { recursive: true });
      } catch (e) {
        // Directory might already exist, ignore error
      }

      const destPath = await tauri.path.join(assetsDir, fileName);
      
      // Check for filename collision and append numeric suffix if needed (EDGE-22)
      let finalDestPath = destPath;
      let finalFileName = fileName;
      const extDot = fileName.lastIndexOf('.');
      const baseName = extDot !== -1 ? fileName.substring(0, extDot) : fileName;
      const ext = extDot !== -1 ? fileName.substring(extDot) : '';
      let collisionCount = 1;
      while (true) {
        try {
          await tauri.fs.stat(finalDestPath);
          // File exists — try next suffix
          finalFileName = `${baseName}_${collisionCount}${ext}`;
          finalDestPath = await tauri.path.join(assetsDir, finalFileName);
          collisionCount++;
        } catch {
          // stat threw (file does not exist) — safe to use this path
          break;
        }
      }
      
      // Copy asset file natively
      await tauri.fs.copyFile(selected, finalDestPath);

      // Register the asset using relative pathing
      const relativePath = `assets/${finalFileName}`;
      store.addAsset(relativePath);
      return relativePath;
    } catch (err) {
      console.error("Failed to copy asset:", err);
      alert("Error importing asset: " + err);
      return null;
    }
  } else {
    // Fallback: Browser mock upload or user input url
    const fileUrl = prompt("Enter Image Asset URL or base64 data:");
    if (!fileUrl) return null;
    store.addAsset(fileUrl);
    return fileUrl;
  }
}
