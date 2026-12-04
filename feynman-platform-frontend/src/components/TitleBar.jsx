import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * 桌面端自绘标题栏。
 * Windows/Linux 用 frame:false 去掉了系统标题栏和菜单栏，这个组件负责：
 * 拖动窗口（-webkit-app-region: drag）、菜单入口、最小化/最大化/关闭。
 * 浏览器与 PWA 里 window.feynmanDesktop 不存在，组件直接不渲染。
 */
const MENU_ITEMS = [
  { key: 'home', label: '学习首页' },
  { key: 'reload', label: '刷新页面' },
  { key: 'devtools', label: '开发者工具' },
  { key: 'fullscreen', label: '进入全屏' },
  { key: 'about', label: '关于费曼学习平台' },
  { key: 'quit', label: '退出应用' },
];

function TitleBar() {
  const api = typeof window === 'undefined' ? null : window.feynmanDesktop;
  const navigate = useNavigate();
  const [maximized, setMaximized] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);
  const available = Boolean(api?.desktop && api?.minimize);

  useEffect(() => {
    if (!available) return undefined;
    document.documentElement.classList.add('desktop-chrome');
    api.isMaximized?.().then(setMaximized).catch(() => {});
    const unsubscribe = api.onMaximizedChange?.(setMaximized);
    return () => {
      document.documentElement.classList.remove('desktop-chrome');
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [available, api]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointerDown = event => { if (!menuRef.current?.contains(event.target)) setMenuOpen(false); };
    const onKeyDown = event => { if (event.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  if (!available) return null;

  function runAction(key) {
    setMenuOpen(false);
    if (key === 'home') navigate('/');
    else if (key === 'reload') api.reload();
    else if (key === 'devtools') api.toggleDevTools();
    else if (key === 'fullscreen') api.toggleFullScreen();
    else if (key === 'about') api.showAbout();
    else if (key === 'quit') api.quit();
  }

  return <div className="title-bar" onDoubleClick={() => api.toggleMaximize()}>
    <div className="title-bar-left">
      <span className="title-bar-mark" aria-hidden="true">f.</span>
      <span className="title-bar-name">费曼学习平台</span>
      <div className="title-bar-menu-wrap" ref={menuRef}>
        <button
          type="button"
          className="title-bar-menu"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(open => !open)}
        >
          <span className="title-bar-menu-dots" aria-hidden="true">⋯</span>菜单
        </button>
        {menuOpen && <div className="title-bar-dropdown" role="menu">
          {MENU_ITEMS.map(item => <button
            key={item.key}
            type="button"
            role="menuitem"
            className={item.key === 'quit' ? 'title-bar-item title-bar-item-quit' : 'title-bar-item'}
            onClick={() => runAction(item.key)}
          >{item.label}</button>)}
        </div>}
      </div>
    </div>
    <div className="title-bar-controls">
      <button type="button" className="title-bar-button" aria-label="最小化" title="最小化" onClick={() => api.minimize()}>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.6 6h6.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /></svg>
      </button>
      <button type="button" className="title-bar-button" aria-label={maximized ? '还原窗口' : '最大化'} title={maximized ? '还原窗口' : '最大化'} onClick={() => api.toggleMaximize()}>
        {maximized
          ? <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.2 4.2V2.6h5.2v5.2H7.8M2.6 4.2h5.2v5.2H2.6z" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" /></svg>
          : <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><rect x="2.9" y="2.9" width="6.2" height="6.2" rx="1" fill="none" stroke="currentColor" strokeWidth="1.1" /></svg>}
      </button>
      <button type="button" className="title-bar-button title-bar-close" aria-label="关闭" title="关闭" onClick={() => api.close()}>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3.2 3.2l5.6 5.6M8.8 3.2l-5.6 5.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /></svg>
      </button>
    </div>
  </div>;
}

export default TitleBar;