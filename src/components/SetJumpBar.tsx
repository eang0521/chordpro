import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { SetView } from '../hooks/useSetView';
import { SetViewSwitch } from './SetLyrics';
import { setSongAnchor } from '../lib/setSongAnchor';

/**
 * A bar that stays at the top of a shared set on a phone: Chords or Lyrics, the song being read
 * (pick another to jump to it), and Previous / Next. The songs on the page carry ids from
 * setSongAnchor; the one showing follows the page as it's scrolled.
 */
export function SetJumpBar({
  titles,
  view,
  onViewChange,
  settings,
}: {
  titles: string[];
  view: SetView;
  onViewChange: (view: SetView) => void;
  /** A settings menu beside the Chords / Lyrics switch. */
  settings?: ReactNode;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);

  // The song whose start has scrolled up to the bar (the first, above it all).
  useEffect(() => {
    const update = () => {
      const below = (bar.current?.getBoundingClientRect().bottom ?? 0) + 12;
      let at = 0;
      titles.forEach((_, i) => {
        const el = document.getElementById(setSongAnchor(i));
        if (el && el.getBoundingClientRect().top <= below) at = i;
      });
      setCurrent(at);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [titles, view]);

  function jump(i: number) {
    const el = document.getElementById(setSongAnchor(i));
    if (!el) return;
    const barHeight = bar.current?.getBoundingClientRect().height ?? 0;
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - barHeight - 8, behavior: 'smooth' });
    setCurrent(i);
  }

  if (titles.length === 0) return null;
  return (
    <div className="set-jump-bar" ref={bar}>
      <SetViewSwitch view={view} onChange={onViewChange} slides={settings} />
      <div className="set-jump-row">
        <button className="secondary" aria-label="Previous song" disabled={current === 0} onClick={() => jump(current - 1)}>
          &lsaquo;
        </button>
        <select className="set-jump-select" aria-label="Jump to song" value={current} onChange={(e) => jump(Number(e.target.value))}>
          {titles.map((title, i) => (
            <option key={i} value={i}>
              {i + 1}. {title.trim() || 'Untitled'}
            </option>
          ))}
        </select>
        <button className="secondary" aria-label="Next song" disabled={current === titles.length - 1} onClick={() => jump(current + 1)}>
          &rsaquo;
        </button>
      </div>
    </div>
  );
}
