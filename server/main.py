from __future__ import annotations

import asyncio
import time
from contextlib import asynccontextmanager
from pathlib import Path

import socketio
from fastapi import FastAPI
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .content import ROOT, Content
from .game import Room, new_code
from .guard import guard, guarded
from .net import base_url, lan_ips
from .stats import Stats

WEB = ROOT / "web"
DIST = WEB / "dist"
PUBLIC = WEB / "public"

content = Content()
stats = Stats()
rooms: dict[str, Room] = {}
sessions: dict[str, tuple[str, str]] = {}
closed: dict[str, str] = {}  # recently closed room code -> reason, for phones that reconnect later

sio = socketio.AsyncServer(
    async_mode="asgi", cors_allowed_origins="*", ping_interval=8, ping_timeout=20,
    max_http_buffer_size=16_000,  # no legitimate message is bigger than a few hundred bytes
)


async def _probe(sid: str) -> None:
    t = time.perf_counter()
    try:
        await sio.call("rtt", {}, to=sid, timeout=3)
        stats.rtt[sid] = (time.perf_counter() - t) * 1000
    except Exception:
        stats.rtt.pop(sid, None)


async def _maintenance() -> None:
    while True:
        await asyncio.sleep(3)
        await asyncio.gather(*[_probe(s) for s in list(sessions)], return_exceptions=True)
        for code, r in list(rooms.items()):
            idle = time.time() - r.last_active
            if idle > 4 * 3600 and not r.host_sids:
                if r.timer:
                    r.timer.cancel()
                del rooms[code]


@asynccontextmanager
async def lifespan(_: FastAPI):
    task = asyncio.create_task(_maintenance())
    yield
    task.cancel()


api = FastAPI(title="Giftbox", lifespan=lifespan)


@api.get("/api/info")
def info() -> dict:
    return {"lan": lan_ips(), "url": base_url()}


@api.get("/api/stats")
def api_stats() -> JSONResponse:
    return JSONResponse(stats.snapshot(rooms))


@api.get("/api/voice")
def voice_files() -> list[str]:
    return sorted(f.name for f in (PUBLIC / "voice").glob("*.mp3"))


@api.get("/api/sfx")
def sfx_files() -> list[str]:
    return sorted(f.name for f in (PUBLIC / "sfx").glob("*.mp3"))


@api.get("/api/room/{code}")
def room_exists(code: str) -> dict:
    return {"exists": code.upper() in rooms}


for name in ("voice", "music", "sfx"):
    (PUBLIC / name).mkdir(parents=True, exist_ok=True)
    api.mount(f"/{name}", StaticFiles(directory=PUBLIC / name), name=name)

if (DIST / "assets").exists():
    api.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")


@api.get("/{path:path}")
def spa(path: str):
    if DIST.exists():
        target = (DIST / path).resolve()
        if path and target.is_file() and DIST.resolve() in target.parents:
            return FileResponse(target)
        return FileResponse(DIST / "index.html")
    return JSONResponse({"error": "Фронтенд не собран. Запустите: python run.py"}, status_code=503)


def _room_of(sid: str) -> tuple[Room | None, str | None]:
    s = sessions.get(sid)
    if not s:
        return None, None
    return rooms.get(s[0]), s[1]


@guarded(sio, "host:open")
async def host_open(sid, d):
    d = d or {}
    r = rooms.get(str(d.get("code", "")).upper())
    if not r or r.host_token != d.get("token"):
        code = new_code(set(rooms))
        r = Room(code, sio, content, stats, f"{base_url()}/play?room={code}")
        rooms[code] = r
    if isinstance(d.get("filter"), bool):
        r.filter_mat = d["filter"]  # the host screen keeps the switch in localStorage and reports it here
    r.host_sids.add(sid)
    sessions[sid] = (r.code, "host")
    await r.broadcast()
    return {"code": r.code, "token": r.host_token}


@guarded(sio, "host:ready")
async def host_ready(sid, _=None):
    return None


@guarded(sio, "host:skip")
async def host_skip(sid, _=None):
    r, who = _room_of(sid)
    if r and who == "host" and r.demo:
        if r.timer:
            r.timer.cancel()
            r.timer = None
        r.vq_end = time.time()
        await r.advance()


@guarded(sio, "host:filter")
async def host_filter(sid, d):
    """Sent once by the host screen when the game starts."""
    r, who = _room_of(sid)
    if r and who == "host":
        r.filter_mat = bool(d.get("on"))
    return {"ok": r is not None and who == "host"}


@guarded(sio, "host:demo")
async def host_demo(sid, _=None):
    r, who = _room_of(sid)
    if r and who == "host":
        r.demo_start()
        await r.broadcast()


