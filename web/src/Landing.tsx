import { useEffect } from "preact/hooks";
import { Logo, Snow } from "./ui/parts";
import { HOST_KEY, PLAYER_KEY, loadSession } from "./storage";

/** If this browser has a saved session and that room still exists, jump straight back into it. */
function useResume() {
  useEffect(() => {
    // arrived by clicking a link inside the game (the logo): stay on the main page
    try {
      if (document.referrer && new URL(document.referrer).origin === location.origin) return;
    } catch {}
    const player = loadSession<{ room?: string }>(PLAYER_KEY);
    const host = loadSession<{ code?: string }>(HOST_KEY);
    const target = player?.room ? { code: player.room, url: "/play" } : host?.code ? { code: host.code, url: "/host" } : null;
    if (!target) return;
    fetch(`/api/room/${encodeURIComponent(target.code)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d?.exists) location.replace(target.url);
      })
      .catch(() => {});
  }, []);
}

export function Landing() {
  useResume();
  return (
    <div class="landing">
      <Snow count={70} />
      <div class="landing-card">
        <Logo size={0.85} link={false} />
        <p>Новогодняя игра на враньё: пишите правдоподобную ложь, ищите правду и смейтесь над тем, кто попался.</p>
        <div class="landing-links">
          <a class="primary" href="/host">
            Новая игра
          </a>
          <a href="/play">Присоединиться к игре</a>
        </div>
        <small>Новая игра открывается на большом экране, игроки подключаются с телефонов</small>
      </div>
    </div>
  );
}
