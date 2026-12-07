"""Anti-abuse layer for Socket.IO: payload validation, per-socket rate limits, strikes and temporary bans."""
from __future__ import annotations

import functools
import time
from collections import defaultdict, deque
from typing import Any, Awaitable, Callable

BAD_REQUEST = {"ok": False, "error": "Некорректный запрос"}
TOO_FAST = {"ok": False, "error": "Слишком часто. Подожди секунду"}

MAX_STRIKES = 12  # invalid or flooding events within STRIKE_WINDOW before the socket is dropped
STRIKE_WINDOW = 30.0
BAN_SECONDS = 20.0  # short: phones in one Wi-Fi share an address with the culprit
MAX_CONN_PER_IP = 120  # phones in one Wi-Fi share an IP, so this is generous
CONNECT_BURST = 40  # new connections per IP per 10 s
GLOBAL_RATE = (80, 10.0)  # any events per socket per 10 s

# event -> (max events, per seconds)
LIMITS: dict[str, tuple[int, float]] = {
    "player:join": (6, 10),
    "player:lie": (6, 10),
    "player:answer": (6, 10),
    "player:vote": (10, 10),
    "player:fvotes": (40, 10),
    "player:start": (4, 10),
    "player:leave": (4, 10),
    "player:again": (4, 10),
    "player:end": (4, 10),
    "host:open": (6, 10),
    "host:ready": (4, 10),
    "host:skip": (6, 10),
    "host:demo": (4, 10),
    "host:filter": (6, 10),
    "host:end": (4, 10),
    "host:fps": (6, 10),
}


class Guard:
    def __init__(self) -> None:
        self.hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        self.total: dict[str, deque[float]] = defaultdict(deque)
        self.strikes: dict[str, deque[float]] = defaultdict(deque)
        self.ip_of: dict[str, str] = {}
        self.conns: dict[str, int] = defaultdict(int)
        self.connects: dict[str, deque[float]] = defaultdict(deque)
        self.banned: dict[str, float] = {}

    # ---- connections -------------------------------------------------
    @staticmethod
    def client_ip(environ: dict) -> str:
        fwd = str(environ.get("HTTP_X_FORWARDED_FOR", "")).split(",")[0].strip()
        return fwd or str(environ.get("HTTP_X_REAL_IP", "")).strip() or str(environ.get("REMOTE_ADDR", "?"))

    def allow_connect(self, sid: str, environ: dict) -> bool:
        ip = self.client_ip(environ)
        now = time.time()
        if self.banned.get(ip, 0) > now:
            return False
        self.banned.pop(ip, None)
        q = self.connects[ip]
        while q and now - q[0] > 10:
            q.popleft()
        if len(q) >= CONNECT_BURST or self.conns[ip] >= MAX_CONN_PER_IP:
            self.ban(ip, 30)
            return False
        q.append(now)
        self.ip_of[sid] = ip
        self.conns[ip] += 1
        return True

    def forget(self, sid: str) -> None:
        ip = self.ip_of.pop(sid, None)
        if ip:
            self.conns[ip] = max(0, self.conns[ip] - 1)
            if not self.conns[ip]:
                self.conns.pop(ip, None)
        self.total.pop(sid, None)
        self.strikes.pop(sid, None)
        for key in [k for k in self.hits if k[0] == sid]:
            self.hits.pop(key, None)

    def ban(self, ip: str, seconds: float = BAN_SECONDS) -> None:
        self.banned[ip] = time.time() + seconds
        if len(self.banned) > 5000:
            now = time.time()
            for k in [k for k, v in self.banned.items() if v < now]:
                self.banned.pop(k, None)

    # ---- events ------------------------------------------------------
    def _bucket(self, q: deque[float], limit: int, per: float, now: float) -> bool:
        while q and now - q[0] > per:
            q.popleft()
        if len(q) >= limit:
            return False
        q.append(now)
        return True

    def rate_ok(self, sid: str, event: str) -> bool:
        now = time.time()
        # the shared per-socket budget is for phones; host events only have their own per-event limits
        if not event.startswith("host:") and not self._bucket(self.total[sid], GLOBAL_RATE[0], GLOBAL_RATE[1], now):
            return False
        limit, per = LIMITS.get(event, (10, 10))
        return self._bucket(self.hits[(sid, event)], limit, per, now)

    def strike(self, sid: str) -> bool:
        """Record a bad event. True when the socket has used up its strikes and must be dropped."""
        now = time.time()
        q = self.strikes[sid]
        q.append(now)
        while q and now - q[0] > STRIKE_WINDOW:
            q.popleft()
        if len(q) >= MAX_STRIKES:
            q.clear()
            return True
        return False


guard = Guard()


# ---- payload validation ---------------------------------------------
def _is_str(v: Any, n: int) -> bool:
    return isinstance(v, str) and len(v) <= n


def valid_payload(event: str, d: Any) -> bool:
    if event == "host:filter":
        return isinstance(d, dict) and set(d) <= {"on"} and isinstance(d.get("on"), bool)
    if event == "player:again":
        return d is None or (isinstance(d, dict) and set(d) <= {"mode"} and d.get("mode", "same") in ("same", "new"))
    if event in ("host:ready", "host:skip", "host:demo", "host:end", "player:start", "player:leave", "player:end"):
        return d is None or isinstance(d, (dict, list)) and len(d) == 0
    if event == "host:fps":
        return isinstance(d, (int, float)) and not isinstance(d, bool) and 0 < d < 400
    if not isinstance(d, dict) or len(d) > 8:
        return False
    if event == "host:open":
        return (
            set(d) <= {"code", "token", "filter"}
            and all(d.get(k) is None or _is_str(d.get(k), 64) for k in ("code", "token"))
            and (d.get("filter") is None or isinstance(d.get("filter"), bool))
        )
    if event == "player:join":
        return (
            _is_str(d.get("room", ""), 8)
            and _is_str(d.get("name", ""), 40)
            and (d.get("token") is None or _is_str(d.get("token"), 64))
        )
    if event in ("player:lie", "player:answer"):
        return _is_str(d.get("text", ""), 300)
    if event == "player:vote":
        return _is_str(d.get("id", ""), 16)
    if event == "player:fvotes":
        alloc = d.get("alloc")
        if not isinstance(alloc, dict) or len(alloc) > 16:
            return False
        return all(_is_str(k, 16) and isinstance(v, int) and not isinstance(v, bool) and 0 <= v <= 3 for k, v in alloc.items())
    return False


Handler = Callable[..., Awaitable[Any]]


def guarded(sio, event: str, *, reply: bool = True):
    """Register a Socket.IO handler behind validation and rate limiting.
    Handlers keep their `(sid, data)` signature; bad requests never reach them."""

    def deco(fn: Handler) -> Handler:
        @functools.wraps(fn)
        async def wrapper(sid: str, *args: Any):
            data = args[0] if args else None
            fail = None
            if not guard.rate_ok(sid, event):
                # the host screen is one trusted device: a fast-clicking host is simply throttled, never punished
                if event.startswith("host:"):
                    return TOO_FAST if reply else None
                fail = TOO_FAST
            elif len(args) > 1 or not valid_payload(event, data):
                fail = BAD_REQUEST
            if fail is not None:
                if guard.strike(sid):
                    await sio.disconnect(sid)
                return fail if reply else None
            return await fn(sid, data)

        sio.on(event, wrapper)
        return wrapper

    return deco
