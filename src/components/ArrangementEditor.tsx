import { useRef, useState } from 'react';
import type { ArrangementEntry, Block, KeyName, SectionType } from '../types';
import type { BlockMap } from '../lib/arrangement';
import { blockIdsOf, isKeyChange, keyShiftBefore, makeKeyChange, moveArrangementItem, removeArrangementItem, unlinkArrangementItem } from '../lib/arrangement';
import { makeInstrumentalBlock } from '../lib/chordSlots';
import { semitonesBetween, transposeKey } from '../lib/musicTheory';
import { isOptionalSection, songSections } from '../lib/setArrangement';
import { OPTIONAL_SUFFIX_RE } from '../lib/syllables';
import { KeySelect } from './KeySelect';
import { TagForm } from './TagForm';
import { useEscapeKey } from '../hooks/useEscapeKey';

/** For a set: the song's own arrangement to start from and go back to, and the set's options. */
export interface SetArrangementOptions {
  songTitle: string;
  /** The song's own arrangement, whose sections the set can use. */
  songArrangement: ArrangementEntry[];
  /** The set has its own arrangement for the song (rather than the song's). */
  custom: boolean;
  chorusOnce: boolean;
  onChorusOnceChange: (value: boolean) => void;
  /** Back to the song's own arrangement. */
  onUseSong: () => void;
}

interface Props {
  blocks: BlockMap;
  arrangement: ArrangementEntry[];
  songKey: KeyName;
  /** For a set only the arrangement changes: the song's sections are the song's. */
  onChange: (blocks: BlockMap, arrangement: ArrangementEntry[]) => void;
  onClose: () => void;
  /** Editing a set's arrangement of the song rather than the song's own. */
  set?: SetArrangementOptions;
}

/** "up a whole step", "down a half step", ... for a change of `semitones` (0-11) up. */
function describeInterval(semitones: number): string {
  if (semitones === 0) return 'same key';
  const up = semitones <= 6;
  const steps = up ? semitones : 12 - semitones;
  const size = steps === 1 ? 'a half step' : steps === 2 ? 'a whole step' : `${steps} half steps`;
  return `${up ? 'up' : 'down'} ${size}`;
}

const TYPE_OPTIONS: { value: SectionType; label: string }[] = [
  { value: 'verse', label: 'Verse' },
  { value: 'chorus', label: 'Chorus' },
  { value: 'bridge', label: 'Bridge' },
  { value: 'instrumental', label: 'Instrumental' },
  { value: 'other', label: 'Other' },
];

const typeName = (type: SectionType) => TYPE_OPTIONS.find((o) => o.value === type)?.label ?? 'Section';
const blockName = (block: Block) => block.label.trim() || typeName(block.type);

/** A section's name marked optional (sung only when a set's order has it), or not. */
function optionalLabel(block: Block, optional: boolean): string {
  const plain = block.label.replace(OPTIONAL_SUFFIX_RE, '').replace(/^\s*optional\s+/i, '').trim();
  return optional ? `${plain || typeName(block.type)} (optional)` : plain;
}

function previewText(block: Block): string {
  if (block.syllables.every((s) => s.isChordSlot)) return '(chords only)';
  let text = '';
  block.syllables.forEach((s, i) => {
    if (s.isWordStart && i !== 0) text += ' ';
    text += s.text;
  });
  if (!text) return '(no lyrics)';
  return text.length > 90 ? `${text.slice(0, 90)}…` : text;
}

/** What's being dragged: a chip already in the song (by position), or a section from the tray. */
type DragSource = { kind: 'seq'; index: number } | { kind: 'tray'; make: (at: number) => ArrangementEntry; label: string };

interface DragState {
  source: DragSource;
  label: string;
  x: number;
  y: number;
  /** Where it would go if dropped now (0 to the arrangement's length), or null: not over the song. */
  insertAt: number | null;
}

// A press has to move this far (in pixels) before it's a drag rather than a tap.
const DRAG_THRESHOLD = 6;

/**
 * The song's sections in the order they're played, as a row of chips to drag into order. The
 * tray under it holds every section of the song, to drag in (or tap) to play one again. Tapping a
 * chip shows what it can do: rename it, play it more times, a key change before it, remove it.
 * Works the same with a mouse or a finger. For a set it changes only the set's order: the
 * song's own sections, and their words and chords, stay as they are.
 */
