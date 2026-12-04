import { createContext, useContext, useEffect, useState } from 'react';
import apiClient from '../api/axios.js';

const AuthContext = createContext(null);
const USER_KEY = 'user';

function readStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : null;
  } catch { return null; }
}

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem('token'));
  const [user, setUser] = useState(readStoredUser);

  // 旧版本只存了 token，没有 username/email；用 /users/me 补一次，用户不必重新登录。
  useEffect(() => {
    if (!token || user) return undefined;
    let active = true;
    apiClient.get('/users/me', { timeout: 10000 })
      .then(({ data }) => {
        if (!active) return;
        const profile = { id: data.id, username: data.username, email: data.email };
        localStorage.setItem(USER_KEY, JSON.stringify(profile));
        setUser(profile);
      })
      .catch(() => { /* 拿不到就退化成只显示“已登录”，不阻塞界面 */ });
    return () => { active = false; };
  }, [token, user]);

  useEffect(() => {
    const expire = () => {
      localStorage.removeItem('token');
      localStorage.removeItem(USER_KEY);
      setToken(null); setUser(null);
    };
    window.addEventListener('auth-expired', expire);
    const changed = event => {
      if (event.key === 'token') setToken(event.newValue);
      if (event.key === USER_KEY) setUser(readStoredUser());
    };
    window.addEventListener('storage', changed);
    return () => { window.removeEventListener('auth-expired', expire); window.removeEventListener('storage', changed); };
  }, []);

  function login(newToken, profile) {
    localStorage.setItem('token', newToken);
    setToken(newToken);
    if (profile) {
      localStorage.setItem(USER_KEY, JSON.stringify(profile));
      setUser(profile);
    } else {
      setUser(null);
    }
  }

  // 个人中心改名后同步到本地缓存，顶栏和侧边栏立刻跟着变，不必刷新。
  function updateProfile(profile) {
    const next = { ...(readStoredUser() || {}), ...profile };
    localStorage.setItem(USER_KEY, JSON.stringify(next));
    setUser(next);
    return next;
  }

  function logout() {
    localStorage.removeItem('token');
    localStorage.removeItem(USER_KEY);
    setToken(null);
    setUser(null);
  }

  return <AuthContext.Provider value={{ token, user, login, logout, updateProfile }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth 必须在 AuthProvider 内使用');
  return context;
}