import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchAccountStats, renameAccount, changePassword } from '../api/account.js';
import { useAuth } from '../context/AuthContext.jsx';
import '../styles/account.css';

const DIMENSIONS = [
  { key: 'accuracy', label: '准确' },
  { key: 'completeness', label: '完整' },
  { key: 'logic', label: '逻辑' },
  { key: 'fluency', label: '流畅' },
];
// 四个轴分别落在上、右、下、左，标签贴在外侧时按方位对齐。
const ANCHORS = ['middle', 'start', 'middle', 'end'];

const initialOf = value => (value || '?').trim().slice(0, 1).toUpperCase();

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

function Stat({ value, label, hint }) {
  return <div className="account-metric">
    <strong className="account-metric-value">{value}</strong>
    <span className="account-metric-label">{label}</span>
    <small className="account-metric-hint">{hint}</small>
  </div>;
}

function RadarChart({ dimensions }) {
  const values = DIMENSIONS.map(item => dimensions[item.key]);
  if (!values.some(value => typeof value === 'number')) {
    return <p className="account-radar-empty">还没有复述评分。在任意笔记里做一次费曼复述，这里就会长出你的能力画像。</p>;
  }
  const CENTER = 120;
  const RADIUS = 74;
  const at = (ratio, index) => {
    const angle = ((-90 + index * 90) * Math.PI) / 180;
    return [CENTER + Math.cos(angle) * RADIUS * ratio, CENTER + Math.sin(angle) * RADIUS * ratio];
  };
  const polygon = ratio => DIMENSIONS.map((_, index) => at(ratio, index).join(',')).join(' ');
  const shape = values.map((value, index) => at(Math.max(0, value || 0) / 100, index).join(',')).join(' ');
  const label = DIMENSIONS.map((item, index) => `${item.label} ${values[index] ?? '无数据'}`).join('，');
  return <svg className="account-radar" viewBox="0 0 240 240" role="img" aria-label={`复述四维：${label}`}>
    {[0.25, 0.5, 0.75, 1].map(ratio => <polygon key={ratio} points={polygon(ratio)} className="radar-ring" />)}
    {DIMENSIONS.map((item, index) => {
      const [x, y] = at(1, index);
      return <line key={item.key} x1={CENTER} y1={CENTER} x2={x} y2={y} className="radar-axis" />;
    })}
    <polygon points={shape} className="radar-shape" />
    {DIMENSIONS.map((item, index) => {
      const value = values[index];
      if (typeof value !== 'number') return null;
      const [x, y] = at(Math.max(0, value) / 100, index);
      return <circle key={item.key} cx={x} cy={y} r="3" className="radar-dot" />;
    })}
    {DIMENSIONS.map((item, index) => {
      const [x, y] = at(1.27, index);
      return <text key={item.key} x={x} y={y} className="radar-label" textAnchor={ANCHORS[index]} dominantBaseline="middle">
        {item.label} <tspan className="radar-value">{values[index] ?? '—'}</tspan>
      </text>;
    })}
  </svg>;
}

