// 轻量 SVG 装饰，隐藏于辅助技术，不承担交互或业务状态。
export default function WorkspaceDoodle({ kind = 'sprout', className = '' }) {
  return <svg className={`workspace-doodle ${className}`} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {kind === 'sprout' ? <>
      <path d="M32 53V29M32 40C16 40 11 29 13 19c12 0 20 7 19 21ZM32 32C32 19 40 12 52 12c0 12-8 20-20 20Z" />
      <path d="m21 28 11 12m0-8 11-11M22 54c6-2 14-2 20 0" />
      <path d="M8 44h4m-2-2v4M49 42h6m-3-3v6" opacity=".5" />
    </> : kind === 'clip' ? <path d="M39 18V45a11 11 0 0 1-22 0V15a8 8 0 0 1 16 0v29a5 5 0 0 1-10 0V20" strokeWidth="2.5" /> : <>
      <path d="m13 19 16 26 21-17" strokeDasharray="2 5" opacity=".55" />
      <path d="m13 11 2 6 6 2-6 2-2 6-2-6-6-2 6-2Zm37 10 1.8 5.2L57 28l-5.2 1.8L50 35l-1.8-5.2L43 28l5.2-1.8Z" />
      <circle cx="29" cy="45" r="3" /><circle cx="39" cy="10" r="1.5" fill="currentColor" stroke="none" />
    </>}
  </svg>;
}
