import { useEffect, useRef, useState } from 'react';

export default function AudioWaveform({ stream, paused }) {
  const canvas = useRef(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    const element = canvas.current, painter = element?.getContext('2d');
    if (!painter) return;
    const width = element.width, height = element.height;
    function draw(samples) {
      painter.clearRect(0, 0, width, height);
      painter.strokeStyle = '#426348'; painter.lineWidth = 2;
      painter.beginPath();
      if (!samples) { painter.moveTo(0, height / 2); painter.lineTo(width, height / 2); }
      else for (let i = 0; i < samples.length; i++) { const x = i * width / (samples.length - 1), y = samples[i] / 255 * height; i ? painter.lineTo(x, y) : painter.moveTo(x, y); }
      painter.stroke();
    }
    draw(); setUnavailable(false);
    if (!stream || paused) return;
    let context, source, analyser, frame, disposed = false;
    try {
      context = new AudioContext();
      analyser = context.createAnalyser(); analyser.fftSize = 1024;
      source = context.createMediaStreamSource(stream); source.connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      const render = () => { if (disposed) return; analyser.getByteTimeDomainData(samples); draw(samples); frame = requestAnimationFrame(render); };
      context.resume().then(() => { if (!disposed) render(); }).catch(() => { if (!disposed) setUnavailable(true); });
    } catch { setUnavailable(true); }
    return () => { disposed = true; cancelAnimationFrame(frame); source?.disconnect(); analyser?.disconnect(); if (context && context.state !== 'closed') void context.close().catch(() => {}); };
  }, [stream, paused]);
  return <div className="waveform-panel"><canvas ref={canvas} width={800} height={100} aria-label="麦克风实时音量波形" role="img" /><p>{unavailable ? '当前浏览器无法显示波形，录音仍可继续。' : paused ? '已暂停，继续录音后显示波形' : stream ? '正在采集声音 · 说话时波形会变化' : '开始录音后，这里显示实时声音波形'}</p></div>;
}
