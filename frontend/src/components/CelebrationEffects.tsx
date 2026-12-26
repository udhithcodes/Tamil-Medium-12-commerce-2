import React, { useEffect, useRef } from 'react';

interface CelebrationEffectsProps {
  /** Changing this value triggers a confetti burst when motion is allowed. */
  triggerKey: string | number;
  intensity?: 'medium' | 'high';
}

interface ConfettiPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  rotation: number;
  vr: number;
  opacity: number;
  shape: 'rect' | 'circle';
}

const PALETTE = ['#B79E7E', '#D9541E', '#3D6B43', '#F59E0B', '#E7DCCB', '#FCF4EE'];

/**
 * Lightweight, dependency-free canvas confetti celebration overlay.
 * Non-interactive (pointer-events-none) and honors prefers-reduced-motion.
 */
export const CelebrationEffects: React.FC<CelebrationEffectsProps> = ({
  triggerKey,
  intensity = 'high',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const width = window.innerWidth;
    const height = window.innerHeight;
    const count = intensity === 'high' ? 84 : 44;

    const pieces: ConfettiPiece[] = Array.from({ length: count }, (_, idx) => {
      const fromLeft = idx % 2 === 0;
      const spreadX = fromLeft ? width * 0.18 : width * 0.82;
      const angle = fromLeft
        ? -Math.PI / 3 + (Math.random() - 0.5) * 0.55
        : (-2 * Math.PI) / 3 + (Math.random() - 0.5) * 0.55;
      const speed = (intensity === 'high' ? 9 : 7) + Math.random() * 6;
      return {
        x: spreadX + (Math.random() - 0.5) * 60,
        y: height * (width < 640 ? 0.36 : 0.42) + (Math.random() - 0.5) * 40,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 2,
        size: 5 + Math.random() * 5,
        color: PALETTE[idx % PALETTE.length],
        rotation: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.22,
        opacity: 1,
        shape: idx % 3 === 0 ? 'circle' : 'rect',
      };
    });

    const start = performance.now();
    const duration = intensity === 'high' ? 2800 : 2100;
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      let active = false;
      for (const p of pieces) {
        p.vy += 0.24; // gentle gravity
        p.vx *= 0.992;
        p.x += p.vx;
        p.y += p.vy;
        p.rotation += p.vr;
        if (elapsed > duration * 0.55) {
          p.opacity = Math.max(0, 1 - (elapsed - duration * 0.55) / (duration * 0.45));
        }

        if (p.opacity > 0.02 && p.y < window.innerHeight + 30) {
          active = true;
          ctx.save();
          ctx.globalAlpha = p.opacity;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.fillStyle = p.color;
          if (p.shape === 'circle') {
            ctx.beginPath();
            ctx.arc(0, 0, p.size * 0.48, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillRect(-p.size / 2, -p.size * 0.32, p.size, p.size * 0.64);
          }
          ctx.restore();
        }
      }

      if (active && elapsed < duration) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    window.addEventListener('resize', resize);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    };
  }, [triggerKey, intensity]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-50 w-screen h-screen"
    />
  );
};
