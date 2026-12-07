import { useEffect, useRef, useState } from "preact/hooks";
import { socket } from "../socket";
import { useCountdown, useGame, vibrate } from "../hooks";
import type { Pub, State } from "../types";
import { Avatar, GiftIcon, Logo } from "../ui/parts";
import { copyText } from "../copy";
import { PLAYER_KEY, clearSession, loadSession, saveSession } from "../storage";

type Saved = { room: string; token: string; name: string };

function readSaved(): Saved | null {
  return loadSession<Saved>(PLAYER_KEY);
}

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

function Join({ onJoin, error, busy }: { onJoin: (room: string, name: string) => void; error: string; busy: boolean }) {
  const params = new URLSearchParams(location.search);
  const [room, setRoom] = useState((params.get("room") || readSaved()?.room || "").toUpperCase());
  const [name, setName] = useState(readSaved()?.name || "");
  const ok = room.length === 4 && name.trim().length > 0;
  return (
    <form
      class="p-join"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok && !busy) onJoin(room, name);
      }}
    >
      <Logo size={0.7} />
      <label>
        Код комнаты
        <input
          class="code-in"
          value={room}
          maxLength={4}
          autocapitalize="characters"
          autocomplete="off"
          autocorrect="off"
          spellcheck={false}
          onInput={(e) => setRoom((e.target as HTMLInputElement).value.toUpperCase())}
        />
      </label>
      <label>
        Твой ник
        <input
          value={name}
          maxLength={12}
          autocomplete="off"
          placeholder="Например, Снежок"
          onInput={(e) => setName((e.target as HTMLInputElement).value)}
        />
      </label>
      {error && <p class="p-error">{error}</p>}
      <button class="pbtn" disabled={!ok || busy}>
        {busy ? "Подключаемся…" : "Войти в игру"}
      </button>
    </form>
  );
}

function Wait({ p, title, text }: { p: Pub; title: string; text?: string }) {
  return (
    <div class="p-wait">
      <Avatar p={p} size={88} />
      <h2>{title}</h2>
      {text && <p>{text}</p>}
    </div>
  );
}

function TextEntry({ placeholder, send, label, max }: { placeholder: string; send: (t: string) => Promise<string | null>; label: string; max: number }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const e = await send(text);
    setBusy(false);
    setErr(e || "");
    if (e) vibrate([60, 40, 60]);
    else vibrate(30);
  };
  return (
    <div class="p-entry">
      <textarea
        value={text}
        rows={2}
        maxLength={max}
        placeholder={placeholder}
        autocomplete="off"
        onInput={(e) => setText((e.target as HTMLTextAreaElement).value.replace(/\n/g, " "))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
      />
      <div class="p-count">{text.length}/{max}</div>
      {err && <p class="p-error">{err}</p>}
      <button class="pbtn" onClick={submit} disabled={!text.trim() || busy}>
        {label}
      </button>
    </div>
  );
}

function FinalVoting({ s }: { s: State }) {
  const you = s.you!;
  const [alloc, setAlloc] = useState<Record<string, number>>(you.fvotes || {});
  useEffect(() => setAlloc(you.fvotes || {}), [JSON.stringify(you.fvotes)]);
  const used = Object.values(alloc).reduce((a, b) => a + b, 0);
  const push = (next: Record<string, number>) => {
    setAlloc(next);
    vibrate(20);
    socket.emit("player:fvotes", { alloc: next });
  };
  return (
    <div class="p-vote">
      <div class="p-dots">
        {[0, 1, 2].map((i) => (
          <i class={i < 3 - used ? "on" : ""} />
        ))}
        <span>{used >= 3 ? "Голоса розданы" : `Осталось голосов: ${3 - used}`}</span>
      </div>
      {(s.answers || []).map((a) => (
        <button
          class={"p-opt" + (alloc[a.id] ? " picked" : "")}
          disabled={used >= 3}
          onClick={() => push({ ...alloc, [a.id]: (alloc[a.id] || 0) + 1 })}
        >
          <span>{a.text}</span>
          {alloc[a.id] ? <b class="p-votes">+{alloc[a.id]}</b> : null}
        </button>
      ))}
      {used > 0 && (
        <button class="pbtn ghost" onClick={() => push({})}>
          Сбросить голоса
        </button>
      )}
    </div>
  );
}

