import { useEffect, useId, useState } from 'react';
import Icon from './Icon';

export default function RagChunkViewer({ data }) {
  const [selected, setSelected] = useState(0), [expanded, setExpanded] = useState(false);
  const [highlight, setHighlight] = useState(true), [copyMessage, setCopyMessage] = useState('');
  const viewerId = useId();
  useEffect(() => { setSelected(0); setExpanded(false); setCopyMessage(''); }, [data]);
  const index = Math.min(selected, data.chunks.length - 1), current = data.chunks[index];
  function choose(next) { setSelected(next); setCopyMessage(''); }
  async function copy() {
    try { await navigator.clipboard.writeText(current.pageContent); setCopyMessage('已复制正文'); }
    catch { setCopyMessage('复制未完成，请选择正文复制。'); }
  }
  function text(chunk, chunkIndex) {
    const previous = data.chunks[chunkIndex - 1];
    const overlap = previous ? Math.min(chunk.pageContent.length, Math.max(0, previous.metadata.end - chunk.metadata.start)) : 0;
    return <pre>{highlight && overlap > 0 ? <><mark title="与前一文本块重叠的内容">{chunk.pageContent.slice(0, overlap)}</mark>{chunk.pageContent.slice(overlap)}</> : chunk.pageContent}</pre>;
  }
  if (!current) return <p className="rag-empty-copy">这份文档没有可预览的文本块。</p>;
  return <div className="rag-chunks">
    <div className="rag-chunk-heading">
      <div><h3>{data.title || '分块预览'}</h3><span>{data.chunks.length} 个文本块 · 每块最多 {data.chunkSize} 字符 · 重叠 {data.chunkOverlap} 字符</span></div>
      <button type="button" className="rag-text-button" aria-pressed={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? '逐块查看' : '全部展开'} <Icon name="layers" size={15} /></button>
    </div>
    <div className="rag-viewer-options"><label><input type="checkbox" checked={highlight} onChange={e => setHighlight(e.target.checked)} />标记重叠内容</label><span><i />相邻文本块保留的共同内容</span></div>
    {expanded ? <div className="rag-all-chunks">{data.chunks.map((chunk, chunkIndex) => <article className="rag-chunk" key={chunkIndex}><div className="rag-chunk-label"><span>CHUNK {String(chunkIndex + 1).padStart(2, '0')}</span><small>{chunk.pageContent.length} 字符</small></div>{chunk.metadata.heading && <p className="rag-chunk-section">{chunk.metadata.heading}</p>}{text(chunk, chunkIndex)}</article>)}</div> : <div className="rag-viewer">
      <nav className="rag-chunk-nav" aria-label="文本块导航">{data.chunks.map((chunk, chunkIndex) => <button type="button" key={chunkIndex} className={index === chunkIndex ? 'selected' : ''} aria-current={index === chunkIndex ? 'true' : undefined} aria-controls={viewerId} aria-label={'查看第 ' + (chunkIndex + 1) + ' 个文本块'} onClick={() => choose(chunkIndex)}><span><b>{String(chunkIndex + 1).padStart(2, '0')}</b><small>{chunk.pageContent.length} 字符</small></span><p>{chunk.metadata.heading || chunk.pageContent.replace(/[#\n]+/g, ' ').trim().slice(0, 32)}</p></button>)}</nav>
      <article className="rag-chunk rag-current-chunk" id={viewerId} aria-label={'第 ' + (index + 1) + ' 个文本块'}>
        <div className="rag-chunk-label"><span>CHUNK {String(index + 1).padStart(2, '0')}</span><button type="button" className="rag-text-button" onClick={copy}><Icon name="copy" size={14} />复制正文</button></div>
        {current.metadata.heading && <p className="rag-chunk-section">{current.metadata.heading}</p>}
        <div className="rag-chunk-text">{text(current, index)}</div>
        <div className="rag-chunk-footer"><small>{current.pageContent.length} 字符 <span aria-hidden="true">·</span> 第 {index + 1} / {data.chunks.length} 块</small><div><button type="button" aria-label="上一个文本块" disabled={index === 0} onClick={() => choose(index - 1)}>←</button><button type="button" aria-label="下一个文本块" disabled={index === data.chunks.length - 1} onClick={() => choose(index + 1)}>→</button></div></div>
        <details className="rag-chunk-metadata"><summary>查看来源与偏移</summary><dl><div><dt>正文位置</dt><dd>{current.metadata.start}–{current.metadata.end}</dd></div>{current.metadata.knowledgePointId && <div><dt>知识点 ID</dt><dd>{current.metadata.knowledgePointId}</dd></div>}</dl></details>
        {copyMessage && <p className="rag-copy-message" role="status">{copyMessage}</p>}
      </article>
    </div>}
  </div>;
}
