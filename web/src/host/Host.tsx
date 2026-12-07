import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import QRCode from "qrcode";
import { socket } from "../socket";
import { useCountdown, useFps, useGame } from "../hooks";
import type { Pub, Result, Row, State, Step, VoiceEvent } from "../types";
import { Avatar, Check, Fireworks, Garland, GiftIcon, Logo, Snow, Stamp, Timer } from "../ui/parts";
import { sound } from "./audio";
import { copyText } from "../copy";
import { HOST_KEY, clearSession, loadSession, saveSession } from "../storage";

const LETTERS = "АБВГДЕЖЗИКЛМ";
const TILT = [-2, 1.5, -1, 2, 1, -1.5, 2, -2];

function readSession(): { code?: string; token?: string } {
  return loadSession(HOST_KEY) || {};
}

const FILTER_KEY = "giftbox.filterMat";
function readFilter(): boolean {
  try {
    return localStorage.getItem(FILTER_KEY) !== "0"; // on unless explicitly switched off
  } catch {
    return true;
  }
}

function useStageScale() {
  const [k, setK] = useState(1);
  useEffect(() => {
    const f = () => setK(Math.min(innerWidth / 1920, innerHeight / 1080));
    f();
    addEventListener("resize", f);
    return () => removeEventListener("resize", f);
  }, []);
  return k;
}

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Ref callback factory for keyed elements: when Preact unmounts the element,
 * put the detached node back for `ms` with class `leaving` so it can animate out.
 * `place` positions it inside its parent (defaults to "before the replacement").
 */
function useLeaving(ms: number, place?: (old: HTMLElement, parent: HTMLElement, box: DOMRectLike) => void) {
  const el = useRef<HTMLElement | null>(null);
  const stale = useRef<HTMLElement | null>(null);
  const parent = useRef<HTMLElement | null>(null);
  const cb = useRef<((node: HTMLElement | null) => void) | null>(null);
  if (cb.current) return cb.current;
  return (cb.current = (node: HTMLElement | null) => {
    if (node) {
      // the replacement may be attached before the old node is detached
      if (el.current && el.current !== node) stale.current = el.current;
      el.current = node;
      parent.current = node.parentElement;
      return;
    }
    let old: HTMLElement | null;
    if (stale.current) {
      old = stale.current;
      stale.current = null;
    } else {
      old = el.current;
      el.current = null;
    }
    const host = parent.current;
    if (!old || !host || old === el.current || reducedMotion()) return;
    const box = { left: old.offsetLeft, top: old.offsetTop, width: old.offsetWidth, height: old.offsetHeight };
    queueMicrotask(() => {
      // same node re-attached (not actually replaced): leave it alone
      if (old === el.current || old.isConnected) return;
      old.classList.add("leaving");
      old.style.pointerEvents = "none";
      if (place) place(old, host, box);
      else host.insertBefore(old, el.current && el.current.parentElement === host ? el.current : null);
      setTimeout(() => old.remove(), ms);
    });
  });
}

type DOMRectLike = { left: number; top: number; width: number; height: number };

function Blank({ text }: { text: string }) {
  const parts = text.split("___");
  return (
    <>
      {parts.map((p, i) => (
        <>
          {p}
          {i < parts.length - 1 && <span class="blank" />}
        </>
      ))}
    </>
  );
}

function Postcard({ text, small }: { text: string; small?: boolean }) {
  return (
    <div class={"postcard" + (small ? " small" : "")}>
      <p>
        <Blank text={text} />
      </p>
      {!small && (
        <div class="pc-side">
          <div class="pc-stamp">
            <GiftIcon size={64} />
          </div>
          <i />
          <i />
          <i />
        </div>
      )}
    </div>
  );
}

function Chips({ players }: { players: Row[] }) {
  return (
    <div class="chips">
      {players.map((p) => (
        <div class={"chip" + (p.done ? " done" : "") + (p.connected ? "" : " off")}>
          <Avatar p={p} size={60} />
          <span class="chip-name">{p.name}</span>
          {p.done && (
            <b class="chip-ok">
              <Check />
            </b>
          )}
        </div>
      ))}
    </div>
  );
}