function Body({ s }: { s: State }) {
  const you = s.you!;
  const [askEnd, setAskEnd] = useState(false);
  const send = (ev: string, key: string) => (text: string) =>
    new Promise<string | null>((res) => socket.emit(ev, { [key]: text }, (r: { ok: boolean; error?: string }) => res(r.ok ? null : r.error || "Не удалось отправить")));
  switch (s.phase) {
    case "LOBBY":
      return (
        <div class="p-wait">
          <Avatar p={you} size={128} />
          <h2>Ты в игре, {you.name}</h2>
          <p>{s.players.length} из 8 игроков. Смотри на большой экран.</p>
          {you.vip ? (
            <>
              <button class="pbtn" disabled={!s.canStart} onClick={() => socket.emit("player:start")}>
                Начать игру
              </button>
              {!s.canStart && <p class="p-note">Для старта нужно минимум трое</p>}
            </>
          ) : (
            <p class="p-note">Ждём, пока VIP нажмёт «Начать»</p>
          )}
        </div>
      );
    case "INTRO":
      return <Wait p={you} title={`Раунд ${s.round}`} text={`Очки ×${s.mult}. Готовь самую правдоподобную ложь`} />;
    case "WRITE":
      return (
        <div class="p-write">
          <div class="p-fact">
            <Blank text={s.fact?.text || ""} />
          </div>
          {you.lie ? (
            <Wait p={you} title="Ложь принята" text={`«${you.lie}». Ждём остальных`} />
          ) : (
            <TextEntry placeholder="Впиши, чем заменить пропуск" label="Отправить ложь" max={50} send={send("player:lie", "text")} />
          )}
        </div>
      );
    case "VOTE":
      return (
        <div class="p-vote">
          <div class="p-fact small">
            <Blank text={s.fact?.text || ""} />
          </div>
          <p class="p-note">Где правда? Свой вариант скрыт</p>
          {(s.options || []).map((o) => (
            <button
              class={"p-opt" + (you.vote === o.id ? " picked" : "")}
              disabled={!!you.vote}
              onClick={() => {
                vibrate(30);
                socket.emit("player:vote", { id: o.id });
              }}
            >
              <span>{o.text}</span>
            </button>
          ))}
          {you.vote && <p class="p-note">Голос принят. Ждём остальных</p>}
        </div>
      );
    case "REVEAL": {
      const r = s.reveal!;
      const step = r.steps[r.ri];
      const mineAuthor = step.authors.some((a) => a.id === you.id);
      const picked = step.voters.some((v) => v.id === you.id);
      let note = "";
      if (step.kind === "truth") note = picked ? "Ты угадал правду!" : "Правду ты не нашёл";
      else if (mineAuthor) note = step.voters.length ? `Твою ложь выбрали: ${step.voters.length}` : "Твоей лжи никто не поверил";
      else if (picked) note = "Ты попался на эту ложь";
      return (
        <div class={"p-reveal " + step.kind}>
          <small>{step.kind === "truth" ? "Правда" : "Ложь"}</small>
          <strong>{step.text}</strong>
          {note && <p>{note}</p>}
        </div>
      );
    }
    case "SCORES":
      return (
        <div class="p-score">
          <div class="p-rank">#{you.rank}</div>
          <div class="p-pts">{you.score}</div>
          {you.delta > 0 && <div class="p-delta">+{you.delta} в этом раунде</div>}
        </div>
      );
    case "FINAL_WRITE":
      return (
        <div class="p-write">
          <div class="p-badge">Последний тост</div>
          <div class="p-fact">
            <Blank text={s.prompt || ""} />
          </div>
          {you.answer ? (
            <Wait p={you} title="Тост принят" text={`«${you.answer}»`} />
          ) : (
            <TextEntry placeholder="Закончи тост" label="Отправить тост" max={60} send={send("player:answer", "text")} />
          )}
        </div>
      );
    case "FINAL_VOTE":
      return <FinalVoting s={s} />;
    case "FINAL_REVEAL":
      return (
        <div class="p-score">
          <div class="p-rank">#{you.rank}</div>
          <div class="p-pts">{you.score}</div>
          {you.delta > 0 && <div class="p-delta">+{you.delta} за тост</div>}
        </div>
      );
    case "WINNER":
      return (
        <div class="p-score win">
          <Avatar p={you} size={128} />
          <div class="p-rank">{you.rank === 1 ? "Ты победил!" : `Место: ${you.rank}`}</div>
          <div class="p-pts">{you.score}</div>
          {you.vip ? (
            <div class="p-end">
              <button class="pbtn" onClick={() => socket.emit("player:again", { mode: "same" })}>
                Сыграть с теми же
              </button>
              <button class="pbtn alt" onClick={() => socket.emit("player:again", { mode: "new" })}>
                Сыграть с новыми игроками
              </button>
              <button class="pbtn ghost" onClick={() => setAskEnd(true)}>
                Завершить игру
              </button>
              <p class="p-note">«С теми же» запустит новый матч сразу. «С новыми» очистит комнату: все выйдут, и можно позвать других по тому же коду</p>
            </div>
          ) : null}
          {you.vip && askEnd && (
            <div class="p-modal-bg" onClick={() => setAskEnd(false)}>
              <div class="p-modal" onClick={(e) => e.stopPropagation()}>
                <h3>Завершить игру?</h3>
                <p>Всех игроков отключит, а на большом экране появится новый код комнаты.</p>
                <button class="pbtn" onClick={() => { setAskEnd(false); socket.emit("player:end"); }}>
                  Завершить
                </button>
                <button class="pbtn ghost" onClick={() => setAskEnd(false)}>
                  Отмена
                </button>
              </div>
            </div>
          )}
          {you.vip ? null : (
            <p class="p-note">VIP решает: ещё партия или по домам</p>
          )}
        </div>
      );
    default:
      return null;
  }
}

