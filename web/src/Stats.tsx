import { useEffect, useState } from "preact/hooks";

type Stat = { n: number; avg: number; last: number; min: number; max: number };
type Snap = {
  uptime: number;
  rooms: number;
  players: number;
  matches: number;
  rtt: { n: number; avg: number | null; min: number | null; max: number | null };
  fps: { last: number | null; avg: number | null; min: number | null };
  phases: Record<string, Stat>;
};

const NAMES: Record<string, string> = {
  INTRO: "Заставка раунда",
  WRITE: "Ввод лжи",
  VOTE: "Голосование",
  REVEAL: "Раскрытие",
  SCORES: "Таблица лидеров",
  FINAL_WRITE: "Финал: ввод тоста",
  FINAL_VOTE: "Финал: голосование",
  FINAL_REVEAL: "Финал: итоги голосов",
};

const f = (v: number | null | undefined, unit = "") => (v == null ? "нет данных" : `${v}${unit}`);

export function Stats() {
  const [s, setS] = useState<Snap | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    const load = () =>
      fetch("/api/stats")
        .then((r) => r.json())
        .then((d) => {
          setS(d);
          setErr(false);
        })
        .catch(() => setErr(true));
    load();
    const t = setInterval(load, 1000);
    return () => clearInterval(t);
  }, []);

  const download = () => {
    if (!s) return;
    const blob = new Blob([JSON.stringify(s, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `giftbox-stats-${Date.now()}.json`;
    a.click();
  };

  return (
    <div class="stats">
      <h1>Giftbox: метрики</h1>
      {err && <p class="p-error">Сервер не отвечает</p>}
      {s && (
        <>
          <div class="stat-grid">
            <div><small>Игроков онлайн</small><b>{s.players}</b></div>
            <div><small>Комнат</small><b>{s.rooms}</b></div>
            <div><small>Матчей сыграно</small><b>{s.matches}</b></div>
            <div><small>Аптайм, с</small><b>{s.uptime}</b></div>
            <div><small>Пинг сокетов (среднее)</small><b>{f(s.rtt.avg, " мс")}</b></div>
            <div><small>Пинг: мин / макс</small><b>{f(s.rtt.min)} / {f(s.rtt.max, " мс")}</b></div>
            <div><small>FPS хоста (последний)</small><b>{f(s.fps.last)}</b></div>
            <div><small>FPS хоста: среднее / мин</small><b>{f(s.fps.avg)} / {f(s.fps.min)}</b></div>
          </div>
          <h2>Время фаз, секунды</h2>
          <table>
            <thead>
              <tr><th>Фаза</th><th>Замеров</th><th>Среднее</th><th>Последнее</th><th>Мин</th><th>Макс</th></tr>
            </thead>
            <tbody>
              {Object.entries(s.phases).map(([k, v]) => (
                <tr>
                  <td>{NAMES[k] || k}</td><td>{v.n}</td><td>{v.avg}</td><td>{v.last}</td><td>{v.min}</td><td>{v.max}</td>
                </tr>
              ))}
              {!Object.keys(s.phases).length && (
                <tr><td colSpan={6}>Сыграйте матч, и здесь появятся замеры</td></tr>
              )}
            </tbody>
          </table>
          <button class="btn" onClick={download}>Скачать JSON</button>
        </>
      )}
    </div>
  );
}
