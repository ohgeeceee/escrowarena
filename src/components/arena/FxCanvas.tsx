"use client";

import { useEffect, useRef } from "react";
import { onFx, type FxEvent } from "@/lib/arena/fx";

type Shape = "dot" | "spark" | "shard" | "rect";

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
  drag: number;
  shape: Shape;
  rot: number;
  vr: number;
};

type Ring = {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  maxLife: number;
  color: string;
  lw: number;
  flatten: number;
};

const MAX_PARTICLES = 520;
const TAU = Math.PI * 2;
const rand = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T,>(items: T[]): T => items[Math.floor(Math.random() * items.length)];

/**
 * Lightweight additive-blended particle canvas. It idles at 0 cost and only
 * runs requestAnimationFrame while particles or rings are alive.
 */
export default function FxCanvas({ className = "" }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef({ w: 640, h: 480, dpr: 1 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let particles: Particle[] = [];
    let rings: Ring[] = [];
    let raf = 0;
    let last = 0;
    let running = false;
    let reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      sizeRef.current = { w, h, dpr };
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const mq = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    const onMq = (e: MediaQueryListEvent) => {
      reduced = e.matches;
    };
    mq?.addEventListener?.("change", onMq);

    const addParticle = (p: Particle) => {
      if (particles.length >= MAX_PARTICLES) particles.shift();
      particles.push(p);
    };

    const handle = (event: FxEvent) => {
      const { w, h } = sizeRef.current;
      const minDim = Math.min(w, h);
      if (event.type === "ring") {
        rings.push({
          x: (event.x / 100) * w,
          y: (event.y / 100) * h,
          r: 4,
          maxR: event.maxRadius ?? minDim * 0.34,
          life: event.duration ?? 0.6,
          maxLife: event.duration ?? 0.6,
          color: event.color ?? "#FFFFFF",
          lw: event.lineWidth ?? 2.4,
          flatten: event.flatten ?? 1,
        });
      } else if (event.type === "burst") {
        const count = Math.round((event.count ?? 34) * (reduced ? 0.45 : 1));
        const colors = event.colors?.length ? event.colors : ["#FFFFFF", "#10B981", "#6EE7B7"];
        const cx = (event.x / 100) * w;
        const cy = (event.y / 100) * h;
        const baseSpeed = event.speed ?? Math.max(180, minDim * 0.95);
        const full = event.angle === undefined;
        for (let i = 0; i < count; i += 1) {
          const angle = full
            ? Math.random() * TAU
            : ((event.angle ?? 0) + rand(-(event.spread ?? 180), event.spread ?? 180) * 0.5) * (Math.PI / 180);
          const speed = baseSpeed * rand(0.28, 1.05);
          const life = (event.life ?? rand(0.5, 1.15)) * rand(0.75, 1.2);
          addParticle({
            x: cx + rand(-4, 4),
            y: cy + rand(-4, 4),
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life,
            maxLife: life,
            size: (event.size ?? rand(1.4, 3.2)),
            color: pick(colors),
            gravity: event.gravity ?? 680,
            drag: 1.55,
            shape: event.shape ?? "spark",
            rot: Math.random() * TAU,
            vr: rand(-9, 9),
          });
        }
      } else if (event.type === "confetti") {
        const count = Math.round((event.count ?? 70) * (reduced ? 0.4 : 1));
        const colors = event.colors?.length ? event.colors : ["#10B981", "#6EE7B7", "#F59E0B", "#FDE68A", "#FFFFFF"];
        const ox = event.x !== undefined ? (event.x / 100) * w : w * 0.5;
        const oy = event.y !== undefined ? (event.y / 100) * h : 0;
        for (let i = 0; i < count; i += 1) {
          const angle = rand(-Math.PI * 0.92, -Math.PI * 0.08);
          const speed = rand(minDim * 0.45, minDim * 1.45);
          const life = rand(1.2, 2.4);
          addParticle({
            x: ox + rand(-w * 0.18, w * 0.18),
            y: oy + rand(-8, 12),
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life,
            maxLife: life,
            size: rand(4, 8),
            color: pick(colors),
            gravity: 540,
            drag: 1.15,
            shape: "rect",
            rot: Math.random() * TAU,
            vr: rand(-12, 12),
          });
        }
      }
      if (!running) {
        running = true;
        last = 0;
        raf = requestAnimationFrame(tick);
      }
    };

    const tick = (now: number) => {
      const { w, h } = sizeRef.current;
      const dt = last === 0 ? 0.016 : Math.min(0.05, (now - last) / 1000);
      last = now;

      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";

      for (let i = rings.length - 1; i >= 0; i -= 1) {
        const ring = rings[i];
        ring.life -= dt;
        if (ring.life <= 0) {
          rings.splice(i, 1);
          continue;
        }
        const t = 1 - ring.life / ring.maxLife;
        const eased = 1 - Math.pow(1 - t, 3);
        const radius = ring.r + (ring.maxR - ring.r) * eased;
        ctx.globalAlpha = Math.pow(1 - t, 1.3) * 0.9;
        ctx.strokeStyle = ring.color;
        ctx.lineWidth = Math.max(0.6, ring.lw * (1 - t * 0.72));
        ctx.beginPath();
        ctx.ellipse(ring.x, ring.y, radius, radius * ring.flatten, 0, 0, TAU);
        ctx.stroke();
      }

      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const p = particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        const damping = Math.exp(-p.drag * dt);
        p.vx *= damping;
        p.vy = p.vy * damping + p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        const alpha = Math.min(1, p.life / (p.maxLife * 0.55));
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.strokeStyle = p.color;

        if (p.shape === "spark") {
          const len = 0.028;
          ctx.lineWidth = p.size;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * len, p.y - p.vy * len);
          ctx.stroke();
        } else if (p.shape === "shard") {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.beginPath();
          ctx.moveTo(0, -p.size * 1.8);
          ctx.lineTo(p.size * 1.3, p.size * 1.5);
          ctx.lineTo(-p.size * 1.2, p.size * 1.2);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        } else if (p.shape === "rect") {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillRect(-p.size, -p.size * 0.42, p.size * 2, p.size * 0.84);
          ctx.restore();
        } else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, TAU);
          ctx.fill();
        }
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";

      if (particles.length > 0 || rings.length > 0) {
        raf = requestAnimationFrame(tick);
      } else {
        running = false;
        ctx.clearRect(0, 0, w, h);
      }
    };

    const unsubscribe = onFx(handle);
    return () => {
      unsubscribe();
      observer.disconnect();
      mq?.removeEventListener?.("change", onMq);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 z-40 h-full w-full ${className}`}
    />
  );
}