async def _close_room(r: Room, reason: str, by: str) -> None:
    """Shut a room down: every phone goes back to the join screen.
    Host-initiated: the host screen returns to the main page; VIP-initiated: the host gets a fresh room."""
    if r.timer:
        r.timer.cancel()
        r.timer = None
    r._cancel_bots()
    rooms.pop(r.code, None)
    closed[r.code] = reason
    while len(closed) > 500:
        closed.pop(next(iter(closed)))
    jobs = []
    for p in r.players.values():
        if p.sid:
            sessions.pop(p.sid, None)
            jobs.append(sio.emit("room:closed", {"reason": reason}, to=p.sid))
    for hs in list(r.host_sids):
        sessions.pop(hs, None)
        jobs.append(sio.emit("host:closed", {"by": by}, to=hs))
    r.host_sids.clear()
    await asyncio.gather(*jobs, return_exceptions=True)


@guarded(sio, "host:end")
async def host_end(sid, _=None):
    r, who = _room_of(sid)
    if r and who == "host":
        await _close_room(r, "Хост завершил игру", "host")


@guarded(sio, "host:fps")
async def host_fps(sid, fps):
    if isinstance(fps, (int, float)) and 0 < fps < 400:
        stats.fps.append(round(float(fps), 1))


@guarded(sio, "player:join")
async def player_join(sid, d):
    d = d or {}
    code = str(d.get("room", "")).strip().upper()
    r = rooms.get(code)
    if not r:
        if d.get("token") and code in closed:
            return {"ok": False, "closed": closed[code]}
        return {"ok": False, "error": "Комната не найдена. Проверь код"}
    p, err = r.join(str(d.get("name", "")), d.get("token"), sid)
    if err or not p:
        return {"ok": False, "error": err}
    sessions[sid] = (r.code, p.id)
    await r.broadcast()
    return {"ok": True, "token": p.token, "room": r.code, "name": p.name}


async def _act(sid, fn):
    r, pid = _room_of(sid)
    if not r or not pid or pid == "host" or pid not in r.players:
        return {"ok": False, "error": "Нет подключения"}
    err = fn(r, r.players[pid])
    await r.check_done() if not err else None
    return {"ok": err is None, "error": err}


@guarded(sio, "player:lie")
async def player_lie(sid, d):
    return await _act(sid, lambda r, p: r.submit_lie(p, str((d or {}).get("text", ""))))


@guarded(sio, "player:vote")
async def player_vote(sid, d):
    return await _act(sid, lambda r, p: r.submit_vote(p, str((d or {}).get("id", ""))))


@guarded(sio, "player:answer")
async def player_answer(sid, d):
    return await _act(sid, lambda r, p: r.submit_answer(p, str((d or {}).get("text", ""))))


@guarded(sio, "player:fvotes")
async def player_fvotes(sid, d):
    return await _act(sid, lambda r, p: r.submit_fvotes(p, (d or {}).get("alloc") or {}))


@guarded(sio, "player:start")
async def player_start(sid, _=None):
    r, pid = _room_of(sid)
    if r and pid in r.players and r.players[pid].vip and r.phase == "LOBBY" and len(r.players) >= 3:
        r.start()
        await r.broadcast()


@guarded(sio, "player:leave")
async def player_leave(sid, _=None):
    r, pid = _room_of(sid)
    sessions.pop(sid, None)
    if r and pid in r.players:
        r.leave(r.players[pid])
        await r.check_done()
        await r.broadcast()
    return {"ok": True}


@guarded(sio, "player:again")
async def player_again(sid, d=None):
    """VIP: another match, with the same people ("same") or with a new crowd ("new")."""
    r, pid = _room_of(sid)
    if not (r and pid in r.players and r.players[pid].vip and r.phase == "WINNER"):
        return
    mode = (d or {}).get("mode", "same") if isinstance(d, dict) else "same"
    if mode == "new":
        sids = r.reset_new_players()
        jobs = []
        for s_ in sids:
            sessions.pop(s_, None)
            jobs.append(sio.emit("room:closed", {"reason": "VIP начал новую партию с другими игроками", "rematch": True}, to=s_))
        await asyncio.gather(*jobs, return_exceptions=True)
        await r.broadcast()
        return
    r.reset()
    if len(r.players) >= 3:
        r.start()
    await r.broadcast()


@guarded(sio, "player:end")
async def player_end(sid, _=None):
    """VIP: finish for good; everyone is sent home and the host gets a new code."""
    r, pid = _room_of(sid)
    if r and pid in r.players and r.players[pid].vip and r.phase == "WINNER":
        await _close_room(r, "Игра завершена. Спасибо, что играли!", "vip")


@sio.event
async def connect(sid, environ, auth=None):
    if not guard.allow_connect(sid, environ):
        return False  # banned, or too many connections from one address


@sio.on("*")
async def unknown_event(event, sid, *args):
    """Anything that is not one of our events is junk: count it and drop floods."""
    if guard.strike(sid):
        await sio.disconnect(sid)


@sio.event
async def disconnect(sid):
    guard.forget(sid)
    stats.rtt.pop(sid, None)
    s = sessions.pop(sid, None)
    if not s:
        return
    r = rooms.get(s[0])
    if not r:
        return
    if s[1] == "host":
        r.host_sids.discard(sid)
    elif s[1] in r.players and r.players[s[1]].sid == sid:
        r.players[s[1]].connected = False
        r.players[s[1]].sid = None
        await r.check_done()
        await r.broadcast()


app = socketio.ASGIApp(sio, other_asgi_app=api)
