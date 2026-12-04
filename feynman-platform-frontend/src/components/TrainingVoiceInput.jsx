import { useEffect, useRef, useState } from 'react';
import api from '../api/axios.js';
import { toWav } from '../utils/audio.js';
export default function TrainingVoiceInput({ pointId, disabled, onText }) {
  const [state, setState] = useState('idle'), [error, setError] = useState('');
  const recorder = useRef(null), stream = useRef(null), timer = useRef(null), controller = useRef(null), active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; clearTimeout(timer.current); controller.current?.abort(); if (recorder.current?.state === 'recording') recorder.current.stop(); stream.current?.getTracks().forEach(track => track.stop()); }; }, []);
  async function start() {
    setError(''); setState('requesting');
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!active.current) { media.getTracks().forEach(track => track.stop()); return; }
      stream.current = media;
      const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(type => MediaRecorder.isTypeSupported(type));
      const current = new MediaRecorder(media, mimeType ? { mimeType } : undefined), chunks = [];
      recorder.current = current;
      current.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      current.onstop = async () => {
        clearTimeout(timer.current); media.getTracks().forEach(track => track.stop());
        if (!active.current) return;
        setState('transcribing'); controller.current = new AbortController();
        try {
          const wav = await toWav(new Blob(chunks, { type: current.mimeType }));
          if (!active.current) return;
          const body = new FormData(); body.append('audio', new File([wav], 'training.wav', { type: 'audio/wav' })); body.append('knowledgePointId', pointId);
          const { data } = await api.post('/audio/transcribe', body, { signal: controller.current.signal, timeout: 100000 });
          if (active.current) onText(data.result);
        } catch (err) { if (active.current) setError(err.response?.data?.msg || err.message || '语音转写失败'); }
        finally { if (active.current) setState('idle'); }
      };
      current.start(); setState('recording'); timer.current = setTimeout(() => { if (current.state === 'recording') current.stop(); }, 58000);
    } catch (err) { stream.current?.getTracks().forEach(track => track.stop()); setError(err.message || '无法使用麦克风'); setState('idle'); }
  }
  return <div><button type="button" className="button button-light" disabled={disabled || ['requesting', 'transcribing'].includes(state)} onClick={() => state === 'recording' ? recorder.current?.stop() : start()}>{state === 'recording' ? '停止录音并转写' : state === 'transcribing' ? '正在转写…' : state === 'requesting' ? '等待麦克风权限…' : '用语音回答（最多 58 秒）'}</button>{error && <p role="alert" className="error-banner">{error}</p>}</div>;
}