function Qr({ url }: { url: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current && url) QRCode.toCanvas(ref.current, url, { width: 300, margin: 0, color: { dark: "#2B2118", light: "#F3E8D0" } });
  }, [url]);
  return <canvas ref={ref} class="qr" />;
}

function Postmark() {
  return (
    <svg class="postmark" viewBox="0 0 140 140" aria-hidden="true">
      <defs>
        <path id="pm-arc" d="M70 70m-48 0a48 48 0 1 1 96 0a48 48 0 1 1 -96 0" />
      </defs>
      <circle cx="70" cy="70" r="62" fill="none" stroke="currentColor" stroke-width="2.5" />
      <circle cx="70" cy="70" r="36" fill="none" stroke="currentColor" stroke-width="1.5" />
      <text font-size="13" font-weight="700" letter-spacing="2.4" fill="currentColor">
        <textPath href="#pm-arc">С НОВЫМ ГОДОМ · ПОЧТА ДЕДА МОРОЗА ·</textPath>
      </text>
      <text x="70" y="76" text-anchor="middle" font-size="18" font-weight="800" fill="currentColor">31.12</text>
    </svg>
  );
}

function Lobby({ s }: { s: State }) {
  const n = s.players.length;
  const need = Math.max(0, 3 - n);
  const url = s.joinUrl || "";
  const short = url.replace(/^https?:\/\//, "").replace(/\?.*/, "");
  const slots = Array.from({ length: 8 }, (_, i) => s.players[i]);
  return (
    <div class="lobby">
      <div class="lobby-left">
        <Logo size={1.15} />
        <div class="join-card">
          <div class="qr-box">
            <Qr url={url} />
          </div>
          <div class="join-info">
            <Stamp code={s.code} onClick={(e: MouseEvent) => copyText(s.code, "Код скопирован", e.currentTarget as HTMLElement)} />
            <div class="join-lines">
              <small>Сканируй QR или открой</small>
              <b class="copyable" onClick={(e) => copyText(url, "Ссылка скопирована", e.currentTarget as HTMLElement)}>{short}</b>
            </div>
          </div>
          <Postmark />
        </div>
      </div>
      <div class="lobby-right">
        <h2>
          В комнате <b>{n}</b> из 8
        </h2>
        <p class="lobby-sub">
          {n === 0
            ? "Сканируй QR-код телефоном и вводи ник"
            : need > 0
              ? `Нужно ещё ${need}: для старта минимум трое`
              : "Все в сборе. VIP запускает игру со своего телефона"}
        </p>
        <div class="roster">
          {slots.map((p, i) =>
            p ? (
              <div class="ptag" key={p.id} style={{ "--rot": `${TILT[i]}deg` } as any}>
                <i class="ptag-hole" />
                {p.vip && <em>VIP</em>}
                <Avatar p={p} size={112} />
                <span class={p.name.length > 9 ? "long" : ""}>{p.name}</span>
              </div>
            ) : (
              <div class="ptag empty" key={"e" + i}>
                <i class="ptag-hole" />
                <span>свободно</span>
              </div>
            ),
          )}
        </div>
      </div>
    </div>
  );
}

const CONFETTI_COLORS = ["#C9A24B", "#B1252E", "#3E7A5A", "#FBF7EE", "#7CC8FF", "#F472B6", "#FFC857"];

function Intro({ s }: { s: State }) {
  const first = s.round === 1;
  const rematch = first && s.game > 1;
  // deterministic scatter, so re-renders during the phase do not reshuffle the confetti
  const bits = useMemo(
    () =>
      Array.from({ length: 46 }, (_, i) => {
        const a = (i / 46) * Math.PI * 2 + (i % 3) * 0.17;
        const r = 420 + ((i * 97) % 380);
        return {
          dx: Math.cos(a) * r,
          dy: Math.sin(a) * r * 0.62 - 220,
          rot: ((i * 53) % 720) - 360,
          c: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          d: 1.45 + (i % 7) * 0.03,
          w: 14 + (i % 4) * 5,
        };
      }),
    [],
  );
  const title = `Раунд ${s.round}`;
  return (
    <div class={"intro" + (first ? " intro-first" : "")}>
      <div class="intro-rays" />
      <div class="intro-ring" />
      {first && (
        <div class="intro-kicker">
          {rematch ? <span class="intro-rematch">Реванш · игра №{s.game}</span> : <span>Игра начинается</span>}
        </div>
      )}
      <div class="intro-stage">
        <div class="intro-box">
          <div class="intro-shadow" />
          <GiftIcon size={300} open />
          <div class="intro-flash" />
        </div>
        <div class="intro-confetti">
          {bits.map((b, i) => (
            <i
              key={i}
              style={{ "--dx": `${b.dx}px`, "--dy": `${b.dy}px`, "--rot": `${b.rot}deg`, "--c": b.c, "--d": `${b.d}s`, "--w": `${b.w}px` } as any}
            />
          ))}
        </div>
      </div>
      <h1 class="intro-title" aria-label={title}>
        {title.split("").map((ch, i) => (
          <span key={i} style={{ "--i": i } as any} class={ch === " " ? "sp" : ""}>
            {ch === " " ? "\u00a0" : ch}
          </span>
        ))}
      </h1>
      <div class="ribbon intro-ribbon">очки ×{s.mult}</div>
    </div>
  );
}

function Write({ s, left }: { s: State; left: number }) {
  return (
    <div class="write">
      <Postcard text={s.fact?.text || ""} />
      <div class="write-foot">
        <Timer left={left} deadline={s.deadline} />
        <div>
          <p class="say">Впишите правдоподобную ложь на телефоне</p>
          <Chips players={s.players} />
        </div>
      </div>
    </div>
  );
}

function Options({ list }: { list: { id: string; text: string }[] }) {
  const cols = list.length > 4 ? 3 : 2;
  return (
    <div class="opts" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
      {list.map((o, i) => (
        <div class="opt" style={{ animationDelay: `${i * 0.07}s`, "--rot": `${TILT[i % TILT.length] * 0.4}deg` } as any}>
          <i class="seal">{LETTERS[i]}</i>
          <span>{o.text}</span>
        </div>
      ))}
    </div>
  );
}

function Vote({ s, left }: { s: State; left: number }) {
  return (
    <div class="vote">
      <div class="vote-top">
        <Postcard text={s.fact?.text || ""} small />
        <Timer left={left} deadline={s.deadline} />
      </div>
      <Options list={s.options || []} />
      <Chips players={s.players} />
    </div>
  );
}

function PubRow({ list, label, delay }: { list: Pub[]; label: string; delay: number }) {
  if (!list.length) return null;
  return (
    <div class="pubrow">
      <small style={{ animationDelay: `${delay}s` }}>{label}</small>
      <div>
        {list.map((p, i) => (
          <span class="pubchip" style={{ animationDelay: `${delay + i * 0.12}s` }}>
            <Avatar p={p} size={50} />
            {p.name}
          </span>
        ))}
      </div>
    </div>
  );
}

function Reveal({ s }: { s: State }) {
  const r = s.reveal!;
  const step: Step = r.steps[r.ri];
  const truth = step.kind === "truth";
  const prev = r.steps.slice(0, r.ri);
  const mainRef = useLeaving(800, (old, parent, box) => {
    Object.assign(old.style, { position: "absolute", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, margin: "0" });
    parent.appendChild(old);
  });
  return (
    <div class={"reveal " + (truth ? "is-truth" : "is-lie")}>
      <div class="reveal-side">
        <Postcard text={s.fact?.text || ""} small />
        <div class="prev">
          {prev.map((p, i) => (
            <div class={"prev-item " + p.kind + (i === prev.length - 1 ? " fresh" : "")} key={i}>
              <span>{p.text}</span>
              <em>{p.kind === "truth" ? "правда" : "ложь"}</em>
            </div>
          ))}
        </div>
        <div class="progress">
          Конверт {r.ri + 1} из {r.total}
        </div>
      </div>
      <div class="reveal-main" key={r.ri} ref={mainRef as any}>
        <div class="env">
          <div class="env-back" />
          <div class="env-flap" />
          <div class={"env-card" + (step.text.length > 34 ? " xlong" : step.text.length > 18 ? " long" : "") + (truth && step.hint ? " hinted" : "")}>
            <strong>{step.text}</strong>
            {truth && step.hint && <p class="env-hint">{step.hint}</p>}
            <div class="rstamp">{truth ? "Правда" : "Ложь"}</div>
          </div>
          <div class="env-front" />
          <i class="wax" />
        </div>
        <div class="who">
          <PubRow list={step.authors} label={step.authors.length > 1 ? "Придумали" : "Придумал"} delay={2.1} />
          <PubRow list={step.voters} label={truth ? "Угадали" : "Попались"} delay={2.3} />
          {!step.voters.length && <small class="none">{truth ? "Никто не угадал" : "Никто не поверил"}</small>}
        </div>
        {step.voters.length > 0 && <div class="pts">+{step.points}</div>}
      </div>
    </div>
  );
}

function Board({ s }: { s: State }) {
  const [after, setAfter] = useState(false);
  const [prog, setProg] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setAfter(true), 1500);
    let raf = 0;
    const start = performance.now() + 700;
    const loop = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / 1500));
      setProg(p);
      if (p < 1) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      clearTimeout(t);
      cancelAnimationFrame(raf);
    };
  }, []);
  const order = (key: "prev" | "score") =>
    [...s.players].sort((a, b) => b[key] - a[key] || s.players.indexOf(a) - s.players.indexOf(b)).map((p) => p.id);
  const before = order("prev");
  const now = order("score");
  const ids = after ? now : before;
  const H = 96;
  return (
    <div class="board" style={{ height: s.players.length * H }}>
      {s.players.map((p) => {
        const rank = ids.indexOf(p.id);
        const moved = before.indexOf(p.id) - now.indexOf(p.id);
        const shown = Math.round(p.prev + (p.score - p.prev) * prog);
        return (
          <div class={"brow" + (rank === 0 ? " first" : "")} style={{ transform: `translateY(${rank * H}px)`, animationDelay: `${0.15 + before.indexOf(p.id) * 0.08}s` }}>
            <span class="brank">{rank + 1}</span>
            <Avatar p={p} size={68} />
            <span class="bname">{p.name}</span>
            {after && moved !== 0 && <span class={"bmove " + (moved > 0 ? "up" : "down")}>{moved > 0 ? "▲" : "▼"}</span>}
            {p.delta > 0 && <span class="bdelta">+{p.delta}</span>}
            <span class="bscore">{shown}</span>
          </div>
        );
      })}
    </div>
  );
}

