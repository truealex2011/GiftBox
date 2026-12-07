from __future__ import annotations

import asyncio
import os
import random
import time
import uuid
from dataclasses import dataclass, field

from .content import BEEP_S, Content
from .stats import Stats
from .text_utils import CENSORED, check_text, norm, too_close

SCALE = float(os.environ.get("GIFTBOX_SCALE", "1"))
INTRO_T, WRITE_T, VOTE_T = 5.5, 30, 20
STEP_T, TRUTH_T, SCORES_T = 4.2, 7.5, 7
FWRITE_T, FVOTE_T, FREVEAL_T = 30, 20, 12
MULT = [1, 1.5, 2]
TRUTH_PTS, FOOL_PTS, VOTE_PTS = 1000, 500, 300
MIN_PLAYERS, MAX_PLAYERS = 3, 8
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ"
AVATARS = ["santa", "mrs_claus", "elf", "rudolph", "snowman", "polar_bear", "gingerbread", "grinch"]
COLORS = ["#FF3D6E", "#34E0A1", "#FFC857", "#7CC8FF", "#B28CFF", "#FF8A3D", "#5EEAD4", "#F472B6"]
BOT_NAMES = ["Снежок", "Гирлянда", "Мандарин", "Оливье", "Бенгалка", "Хлопушка", "Мишура", "Пряник"]
LOW_VOICE = {"hurry_up", "all_done"}
BUSY = ("INTRO", "WRITE", "VOTE", "REVEAL", "SCORES", "FINAL_WRITE", "FINAL_VOTE", "FINAL_REVEAL")


@dataclass
class Player:
    id: str
    token: str
    name: str
    avatar: str
    color: str
    score: int = 0
    prev: int = 0
    delta: int = 0
    sid: str | None = None
    connected: bool = True
    bot: bool = False
    vip: bool = False
    left: bool = False
    auto: bool = False
    lie: str | None = None
    vote: str | None = None
    answer: str | None = None
    fvotes: dict[str, int] = field(default_factory=dict)

    def pub(self) -> dict:
        return {"id": self.id, "name": self.name, "avatar": self.avatar, "color": self.color}


def new_code(existing: set[str]) -> str:
    while True:
        code = "".join(random.choices(CODE_ALPHABET, k=4))
        if code not in existing:
            return code


