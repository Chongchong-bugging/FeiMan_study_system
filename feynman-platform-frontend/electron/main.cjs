const { app, BrowserWindow, Menu, dialog, session, ipcMain } = require('electron');
const path = require('node:path');
const { startDesktopServer } = require('./server.cjs');
// 启动期诊断：设置 FEYNMAN_DEBUG_LOG 后把关键步骤写进文件，便于排查“窗口没出现就退出”。
const debugLog = (...parts) => {
  if (!process.env.FEYNMAN_DEBUG_LOG) return;
  try { require('node:fs').appendFileSync(process.env.FEYNMAN_DEBUG_LOG, `${new Date().toISOString()} ${parts.join(' ')}\n`); } catch { /* 日志失败不能影响启动 */ }
};
debugLog('main loaded');
// 自动化验收用：设置 FEYNMAN_DEBUG_PORT 才打开 DevTools 协议端口，正常启动没有副作用。
if (process.env.FEYNMAN_DEBUG_PORT) app.commandLine.appendSwitch('remote-debugging-port', process.env.FEYNMAN_DEBUG_PORT);
process.on('uncaughtException', error => debugLog('uncaught', error && error.stack));
process.on('unhandledRejection', error => debugLog('unhandledRejection', error && error.stack));
app.on('before-quit', () => debugLog('before-quit'));
app.on('will-quit', () => debugLog('will-quit'));
if (process.env.FEYNMAN_USER_DATA_DIR) app.setPath('userData', path.resolve(process.env.FEYNMAN_USER_DATA_DIR));
let localServer;
let startUrl;
const trusted = url => { try { return new URL(url).origin === new URL(startUrl).origin; } catch { return false; } };
const backendUrl = () => process.env.FEYNMAN_BACKEND_URL || 'http://127.0.0.1:3000';
const senderWindow = event => BrowserWindow.fromWebContents(event.sender);
const aboutDialog = () => ({
  type: 'info', title: '关于费曼学习平台', message: '费曼学习平台',
  detail: `版本 ${app.getVersion()}\n记录、解释、验证。\n第十五次课程：Electron 桌面端与 PWA\n登录、同步和 AI 功能需要连接后端。`,
});

// 自绘标题栏的窗口控制：Windows/Linux 没有系统标题栏，最小化/最大化/关闭都由渲染层按钮触发。
ipcMain.handle('window:minimize', event => { senderWindow(event)?.minimize(); });
ipcMain.handle('window:toggle-maximize', event => {
  const win = senderWindow(event);
  if (!win) return false;
  if (win.isMaximized()) win.unmaximize(); else win.maximize();
  return win.isMaximized();
});
ipcMain.handle('window:is-maximized', event => Boolean(senderWindow(event)?.isMaximized()));
ipcMain.handle('window:close', event => { senderWindow(event)?.close(); });
ipcMain.handle('window:reload', event => { senderWindow(event)?.webContents.reload(); });
ipcMain.handle('window:toggle-devtools', event => { senderWindow(event)?.webContents.toggleDevTools(); });
ipcMain.handle('window:toggle-fullscreen', event => {
  const win = senderWindow(event);
  if (!win) return false;
  win.setFullScreen(!win.isFullScreen());
  return win.isFullScreen();
});
ipcMain.handle('window:about', event => dialog.showMessageBox(senderWindow(event), aboutDialog()));
ipcMain.handle('window:quit', () => { app.quit(); });

