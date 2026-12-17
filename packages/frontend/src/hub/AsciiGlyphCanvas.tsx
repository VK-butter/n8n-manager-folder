import { useEffect, useRef } from 'preact/hooks';

const GLYPHS = ' .·:-=+*#01/~>';
// 3 x 2 glyphs per hour, so the texture sits inside the cells of the week grid
const COLS = 24 * 3;
const ROWS = 7 * 2;
const STRENGTH = 2.6;
const TRAIL_DECAY_MS = 460;

/** Faint ASCII behind the grid that follows the mouse. One still frame when the system asks for reduced motion. */
export function AsciiGlyphCanvas({ theme }: { theme: 'dark' | 'light' }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = canvas?.parentElement;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !container || !ctx) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const impulses: { x: number; y: number; t: number }[] = [];
    let rafId = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;

    const computed = getComputedStyle(canvas);
    const baseRgb = computed.getPropertyValue('--ascii-base-rgb').trim();
    const accentRgb = computed.getPropertyValue('--ascii-accent-rgb').trim();

    const draw = (now: number) => {
      while (impulses.length > 0 && now - impulses[0]!.t > TRAIL_DECAY_MS * 2.2) impulses.shift();

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const cellW = width / COLS;
      const cellH = height / ROWS;
      const phase = now * 0.00085;

      for (let r = 0; r < ROWS; r += 1) {
        const cy = (r + 0.5) * cellH;
        for (let c = 0; c < COLS; c += 1) {
          const cx = (c + 0.5) * cellW;

          // Gentle ambient wave field, 0..1
          const ambient = (Math.sin(c * 0.24 + phase) * 0.5 + Math.cos(r * 0.31 - phase * 0.7) * 0.5 + 1) * 0.5;

          // Mouse trail energy
          let energy = 0;
          for (const imp of impulses) {
            const dx = cx - imp.x;
            const dy = cy - imp.y;
            const distSq = dx * dx + dy * dy;
            if (distSq > 95 * 95) continue;
            energy = Math.max(energy, Math.exp(-distSq / (48 * 48)) * Math.exp(-(now - imp.t) / TRAIL_DECAY_MS));
          }
          energy = Math.min(1, energy);

          const density = Math.min(0.999, ambient * 0.38 + energy * 0.78);
          const ch = GLYPHS[Math.floor(density * GLYPHS.length)]!;
          if (ch === ' ') continue;

          if (energy > 0.14) {
            const alpha = Math.min(0.95, STRENGTH * Math.min(0.52, 0.14 + energy * 0.38));
            ctx.fillStyle = `rgba(${accentRgb}, ${alpha.toFixed(3)})`;
          } else {
            const alpha = STRENGTH * (theme === 'dark' ? 0.08 + ambient * 0.055 : 0.065 + ambient * 0.05);
            ctx.fillStyle = `rgba(${baseRgb}, ${alpha.toFixed(3)})`;
          }
          ctx.fillText(ch, cx, cy);
        }
      }
    };

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      if (reducedMotion) draw(0); // resizing clears the canvas, and no later frame would fill it
    };
    resize();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    observer?.observe(container);

    let lastPush = 0;
    const onMouseMove = (e: MouseEvent) => {
      const now = performance.now();
      if (now - lastPush < 16) return;
      lastPush = now;
      const rect = container.getBoundingClientRect();
      impulses.push({ x: e.clientX - rect.left, y: e.clientY - rect.top, t: now });
      if (impulses.length > 36) impulses.shift();
    };
    const loop = (now: number) => {
      if (!document.hidden) draw(now);
      rafId = window.requestAnimationFrame(loop);
    };
    if (!reducedMotion) {
      container.addEventListener('mousemove', onMouseMove, { passive: true });
      rafId = window.requestAnimationFrame(loop);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      container.removeEventListener('mousemove', onMouseMove);
    };
  }, [theme]);

  return <canvas ref={canvasRef} class="ch-ascii" aria-hidden="true" />;
}
