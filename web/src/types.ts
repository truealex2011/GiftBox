export type Pub = { id: string; name: string; avatar: string; color: string };
export type Row = Pub & { score: number; prev: number; delta: number; connected: boolean; vip: boolean; bot: boolean; done: boolean };
export type Step = { kind: "lie" | "truth"; text: string; authors: Pub[]; voters: Pub[]; points: number; hint?: string };
export type Result = { text: string; author: Pub; votes: number; points: number };
export type VoicePart = { file?: string; beep?: boolean };
export type VoiceEvent = { seq: number; at: number; dur: number; text: string; parts: VoicePart[] };
export type You = Row & { lie: string | null; vote: string | null; answer: string | null; fvotes: Record<string, number>; votesLeft: number; rank: number };

export interface State {
  phase: string;
  code: string;
  round: number;
  game: number;
  filterMat: boolean;
  rounds: number;
  mult: number;
  deadline: number;
  now: number;
  players: Row[];
  voices: VoiceEvent[];
  demo: boolean;
  joinUrl: string | null;
  canStart: boolean;
  fact?: { text: string };
  options?: { id: string; text: string }[];
  reveal?: { ri: number; total: number; steps: Step[] };
  prompt?: string;
  answers?: { id: string; text: string }[];
  results?: Result[];
  winner?: Pub;
  you?: You;
}
