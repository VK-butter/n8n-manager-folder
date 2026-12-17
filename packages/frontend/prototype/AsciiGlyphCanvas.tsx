import { useEffect, useRef } from 'preact/hooks';

interface AsciiGlyphCanvasProps {
  enabled: boolean;
  theme: 'dark' | 'light';
  highlightColumnRatio?: number | null;
  class?: string;
  /** Fit exactly this many glyphs [across, down] instead of one per 18px. */
  glyphs?: [number, number];
  /** Multiplies the opacity. */
  strength?: number;
}

interface TrailImpulse {
  x: number;
  y: number;
  t: number;
}

const GLYPHS = ' .·:-=+*#01/~>';
const CELL = 18;
const TRAIL_DECAY_MS = 460;

export function AsciiGlyphCanvas({
  enabled,
  theme,
  highlightColumnRatio = null,
  class: className = '',
  glyphs,
  strength = 1,
}: AsciiGlyphCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const highlightRef = useRef<number | null>(highlightColumnRatio);
  highlightRef.current = highlightColumnRatio;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const container = canvas.parentElement;
    if (!container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!enabled) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const impulses: TrailImpulse[] = [];
    let rafId = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;

    const computed = getComputedStyle(canvas);
    const baseRgb = computed.getPropertyValue('--ascii-base-rgb').trim() || (theme === 'dark' ? '148, 163, 184' : '71, 85, 105');
    const accentRgb = computed.getPropertyValue('--ascii-accent-rgb').trim() || '255, 109, 90';

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let lastPush = 0;
    const onPointerMove = (e: MouseEvent) => {
      const now = performance.now();
      if (now - lastPush < 16) return;
      lastPush = now;
      const rect = container.getBoundingClientRect();
      impulses.push({ x: e.clientX - rect.left, y: e.clientY - rect.top, t: now });
      if (impulses.length > 36) impulses.shift();
    };

    if (!reducedMotion) {
      container.addEventListener('mousemove', onPointerMove, { passive: true });
    }

    const drawFrame = (now: number) => {
      if (document.hidden && !reducedMotion) {
        rafId = window.requestAnimationFrame(drawFrame);
        return;
      }

      // Prune decayed impulses
      while (impulses.length > 0 && now - impulses[0].t > TRAIL_DECAY_MS * 2.2) {
        impulses.shift();
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const cols = glyphs?.[0] ?? Math.ceil(width / CELL);
      const rows = glyphs?.[1] ?? Math.ceil(height / CELL);
      const cellW = glyphs ? width / cols : CELL;
      const cellH = glyphs ? height / rows : CELL;
      const phase = reducedMotion ? 0 : now * 0.00085;
      const hlRatio = highlightRef.current;
      const hlX = hlRatio !== null && hlRatio !== undefined ? hlRatio * width : null;

      for (let r = 0; r < rows; r += 1) {
        const cy = (r + 0.5) * cellH;
        for (let c = 0; c < cols; c += 1) {
          const cx = (c + 0.5) * cellW;

          // Gentle ambient wave field
          const wave =
            Math.sin(c * 0.24 + phase) * 0.5 +
            Math.cos(r * 0.31 - phase * 0.7) * 0.5;
          const ambient = (wave + 1) * 0.5; // 0..1

          // Mouse trail energy
          let trail = 0;
          for (let i = impulses.length - 1; i >= 0; i -= 1) {
            const imp = impulses[i];
            const dt = now - imp.t;
            const dx = cx - imp.x;
            const dy = cy - imp.y;
            const distSq = dx * dx + dy * dy;
            if (distSq > 95 * 95) continue;
            const spatial = Math.exp(-distSq / (48 * 48));
            const temporal = Math.exp(-dt / TRAIL_DECAY_MS);
            const energy = spatial * temporal;
            if (energy > trail) trail = energy;
          }

          // Optional vertical crosshair pulse from timeline hover
          let colPulse = 0;
          if (hlX !== null) {
            const distX = Math.abs(cx - hlX);
            if (distX < 28) {
              colPulse = Math.exp(-(distX * distX) / (14 * 14)) * 0.65;
            }
          }

          const energy = Math.min(1, Math.max(trail, colPulse));
          const density = Math.min(0.999, ambient * 0.38 + energy * 0.78);
          const glyphIndex = Math.floor(density * GLYPHS.length);
          const ch = GLYPHS[glyphIndex];
          if (ch === ' ') continue;

          if (energy > 0.14) {
            const alpha = Math.min(0.95, strength * Math.min(0.52, 0.14 + energy * 0.38));
            ctx.fillStyle = `rgba(${accentRgb}, ${alpha.toFixed(3)})`;
          } else {
            const alpha = strength * (theme === 'dark' ? 0.08 + ambient * 0.055 : 0.065 + ambient * 0.05);
            ctx.fillStyle = `rgba(${baseRgb}, ${alpha.toFixed(3)})`;
          }

          ctx.fillText(ch, cx, cy);
        }
      }

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    if (reducedMotion) {
      drawFrame(0);
    } else {
      rafId = window.requestAnimationFrame(drawFrame);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      container.removeEventListener('mousemove', onPointerMove);
    };
  }, [enabled, theme]);

  return (
    <canvas
      ref={canvasRef}
      class={`ascii-bg-canvas ${className}`}
      aria-hidden="true"
    />
  );
}
