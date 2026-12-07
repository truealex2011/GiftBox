import { useEffect, useRef } from "preact/hooks";
import type { Pub } from "../types";

export function GiftIcon({ size = 64, open = false }: { size?: number; open?: boolean }) {
  return (
    <svg class={"gift-icon" + (open ? " open" : "")} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect x="10" y="30" width="44" height="28" rx="3" fill="#B1252E" />
      <rect x="10" y="30" width="44" height="4" fill="#8E1C24" />
      <rect x="28" y="30" width="8" height="28" fill="#C9A24B" />
      <g class="gift-lid">
        <rect x="6" y="20" width="52" height="12" rx="2.5" fill="#C4343D" />
        <rect x="28" y="20" width="8" height="12" fill="#D9B45E" />
        <path d="M32 20c-3-9-15-13-17-6-1.6 5.4 9 6.6 17 6z" fill="#C9A24B" />
        <path d="M32 20c3-9 15-13 17-6 1.6 5.4-9 6.6-17 6z" fill="#C9A24B" />
        <path d="M32 20c-4-5-10-7-11.5-4.4-.7 1.8 5.5 4 11.5 4.4z" fill="#A9822F" />
        <path d="M32 20c4-5 10-7 11.5-4.4.7 1.8-5.5 4-11.5 4.4z" fill="#A9822F" />
        <circle cx="32" cy="20" r="3.2" fill="#A9822F" />
      </g>
    </svg>
  );
}

export function Logo({ size = 1, link = true }: { size?: number; link?: boolean }) {
  const inner = (
    <>
      <GiftIcon size={92 * size} />
      <div class="logo-word">
        Gift<span>box</span>
      </div>
    </>
  );
  const style = { "--s": size } as any;
  return link ? (
    <a class="logo logo-link" href="/" style={style} title="На главную" draggable={false}>
      {inner}
    </a>
  ) : (
    <div class="logo" style={style}>
      {inner}
    </div>
  );
}

export function Avatar({ p, size = 64 }: { p: Pub; size?: number }) {
  return (
    <div class="avatar" style={{ width: size, height: size }}>
      <img src={`/avatars/${p.avatar}.webp`} alt="" draggable={false} />
    </div>
  );
}

