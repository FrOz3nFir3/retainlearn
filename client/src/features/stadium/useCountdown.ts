// A countdown in whole seconds, for the stadium's clocks: a match's three (your answer clock, the clock on your turn to
// send a card, the countdown to the next turn), and the daily penalties' and training's. It counts the real time gone
// by (performance.now()), looked at four times a second, not a second off each time a timer fires: a timer runs late in
// a busy or hidden tab, and a clock that counts its own timers falls behind the time the server judges answers by.
// paused: the time doesn't count meanwhile (Why? open). onEnd: once, as it reaches 0.
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";

export type Countdown = {
  left: number | null; // the whole seconds left, rounded up; null: not running
  total: number; // the seconds it started with, and any added since (for its bar)
  start: (seconds: number, since?: number) => void; // since: when it began (performance.now()), when that was earlier
  add: (seconds: number) => void;
  stop: () => void;
};

export function useCountdown(onEnd: () => void, paused = false): Countdown {
  const [left, setLeft] = useState<number | null>(null);
  const [total, setTotal] = useState(0);
  const [run, setRun] = useState(0); // a start, or time added: counted on afresh from there
  const ms = useRef(0); // the time left, as of `at`
  const at = useRef(0);
  const ended = useEffectEvent(onEnd);
  const running = left !== null;
  useEffect(() => {
    if (!running || paused) return;
    let over = false;
    at.current = performance.now();
    const count = () => {
      const now = performance.now();
      ms.current -= now - at.current;
      at.current = now;
    };
    const timer = setInterval(() => {
      count();
      if (ms.current > 0) return setLeft(Math.ceil(ms.current / 1000));
      over = true;
      clearInterval(timer);
      setLeft(0);
      ended();
    }, 250);
    return () => {
      clearInterval(timer);
      if (!over) count(); // the time up to a pause counts; the pause doesn't
    };
  }, [running, paused, run]);
  const controls = useMemo(
    () => ({
      start(seconds: number, since = performance.now()) {
        const now = performance.now();
        ms.current = seconds * 1000 - (now - since);
        at.current = now;
        setTotal(seconds);
        setLeft(Math.max(0, Math.ceil(ms.current / 1000)));
        setRun((n) => n + 1);
      },
      add(seconds: number) {
        ms.current += seconds * 1000;
        setTotal((n) => n + seconds);
        setLeft((n) => (n === null ? n : Math.max(0, Math.ceil(ms.current / 1000))));
        setRun((n) => n + 1);
      },
      stop() {
        setLeft(null);
      },
    }),
    [],
  );
  return { left, total, ...controls };
}
