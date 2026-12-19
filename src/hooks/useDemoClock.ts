import { useEffect, useRef, useState } from 'react';

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(query.matches);
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return reduced;
}

/**
 * The clock for one of the home page's animated demos: milliseconds into a loop `length` long,
 * advancing only while the demo (`ref`) is on screen, isn't paused and motion isn't reduced, so
 * every frame of the demo can be worked out from it.
 */
export function useDemoClock<E extends Element>(length: number, paused: boolean) {
  const reducedMotion = usePrefersReducedMotion();
  const ref = useRef<E>(null);
  const [onScreen, setOnScreen] = useState(false);
  const [t, setT] = useState(0);
  const offset = useRef(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting), { threshold: 0.2 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const running = onScreen && !paused && !reducedMotion;
  useEffect(() => {
    if (!running) return;
    let frame = 0;
    const started = performance.now() - offset.current;
    const tick = (now: number) => {
      const next = (now - started) % length;
      offset.current = next;
      setT(next);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running, length]);

  return { ref, t, reducedMotion };
}
