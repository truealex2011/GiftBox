import json
import random
import re
from pathlib import Path

from mutagen.mp3 import MP3

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
VOICE_DIR = ROOT / "web" / "public" / "voice"
BEEP_S = 0.7


def _load(name: str):
    return json.loads((CONTENT / name).read_text(encoding="utf-8"))


class Content:
    def __init__(self) -> None:
        self.facts: list[dict] = _load("facts.json")
        self.prompts: list[dict] = _load("prompts.json")
        self.fallbacks: dict = _load("fallbacks.json")
        self.voice: dict = _load("voice.json")
        self._dur: dict[str, tuple[float, float]] = {}
        self._bags: dict[str, list[int]] = {}
        self._last: dict[str, int] = {}

    def _draw(self, key: str, size: int) -> int:
        """Shuffle bag: every index comes out once before any repeats,
        and a fresh round never starts with the item that just played."""
        bag = self._bags.get(key)
        if not bag:
            bag = list(range(size))
            random.shuffle(bag)
            if size > 1 and bag[-1] == self._last.get(key):
                bag[0], bag[-1] = bag[-1], bag[0]
            self._bags[key] = bag
        i = bag.pop()
        self._last[key] = i
        return i

    def dur(self, name: str) -> float | None:
        p = VOICE_DIR / f"{name}.mp3"
        try:
            m = p.stat().st_mtime
            hit = self._dur.get(name)
            if hit and hit[0] == m:
                return hit[1]
            d = float(MP3(p).info.length)
            self._dur[name] = (m, d)
            return d
        except Exception:
            return None

    def pick_facts(self, n: int = 3) -> list[dict]:
        picked: list[int] = []
        while len(picked) < n:
            i = self._draw("facts", len(self.facts))
            if i not in picked:
                picked.append(i)
        return [self.facts[i] for i in picked]

    def pick_prompt(self) -> dict:
        return self.prompts[self._draw("prompts", len(self.prompts))]

    def voice_line(self, group: str) -> tuple[int, str]:
        lines = self.voice[group]
        i = self._draw("voice:" + group, len(lines))
        line = lines[i]
        text = line if isinstance(line, str) else line["text"]
        return i, re.sub(r"\[[a-zA-Z ]+\]\s*", "", text)
