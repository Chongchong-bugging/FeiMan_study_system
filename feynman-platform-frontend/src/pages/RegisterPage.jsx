import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthFrame from '../components/AuthFrame.jsx';
import apiClient from '../api/axios.js';

function RegisterPage() {
  const [showPassword, setShowPassword] = useState(false);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();

  async function handleSubmit(event) {
    event.preventDefault();
    setMessage('');
    if (!username.trim()) {
      setMessage('请输入用户名。');
      return;
    }
    if (new TextEncoder().encode(password).length > 72) {
      setMessage('密码的 UTF-8 长度不能超过 72 字节。');
      return;
    }
    setSubmitting(true);
    try {
      await apiClient.post('/users/register', { username: username.trim(), email: email.trim(), password });
      navigate('/login', { replace: true, state: { registered: true } });
    } catch (error) {
      setMessage(error.response?.data?.msg || '注册失败，请检查网络连接后重试。');
    } finally {
      setSubmitting(false);
    }
  }

  return <AuthFrame registering><section className="account-form" aria-labelledby="register-title">
    <p className="account-form-caption">注册 / CREATE ACCOUNT</p><h2 id="register-title">开始记录</h2><p className="account-description">为你的知识和思考，留一处空间。</p>
    <form onSubmit={handleSubmit}>
      <label htmlFor="register-username">用户名</label><input id="register-username" type="text" autoComplete="username" placeholder="你的名字" maxLength={50} value={username} onChange={e => { setUsername(e.target.value); setMessage(''); }} required />
      <label htmlFor="register-email">邮箱地址</label><input id="register-email" type="email" autoComplete="email" placeholder="you@example.com" maxLength={254} value={email} onChange={e => { setEmail(e.target.value); setMessage(''); }} required />
      <label htmlFor="register-password">密码</label><div className="account-password"><input id="register-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" placeholder="至少 8 个字符" minLength={8} aria-describedby="password-hint" value={password} onChange={e => { setPassword(e.target.value); setMessage(''); }} required /><button type="button" aria-label={showPassword ? '隐藏密码' : '显示密码'} aria-pressed={showPassword} onClick={() => setShowPassword(v => !v)}>{showPassword ? '隐藏' : '显示'}</button></div><p className="account-hint" id="password-hint">至少 8 个字符，支持字母、数字与符号。</p>
      {message && <p className="account-error" role="alert">{message}</p>}
      <button className="account-submit" type="submit" disabled={submitting}>{submitting ? '正在创建…' : '创建账号'}<span aria-hidden="true">→</span></button>
    </form><p className="account-switch">已有账号？<Link to="/login">直接登录</Link></p>
  </section></AuthFrame>;
}
export default RegisterPage;