export default function AccountPage() {
  const { user, updateProfile } = useAuth();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [name, setName] = useState(user?.username || '');
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState('');
  const [notice, setNotice] = useState('');
  const [passwords, setPasswords] = useState({ current: '', next: '', confirm: '' });
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordNotice, setPasswordNotice] = useState('');
  const [desktop, setDesktop] = useState(null);
  const [backendState, setBackendState] = useState('idle');
  // 浏览器里没有 preload，桌面端才有 window.feynmanDesktop。
  const desktopApi = typeof window === 'undefined' ? null : window.feynmanDesktop;

  useEffect(() => {
    let active = true;
    fetchAccountStats()
      .then(data => {
        if (!active) return;
        setStats(data);
        setLoading(false);
        if (data?.profile) {
          // 顺手把本地缓存刷成后端的最新资料，顶栏不必等下次登录才更新。
          updateProfile({ id: data.profile.id, username: data.profile.username, email: data.profile.email });
          setName(data.profile.username || '');
        }
      })
      .catch(err => {
        if (!active) return;
        setError(err.response?.data?.msg || err.message || '加载个人数据失败');
        setLoading(false);
      });
    return () => { active = false; };
    // 只在进入页面时取一次；改名后由 saveName 就地更新，避免整页重载。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!desktopApi?.getAppInfo) return undefined;
    let active = true;
    desktopApi.getAppInfo()
      .then(info => { if (active) setDesktop(info); })
      .catch(() => {});
    desktopApi.checkBackend?.()
      .then(result => { if (active) setBackendState(result?.ok ? 'ok' : 'down'); })
      .catch(() => { if (active) setBackendState('down'); });
    return () => { active = false; };
  }, [desktopApi]);

  async function recheckBackend() {
    if (!desktopApi?.checkBackend) return;
    setBackendState('checking');
    try {
      const result = await desktopApi.checkBackend();
      setBackendState(result?.ok ? 'ok' : 'down');
    } catch {
      setBackendState('down');
    }
  }

  const profile = stats?.profile || user || {};
  const notes = stats?.notes;
  const feynman = stats?.feynman;

  async function saveName(event) {
    event.preventDefault();
    const next = name.trim();
    if (!next) { setNameError('用户名不能为空'); return; }
    if (next === profile.username) { setNameError(''); setNotice('用户名没有变化'); return; }
    setSavingName(true);
    setNameError('');
    setNotice('');
    try {
      const data = await renameAccount(next);
      updateProfile(data);
      setStats(previous => (previous ? { ...previous, profile: { ...previous.profile, ...data } } : previous));
      setNotice('用户名已更新');
    } catch (err) {
      setNameError(err.response?.data?.msg || '保存失败，请稍后再试');
    } finally {
      setSavingName(false);
    }
  }

  async function savePassword(event) {
    event.preventDefault();
    setPasswordError('');
    setPasswordNotice('');
    if (passwords.next !== passwords.confirm) { setPasswordError('两次输入的新密码不一致'); return; }
    if (passwords.next.length < 8) { setPasswordError('新密码至少 8 个字符'); return; }
    setSavingPassword(true);
    try {
      await changePassword(passwords.current, passwords.next);
      setPasswords({ current: '', next: '', confirm: '' });
      setPasswordNotice('密码已更新');
    } catch (err) {
      setPasswordError(err.response?.data?.msg || '修改失败，请稍后再试');
    } finally {
      setSavingPassword(false);
    }
  }

  const distribution = notes ? [
    { key: 'mastered', label: '已掌握', count: notes.mastered },
    { key: 'learning', label: '学习中', count: notes.in_progress },
    { key: 'idle', label: '待学习', count: notes.not_started },
  ] : [];
  const noteTotal = notes?.total || 0;
  const maxDay = stats ? Math.max(1, ...stats.activity.days.map(day => day.count)) : 1;

  return <div className="page innovation-page account-page">
    <header className="innovation-head">
      <div>
        <span className="overline">我的空间 / ACCOUNT</span>
        <h1>个人中心</h1>
        <p>资料与学习数据汇总。复述评分、测评正确率、训练进度都在这里，不用逐个页面去翻。</p>
      </div>
      <div className="innovation-head-actions">
        <Link className="button button-light" to="/sync">同步中心</Link>
        <Link className="button button-primary" to="/kp/new">写一篇笔记</Link>
      </div>
    </header>

    {error && <p role="alert" className="error-banner">{error}</p>}
    {notice && <p role="status" className="account-notice">{notice}</p>}

    <div className="account-grid">
      <section className="account-panel account-profile">
        <div className="account-face">
          <span className="account-face-avatar" aria-hidden="true">{initialOf(profile.username || profile.email)}</span>
          <div className="account-face-text">
            <h2>{profile.username || '我的账号'}</h2>
            <p>{profile.email || '—'}</p>
            <span className="account-since">加入于 {formatDate(profile.createdAt)}</span>
          </div>
        </div>

        <form className="account-form" onSubmit={saveName}>
          <label className="field-label" htmlFor="account-name">用户名</label>
          <div className="account-field-row">
            <input id="account-name" value={name} maxLength={50} autoComplete="username"
              onChange={event => { setName(event.target.value); setNameError(''); }} />
            <button className="button button-primary" type="submit"
              disabled={savingName || !name.trim() || name.trim() === profile.username}>
              {savingName ? '保存中…' : '保存'}
            </button>
          </div>
          {nameError && <p role="alert" className="account-error">{nameError}</p>}
        </form>

        <details className="account-security">
          <summary>修改密码</summary>
          <form className="account-security-form" onSubmit={savePassword}>
            <label className="field-label" htmlFor="account-current">当前密码</label>
            <input id="account-current" type="password" autoComplete="current-password" value={passwords.current}
              onChange={event => setPasswords(previous => ({ ...previous, current: event.target.value }))} />
            <label className="field-label" htmlFor="account-next">新密码</label>
            <input id="account-next" type="password" autoComplete="new-password" value={passwords.next}
              onChange={event => setPasswords(previous => ({ ...previous, next: event.target.value }))} />
            <label className="field-label" htmlFor="account-confirm">确认新密码</label>
            <input id="account-confirm" type="password" autoComplete="new-password" value={passwords.confirm}
              onChange={event => setPasswords(previous => ({ ...previous, confirm: event.target.value }))} />
            {passwordError && <p role="alert" className="account-error">{passwordError}</p>}
            {passwordNotice && <p role="status" className="account-notice">{passwordNotice}</p>}
            <button className="button button-primary" type="submit"
              disabled={savingPassword || !passwords.current || !passwords.next}>
              {savingPassword ? '更新中…' : '更新密码'}
            </button>
          </form>
        </details>

        <p className="account-hint">邮箱即登录名，不支持直接修改。密码更新后当前登录仍然有效，其他设备在凭证过期（5 小时）后需要重新登录。</p>

        {desktop && <section className="account-desktop" aria-label="桌面端信息">
          <h3>桌面端</h3>
          <dl className="account-desktop-grid">
            <div className="account-desktop-item"><dt>版本</dt><dd>v{desktop.version}</dd></div>
            <div className="account-desktop-item"><dt>系统</dt><dd>{desktop.platform} · {desktop.arch}</dd></div>
            <div className="account-desktop-item"><dt>Electron</dt><dd>{desktop.electron}</dd></div>
            <div className="account-desktop-item"><dt>本地地址</dt><dd>{(desktop.url || '').replace(/^https?:\/\//, '').replace(/\/$/, '') || '—'}</dd></div>
          </dl>
          <div className="account-desktop-backend">
            <span className={`account-desktop-state state-${backendState}`}>
              {backendState === 'checking' ? '正在检测后端…' : backendState === 'ok' ? '后端已连接' : backendState === 'down' ? '后端未连接，登录与 AI 需要它' : '等待检测'}
            </span>
            <button type="button" className="button button-light" onClick={recheckBackend} disabled={backendState === 'checking'}>重新检测</button>
          </div>
        </section>}
      </section>

      <div className="account-stats">
        {loading && <p className="account-loading" role="status">正在汇总学习数据…</p>}
        {!loading && !stats && <p className="account-radar-empty">数据没有读到。刷新页面再试一次。</p>}
        {stats && <>
          <div className="account-metrics">
            <Stat value={noteTotal} label="笔记" hint={`已掌握 ${notes.mastered}`} />
            <Stat value={notes.links} label="航线" hint={notes.isolated ? `${notes.isolated} 篇还没连上` : '每篇都连上了'} />
            <Stat value={feynman.evaluations} label="复述评分" hint={feynman.averageScore === null ? '还没有记录' : `平均 ${feynman.averageScore} 分`} />
            <Stat value={stats.quiz.accuracy === null ? '—' : `${stats.quiz.accuracy}%`} label="测评正确率" hint={`共 ${stats.quiz.answered} 题`} />
            <Stat value={stats.training.completed} label="完成训练" hint={stats.training.averageTurns === null ? '还没有完成' : `平均 ${stats.training.averageTurns} 轮`} />
          </div>

          <section className="account-panel account-chart">
            <div className="account-panel-head"><h2>费曼复述 · 四维能力</h2><span>{feynman.evaluations} 次复述</span></div>
            <RadarChart dimensions={feynman.dimensions} />
          </section>

          <section className="account-panel account-distribution">
            <div className="account-panel-head"><h2>笔记分布</h2><span>{noteTotal} 篇 · 待复习 {notes.review}</span></div>
            {noteTotal === 0
              ? <p className="account-radar-empty">还没有笔记，先写一篇再来。</p>
              : <>
                <div className="account-dist-stack">
                  {distribution.filter(item => item.count > 0).map(item =>
                    <span key={item.key} className={`account-dist-seg dist-${item.key}`} style={{ width: `${(item.count / noteTotal) * 100}%` }} />)}
                </div>
                <ul className="account-dist-legend">
                  {distribution.map(item => <li key={item.key} className="account-dist-item">
                    <span className={`account-dist-dot dist-${item.key}`} aria-hidden="true" />{item.label} <b>{item.count}</b>
                  </li>)}
                </ul>
              </>}
          </section>

          <section className="account-panel account-activity">
            <div className="account-panel-head">
              <h2>近 30 天</h2>
              <span>{stats.activity.activeDays} 天有记录 · 连续 {stats.activity.currentStreak} 天</span>
            </div>
            <div className="account-bars">
              {stats.activity.days.map(day => <span key={day.date} className="account-bar" title={`${day.date} · ${day.count} 条`}>
                {day.count > 0 && <span className="account-bar-fill" style={{ height: `${Math.max(10, (day.count / maxDay) * 100)}%` }} />}
              </span>)}
            </div>
            <p className="account-hint">柱高表示当天新增的笔记、复述、测评与训练次数之和。</p>
          </section>

          {noteTotal === 0 && <p className="account-empty">还没有任何笔记。<Link to="/kp/new">写第一篇</Link>，这些数字才会开始累积。</p>}
        </>}
      </div>
    </div>
  </div>;
}