function Scores({ s }: { s: State }) {
  return (
    <div class="scores">
      <h2>{`Таблица лидеров · раунд ${s.round} из ${s.rounds}`}</h2>
      <Board s={s} />
    </div>
  );
}

function FinalWrite({ s, left }: { s: State; left: number }) {
  return (
    <div class="write final">
      <div class="ribbon">Последний тост</div>
      <Postcard text={s.prompt || ""} />
      <div class="write-foot">
        <Timer left={left} deadline={s.deadline} />
        <div>
          <p class="say">Закончите тост на телефоне. Чем смешнее, тем лучше</p>
          <Chips players={s.players} />
        </div>
      </div>
    </div>
  );
}

function FinalVote({ s, left }: { s: State; left: number }) {
  return (
    <div class="vote final">
      <div class="vote-top">
        <Postcard text={s.prompt || ""} small />
        <Timer left={left} deadline={s.deadline} />
      </div>
      <Options list={s.answers || []} />
      <p class="say">У каждого три голоса. За себя голосовать нельзя</p>
      <Chips players={s.players} />
    </div>
  );
}

function FinalReveal({ s }: { s: State }) {
  const res: Result[] = s.results || [];

  return (
    <div class="freveal">
      <h2>Тосты и голоса</h2>
      <div class="frows">
        {res.map((r, i) => (
          <div class={"frow" + (i === 0 ? " top" : "")} style={{ animationDelay: `${(res.length - 1 - i) * 0.9}s` }}>
            <Avatar p={r.author} size={64} />
            <div class="ftext">
              <strong>{r.text}</strong>
              <small>{r.author.name}</small>
            </div>
            <div class="fvotes">
              {Array.from({ length: r.votes }, () => (
                <i />
              ))}
            </div>
            <b class="fpts">+{r.points}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

function Winner({ s }: { s: State }) {
  const sorted = [...s.players].sort((a, b) => b.score - a.score);
  const w = sorted[0];
  return (
    <div class="winner">
      <Fireworks />
      <div class="w-avatar">
        <svg class="crown" viewBox="0 0 120 80" aria-hidden="true">
          <path d="M10 70 L6 22 L36 44 L60 8 L84 44 L114 22 L110 70 Z" fill="#C9A24B" stroke="#8a6a24" stroke-width="3" stroke-linejoin="round" />
          <rect x="10" y="62" width="100" height="10" rx="2" fill="#A9822F" />
          <circle cx="60" cy="40" r="6" fill="#B1252E" />
          <circle cx="34" cy="52" r="4" fill="#3E7A5A" />
          <circle cx="86" cy="52" r="4" fill="#3E7A5A" />
        </svg>
        <Avatar p={w} size={230} />
      </div>
      <h1>{w.name}</h1>
      <div class="w-score">{w.score} очков</div>
      <div class="podium">
        {sorted.slice(1).map((p, i) => (
          <div class="pod">
            <span>{i + 2}</span>
            <Avatar p={p} size={48} />
            <b>{p.name}</b>
            <em>{p.score}</em>
          </div>
        ))}
      </div>
      <p class="w-next">VIP решает на телефоне: ещё партия или по домам</p>
    </div>
  );
}

function useFullscreen() {
  const [full, setFull] = useState(!!document.fullscreenElement);
  useEffect(() => {
    const f = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);
  const toggle = () => {
    try {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen({ navigationUI: "hide" });
    } catch {}
  };
  return { full, toggle, supported: !!document.documentElement.requestFullscreen };
}

export function Host() {
  const { state, online, offset } = useGame();
  const [unlocked, setUnlocked] = useState(false);
  const [muted, setMuted] = useState(false);
  const [askEnd, setAskEnd] = useState(false);
  const fs = useFullscreen();
  // profanity filter: lives in localStorage on this screen, the server learns it when the game starts
  const [filterMat, setFilterMat] = useState(readFilter);
  const filterRef = useRef(filterMat);
  const toggleFilter = () => {
    const next = !filterMat;
    filterRef.current = next;
    setFilterMat(next);
    try {
      localStorage.setItem(FILTER_KEY, next ? "1" : "0");
    } catch {}
  };
  const lastPhase = useRef<string | null>(null);
  useEffect(() => {
    const ph = state?.phase ?? null;
    if (lastPhase.current === "LOBBY" && ph && ph !== "LOBBY") socket.emit("host:filter", { on: filterRef.current });
    lastPhase.current = ph;
  }, [state?.phase]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setAskEnd(false);
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, []);
  const seen = useRef<number | null>(null);
  const queue = useRef<VoiceEvent[]>([]);
  const busy = useRef(false);
  const unlockedRef = useRef(false);
  const k = useStageScale();
  const left = useCountdown(state?.deadline || 0, offset);

  useFps((f) => socket.emit("host:fps", f));

  useEffect(() => {
    const open = () => {
      socket.emit("host:open", { ...readSession(), filter: filterRef.current }, (res: { code: string; token: string }) => {
        saveSession(HOST_KEY, res);
      });
    };
    const reopen = (d?: { by?: string }) => {
      clearSession(HOST_KEY);
      if (d?.by === "host") {
        sound.stopVoice();
        location.href = "/";
        return;
      }
      queue.current.length = 0;
      sound.stopVoice();
      open();
    };
    if (socket.connected) open();
    socket.on("connect", open);
    socket.on("host:closed", reopen);
    return () => {
      socket.off("connect", open);
      socket.off("host:closed", reopen);
    };
  }, []);

  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  const playEvent = async (v: VoiceEvent) => {
    let played = false;
    if (unlockedRef.current) {
      sound.speaking = true;
      let list = new Set<string>();
      try {
        list = new Set<string>(await (await fetch("/api/voice")).json());
      } catch {}
      for (const part of v.parts) {
        if (part.beep) {
          await sound.beep();
          played = true;
        } else if (part.file && list.has(`${part.file}.mp3`)) {
          await sound.speak(`/voice/${part.file}.mp3`);
          played = true;
        }
      }
      await sleep(120);
      sound.speaking = false;
    }
    if (v.text && !played) await sleep(Math.max(2500, v.text.length * 70));
  };

  const pump = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      while (queue.current.length) {
        const v = queue.current.shift()!;
        const now = Date.now() + offset.current;
        if (now - v.at > v.dur * 1000 + 8000) continue;
        if (v.at > now) await sleep(v.at - now);
        await playEvent(v);
      }
    } finally {
      busy.current = false;
    }
  };

  const vs = state?.voices;
  useEffect(() => {
    if (!vs) return;
    if (seen.current === null) {
      seen.current = vs.length ? vs[vs.length - 1].seq : 0;
      return;
    }
    const fresh = vs.filter((x) => x.seq > seen.current!);
    if (!fresh.length) return;
    seen.current = fresh[fresh.length - 1].seq;
    queue.current.push(...fresh);
    pump();
  }, [vs]);

  const skip = () => {
    queue.current.length = 0;
    sound.stopVoice();
    sound.speaking = false;
    socket.emit("host:skip");
  };

  const phase = state?.phase;
  const prev = useRef<State | null>(null);
  useEffect(() => {
    const p = prev.current;
    prev.current = state;
    if (!unlocked || !state || !p) return;
    if (p.phase !== state.phase) {
      const map: Record<string, string> = {
        INTRO: p.phase === "LOBBY" ? "game_start" : "round",
        WRITE: "write",
        VOTE: "vote_start",
        SCORES: "scores",
        FINAL_WRITE: "final",
        FINAL_VOTE: "vote_start",
        FINAL_REVEAL: "toast",
        WINNER: "winner",
      };
      const n = map[state.phase];
      if (n) sound.play(n);
      return;
    }
    if (state.phase === "LOBBY" && state.players.length > p.players.length) sound.play("join") || sound.pop();
    const doneNow = state.players.filter((x) => x.done).length;
    const doneBefore = p.players.filter((x) => x.done).length;
    if (doneNow > doneBefore) sound.play(state.phase.endsWith("VOTE") ? "vote_cast" : "answer") || sound.pop();
    const ri = state.reveal?.ri;
    if (state.phase === "REVEAL" && ri !== undefined && ri !== p.reveal?.ri) {
      const step = state.reveal!.steps[ri];
      setTimeout(() => sound.play("open") || sound.pop(), 700);
      const outcome = step.kind === "truth" ? "truth" : step.voters.length ? "gotcha" : "nobody";
      setTimeout(() => sound.play(outcome), step.kind === "truth" ? 2100 : 1750);
    }
  }, [state]);

  const lastLeft = useRef(0);
  useEffect(() => {
    const timed = ["WRITE", "VOTE", "FINAL_WRITE", "FINAL_VOTE"].includes(phase || "");
    if (unlocked && timed) {
      if (left > 0 && left <= 5) sound.play("tick", left <= 3 ? 1 : 0.6) || sound.tick(left <= 3);
      if (left === 0 && lastLeft.current === 1) sound.play("timeup");
    }
    lastLeft.current = left;
  }, [left]);

  const unlock = async () => {
    sound.unlock();
    sound.startMusic();
    unlockedRef.current = true;
    setUnlocked(true);
    socket.emit("host:ready");
    await sound.loadSfx();
    sound.play("room");
  };
  const toggleMute = () => {
    sound.setMuted(!muted);
    setMuted(!muted);
  };

  const body = useMemo(() => {
    if (!state) return <div class="boot"><Logo size={1.2} /></div>;
    switch (state.phase) {
      case "LOBBY": return <Lobby s={state} />;
      case "INTRO": return <Intro s={state} />;
      case "WRITE": return <Write s={state} left={left} />;
      case "VOTE": return <Vote s={state} left={left} />;
      case "REVEAL": return <Reveal s={state} />;
      case "SCORES": return <Scores s={state} />;
      case "FINAL_WRITE": return <FinalWrite s={state} left={left} />;
      case "FINAL_VOTE": return <FinalVote s={state} left={left} />;
      case "FINAL_REVEAL": return <FinalReveal s={state} />;
      case "WINNER": return <Winner s={state} />;
      default: return null;
    }
  }, [state, left]);

  const screenRef = useLeaving(600);
  const inGame = state && state.phase !== "LOBBY" && state.phase !== "WINNER";

  return (
    <div class={"host phase-" + (phase || "boot")}>
      <Snow count={phase === "WINNER" ? 160 : 90} />
      <div class="corner-btns">
        <button class="corner-btn" onClick={toggleMute} title={muted ? "Включить звук" : "Выключить звук"} aria-label="Звук">
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor" />
            {muted ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.5a8 8 0 0 1 0 11" />}
          </svg>
        </button>
        {fs.supported && (
          <button class="corner-btn" onClick={fs.toggle} title={fs.full ? "Выйти из полного экрана" : "Полный экран"} aria-label="Полный экран">
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              {fs.full ? (
                <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
              ) : (
                <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
              )}
            </svg>
          </button>
        )}
      </div>
      {!unlocked && (
        <button class="splash" onClick={unlock}>
          <div class="splash-in" style={{ transform: `scale(${k})` }}>
            <Logo size={1.5} link={false} />
            <span class="btn big">Начать игру</span>
          </div>
        </button>
      )}
      <div class="stage" style={{ transform: `translate(-50%,-50%) scale(${k})` }}>
        <Garland />
        {state && state.phase !== "LOBBY" && (
          <div class="topbar">
            <Logo size={0.42} />
            <div class="ribbon paper">
              {state.phase.startsWith("FINAL") || state.phase === "WINNER" ? "Финал" : `Раунд ${state.round} из ${state.rounds} · очки ×${state.mult}`}
            </div>
            <Stamp code={state.code} small onClick={(e: MouseEvent) => copyText(state.code, "Код скопирован", e.currentTarget as HTMLElement)} />
          </div>
        )}
        <div class="screen" key={phase} ref={screenRef as any}>
          {body}
        </div>
        <div class="controls">
          {state?.phase === "LOBBY" && (
            <>
              <button
                class={"ghost switch" + (filterMat ? " on" : "")}
                role="switch"
                aria-checked={filterMat}
                onClick={toggleFilter}
              >
                <i class="switch-knob" />
                Фильтровать мат
              </button>
              <button class="ghost" onClick={() => socket.emit("host:demo")}>Демо-режим</button>
            </>
          )}
          {inGame && state?.demo && <button class="ghost" onClick={skip}>Пропустить фазу</button>}
          {state && state.phase !== "LOBBY" && (
            <button class="ghost" onClick={() => setAskEnd(true)}>
              Завершить игру
            </button>
          )}
          {state?.demo && <span class="demo-tag">демо</span>}
        </div>
        {!online && <div class="offline">Нет связи с сервером. Переподключаемся…</div>}
      </div>
        {askEnd && (
          <div class="modal-bg" onClick={() => setAskEnd(false)}>
            <div class="modal-scale" style={{ transform: `scale(${k})` }}>
            <div class="modal" onClick={(e) => e.stopPropagation()}>
              <h3>Завершить игру?</h3>
              <p>Матч остановится для всех: у игроков на телефонах появится «Хост завершил игру», а игра завершится.</p>
              <div class="modal-btns">
                <button class="btn" onClick={() => { setAskEnd(false); socket.emit("host:end"); }}>
                  Завершить
                </button>
                <button class="btn ghost-btn" onClick={() => setAskEnd(false)}>
                  Продолжить игру
                </button>
              </div>
            </div>
            </div>
          </div>
        )}
    </div>
  );
}