export function Check() {
  return (
    <svg class="check" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

export function Stamp({ code, small, onClick }: { code: string; small?: boolean; onClick?: (e: MouseEvent) => void }) {
  return (
    <div class={"stamp-wrap" + (small ? " small" : "") + (onClick ? " copyable" : "")} onClick={onClick}>
      <div class="stamp">
        <div class="stamp-in">
          {!small && <small>Код комнаты</small>}
          <b>{code}</b>
          {!small && <small>Giftbox · 2026</small>}
        </div>
      </div>
    </div>
  );
}

export function Timer({ left, deadline }: { left: number; deadline: number }) {
  const total = useRef(left);
  const key = useRef(deadline);
  if (key.current !== deadline) {
    key.current = deadline;
    total.current = left;
  }
  total.current = Math.max(total.current, left, 1);
  const frac = left / total.current;
  const C = 2 * Math.PI * 44;
  return (
    <div class={"timer" + (left <= 5 && left > 0 ? " hot" : "")}>
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="44" class="timer-bg" />
        <circle cx="50" cy="50" r="44" class="timer-fg" stroke-dasharray={C} stroke-dashoffset={C * (1 - frac)} />
      </svg>
      <b>{left}</b>
    </div>
  );
}

export function Garland() {
  const W = 1920;
  const swags = 4;
  const sw = W / swags;
  const top = 4;
  const sag = 30;
  const n = 9;
  const colors = ["#B1252E", "#C9A24B", "#F3E8D0", "#3E7A5A"];
  let d = "";
  const flags: { x: number; y: number; a: number; c: string; k: number }[] = [];
  for (let i = 0; i < swags; i++) {
    const x0 = i * sw;
    d += `M${x0},${top} Q${x0 + sw / 2},${top + 2 * sag} ${x0 + sw},${top} `;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const slope = (4 * sag * (1 - 2 * t)) / sw;
      flags.push({ x: x0 + t * sw, y: top + 4 * sag * t * (1 - t), a: (Math.atan(slope) * 180) / Math.PI, c: colors[(i * n + k) % colors.length], k: i * n + k });
    }
  }
  return (
    <svg class="garland" viewBox="0 0 1920 90" aria-hidden="true">
      <path d={d} fill="none" stroke="#CDBB93" stroke-width="2.5" />
      {flags.map((f) => (
        <g transform={`translate(${f.x.toFixed(1)} ${f.y.toFixed(1)}) rotate(${f.a.toFixed(2)})`}>
          <g class="flag" style={{ animationDelay: `-${(f.k * 0.53) % 4}s` }}>
            <path d="M-16 0H16L0 38Z" fill={f.c} />
            <path d="M-16 1.2H16" stroke="rgba(0,0,0,.22)" stroke-width="2.4" />
          </g>
        </g>
      ))}
      {Array.from({ length: swags + 1 }, (_, i) => (
        <circle cx={i * sw} cy={top} r="5" fill="#C9A24B" />
      ))}
    </svg>
  );
}

export function Snow({ count = 130 }: { count?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const ctx = cv.getContext("2d")!;
    let w = 0;
    let h = 0;
    const size = () => {
      w = cv.width = cv.clientWidth;
      h = cv.height = cv.clientHeight;
    };
    size();
    window.addEventListener("resize", size);
    const flakes = Array.from({ length: count }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 0.8 + Math.random() * 2.4,
      v: 14 + Math.random() * 30,
      s: Math.random() * Math.PI * 2,
      a: 0.25 + Math.random() * 0.45,
    }));
    let last = performance.now();
    let raf = 0;
    const loop = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "#FBF7EE";
      for (const f of flakes) {
        f.y += f.v * dt * (f.r / 2);
        f.s += dt * 0.7;
        f.x += Math.sin(f.s) * 10 * dt;
        if (f.y > h + 6) {
          f.y = -6;
          f.x = Math.random() * w;
        }
        ctx.globalAlpha = f.a;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, 7);
        ctx.fill();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", size);
    };
  }, []);
  return <canvas ref={ref} class="snow" aria-hidden="true" />;
}

export function Fireworks() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const ctx = cv.getContext("2d")!;
    const w = (cv.width = cv.clientWidth);
    const h = (cv.height = cv.clientHeight);
    type P = { x: number; y: number; vx: number; vy: number; life: number; max: number; c: string; r: number };
    let ps: P[] = [];
    const colors = ["#C9A24B", "#E2C47A", "#B1252E", "#FBF7EE", "#3E7A5A"];
    const burst = () => {
      const x = w * (0.12 + Math.random() * 0.76);
      const y = h * (0.12 + Math.random() * 0.4);
      const c = colors[Math.floor(Math.random() * colors.length)];
      const n = 60 + Math.floor(Math.random() * 40);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const s = 110 + Math.random() * 240;
        ps.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0, max: 1.2 + Math.random() * 0.9, c: Math.random() < 0.2 ? "#FBF7EE" : c, r: 1.6 + Math.random() * 2.2 });
      }
    };
    burst();
    const timer = setInterval(() => ps.length < 800 && burst(), 750);
    let last = performance.now();
    let raf = 0;
    const loop = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0,0,0,.22)";
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "source-over";
      ps = ps.filter((p) => (p.life += dt) < p.max);
      for (const p of ps) {
        p.vy += 200 * dt;
        p.vx *= 0.985;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        ctx.globalAlpha = 1 - p.life / p.max;
        ctx.fillStyle = p.c;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, 7);
        ctx.fill();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      clearInterval(timer);
      cancelAnimationFrame(raf);
    };
  }, []);
  return <canvas ref={ref} class="fireworks" aria-hidden="true" />;
}
