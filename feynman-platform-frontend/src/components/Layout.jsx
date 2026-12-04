import { Suspense } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';
import DynamicBackground from './DynamicBackground.jsx';
import TitleBar from './TitleBar.jsx';
import { useAuth } from '../context/AuthContext.jsx';

/**
 * 导航按用途分组，并给每个功能一句可见的说明。
 * 说明文字用 aria-hidden 排除在可访问名之外，链接名保持与原有一致。
 */
const NAV_GROUPS = [
  {
    title: '知识记录',
    items: [
      { to: '/', label: '知识库', hint: '全部笔记与学习状态', icon: 'home', end: true },
      { to: '/kp/new', label: '新建知识点', hint: '用自己的话写下一篇', icon: 'book' },
      { to: '/knowledge-base', label: '私有知识库', hint: '文档分块与向量索引', icon: 'layers' },
    ],
  },
  {
    title: '可视化',
    items: [
      { to: '/graph', label: '知识图谱', hint: '二维力导向关系网', icon: 'graph' },
      { to: '/3d-world', label: '3D视界', hint: '知识宇宙与知识地球', icon: 'planet' },
      { to: '/knowledge-universe', label: '知识宇宙', hint: '带引力布局的星图', icon: 'globe' },
    ],
  },
  {
    title: 'AI 学习',
    items: [
      { to: '/agent', label: 'AI助手', hint: '基于整个知识库对话', icon: 'message' },
      { to: '/training', label: 'AI追问训练', hint: '你讲 AI 问，找知识缺口', icon: 'spark' },
    ],
  },
  {
    title: '数据',
    items: [
      { to: '/sync', label: '同步中心', hint: '本机草稿与云端状态', icon: 'refresh' },
    ],
  },
];

const SECTION_NAMES = [
  ['/account', '个人中心'],
  ['/training', 'AI 追问训练'],
  ['/sync', '同步中心'],
  ['/knowledge-universe', '知识宇宙'],
  ['/3d-world', '3D 视界'],
  ['/graph', '知识图谱'],
  ['/agent', 'AI 助手'],
  ['/knowledge-base', '私有知识库'],
  ['/kp/new', '新建知识点'],
  ['/kp/edit/', '编辑知识点'],
  ['/kp/', '知识笔记'],
  ['/quiz/', '理解测评'],
  ['/feynman/', '费曼练习'],
];

function resolveSection(pathname) {
  for (const [prefix, name] of SECTION_NAMES) {
    if (prefix === '/' ? pathname === '/' : pathname.startsWith(prefix)) return name;
  }
  return '知识库';
}

function Layout() {
  const { token, user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const pageContent = <Suspense fallback={<div className="page route-loading" role="status"><span className="evaluation-spinner" />正在打开页面…</div>}><Outlet /></Suspense>;

  if (['/login', '/register'].includes(location.pathname)) {
    return <><DynamicBackground /><TitleBar /><div className="authentication-shell">{pageContent}</div></>;
  }

  const section = resolveSection(location.pathname);

  function handleLogout() {
    logout();
    navigate('/login', { replace: true });
  }

  return (
    <>
      <DynamicBackground />
      <TitleBar />
      <div className="app-shell">
        <header className="topbar">
          <div className="workspace-context">
            <Link to="/" className="mobile-brand" aria-label="费曼学习平台首页">f.</Link>
            <span>我的学习空间</span>
            <Icon name="chevron" size={13} />
            <strong>{section}</strong>
          </div>
          <div className="topbar-right">
            {token && user && <Link to="/account" className="account-chip" aria-label={`个人中心：${user.username || user.email}`} title={`${user.username || ''} ${user.email || ''}`}>
              <span className="account-avatar" aria-hidden="true">{(user.username || user.email || '?').trim().slice(0, 1).toUpperCase()}</span>
              <span className="account-name"><strong>{user.username || '我的账号'}</strong><small>{user.email}</small></span>
            </Link>}
            <span className="course-label"><Icon name="lock" size={13} />私人空间</span>
            {token
              ? <button className="topbar-link topbar-button" type="button" onClick={handleLogout}>退出登录 <Icon name="arrow" size={16} /></button>
              : <Link className="topbar-link" to="/register">开始学习 <Icon name="arrow" size={16} /></Link>}
          </div>
        </header>

        <div className="workspace">
          <aside className="sidebar" aria-label="侧边栏">
            <div className="sidebar-inner">
              <Link to="/" className="brand sidebar-brand" aria-label="费曼学习平台首页"><span className="workspace-monogram">f.</span><span className="workspace-brand-type">费曼<span>Personal knowledge space</span></span></Link>

              {token ? (
                <nav className="side-nav nav-groups" aria-label="主导航">
                  {NAV_GROUPS.map(group => (
                    <div className="nav-group" key={group.title}>
                      <p className="nav-group-title">{group.title}</p>
                      {group.items.map(({ to, label, hint, icon, end }) => (
                        <NavLink key={to} to={to} end={end} title={hint} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
                          <Icon name={icon} size={19} />
                          <span className="nav-item-text"><strong>{label}</strong><small aria-hidden="true">{hint}</small></span>
                          <span className="nav-arrow" aria-hidden="true">↗</span>
                        </NavLink>
                      ))}
                    </div>
                  ))}
                </nav>
              ) : (
                <>
                  <p className="nav-caption">学习空间 <span>WORKSPACE</span></p>
                  <nav className="side-nav" aria-label="主导航">
                    {[{ to: '/login', label: '登录账号', hint: '回到你的私人空间', icon: 'user' },
                      { to: '/register', label: '创建账号', hint: '开始记录第一篇笔记', icon: 'book' }].map(({ to, label, hint, icon }) => (
                      <NavLink key={to} to={to} title={hint} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
                        <Icon name={icon} size={19} />
                        <span className="nav-item-text"><strong>{label}</strong><small aria-hidden="true">{hint}</small></span>
                        <span className="nav-arrow" aria-hidden="true">↗</span>
                      </NavLink>
                    ))}
                  </nav>
                </>
              )}

              <div className="sidebar-spacer" />
              <div className="sidebar-guide"><span className="sidebar-guide-symbol" aria-hidden="true"><Icon name="spark" size={22} /></span><strong>理解，比记住更重要。</strong><p>记录、解释、验证。<br />让每一次学习留下自己的思考。</p><Link to="/kp/new">记录新的思考<Icon name="arrow" size={14} /></Link></div>
              <div className="sidebar-footer">{token && user ? <><Icon name="lock" size={12} /><Link to="/account" className="sidebar-footer-link" title={`${user.email} · 打开个人中心`}>{user.email}</Link></> : <><Icon name="lock" size={12} /><span>私人笔记 · 只对你可见</span></>}</div>
            </div>
          </aside>

          <main className="main-content" id="main-content">
            {pageContent}
          </main>
        </div>
      </div>
    </>
  );
}

export default Layout;
