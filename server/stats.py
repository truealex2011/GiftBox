import time
from collections import deque


class Stats:
    def __init__(self) -> None:
        self.started = time.time()
        self.rtt: dict[str, float] = {}
        self.fps: deque[float] = deque(maxlen=120)
        self.phases: dict[str, list[float]] = {}
        self.matches = 0

    def phase(self, name: str, seconds: float) -> None:
        if seconds > 0.05:
            self.phases.setdefault(name, []).append(round(seconds, 2))

    def snapshot(self, rooms: dict) -> dict:
        rtts = list(self.rtt.values())
        fps = list(self.fps)
        players = sum(1 for r in rooms.values() for p in r.players.values() if p.connected and not p.bot)
        return {
            "uptime": round(time.time() - self.started),
            "rooms": len(rooms),
            "players": players,
            "matches": self.matches,
            "rtt": {
                "n": len(rtts),
                "avg": round(sum(rtts) / len(rtts), 1) if rtts else None,
                "min": round(min(rtts), 1) if rtts else None,
                "max": round(max(rtts), 1) if rtts else None,
            },
            "fps": {
                "last": fps[-1] if fps else None,
                "avg": round(sum(fps) / len(fps), 1) if fps else None,
                "min": min(fps) if fps else None,
            },
            "phases": {
                k: {"n": len(v), "avg": round(sum(v) / len(v), 2), "last": v[-1], "min": min(v), "max": max(v)}
                for k, v in self.phases.items()
            },
        }
