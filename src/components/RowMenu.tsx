import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useEscapeKey } from '../hooks/useEscapeKey';

export interface RowMenuItem {
  label: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

/** Open and close state for a drop-down: closes on clicking elsewhere, or Escape. */
function useDropdown() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEscapeKey(open ? () => setOpen(false) : null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  // A menu near the edge of a narrow screen would open partly off it: nudge it back on.
  const listRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!open || !list) return;
    list.style.transform = '';
    const margin = 8;
    const { left, right } = list.getBoundingClientRect();
    const shift = left < margin ? margin - left : right > window.innerWidth - margin ? window.innerWidth - margin - right : 0;
    if (shift) list.style.transform = `translateX(${shift}px)`;
  }, [open]);

  return { open, setOpen, ref, listRef };
}

interface RowMenuProps {
  /** What the button does, for screen readers and its tooltip. */
  label: string;
  /** Entries that are false or null are left out, for items offered only some of the time. */
  items: (RowMenuItem | false | null | undefined)[];
  disabled?: boolean;
  /** Words on the button ("Download"), shown with a ▾; without, it's a "⋯". */
  text?: ReactNode;
  /** Opens to the left of the button's right edge (the default), or from its left edge. */
  align?: 'left' | 'right';
}

/**
 * Less-used actions behind one button, so a screen isn't a wall of buttons: a "⋯", or a named
 * menu like "Download ▾". Closes on picking one, clicking elsewhere, or Escape.
 */
export function RowMenu({ label, items, disabled, text, align = 'right' }: RowMenuProps) {
  const { open, setOpen, ref, listRef } = useDropdown();
  const shown = items.filter((item): item is RowMenuItem => !!item);

  return (
    <div className="row-menu" ref={ref}>
      <button
        className={`secondary ${text ? 'menu-button' : 'row-menu-toggle'}`}
        aria-label={text ? undefined : label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled || shown.length === 0}
        onClick={() => setOpen((v) => !v)}
      >
        {text ? (
          <>
            {text} <span aria-hidden="true">&#9662;</span>
          </>
        ) : (
          <>&#8943;</>
        )}
      </button>
      {open && (
        <ul ref={(el) => void (listRef.current = el)} className={`row-menu-list ${align === 'left' ? 'row-menu-list-left' : ''}`} role="menu">
          {shown.map((item, i) => (
            <li key={i} role="none">
              <button
                role="menuitem"
                className={`row-menu-item ${item.danger ? 'danger' : ''}`}
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A named button ("Layout ▾") that opens a small panel of settings under it. */
export function MenuPanel({ text, label, children, align = 'right' }: { text: ReactNode; label: string; children: ReactNode; align?: 'left' | 'right' }) {
  const { open, setOpen, ref, listRef } = useDropdown();
  return (
    <div className="row-menu" ref={ref}>
      <button className="secondary menu-button" title={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {text} <span aria-hidden="true">&#9662;</span>
      </button>
      {open && (
        <div ref={(el) => void (listRef.current = el)} className={`row-menu-list menu-panel ${align === 'left' ? 'row-menu-list-left' : ''}`} role="dialog" aria-label={label}>
          {children}
        </div>
      )}
    </div>
  );
}
