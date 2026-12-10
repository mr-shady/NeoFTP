import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('neoftpDesktop', {
  isDesktop: true,
  platform: process.platform,
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke('neoftp:pickFolder'),
  pickFile: (): Promise<string | null> => ipcRenderer.invoke('neoftp:pickFile'),
  windowMinimize: (): Promise<void> => ipcRenderer.invoke('neoftp:windowMinimize'),
  windowToggleMaximize: (): Promise<boolean> =>
    ipcRenderer.invoke('neoftp:windowToggleMaximize'),
  windowClose: (): Promise<void> => ipcRenderer.invoke('neoftp:windowClose'),
  windowIsMaximized: (): Promise<boolean> =>
    ipcRenderer.invoke('neoftp:windowIsMaximized'),
  onMaximizeChange: (cb: (maximized: boolean) => void): (() => void) => {
    const listener = (_ev: Electron.IpcRendererEvent, maximized: boolean) => cb(maximized);
    ipcRenderer.on('neoftp:maximizeChanged', listener);
    return () => ipcRenderer.removeListener('neoftp:maximizeChanged', listener);
  },
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('neoftp:openExternal', url),
  launchInstallerAndQuit: (filePath: string): Promise<boolean> =>
    ipcRenderer.invoke('neoftp:launchInstallerAndQuit', filePath),
  getPathForFile: (file: File): string => {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch {
      return '';
    }
  },
});
