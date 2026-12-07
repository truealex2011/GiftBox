import { useEffect, useRef, useState } from "preact/hooks";
import { socket } from "./socket";
import type { State } from "./types";

export function useGame() {
  const [state, setState] = useState<State | null>(null);
  const [online, setOnline] = useState(socket.connected);
  const offset = useRef(0);
  useEffect(() => {
    const onState = (s: State) => {
      offset.current = s.now - Date.now();
      setOnline(true); // a state push proves the connection is alive
      setState(s);
    };
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    setOnline(socket.connected); // the socket may have connected between the first render and this effect
    socket.on("state", onState);
    socket.on("connect", up);
    socket.on("disconnect", down);
    return () => {
      socket.off("state", onState);
      socket.off("connect", up);
      socket.off("disconnect", down);
    };
  }, []);
  return { state, online, offset };
}

export function useCountdown(deadline: number, offset: { current: number }) {
  const calc = () => (deadline ? Math.max(0, Math.ceil((deadline - (Date.now() + offset.current)) / 1000)) : 0);
  const [left, setLeft] = useState(calc);
  useEffect(() => {
    setLeft(calc());
    const t = setInterval(() => setLeft(calc()), 250);
    return () => clearInterval(t);
  }, [deadline]);
  return left;
}

export function useFps(report: (fps: number) => void) {
  useEffect(() => {
    let frames = 0;
    let last = performance.now();
    let raf = 0;
    const loop = (t: number) => {
      frames++;
      if (t - last >= 2000) {
        report(Math.round((frames * 1000) / (t - last)));
        frames = 0;
        last = t;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
}

export const vibrate = (p: number | number[]) => {
  try {
    navigator.vibrate?.(p);
  } catch {}
};
