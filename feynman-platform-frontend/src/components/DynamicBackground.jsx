import { useEffect, useRef } from 'react';

/**
 * 全局动态背景：缓慢漂移的光晕 + 上升的知识微粒。
 * 纯 CSS/canvas 实现，不依赖任何外部资源，pointer-events 关闭。
 * 遵循 prefers-reduced-motion：系统要求减少动态时静止绘制一帧。
 */
export default function DynamicBackground() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    let width = 0, height = 0, dpr = 1;
    let particles = [];
    let frame = 0;
    let running = true;

    const palette = ['#8fae83', '#a9c49a', '#7d9ec4', '#c9b98a'];

    function seed() {
      const count = width < 700 ? 26 : width < 1300 ? 44 : 62;
      particles = Array.from({ length: count }, (_, i) => ({
        x: (Math.sin(i * 127.1) * 0.5 + 0.5) * width,
        y: (Math.cos(i * 311.7) * 0.5 + 0.5) * height,
        r: 0.7 + ((i * 37) % 17) / 9,
        vy: 0.08 + ((i * 13) % 10) / 60,
        vx: (((i * 29) % 20) - 10) / 900,
        sway: 0.3 + ((i * 7) % 12) / 16,
        phase: i * 1.7,
        color: palette[i % palette.length],
        alpha: 0.18 + ((i * 11) % 30) / 100,
      }));
    }

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
    }

    function draw(time) {
      ctx.clearRect(0, 0, width, height);
      const t = time / 1000;
      for (const p of particles) {
        const x = p.x + Math.sin(t * p.sway + p.phase) * 14;
        const y = p.y;
        ctx.beginPath();
        ctx.arc(x, y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = p.alpha * (0.65 + 0.35 * Math.sin(t * 1.4 + p.phase));
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    function step(time) {
      if (!running) return;
      for (const p of particles) {
        p.y -= p.vy;
        p.x += p.vx;
        if (p.y < -8) { p.y = height + 8; p.x = Math.random() * width; }
        if (p.x < -12) p.x = width + 12;
        if (p.x > width + 12) p.x = -12;
      }
      draw(time);
      frame = requestAnimationFrame(step);
    }

    function start() {
      cancelAnimationFrame(frame);
      if (reduce.matches) { draw(0); return; }
      frame = requestAnimationFrame(step);
    }

    const onMotionChange = () => start();
    const onVisibility = () => {
      if (document.hidden) { running = false; cancelAnimationFrame(frame); }
      else if (!running) { running = true; start(); }
    };

    resize();
    start();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);
    reduce.addEventListener('change', onMotionChange);

    return () => {
      running = false;
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      reduce.removeEventListener('change', onMotionChange);
    };
  }, []);

  return (
    <div className="dynamic-bg" aria-hidden="true">
      <span className="dynamic-blob blob-a" />
      <span className="dynamic-blob blob-b" />
      <span className="dynamic-blob blob-c" />
      <span className="dynamic-blob blob-d" />
      <span className="dynamic-grid" />
      <canvas className="dynamic-particles" ref={canvasRef} />
      <span className="dynamic-vignette" />
    </div>
  );
}
