import { useEffect, useId, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import DOMPurify from 'dompurify';
import 'katex/dist/katex.min.css';

function MermaidBlock({ source }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [result, setResult] = useState({});
  useEffect(() => {
    let active = true;
    setResult({});
    (async () => {
      try {
        const { default: mermaid } = await import('mermaid');
        mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral', htmlLabels: false, flowchart: { htmlLabels: false }, suppressErrorRendering: true });
        const { svg } = await mermaid.render(`diagram-${id}`, source);
        if (active) setResult({ svg: DOMPurify.sanitize(svg, { ADD_TAGS: ['foreignObject'], ADD_ATTR: ['dominant-baseline'] }) });
      } catch { if (active) setResult({ error: true }); }
    })();
    return () => { active = false; };
  }, [source, id]);
  if (result.error) return <div className="diagram-error">流程图语法有误，请检查代码。<pre>{source}</pre></div>;
  return result.svg ? <div className="diagram" dangerouslySetInnerHTML={{ __html: result.svg }} /> : <p role="status">正在绘制流程图…</p>;
}
const components = {
  pre({ children }) { return <div className="code-block">{children}</div>; },
  code({ className, children }) {
    if (className === 'language-mermaid') return <MermaidBlock source={String(children).trim()} />;
    return <code className={className}>{children}</code>;
  },
  a({ href, children }) { return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>; },
};
export default function ContentRenderer({ content = '', format = 'markdown' }) {
  if (format === 'html') return <div className="prose" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(content, { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'form', 'input'], FORBID_ATTR: ['style', 'target'] }) }} />;
  return <div className="prose"><ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[[rehypeKatex, { trust: false }]]} components={components}>{content}</ReactMarkdown></div>;
}