export function Play() {
  const { state, online, offset } = useGame();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [joined, setJoined] = useState(false);
  const [askLeave, setAskLeave] = useState(false);
  const [notice, setNotice] = useState("");
  const [rematch, setRematch] = useState(false);
  const left = useCountdown(state?.deadline || 0, offset);
  const lastPhase = useRef("");
  const lastStep = useRef(-1);

  const join = (room: string, name: string, token?: string) => {
    setBusy(true);
    socket.emit("player:join", { room, name, token }, (r: { ok: boolean; error?: string; closed?: string; token?: string; room?: string; name?: string }) => {
      setBusy(false);
      if (r.ok) {
        saveSession(PLAYER_KEY, { room: r.room, token: r.token, name: r.name });
        setJoined(true);
        setError("");
      } else if (r.closed) {
        clearSession(PLAYER_KEY);
        history.replaceState(null, "", "/play");
        setError("");
        setNotice(r.closed);
        setJoined(false);
      } else {
        setError(r.error || "Не удалось войти");
        if (token) clearSession(PLAYER_KEY);
        setJoined(false);
      }
    });
  };

  useEffect(() => {
    const closed = (d: { reason?: string; rematch?: boolean }) => {
      setRematch(!!d?.rematch);
      clearSession(PLAYER_KEY);
      history.replaceState(null, "", "/play");
      setAskLeave(false);
      setJoined(false);
      setNotice(d?.reason || "Игра завершена");
    };
    socket.on("room:closed", closed);
    return () => void socket.off("room:closed", closed);
  }, []);

  useEffect(() => {
    const tryResume = () => {
      const saved = readSaved();
      const urlRoom = new URLSearchParams(location.search).get("room")?.toUpperCase();
      if (saved && (!urlRoom || urlRoom === saved.room)) join(saved.room, saved.name, saved.token);
    };
    if (socket.connected) tryResume();
    socket.on("connect", tryResume);
    return () => void socket.off("connect", tryResume);
  }, []);

  useEffect(() => {
    if (!state) return;
    if (lastPhase.current && lastPhase.current !== state.phase) vibrate(state.phase === "WINNER" ? [100, 60, 100, 60, 200] : 50);
    lastPhase.current = state.phase;
  }, [state?.phase]);

  useEffect(() => {
    const r = state?.reveal;
    if (!r || !state?.you) return;
    if (lastStep.current === r.ri) return;
    lastStep.current = r.ri;
    const step = r.steps[r.ri];
    const me = state.you.id;
    if (step.authors.some((a) => a.id === me) && step.voters.length) vibrate([80, 40, 80]);
    else if (step.voters.some((v) => v.id === me)) vibrate(strongOrSoft(step.kind));
  }, [state?.reveal?.ri]);

  if (!joined || !state?.you) {
    return (
      <div class="play">
        {notice && (
          <div class="p-modal-bg">
            <div class="p-modal p-closed">
              <GiftIcon size={64} />
              <h3>{notice}</h3>
              <p>{rematch ? "Хочешь играть дальше? Введи код комнаты с большого экрана и ник заново" : "Чтобы сыграть снова, введи новый код комнаты с большого экрана"}</p>
              <button class="pbtn" onClick={() => setNotice("")}>
                Понятно
              </button>
            </div>
          </div>
        )}
        <Join
          onJoin={(r, n) => {
            setNotice("");
            join(r, n);
          }}
          error={error}
          busy={busy}
        />
      </div>
    );
  }

  const leave = () => {
    socket.emit("player:leave");
    clearSession(PLAYER_KEY);
    setAskLeave(false);
    setJoined(false);
    setError("");
  };

  const you = state.you;
  const timed = ["WRITE", "VOTE", "FINAL_WRITE", "FINAL_VOTE"].includes(state.phase);
  return (
    <div class="play">
      <header class="p-head">
        <Avatar p={you} size={44} />
        <b>{you.name}</b>
        <span class="p-score-chip">{you.score}</span>
        {timed && <span class={"p-time" + (left <= 5 ? " hot" : "")}>{left}</span>}
        <button class="p-exit" onClick={() => setAskLeave(true)}>
          Выйти
        </button>
      </header>
      {askLeave && (
        <div class="p-leave">
          <p>{state.phase === "LOBBY" || state.phase === "WINNER" ? "Выйти из комнаты?" : "Выйти из матча? Вернуться в эту игру уже не получится"}</p>
          <div>
            <button class="pbtn" onClick={leave}>
              Выйти
            </button>
            <button class="pbtn ghost" onClick={() => setAskLeave(false)}>
              Остаться
            </button>
          </div>
        </div>
      )}
      {!online && <div class="p-offline">Связь потеряна, переподключаемся…</div>}
      <main class="p-main" key={state.phase + (state.reveal?.ri ?? "")}>
        <Body s={state} />
      </main>
      <footer class="p-foot">
        <GiftIcon size={18} /> Giftbox · комната <b class="copyable" onClick={(e) => copyText(state.code, "Код скопирован", e.currentTarget as HTMLElement)}>{state.code}</b>
      </footer>
    </div>
  );
}

const strongOrSoft = (kind: string) => (kind === "truth" ? [40, 30, 40] : [200]);
