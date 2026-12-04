import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AuthFrame from '../components/AuthFrame.jsx';
import apiClient from '../api/axios.js';
import { useAuth } from '../context/AuthContext.jsx';

function LoginPage() {
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  async function handleSubmit(event) {
    event.preventDefault();
    setMessage('');
    setSubmitting(true);
    try {
      const response = await apiClient.post('/users/login', { email: email.trim(), password });
      login(response.data.token, response.data.user);
      navigate(location.state?.from?.pathname || '/', { replace: true });
    } catch (error) {
      setMessage(error.response?.data?.msg || '登录失败，请检查网络连接后重试。');
    } finally {
      setSubmitting(false);
    }
  }

  return <AuthFrame><section className="account-form" aria-labelledby="login-title">
    <p className="account-form-caption">登录 / SIGN IN</p><h2 id="login-title">欢迎回来</h2><p className="account-description">{location.state?.registered ? '账号已创建。登录后即可开始记录。' : '登录，接着上一次的思考。'}</p>
    <form onSubmit={handleSubmit}>
      <label htmlFor="login-email">邮箱地址</label><input id="login-email" type="email" autoComplete="email" placeholder="you@example.com" maxLength={254} value={email} onChange={e => { setEmail(e.target.value); setMessage(''); }} required />
      <label htmlFor="login-password">密码</label><div className="account-password"><input id="login-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="输入密码" value={password} onChange={e => { setPassword(e.target.value); setMessage(''); }} required /><button type="button" aria-label={showPassword ? '隐藏密码' : '显示密码'} aria-pressed={showPassword} onClick={() => setShowPassword(v => !v)}>{showPassword ? '隐藏' : '显示'}</button></div>
      {message && <p className="account-error" role="alert">{message}</p>}
      <button className="account-submit" type="submit" disabled={submitting}>{submitting ? '正在登录…' : '登录'}<span aria-hidden="true">→</span></button>
    </form><p className="account-switch">第一次来？<Link to="/register">创建一个账号</Link></p>
  </section></AuthFrame>;
}
export default LoginPage;
