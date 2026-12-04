import { useEffect, useState } from 'react';

export default function AppExperience() {
  const [offline, setOffline] = useState(!navigator.onLine);
  const [install, setInstall] = useState(null);
  const [ready, setReady] = useState(false);
  const [update, setUpdate] = useState(null);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    let active = true;
    const online = () => setOffline(!navigator.onLine);
    const prompt = event => { event.preventDefault(); setInstall(event); };
    const installed = () => setInstall(null);
    window.addEventListener('online', online);
    window.addEventListener('offline', online);
    window.addEventListener('beforeinstallprompt', prompt);
    window.addEventListener('appinstalled', installed);
    if (!__DESKTOP_BUILD__ && !window.feynmanDesktop && import.meta.env.PROD) {
      import('virtual:pwa-register').then(({ registerSW }) => {
        if (!active) return;
        const applyUpdate = registerSW({
          onOfflineReady: () => active && setReady(true),
          onNeedRefresh: () => active && setUpdate(() => () => applyUpdate(true)),
          onRegisterError: error => console.warn('离线页面暂不可用', error),
        });
      });
    }
    return () => {
      active = false;
      window.removeEventListener('online', online);
      window.removeEventListener('offline', online);
      window.removeEventListener('beforeinstallprompt', prompt);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);
  async function handleInstall() {
    await install.prompt(); await install.userChoice; setInstall(null);
  }
  if (!(offline || (!dismissed && (update || ready || install)))) return null;
  return <aside className="app-experience" aria-label="应用状态" role="status">
    <div><strong>{offline ? '当前处于离线状态' : update ? '有新版本可用' : install ? '把学习空间放到桌面' : '离线页面已就绪'}</strong>
      <p>{offline ? '已下载的笔记可以阅读和编辑，恢复联网后自动同步。登录和 AI 功能需要联网。' : update ? '请先保存正在编辑的内容，再刷新应用。' : install ? '安装后可从桌面或主屏幕直接打开。' : '笔记与草稿可保存在本机。共享电脑上可在同步中心清除当前账号的本机数据。'}</p></div>
    {!offline && update && <button type="button" onClick={update}>刷新应用</button>}
    {!offline && !update && install && <button type="button" onClick={handleInstall}>安装应用</button>}
    {!offline && <button type="button" className="app-experience-close" aria-label="关闭应用提示" onClick={() => setDismissed(true)}>×</button>}
  </aside>;
}
