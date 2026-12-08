const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('shortsAPI', {
  // Window controls (frameless native desktop UX)
  windowControl: (action) => ipcRenderer.invoke('window:control', action),

  // Antigravity IDE/CLI account integration
  getAntigravityStatus: () => ipcRenderer.invoke('antigravity:status'),
  loginWithChrome: () => ipcRenderer.invoke('antigravity:loginChrome'),
  generateShorts: (options) => ipcRenderer.invoke('antigravity:generate', options),
  cancelGeneration: () => ipcRenderer.invoke('antigravity:cancel'),
  createDemoShorts: (options) => ipcRenderer.invoke('antigravity:demo', options),

  // Scene images
  fetchAllImages: (storyboard) => ipcRenderer.invoke('images:fetchAll', storyboard),
  refetchSceneImage: (payload) => ipcRenderer.invoke('images:refetchScene', payload),
  pickLocalSceneImage: (payload) => ipcRenderer.invoke('images:pickLocal', payload),

  // Supertonic Korean TTS
  getTtsStatus: (modelVersion) => ipcRenderer.invoke('tts:status', modelVersion),
  downloadTtsModels: (modelVersion) => ipcRenderer.invoke('tts:download', modelVersion),
  previewVoice: (options) => ipcRenderer.invoke('tts:preview', options),
  synthesizeVoice: (payload) => ipcRenderer.invoke('tts:synthesize', payload),

  // Project management
  listProjects: () => ipcRenderer.invoke('projects:list'),
  loadProject: (folderName) => ipcRenderer.invoke('projects:load', folderName),
  saveProject: (storyboard, folderName) => ipcRenderer.invoke('projects:save', { storyboard, folderName }),
  deleteProject: (folderName) => ipcRenderer.invoke('projects:delete', folderName),
  revealProjectFolder: (folderPath) => ipcRenderer.invoke('projects:reveal', folderPath),

  // Native Electron + FFmpeg MP4 Export
  exportMp4: (storyboard, quality) => ipcRenderer.invoke('export:mp4', { storyboard, quality }),

  // Streaming progress events from Main -> Renderer
  onGenerationProgress: (callback) => {
    const listener = (_, payload) => callback(payload);
    ipcRenderer.on('antigravity:progress', listener);
    return () => ipcRenderer.removeListener('antigravity:progress', listener);
  },
  onTtsProgress: (callback) => {
    const listener = (_, payload) => callback(payload);
    ipcRenderer.on('tts:progress', listener);
    return () => ipcRenderer.removeListener('tts:progress', listener);
  },
  onExportProgress: (callback) => {
    const listener = (_, payload) => callback(payload);
    ipcRenderer.on('export:progress', listener);
    return () => ipcRenderer.removeListener('export:progress', listener);
  },
});