// 主进程与渲染进程的 IPC：渲染进程通过 preload 暴露的两个方法取本机信息、探测后端。
ipcMain.handle('desktop:info', () => ({
  version: app.getVersion(),
  platform: process.platform,
  arch: process.arch,
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  node: process.versions.node,
  packaged: app.isPackaged,
  url: startUrl || '',
  backend: backendUrl(),
}));
ipcMain.handle('desktop:check-backend', async () => {
  try {
    const response = await fetch(`${backendUrl()}/api/health`, { signal: AbortSignal.timeout(4000) });
    const detail = await response.text();
    return { ok: response.ok, status: response.status, detail: detail.slice(0, 200) };
  } catch (error) {
    return { ok: false, status: 0, detail: error.message };
  }
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1360, height: 900, minWidth: 360, minHeight: 600,
    title: '费曼学习平台', backgroundColor: '#f5f5f0',
    // Windows/Linux 去掉系统标题栏，改用渲染层自绘的标题栏；
    // macOS 保留系统红绿灯，避免自绘后与系统手势冲突。
    frame: process.platform === 'darwin',
    icon: path.join(__dirname, '../public/pwa-512x512.png'), show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true },
  });
  win.once('ready-to-show', () => win.show());
  const notifyMaximized = () => { if (!win.isDestroyed()) win.webContents.send('window:maximized', win.isMaximized()); };
  win.on('maximize', notifyMaximized);
  win.on('unmaximize', notifyMaximized);
  // 没有系统菜单栏后，把最常用的原生快捷键手动接回来（否则 F5 / Ctrl+R / F11 都会失效）。
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const key = String(input.key || '').toLowerCase();
    if (key === 'f5' || (input.control && !input.shift && key === 'r')) { event.preventDefault(); win.webContents.reload(); }
    else if (input.control && input.shift && key === 'i') { event.preventDefault(); win.webContents.toggleDevTools(); }
    else if (key === 'f11') { event.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => { if (!trusted(url)) event.preventDefault(); });
  win.webContents.on('will-redirect', (event, url) => { if (!trusted(url)) event.preventDefault(); });
  win.webContents.on('will-prevent-unload', event => {
    const response = dialog.showMessageBoxSync(win, {
      type: 'question', title: '尚未保存的修改', message: '离开当前页面？',
      detail: '已自动保存的本机草稿可以恢复，尚未保存的修改可能丢失。',
      buttons: ['离开页面', '继续编辑'], defaultId: 1, cancelId: 1,
    });
    if (response === 0) event.preventDefault();
  });
  win.webContents.on('did-fail-load', (_event, code, description, url) => debugLog('did-fail-load', code, description, url));
  win.webContents.on('render-process-gone', (_event, details) => debugLog('render-process-gone', details && details.reason));
  win.on('closed', () => debugLog('window closed'));
  win.loadURL(startUrl).catch(error => {
    // 页面在初次加载期间跳转或刷新时，Electron 会以 ERR_ABORTED 结束旧导航。
    // 这不是资源加载失败，显示原生模态框会阻塞本机 HTTP 服务。
    if (error.code === 'ERR_ABORTED' || error.errno === -3 || win.isDestroyed()) return;
    dialog.showErrorBox('页面加载失败', error.message);
  });
  return win;
}
if (!app.requestSingleInstanceLock()) { debugLog('single-instance-lock failed -> quit'); app.quit(); }
else {
  app.on('second-instance', () => { const win = BrowserWindow.getAllWindows()[0]; if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    debugLog('whenReady');
    if (!app.isPackaged && process.env.ELECTRON_START_URL) {
      const devUrl = new URL(process.env.ELECTRON_START_URL);
      if (devUrl.origin !== 'http://127.0.0.1:5173') throw new Error('桌面开发地址必须是 http://127.0.0.1:5173');
      startUrl = devUrl.href;
    } else {
      const local = await startDesktopServer({ root: path.join(__dirname, '../dist-electron'), backend: process.env.FEYNMAN_BACKEND_URL || 'http://127.0.0.1:3000' });
      localServer = local.server; startUrl = local.origin;
      debugLog('server started', startUrl);
    }
    const allowed = (contents, permission) => contents && ['media', 'fullscreen'].includes(permission) && trusted(contents.getURL());
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => callback(Boolean(allowed(contents, permission))));
    session.defaultSession.setPermissionCheckHandler((contents, permission) => Boolean(allowed(contents, permission)));
    // 非 macOS 不再挂系统菜单栏：菜单项改由渲染层自绘的标题栏提供，
    // 快捷键在 createWindow 的 before-input-event 里续上。
    Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([
      { role: 'appMenu' },
      { label: '文件', submenu: [{ label: '学习首页', click: () => BrowserWindow.getFocusedWindow()?.loadURL(startUrl) }, { type: 'separator' }, { label: '退出', role: 'quit' }] },
      { label: '编辑', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
      { label: '视图', submenu: [{ label: '刷新', role: 'reload' }, { label: '开发者工具', role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { label: '全屏', role: 'togglefullscreen' }] },
      { label: '帮助', submenu: [{ label: '关于费曼学习平台', click: () => dialog.showMessageBox(BrowserWindow.getFocusedWindow(), aboutDialog()) }] },
    ]) : null);
    createWindow();
    debugLog('window created');
  }).catch(error => { debugLog('startup failed', error && error.message); dialog.showErrorBox('桌面启动失败', error.code === 'EADDRINUSE' ? '桌面本地端口 17815 被占用，请关闭占用程序后重试。' : error.message); app.quit(); });
  app.on('activate', () => { if (startUrl && BrowserWindow.getAllWindows().length === 0) createWindow(); });
  app.on('window-all-closed', () => { debugLog('window-all-closed'); if (process.platform !== 'darwin') app.quit(); });
  app.on('will-quit', () => { localServer?.close(); localServer?.closeAllConnections(); });
}
