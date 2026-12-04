const { contextBridge, ipcRenderer } = require('electron');

// 渲染进程只能用这里白名单出去的能力，nodeIntegration 依然是关的。
// 窗口控制（最小化/最大化/关闭）也是白名单方法，渲染层拿不到 BrowserWindow。
contextBridge.exposeInMainWorld('feynmanDesktop', Object.freeze({
  desktop: true,
  getAppInfo: () => ipcRenderer.invoke('desktop:info'),
  checkBackend: () => ipcRenderer.invoke('desktop:check-backend'),
  minimize: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  close: () => ipcRenderer.invoke('window:close'),
  reload: () => ipcRenderer.invoke('window:reload'),
  toggleDevTools: () => ipcRenderer.invoke('window:toggle-devtools'),
  toggleFullScreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),
  showAbout: () => ipcRenderer.invoke('window:about'),
  quit: () => ipcRenderer.invoke('window:quit'),
  // 最大化状态由主进程推送，渲染层只负责订阅；返回取消订阅函数。
  onMaximizedChange: callback => {
    const listener = (_event, value) => { if (typeof callback === 'function') callback(Boolean(value)); };
    ipcRenderer.on('window:maximized', listener);
    return () => ipcRenderer.removeListener('window:maximized', listener);
  },
}));