export function ArrangementEditor({ blocks, arrangement, songKey, onChange, onClose, set }: Props) {
  useEscapeKey(onClose);
  const [selectedAt, setSelected] = useState<number | null>(null);
  // A removed chip can leave the selection past the end: then nothing is selected.
  const selected = selectedAt !== null && selectedAt < arrangement.length ? selectedAt : null;
  const [drag, setDrag] = useState<DragState | null>(null);
  const [tagFormOpen, setTagFormOpen] = useState(false);
  const seqRef = useRef<HTMLOListElement>(null);
  // A drag ends in a click on whatever's under it; that click shouldn't also select or add.
  const justDragged = useRef(false);
  // Undoes what a press set up beyond its own listeners.
  const finishRef = useRef<(() => void) | null>(null);

  const selectedEntry = selected !== null ? arrangement[selected] : undefined;

  const setArrangement = (next: ArrangementEntry[]) => onChange(blocks, next);

  const occurrences = new Map<string, number>();
  blockIdsOf(arrangement).forEach((id) => occurrences.set(id, (occurrences.get(id) ?? 0) + 1));
  const sectionCount = blockIdsOf(arrangement).length;

  // The sections that can be added: a set's come from the song's own arrangement, so a section
  // the set left out can come back.
  const traySections = set ? songSections(blocks, set.songArrangement) : songSections(blocks, arrangement);

  function insert(entry: ArrangementEntry, at: number, extraBlocks?: BlockMap) {
    const next = [...arrangement];
    next.splice(at, 0, entry);
    onChange(extraBlocks ? { ...blocks, ...extraBlocks } : blocks, next);
    setSelected(at);
  }

  function moveTo(from: number, insertAt: number) {
    const to = insertAt > from ? insertAt - 1 : insertAt;
    if (to === from) return;
    setArrangement(moveArrangementItem(arrangement, from, to));
    setSelected(to);
  }

  // The song keeps at least one section (a key change on its own plays nothing).
  function canRemove(at: number): boolean {
    return isKeyChange(arrangement[at]) || sectionCount > 1;
  }

  function remove(at: number) {
    const entry = arrangement[at];
    if (!set && typeof entry === 'string' && occurrences.get(entry) === 1 && blocks[entry]?.syllables.some((s) => s.text.trim())) {
      const ok = window.confirm(`This is the only place "${blockName(blocks[entry])}" is played, so removing it deletes its words and chords from the song. Remove it?`);
      if (!ok) return;
    }
    if (set) setArrangement(arrangement.filter((_, i) => i !== at));
    else {
      const result = removeArrangementItem(blocks, arrangement, at);
      onChange(result.blocks, result.arrangement);
    }
    setSelected(null);
  }

  function updateBlock(blockId: string, change: Partial<Block>) {
    const merged = { ...blocks[blockId], ...change };
    if (merged.repeat !== undefined && merged.repeat <= 1) delete merged.repeat;
    onChange({ ...blocks, [blockId]: merged }, arrangement);
  }

  // Where the pointer would drop: before the first chip whose middle is past it, reading the
  // chips left to right and row by row, or at the end. Null when it's nowhere near the song.
  function insertionPoint(x: number, pointerY: number): number | null {
    let y = pointerY;
    const list = seqRef.current;
    if (!list) return null;
    const box = list.getBoundingClientRect();
    // Anywhere near the list counts, above or below it included: the nearest row takes it.
    const slack = 80;
    if (x < box.left - slack || x > box.right + slack || y < box.top - slack || y > box.bottom + slack) return null;
    const chipRects = [...list.querySelectorAll<HTMLElement>('[data-seq-index]')].map((c) => c.getBoundingClientRect());
    if (chipRects.length > 0) {
      const top = Math.min(...chipRects.map((r) => r.top));
      const bottom = Math.max(...chipRects.map((r) => r.bottom));
      y = Math.min(Math.max(y, top + 1), bottom - 1);
    }
    const chips = [...list.querySelectorAll<HTMLElement>('[data-seq-index]')];
    for (const chip of chips) {
      const r = chip.getBoundingClientRect();
      if (y < r.top) return Number(chip.dataset.seqIndex);
      if (y <= r.bottom && x < r.left + r.width / 2) return Number(chip.dataset.seqIndex);
    }
    return arrangement.length;
  }

  function startPress(e: React.PointerEvent<HTMLButtonElement>, source: DragSource, label: string) {
    if (e.button !== 0) return;
    // Otherwise a mouse press can start the browser's own drag (of selected text, say), which
    // cancels this one partway and loses the drop. Focus is kept by hand.
    if (e.pointerType === 'mouse') {
      e.preventDefault();
      e.currentTarget.focus();
    }
    window.getSelection()?.removeAllRanges();
    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;
    let current: DragState | null = null;

    const onMove = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return;
      dragging = true;
      ev.preventDefault();
      current = { source, label, x: ev.clientX, y: ev.clientY, insertAt: insertionPoint(ev.clientX, ev.clientY) };
      setDrag(current);
    };
    const finish = (cancelled: boolean) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      finishRef.current?.();
      if (!dragging) return;
      justDragged.current = true;
      setTimeout(() => (justDragged.current = false), 0);
      setDrag(null);
      const at = current?.insertAt;
      if (cancelled) return;
      // A chip dragged off the song is taken out of it.
      if (at == null) {
        if (source.kind === 'seq' && canRemove(source.index)) remove(source.index);
        return;
      }
      if (source.kind === 'seq') moveTo(source.index, at);
      else dropFromTray(source.make, at);
    };
    const onUp = () => finish(false);
    const onCancel = () => finish(true);
    const noNativeDrag = (ev: DragEvent) => ev.preventDefault();
    window.addEventListener('dragstart', noNativeDrag);
    finishRef.current = () => window.removeEventListener('dragstart', noNativeDrag);
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  function dropFromTray(make: (at: number) => ArrangementEntry, at: number) {
    const entry = make(at);
    // A new instrumental section is a new block of the song's.
    if (typeof entry === 'string' && !blocks[entry]) {
      const block = pendingBlocks.current.get(entry);
      if (block) insert(entry, at, { [entry]: block });
      return;
    }
    insert(entry, at);
  }

  // A block made for the tray's "Instrumental" before it's dropped in (see dropFromTray).
  const pendingBlocks = useRef(new Map<string, Block>());
  const makeInstrumental = () => {
    const block = makeInstrumentalBlock();
    pendingBlocks.current.set(block.id, block);
    return block.id;
  };
  const makeKeyChangeAt = (at: number) => makeKeyChange(keyShiftBefore(arrangement, at) + 2);

  // Tapping something in the tray adds it after the selected chip, or at the end.
  const addAt = selected !== null ? selected + 1 : arrangement.length;

  function chipLabel(entry: ArrangementEntry): string {
    if (isKeyChange(entry)) return `Key: ${transposeKey(songKey, entry.semitones)}`;
    return blocks[entry] ? blockName(blocks[entry]) : 'Missing section';
  }

  // The chips, with a gap where a dragged one would land.
  const chips: React.ReactNode[] = [];
  arrangement.forEach((entry, i) => {
    if (drag?.insertAt === i) chips.push(<li key="drop" className="arr-drop-marker" aria-hidden />);
    const block = isKeyChange(entry) ? null : blocks[entry];
    if (!isKeyChange(entry) && !block) return;
    const dragged = drag?.source.kind === 'seq' && drag.source.index === i;
    chips.push(
      <li key={`${isKeyChange(entry) ? entry.id : entry}-${i}`} data-seq-index={i} className="arr-chip-item">
        <button
          type="button"
          className={`arr-chip ${isKeyChange(entry) ? 'arr-chip-key' : `arr-chip-${block!.type}`} ${selected === i ? 'selected' : ''} ${dragged ? 'dragging' : ''}`}
          aria-pressed={selected === i}
          onPointerDown={(e) => startPress(e, { kind: 'seq', index: i }, chipLabel(entry))}
          onClick={() => {
            if (justDragged.current) return;
            setSelected(selected === i ? null : i);
          }}
          onKeyDown={(e) => {
            // Alt + arrows move the chip, for a keyboard.
            if (!e.altKey) return;
            if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
              e.preventDefault();
              if (i > 0) moveTo(i, i - 1);
            } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
              e.preventDefault();
              if (i < arrangement.length - 1) moveTo(i, i + 2);
            }
          }}
        >
          <span className="arr-chip-label">{chipLabel(entry)}</span>
          {block?.repeat && block.repeat > 1 && <span className="arr-chip-badge">{block.repeat}x</span>}
        </button>
      </li>,
    );
  });
  if (drag?.insertAt === arrangement.length) chips.push(<li key="drop" className="arr-drop-marker" aria-hidden />);

  // A chip from the song, dragged away from it: letting go removes it.
  const removing = drag?.source.kind === 'seq' && drag.insertAt === null && canRemove(drag.source.index);
  const selectedBlock = selectedEntry !== undefined && !isKeyChange(selectedEntry) ? blocks[selectedEntry] : undefined;
  const linked = selectedBlock ? (occurrences.get(selectedBlock.id) ?? 0) > 1 : false;

  return (
    <div className="arrangement-overlay" onClick={onClose}>
      <div className={`arrangement-panel arr-panel ${drag ? 'arr-dragging' : ''}`} role="dialog" aria-modal="true" aria-label="Arrangement" onClick={(e) => e.stopPropagation()}>
        <div className="arrangement-panel-header">
          <h2>{set ? 'Arrangement for this set' : 'Arrangement'}</h2>
          <button onClick={onClose}>Done</button>
        </div>
        {set && (
          <p className="hint arr-set-song">
            {set.songTitle.trim() || 'Untitled'}: {set.custom ? 'this set’s own order. The song itself doesn’t change.' : 'the song’s own order. Change it here for this set only.'}
          </p>
        )}
        <p className="hint">Drag the sections into the order they’re played, or drag one away to remove it. Drag one in from below (or tap it) to play it again. Tap a section for more.</p>

        <ol className="arr-seq" ref={seqRef} aria-label="Sections in the order they're played">
          {chips}
        </ol>

        {selectedEntry !== undefined && selected !== null && (
          <div className="arr-details">
            {isKeyChange(selectedEntry) ? (
              <div className="arr-details-fields">
                <span className="arr-details-title">Key change to</span>
                <KeySelect
                  value={transposeKey(songKey, selectedEntry.semitones)}
                  onChange={(k) =>
                    setArrangement(arrangement.map((e, i) => (i === selected && isKeyChange(e) ? { ...e, semitones: semitonesBetween(songKey, k) } : e)))
                  }
                  aria-label="New key"
                />
                <span className="hint">
                  from {transposeKey(songKey, keyShiftBefore(arrangement, selected))},{' '}
                  {describeInterval(semitonesBetween(transposeKey(songKey, keyShiftBefore(arrangement, selected)), transposeKey(songKey, selectedEntry.semitones)))}. Everything after it is played in the new key.
                </span>
              </div>
            ) : selectedBlock ? (
              <>
                {set ? (
                  <div className="arr-details-fields">
                    <span className="arr-details-title">{blockName(selectedBlock)}</span>
                    {selectedBlock.repeat && selectedBlock.repeat > 1 && <span className="hint">played {selectedBlock.repeat}x</span>}
                  </div>
                ) : (
                  <div className="arr-details-fields">
                    <select
                      className={`section-select section-${selectedBlock.type}`}
                      value={selectedBlock.type}
                      aria-label="Kind of section"
                      onChange={(e) => updateBlock(selectedBlock.id, { type: e.target.value as SectionType })}
                    >
                      {TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <input
                      className="arrangement-label-input"
                      value={selectedBlock.label}
                      placeholder="Name (e.g. Verse 1)"
                      aria-label="Section name"
                      onChange={(e) => updateBlock(selectedBlock.id, { label: e.target.value })}
                    />
                    <select
                      className="arrangement-repeat"
                      value={selectedBlock.repeat ?? 1}
                      onChange={(e) => updateBlock(selectedBlock.id, { repeat: Number(e.target.value) })}
                      aria-label="Times played in a row"
                      title="How many times it's played in a row; 2x and up print after its last chord"
                    >
                      <option value={1}>once</option>
                      {[2, 3, 4, 5, 6].map((n) => (
                        <option key={n} value={n}>
                          {n}x in a row
                        </option>
                      ))}
                    </select>
                    <label className="arr-check" title="Sets leave it out unless their own order has it, like an extra short chorus. The song's page still shows it">
                      <input
                        type="checkbox"
                        checked={isOptionalSection(selectedBlock)}
                        onChange={(e) => updateBlock(selectedBlock.id, { label: optionalLabel(selectedBlock, e.target.checked) })}
                      />
                      Optional
                    </label>
                  </div>
                )}
                <p className="arrangement-card-preview">{previewText(selectedBlock)}</p>
                {linked && !set && (
                  <p className="hint">
                    Played {occurrences.get(selectedBlock.id)} times: a change to its words or chords shows every time. Make this one separate to change it
                    alone (a last chorus that&rsquo;s a little different).
                  </p>
                )}
              </>
            ) : null}
            <div className="arr-details-actions">
              <button className="secondary" disabled={selected === 0} onClick={() => moveTo(selected, selected - 1)}>
                &larr; Earlier
              </button>
              <button className="secondary" disabled={selected === arrangement.length - 1} onClick={() => moveTo(selected, selected + 2)}>
                Later &rarr;
              </button>
              {selectedBlock && (
                <button className="secondary" onClick={() => insert(selectedBlock.id, selected + 1)}>
                  Play again after
                </button>
              )}
              {selectedBlock && linked && !set && (
                <button
                  className="secondary"
                  onClick={() => {
                    const result = unlinkArrangementItem(blocks, arrangement, selected);
                    onChange(result.blocks, result.arrangement);
                  }}
                >
                  Make separate
                </button>
              )}
              {selectedBlock && (
                <button className="secondary" onClick={() => insert(makeKeyChangeAt(selected), selected)}>
                  Key change before
                </button>
              )}
              <button className="secondary danger" disabled={!canRemove(selected)} onClick={() => remove(selected)}>
                Remove
              </button>
            </div>
          </div>
        )}

        <div className="arr-tray">
          <h3>Add a section</h3>
          <ul className="arr-tray-list">
            {traySections.map((block) => (
              <li key={block.id}>
                <button
                  type="button"
                  className={`arr-chip arr-chip-${block.type} arr-chip-add`}
                  title={previewText(block)}
                  onPointerDown={(e) => startPress(e, { kind: 'tray', make: () => block.id, label: blockName(block) }, blockName(block))}
                  onClick={() => !justDragged.current && insert(block.id, addAt)}
                >
                  <span className="arr-chip-label">+ {blockName(block)}</span>
                </button>
              </li>
            ))}
            <li>
              <button
                type="button"
                className="arr-chip arr-chip-key arr-chip-add"
                onPointerDown={(e) => startPress(e, { kind: 'tray', make: makeKeyChangeAt, label: 'Key change' }, 'Key change')}
                onClick={() => !justDragged.current && insert(makeKeyChangeAt(addAt), addAt)}
              >
                <span className="arr-chip-label">+ Key change</span>
              </button>
            </li>
            {!set && (
              <li>
                <button
                  type="button"
                  className="arr-chip arr-chip-instrumental arr-chip-add"
                  title="A new section of chords only: an intro, turn or tag"
                  onPointerDown={(e) => startPress(e, { kind: 'tray', make: makeInstrumental, label: 'Instrumental' }, 'Instrumental')}
                  onClick={() => {
                    if (justDragged.current) return;
                    const block = makeInstrumentalBlock();
                    insert(block.id, addAt, { [block.id]: block });
                  }}
                >
                  <span className="arr-chip-label">+ New instrumental</span>
                </button>
              </li>
            )}
            {!set && (
              <li>
                <button
                  type="button"
                  className={`arr-chip arr-chip-other arr-chip-add ${tagFormOpen ? 'selected' : ''}`}
                  title="Repeat the last lines of a section, with an ending that can go to the 6 minor until the last time"
                  aria-expanded={tagFormOpen}
                  onClick={() => setTagFormOpen((open) => !open)}
                >
                  <span className="arr-chip-label">+ Tag…</span>
                </button>
              </li>
            )}
          </ul>
          {tagFormOpen && !set && (
            <TagForm
              blocks={blocks}
              arrangement={arrangement}
              songKey={songKey}
              insertAt={addAt}
              blockName={blockName}
              onAdd={(block) => {
                insert(block.id, addAt, { [block.id]: block });
                setTagFormOpen(false);
              }}
              onCancel={() => setTagFormOpen(false)}
            />
          )}
        </div>

        {set && (
          <div className="arr-set-options">
            <label className="arr-check">
              <input type="checkbox" checked={!set.chorusOnce} onChange={(e) => set.onChorusOnceChange(!e.target.checked)} />
              <span>
                <strong>Repeat choruses and turns</strong>: write out every chorus and turn each time. Off, each is written out the first time only and
                later times are left off the chart.
              </span>
            </label>
            <button className="secondary" disabled={!set.custom} onClick={set.onUseSong}>
              Use the song&rsquo;s own order
            </button>
          </div>
        )}

        {drag && (
          <div className={`arr-ghost ${removing ? 'arr-ghost-remove' : ''}`} style={{ left: drag.x, top: drag.y }} aria-hidden>
            {removing ? `Remove ${drag.label}` : drag.label}
          </div>
        )}
      </div>
    </div>
  );
}
