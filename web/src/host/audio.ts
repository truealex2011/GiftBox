const mtof = (n: number) => 440 * 2 ** ((n - 69) / 12);
const CHORDS = [
  [48, 52, 55],
  [45, 48, 52],
  [41, 45, 48],
  [43, 47, 50],
];
const PENTA = [72, 74, 76, 79, 81, 84];

const LOW_SFX = new Set(["tick", "vote_cast", "answer", "join"]);

const CAPS: Record<string, number> = {
  game_start: 2.8, round: 2, write: 1, scores: 1.8, final: 3.3, winner: 2.8, nobody: 2, room: 3, truth: 2.4, open: 0.9, gotcha: 1.5, toast: 1.6, timeup: 1.5, vote_start: 1.5,
};

class Sound {
  ctx: AudioContext | null = null;
  master!: GainNode;
  music!: GainNode;
  sfxBus!: GainNode;
  muted = false;
  musicOn = false;
  voiceEl: HTMLAudioElement | null = null;
  timer = 0;
  step = 0;
  next = 0;
  fileMusic: HTMLAudioElement | null = null;
  speaking = false;
  voiceEnd: (() => void) | null = null;

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.music = this.ctx.createGain();
      this.sfxBus = this.ctx.createGain();
      this.music.gain.value = 0.5;
      this.sfxBus.gain.value = 0.9;
      this.music.connect(this.master);
      this.sfxBus.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.master.gain.value = this.muted ? 0 : 1;
    }
    if (this.ctx.state !== "running") this.ctx.resume();
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.05);
    if (this.voiceEl) this.voiceEl.muted = m;
  }

  tone(freq: number, t: number, dur: number, vol: number, bus: GainNode, type: OscillatorType = "sine") {
    const c = this.ctx!;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  async startMusic() {
    if (this.musicOn || !this.ctx) return;
    this.musicOn = true;
    try {
      const r = await fetch("/music/bg.mp3", { method: "HEAD" });
      if (r.ok && (r.headers.get("content-type") || "").startsWith("audio")) {
        const el = new Audio("/music/bg.mp3");
        el.loop = true;
        el.crossOrigin = "anonymous";
        this.ctx.createMediaElementSource(el).connect(this.music);
        await el.play();
        this.fileMusic = el;
        return;
      }
    } catch {}
    this.next = this.ctx.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 90);
  }

  schedule() {
    const c = this.ctx!;
    const eighth = 60 / 92 / 2;
    while (this.next < c.currentTime + 0.4) {
      const bar = Math.floor(this.step / 8) % 4;
      const pos = this.step % 8;
      const ch = CHORDS[bar];
      const arp = [0, 1, 2, 1, 0, 1, 2, 1][pos];
      this.tone(mtof(ch[arp] + 24), this.next, 1.4, 0.07, this.music);
      this.tone(mtof(ch[arp] + 36), this.next, 0.6, 0.02, this.music);
      if (pos === 0) this.tone(mtof(ch[0] - 12), this.next, 2.2, 0.09, this.music, "triangle");
      if ((pos === 0 || pos === 4 || pos === 6) && Math.random() < 0.7) {
        const n = PENTA[Math.floor(Math.random() * PENTA.length)];
        this.tone(mtof(n), this.next + 0.01, 1.1, 0.055, this.music);
      }
      this.next += eighth;
      this.step++;
    }
  }

  duck(on: boolean) {
    if (!this.ctx) return;
    this.music.gain.setTargetAtTime(on ? 0.14 : 0.5, this.ctx.currentTime, 0.12);
    if (this.fileMusic) this.fileMusic.volume = on ? 0.3 : 1;
  }

  async speak(url: string): Promise<boolean> {
    this.stopVoice();
    return new Promise((resolve) => {
      const el = new Audio(url);
      el.muted = this.muted;
      this.voiceEl = el;
      const end = (ok: boolean) => {
        if (this.voiceEl === el) {
          this.voiceEl = null;
          this.voiceEnd = null;
          this.duck(false);
        }
        resolve(ok);
      };
      this.voiceEnd = () => end(false);
      el.addEventListener("ended", () => end(true));
      el.addEventListener("error", () => end(false));
      el.play()
        .then(() => this.duck(true))
        .catch(() => end(false));
    });
  }

  stopVoice() {
    if (this.voiceEl) {
      this.voiceEl.pause();
      this.voiceEl = null;
      this.duck(false);
    }
    const f = this.voiceEnd;
    this.voiceEnd = null;
    f?.();
  }

  beep(sec = 0.7): Promise<void> {
    return new Promise((resolve) => {
      if (!this.ctx || this.muted) return void setTimeout(resolve, sec * 1000);
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = "sine";
      o.frequency.value = 1000;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.28, t + 0.02);
      g.gain.setValueAtTime(0.28, t + sec - 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + sec);
      o.connect(g).connect(this.sfxBus);
      o.start(t);
      o.stop(t + sec + 0.05);
      setTimeout(resolve, sec * 1000);
    });
  }

  buffers: Record<string, AudioBuffer> = {};

  async loadSfx() {
    if (!this.ctx) return;
    try {
      const names: string[] = await (await fetch("/api/sfx")).json();
      await Promise.all(
        names.map(async (n) => {
          try {
            const raw = await (await fetch(`/sfx/${n}`)).arrayBuffer();
            this.buffers[n.replace(/\.mp3$/, "")] = await this.ctx!.decodeAudioData(raw);
          } catch {}
        }),
      );
    } catch {}
  }

  play(name: string, vol = 1): boolean {
    const b = this.buffers[name];
    if (!b || !this.ctx) return false;
    if (this.speaking) {
      if (LOW_SFX.has(name)) return true;
      vol *= 0.3;
    }
    const t = this.ctx.currentTime;
    const cap = Math.min(b.duration, CAPS[name] ?? 4);
    const src = this.ctx.createBufferSource();
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    if (cap < b.duration) {
      g.gain.setValueAtTime(vol, t + cap - 0.3);
      g.gain.linearRampToValueAtTime(0, t + cap);
    }
    src.buffer = b;
    src.connect(g).connect(this.sfxBus);
    src.start(t, 0, cap);
    return true;
  }

  pop() {
    if (!this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime;
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.setValueAtTime(320, t);
    o.frequency.exponentialRampToValueAtTime(900, t + 0.12);
    g.gain.setValueAtTime(0.25, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + 0.25);
  }

  tick(hot = false) {
    if (!this.ctx) return;
    this.tone(hot ? 1500 : 1000, this.ctx.currentTime, 0.07, hot ? 0.18 : 0.09, this.sfxBus, "square");
  }

  sparkle() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [72, 76, 79, 84, 88].forEach((n, i) => this.tone(mtof(n), t + i * 0.07, 0.8, 0.12, this.sfxBus));
  }
}

export const sound = new Sound();
