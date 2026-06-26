import { convertFileSrc } from '@tauri-apps/api/core';
import { getCurrentFilePath } from './fileSystem';

const isTauri = () => {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
};

export function getAssetUrl(relativePath: string | undefined): string | undefined {
  if (!relativePath) return undefined;
  
  // If it's already a full web URL or data base64 string, return it as-is
  if (
    relativePath.startsWith('http://') || 
    relativePath.startsWith('https://') || 
    relativePath.startsWith('data:') ||
    relativePath.startsWith('blob:')
  ) {
    return relativePath;
  }

  // If in Tauri, resolve the absolute local path and convert it into a secure webview URL
  if (isTauri()) {
    const projectPath = getCurrentFilePath();
    if (projectPath) {
      // Normalize to forward slashes for robust cross-platform string manipulation
      const normalizedProjectPath = projectPath.replace(/\\/g, '/');
      const lastSlash = normalizedProjectPath.lastIndexOf('/');
      const projectDir = lastSlash !== -1 ? projectPath.substring(0, lastSlash) : '';
      
      const cleanRelative = relativePath.replace(/\\/g, '/');
      const absolutePath = `${projectDir}/${cleanRelative}`;
      return convertFileSrc(absolutePath);
    }
  }

  // Browser fallback (assumes local assets folder)
  return relativePath;
}