class Room:
    def __init__(self, code: str, sio, content: Content, stats: Stats, join_url: str) -> None:
        self.code = code
        self.sio = sio
        self.c = content
        self.stats = stats
        self.join_url = join_url
        self.host_token = uuid.uuid4().hex
        self.host_sids: set[str] = set()
        self.players: dict[str, Player] = {}
        self.phase = "LOBBY"
        self.phase_start = time.time()
        self.deadline = 0.0
        self.timer: asyncio.Task | None = None
        self.bot_tasks: list[asyncio.Task] = []
        self.round = 0
        self.filter_mat = True  # host switch: reject profanity in answers and nicknames
        self.games = 0  # matches started in this room since it was opened or its players were replaced
        self.facts: list[dict] = []
        self.fact: dict | None = None
        self.prompt: dict | None = None
        self.options: list[dict] = []
        self.steps: list[dict] = []
        self.ri = 0
        self.answers: list[dict] = []
        self.results: list[dict] = []
        self.winner: Player | None = None
        self.demo = False
        self.voices: list[dict] = []
        self.vq_end = 0.0
        self.vseq = 0
        self.last_active = time.time()
        self.ad_mark = 0.0

    def mult(self) -> float:
        return MULT[max(0, self.round - 1)]

    def fit(self, base: float, end: float, pad: float = 0.5) -> float:
        return max(base, (end + pad) / SCALE)

    def _emit(self, parts: list[dict], text: str, delay: float, dur: float, low: bool) -> float:
        now = time.time()
        start = max(now + delay, self.vq_end + 0.3)
        if low and start - now > 6:
            return 0.0
        self.vq_end = start + dur
        self.vseq += 1
        self.voices = (self.voices + [{"seq": self.vseq, "at": start * 1000, "dur": dur, "text": text, "parts": parts}])[-12:]
        return self.vq_end - now

    def say(self, group: str, delay: float = 0.0) -> float:
        if group not in self.c.voice:
            return 0.0
        idx, text = self.c.voice_line(group)
        name = f"{group}_{idx}"
        dur = self.c.dur(name) or len(text) * 0.075 + 0.6
        return self._emit([{"file": name}], text, delay, dur, group in LOW_VOICE)

    def say_question(self, kind: str, item: dict | None, delay: float = 0.0) -> float:
        if not item:
            return 0.0
        pieces = item["text"].split("___")
        parts: list[dict] = []
        dur = 0.0
        for i, piece in enumerate(pieces):
            if piece.strip(" ,.—-"):
                name = f"{kind}_{item['id']}_{i}"
                d = self.c.dur(name)
                if d is None:
                    return 0.0
                parts.append({"file": name})
                dur += d
            if i < len(pieces) - 1:
                parts.append({"beep": True})
                dur += BEEP_S
        return self._emit(parts, "", delay, dur + 0.2, False)

    def active(self) -> list[Player]:
        return [p for p in self.players.values() if not p.left]

    def pub_list(self) -> list[dict]:
        return [p.pub() for p in self.players.values()]

    def done(self, p: Player) -> bool:
        if self.phase == "WRITE":
            return p.lie is not None
        if self.phase == "VOTE":
            return p.vote is not None
        if self.phase == "FINAL_WRITE":
            return p.answer is not None
        if self.phase == "FINAL_VOTE":
            return sum(p.fvotes.values()) >= 3
        return False

    def player_row(self, p: Player) -> dict:
        return {**p.pub(), "score": p.score, "prev": p.prev, "delta": p.delta, "connected": p.connected, "vip": p.vip, "bot": p.bot, "done": self.done(p)}

    def base_view(self) -> dict:
        return {
            "phase": self.phase,
            "code": self.code,
            "round": self.round,
            "game": self.games,
            "filterMat": self.filter_mat,
            "rounds": 3,
            "mult": self.mult() if self.round else 1,
            "deadline": self.deadline * 1000,
            "now": time.time() * 1000,
            "players": [self.player_row(p) for p in self.active()],
            "voices": self.voices,
            "demo": self.demo,
            "joinUrl": self.join_url,
            "canStart": len(self.players) >= MIN_PLAYERS,
        }

    def extras(self, viewer: Player | None) -> dict:
        ph = self.phase
        out: dict = {}
        if ph in ("INTRO", "WRITE", "VOTE", "REVEAL") and self.fact:
            out["fact"] = {"text": self.fact["text"]}
        if ph == "VOTE":
            out["options"] = [
                {"id": o["id"], "text": o["text"]}
                for o in self.options
                if viewer is None or viewer.id not in o["authors"]
            ]
        if ph == "REVEAL":
            out["reveal"] = {"ri": self.ri, "total": len(self.steps), "steps": self.steps[: self.ri + 1]}
        if ph in ("FINAL_WRITE", "FINAL_VOTE", "FINAL_REVEAL") and self.prompt:
            out["prompt"] = self.prompt["text"]
        if ph == "FINAL_VOTE":
            out["answers"] = [
                {"id": a["id"], "text": a["text"]}
                for a in self.answers
                if viewer is None or a["author"] != viewer.id
            ]
        if ph == "FINAL_REVEAL":
            out["results"] = self.results
        if ph == "WINNER" and self.winner:
            out["winner"] = self.winner.pub()
            out["prompt"] = self.prompt["text"] if self.prompt else ""
            out["results"] = self.results
        return out

    def host_view(self) -> dict:
        return {**self.base_view(), **self.extras(None)}

    def player_view(self, p: Player) -> dict:
        you = {
            **self.player_row(p),
            "lie": p.lie,
            "vote": p.vote,
            "answer": p.answer,
            "fvotes": p.fvotes,
            "votesLeft": 3 - sum(p.fvotes.values()),
            "rank": 1 + sum(1 for q in self.active() if q.score > p.score),
        }
        return {**self.base_view(), **self.extras(p), "you": you, "joinUrl": None}

    async def broadcast(self) -> None:
        self.last_active = time.time()
        jobs = [self.sio.emit("state", self.host_view(), to=s) for s in list(self.host_sids)]
        for p in self.players.values():
            if p.sid:
                jobs.append(self.sio.emit("state", self.player_view(p), to=p.sid))
        await asyncio.gather(*jobs, return_exceptions=True)

    def _cancel_bots(self) -> None:
        for t in self.bot_tasks:
            t.cancel()
        self.bot_tasks = []

    def _arm(self, dur: float) -> None:
        if self.timer and self.timer is not asyncio.current_task():
            self.timer.cancel()
        self.timer = asyncio.create_task(self._run(dur * SCALE))

    async def _run(self, d: float) -> None:
        await asyncio.sleep(d)
        self.timer = None
        await self.advance()

    def _enter(self, phase: str, dur: float | None = None) -> None:
        now = time.time()
        if self.phase in BUSY:
            self.stats.phase(self.phase, now - self.phase_start)
        self._cancel_bots()
        self.phase = phase
        self.phase_start = now
        for p in self.players.values():
            p.delta = 0 if phase in ("INTRO", "FINAL_WRITE") else p.delta
        if dur:
            self.deadline = now + dur * SCALE
            self._arm(dur)
        else:
            self.deadline = 0
            if self.timer and self.timer is not asyncio.current_task():
                self.timer.cancel()
            self.timer = None

    def shorten(self, secs: float) -> None:
        secs = max(secs, max(0.0, self.vq_end - time.time()) / SCALE + 0.5)
        left = self.deadline - time.time()
        if self.deadline and left > secs * SCALE:
            self.deadline = time.time() + secs * SCALE
            self._arm(secs)

    async def check_done(self) -> None:
        if self.phase not in ("WRITE", "VOTE", "FINAL_WRITE", "FINAL_VOTE"):
            return
        live = [p for p in self.players.values() if p.connected]
        if live and all(self.done(p) for p in live):
            if self.ad_mark != self.phase_start:
                self.ad_mark = self.phase_start
                end = 0.0
                if self.deadline - time.time() > 8 * SCALE and random.random() < 0.7:
                    end = self.say("all_done", 0.2)
                self.shorten(end / SCALE + 0.7 if end else 1.5)
        await self.broadcast()

    def _hurry(self, dur: float) -> None:
        if dur > 14:
            self.bot_tasks.append(asyncio.create_task(self._hurry_run(self.phase, (dur - 10) * SCALE)))

    async def _hurry_run(self, ph: str, delay: float) -> None:
        await asyncio.sleep(delay)
        live = [p for p in self.players.values() if p.connected]
        if self.phase == ph and self.deadline - time.time() > 6 * SCALE and any(not self.done(p) for p in live):
            self.say("hurry_up")
            await self.broadcast()

    async def advance(self) -> None:
        ph = self.phase
        if ph == "LOBBY":
            if len(self.players) >= MIN_PLAYERS:
                self.start()
        elif ph == "INTRO":
            self.enter_write()
        elif ph == "WRITE":
            self.enter_vote()
        elif ph == "VOTE":
            self.enter_reveal()
        elif ph == "REVEAL":
            self.ri += 1
            if self.ri < len(self.steps):
                self.enter_step()
            else:
                self.enter_scores()
        elif ph == "SCORES":
            self.next_round()
        elif ph == "FINAL_WRITE":
            self.enter_fvote()
        elif ph == "FINAL_VOTE":
            self.enter_freveal()
        elif ph == "FINAL_REVEAL":
            self.enter_winner()
        await self.broadcast()

    def reset(self) -> None:
        self._cancel_bots()
        for p in list(self.players.values()):
            if p.bot or p.left:
                del self.players[p.id]
            else:
                p.score = p.prev = p.delta = 0
                p.lie = p.vote = p.answer = None
                p.fvotes = {}
        self.round = 0
        self.options, self.steps, self.answers, self.results = [], [], [], []
        self.winner = None
        self.demo = False
        self._enter("LOBBY")
        self.voices = []
        self.vq_end = 0.0

    def reset_new_players(self) -> list[str]:
        """Rematch with a different crowd: everybody is removed, the room (code, QR) stays.
        Returns the sockets of the removed players so they can be sent home."""
        self._cancel_bots()
        sids = [p.sid for p in self.players.values() if p.sid]
        self.players.clear()
        self.games = 0
        self.reset()
        return sids

    def start(self) -> None:
        self.facts = self.c.pick_facts(3)
        self.prompt = self.c.pick_prompt()
        self.round = 0
        self.stats.matches += 1
        self.games += 1
        for p in self.players.values():
            p.score = p.prev = p.delta = 0
        self.next_round()

    def next_round(self) -> None:
        if self.round >= 3:
            self.enter_fwrite()
            return
        self.round += 1
        self.fact = self.facts[self.round - 1]
        self.options, self.steps = [], []
        for p in self.players.values():
            p.lie = p.vote = None
            p.auto = False
        end = self.say(["rules", "round_start", "round_last"][self.round - 1], 3.0 if self.round == 1 else 2.2)
        self._enter("INTRO", self.fit(INTRO_T, end))

    def _bots(self, kind: str) -> None:
        for p in self.players.values():
            if p.bot:
                self.bot_tasks.append(asyncio.create_task(self._bot(p, kind)))

    async def _bot(self, p: Player, kind: str) -> None:
        await asyncio.sleep(random.uniform(2.5, 9) * SCALE)
        if kind == "lie" and self.fact:
            used = {norm(q.lie) for q in self.players.values() if q.lie}
            pool = [a for a in self.fact["alternates"] if norm(a) not in used] or self.fact["alternates"]
            self.submit_lie(p, random.choice(pool))
        elif kind == "vote":
            opts = [o for o in self.options if p.id not in o["authors"]]
            truth = [o for o in opts if o["truth"]]
            pick = truth[0] if truth and random.random() < 0.4 else random.choice(opts)
            self.submit_vote(p, pick["id"])
        elif kind == "fwrite":
            used = {norm(q.answer) for q in self.players.values() if q.answer}
            pool = [t for t in self.c.fallbacks["toasts"] if norm(t) not in used] or self.c.fallbacks["toasts"]
            self.submit_answer(p, random.choice(pool))
        elif kind == "fvote":
            opts = [a for a in self.answers if a["author"] != p.id]
            alloc: dict[str, int] = {}
            for _ in range(3):
                a = random.choice(opts)
                alloc[a["id"]] = alloc.get(a["id"], 0) + 1
            self.submit_fvotes(p, alloc)
        await self.check_done()

    def enter_write(self) -> None:
        q = self.say_question("q", self.fact, 1.0)
        self.say("write_lie")
        dur = WRITE_T + q / SCALE
        self._enter("WRITE", dur)
        self._hurry(dur)
        self._bots("lie")

    def _auto_lie(self, p: Player) -> str:
        assert self.fact
        used = {norm(q.lie) for q in self.players.values() if q.lie}
        pool = self.fact["alternates"] + self.c.fallbacks["lies"]
        random.shuffle(pool)
        for cand in pool:
            if norm(cand) not in used and not too_close(cand, self.fact["answer"]):
                return cand
        return pool[0]

    def enter_vote(self) -> None:
        assert self.fact
        for p in self.players.values():
            if p.lie is None:
                p.lie = self._auto_lie(p)
                p.auto = True
        merged: dict[str, dict] = {}
        for p in self.players.values():
            key = norm(p.lie) if p.lie != CENSORED else f"censor:{p.id}"
            opt = merged.setdefault(key, {"text": p.lie, "truth": False, "authors": []})
            opt["authors"].append(p.id)
        opts = list(merged.values()) + [{"text": self.fact["answer"], "truth": True, "authors": []}]
        random.shuffle(opts)
        for i, o in enumerate(opts):
            o["id"] = f"o{i}"
        self.options = opts
        self._enter("VOTE", VOTE_T)
        self.say("vote", 1.5)
        self._hurry(VOTE_T)
        self._bots("vote")

    def enter_reveal(self) -> None:
        m = self.mult()
        for p in self.players.values():
            p.delta = 0
        steps: list[dict] = []
        for o in self.options:
            voters = [p for p in self.players.values() if p.vote == o["id"]]
            if o["truth"]:
                pts = round(TRUTH_PTS * m)
                for v in voters:
                    v.delta += pts
                steps.append({"kind": "truth", "text": o["text"], "authors": [], "voters": [v.pub() for v in voters], "points": pts, "hint": self.fact["hint"] if self.fact else ""})
            else:
                pts = round(FOOL_PTS * m)
                authors = [self.players[a] for a in o["authors"]]
                for a in authors:
                    a.delta += pts * len(voters)
                steps.append({"kind": "lie", "text": o["text"], "authors": [a.pub() for a in authors], "voters": [v.pub() for v in voters], "points": pts, "auto": all(a.auto for a in authors)})
        lies = [s for s in steps if s["kind"] == "lie"]
        truth = [s for s in steps if s["kind"] == "truth"]
        random.shuffle(lies)
        self.steps = lies + truth
        self.ri = 0
        self._enter("REVEAL")
        self.enter_step()

    def enter_step(self) -> None:
        s = self.steps[self.ri]
        total = len(self.players)
        n_voters = len(s["voters"])
        n_others = total - len(s["authors"])
        if s["kind"] == "truth":
            group = "nobody_found_truth" if not n_voters else "everyone_found_truth" if n_voters == total else "truth"
        elif s["text"] == CENSORED:
            group = "censored"
        elif s.get("auto"):
            group = "auto_lie"
        elif len(s["authors"]) > 1:
            group = "same_lie"
        elif not n_voters:
            group = "nobody_fooled"
        elif n_others > 1 and n_voters >= n_others:
            group = "everyone_fooled"
        elif n_voters == 1 and random.random() < 0.6:
            group = "one_fooled"
        elif self.ri == len(self.steps) - 2 and random.random() < 0.6:
            group = "before_truth"
        else:
            group = "reveal_lie"
        end = self.say(group, 3.4 if s["kind"] == "truth" else 3.0 if not n_voters else 2.6)
        dur = self.fit(TRUTH_T if s["kind"] == "truth" else STEP_T, end, 0.9)
        self.deadline = time.time() + dur * SCALE
        self._arm(dur)

    def enter_scores(self) -> None:
        for p in self.players.values():
            p.prev = p.score
            p.score += p.delta
        ranked = sorted((p.score for p in self.players.values()), reverse=True)
        gap = ranked[0] - ranked[1] if len(ranked) > 1 else 0
        if self.round >= 3:
            g = "before_final"
        elif gap >= 1500:
            g = "runaway"
        elif gap <= 300 and ranked[0] > 0:
            g = "close_race"
        else:
            g = "leaderboard"
        end = self.say(g, 2.0)
        self._enter("SCORES", self.fit(SCORES_T, end, 1.0))

    def enter_fwrite(self) -> None:
        for p in self.players.values():
            p.answer = None
            p.fvotes = {}
        self.say("final_intro", 3.5)
        q = self.say_question("p", self.prompt)
        dur = FWRITE_T + q / SCALE
        self._enter("FINAL_WRITE", dur)
        self._hurry(dur)
        self._bots("fwrite")

    def enter_fvote(self) -> None:
        taken = {norm(p.answer) for p in self.players.values() if p.answer}
        pool = [t for t in self.c.fallbacks["toasts"] if norm(t) not in taken]
        random.shuffle(pool)
        for p in self.players.values():
            if p.answer is None:
                p.answer = pool.pop() if pool else "за всё хорошее"
        answers = [{"text": p.answer, "author": p.id} for p in self.players.values()]
        random.shuffle(answers)
        for i, a in enumerate(answers):
            a["id"] = f"f{i}"
        self.answers = answers
        self._enter("FINAL_VOTE", FVOTE_T)
        self.say("final_vote", 1.5)
        self._hurry(FVOTE_T)
        self._bots("fvote")

    def enter_freveal(self) -> None:
        for p in self.players.values():
            p.delta = 0
        results = []
        for a in self.answers:
            votes = sum(p.fvotes.get(a["id"], 0) for p in self.players.values() if p.id != a["author"])
            author = self.players[a["author"]]
            author.delta += votes * VOTE_PTS
            results.append({"text": a["text"], "author": author.pub(), "votes": votes, "points": votes * VOTE_PTS})
        results.sort(key=lambda r: -r["votes"])
        self.results = results
        for p in self.players.values():
            p.prev = p.score
            p.score += p.delta
        if not results or results[0]["votes"] == 0:
            g = "no_votes"
        elif len(results) > 1 and results[1]["votes"] == results[0]["votes"]:
            g = "toast_tie"
        else:
            g = "toast_winner"
        end = self.say(g, 1.8)
        self._enter("FINAL_REVEAL", self.fit(FREVEAL_T, end, 1.0))

    def enter_winner(self) -> None:
        self.winner = max(self.active(), key=lambda p: p.score)
        self._enter("WINNER")
        ranked = sorted((p.score for p in self.active()), reverse=True)
        gap = ranked[0] - ranked[1] if len(ranked) > 1 else 0
        self.say("winner_close" if gap < 500 else "winner_crush" if gap >= 3000 else "winner", 3.0)

    def submit_lie(self, p: Player, text: str) -> str | None:
        if self.phase != "WRITE" or not self.fact:
            return "Сейчас нельзя отправлять ответ"
        if p.lie is not None:
            return "Ты уже ответил"
        text = " ".join(text.split())[:50]
        if not text:
            return "Напиши хоть что-нибудь"
        if not p.bot and (err := check_text(text, "text", self.filter_mat)):
            return err
        if too_close(text, self.fact["answer"]):
            return "Слишком близко к правде, придумай другое"
        p.lie = text
        return None

    def submit_vote(self, p: Player, oid: str) -> str | None:
        if self.phase != "VOTE":
            return "Сейчас нельзя голосовать"
        if p.vote is not None:
            return "Ты уже проголосовал"
        o = next((o for o in self.options if o["id"] == oid), None)
        if not o or p.id in o["authors"]:
            return "Такой вариант недоступен"
        p.vote = oid
        return None

    def submit_answer(self, p: Player, text: str) -> str | None:
        if self.phase != "FINAL_WRITE":
            return "Сейчас нельзя отправлять ответ"
        if p.answer is not None:
            return "Ты уже ответил"
        text = " ".join(text.split())[:60]
        if not text:
            return "Напиши хоть что-нибудь"
        if not p.bot and (err := check_text(text, "text", self.filter_mat)):
            return err
        p.answer = text
        return None

    def submit_fvotes(self, p: Player, alloc: dict) -> str | None:
        if self.phase != "FINAL_VOTE":
            return "Сейчас нельзя голосовать"
        clean: dict[str, int] = {}
        own = {a["id"] for a in self.answers if a["author"] == p.id}
        valid = {a["id"] for a in self.answers}
        for k, v in (alloc or {}).items():
            if k in valid and k not in own and isinstance(v, int) and v > 0:
                clean[k] = v
        if sum(clean.values()) > 3:
            return "Всего три голоса"
        p.fvotes = clean
        return None

    def join(self, name: str, token: str | None, sid: str) -> tuple[Player | None, str | None]:
        if token:
            for p in self.players.values():
                if p.token == token and not p.bot:
                    p.sid, p.connected = sid, True
                    return p, None
        if self.phase != "LOBBY":
            return None, "Игра уже идёт. Подключиться можно в следующем матче"
        if len(self.players) >= MAX_PLAYERS:
            return None, "В комнате уже 8 игроков"
        name = " ".join(name.split())[:12]
        if not name:
            return None, "Введи ник"
        if err := check_text(name, "name", self.filter_mat):
            return None, err
        if any(p.name.lower() == name.lower() for p in self.players.values()):
            return None, "Такой ник уже занят"
        used_e = {p.avatar for p in self.players.values()}
        used_c = {p.color for p in self.players.values()}
        avatar = random.choice([e for e in AVATARS if e not in used_e] or AVATARS)
        color = random.choice([c for c in COLORS if c not in used_c] or COLORS)
        p = Player(id=uuid.uuid4().hex[:8], token=uuid.uuid4().hex, name=name, avatar=avatar, color=color, sid=sid)
        p.vip = not any(q.vip for q in self.players.values() if not q.bot)
        self.players[p.id] = p
        return p, None

    def leave(self, p: Player) -> None:
        """Player quits: dropped entirely between matches, kept as a silent seat mid-game."""
        if self.phase in ("LOBBY", "WINNER"):
            self.players.pop(p.id, None)
        else:
            p.left = True
            p.connected = False
            self.say("player_left", 0.3)
        p.sid = None
        p.token = uuid.uuid4().hex
        if p.vip:
            p.vip = False
            heir = next((q for q in self.players.values() if not q.bot and not q.left and q.connected), None)
            if heir:
                heir.vip = True

    def add_bots(self, n: int) -> None:
        names = self.c.fallbacks.get("names") or BOT_NAMES
        pool = [x for x in dict.fromkeys(names + BOT_NAMES) if x not in {p.name for p in self.players.values()}]
        for name in pool[: max(0, min(n, MAX_PLAYERS - len(self.players)))]:
            used_e = {p.avatar for p in self.players.values()}
            used_c = {p.color for p in self.players.values()}
            p = Player(
                id=uuid.uuid4().hex[:8], token=uuid.uuid4().hex, name=name,
                avatar=random.choice([e for e in AVATARS if e not in used_e] or AVATARS),
                color=random.choice([c for c in COLORS if c not in used_c] or COLORS),
                bot=True, connected=True,
            )
            self.players[p.id] = p

    def demo_start(self) -> None:
        if self.phase != "LOBBY":
            return
        self.add_bots(3)
        self.demo = True
        if len(self.players) >= MIN_PLAYERS:
            self.start()
