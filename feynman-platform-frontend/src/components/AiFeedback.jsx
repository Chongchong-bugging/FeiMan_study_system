const dimensions = { accuracy: '准确性', completeness: '完整性', logic: '逻辑性', fluency: '流畅性' };

export default function AiFeedback({ feedback, onDownload }) {
  const level = feedback.score < 60 ? 'needs-review' : feedback.score < 80 ? 'developing' : 'strong';
  return <div className="ai-feedback">
    <aside className={`ai-score ${level}`} aria-label={`综合得分 ${feedback.score} 分`}>
      <span>综合得分</span><div><strong>{feedback.score}</strong><span> / 100</span></div>
      <p>{feedback.score < 60 ? '再梳理一次关键概念' : feedback.score < 80 ? '理解正在成形' : '这次讲得很清楚'}</p>
      {feedback.dimensionScores && <dl className="dimension-scores">{Object.entries(dimensions).map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{feedback.dimensionScores[key]}<span> / 100</span></dd></div>)}</dl>}
    </aside>
    <div className="ai-feedback-copy">
      <section><h3>润色后的复述</h3><p className="polished-text">{feedback.polishedText}</p>{onDownload && <button className="plain-button" onClick={() => onDownload(feedback.polishedText)}>下载润色文字</button>}</section>
      <section><h3>综合评价</h3><p>{feedback.evaluation}</p></section>
      <div className="feedback-lists"><section><h3>讲得好的地方</h3>{feedback.strengths.length ? <ul>{feedback.strengths.map((item, index) => <li key={index}>{item}</li>)}</ul> : <p>先从关键概念开始，再用自己的话解释。</p>}</section><section><h3>下一步改进</h3>{feedback.weaknesses.length ? <ul>{feedback.weaknesses.map((item, index) => <li key={index}>{item}</li>)}</ul> : <p>可以换一个例子，检验自己能否迁移运用。</p>}</section></div>
    </div>
  </div>;
}
