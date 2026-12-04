import { Link } from 'react-router-dom';
export default function AuthFrame({ children, registering = false }) {
  return <div className="account-layout">
    <aside className="account-editorial" aria-label="费曼学习笔记">
      <Link to="/" className="account-brand" aria-label="费曼学习平台首页"><span className="account-monogram">f.</span><span>FEYNMAN<span className="brand-subtitle">学习笔记</span></span></Link>
      <div className="editorial-body"><p className="editorial-caption">A PERSONAL PLACE TO THINK</p><h1>费曼<br />学习笔记<span className="editorial-period">。</span></h1><p className="editorial-description">留存知识，也留存思考的过程。</p>
        <div className="editorial-note" aria-hidden="true"><div className="note-label">笔记摘录<span>001</span></div><h2>理解与表达</h2><p>选择一个概念，<br />用自己的话，重新解释一遍。</p><div className="note-rule" /><div className="note-rule short" /><span className="note-margin">留一点空白，给下一次理解。</span></div>
      </div>
      <div className="editorial-footer"><span>记录 / 解释 / 回顾</span><span>EST. 2026</span></div>
    </aside>
    <main className="account-main"><div className="account-topline"><span>你的个人学习空间</span><Link to={registering ? '/login' : '/register'}>{registering ? '登录已有账号' : '创建账号'} <span aria-hidden="true">↗</span></Link></div><div className="account-form-area">{children}</div><footer className="account-footer"><span>FEYNMAN NOTEBOOK</span><span>理解，来自自己的表达。</span></footer></main>
  </div>;
}
