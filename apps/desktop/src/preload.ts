import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('auramixDesktop', {
  isDesktop: true,
  platform: process.platform,
  openExternal: (url: string) => ipcRenderer.invoke('auramix:open-external', url),
  checkForUpdates: () => ipcRenderer.invoke('auramix:updater-action', 'check'),
  installUpdateNow: () => ipcRenderer.invoke('auramix:updater-action', 'install'),
});
