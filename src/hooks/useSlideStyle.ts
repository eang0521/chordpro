import { useStoredState } from './useStoredState';

/** How slides look on the screen. */
export interface SlideStyle {
  /** The background color, behind any image. */
  background: string;
  text: string;
  /** A picture behind the words (its URL), darkened or lightened so they stay readable. Not
   * offered yet: the slides already show one when it's set. */
  image?: string;
}

export interface SlideStylePreset {
  id: string;
  name: string;
  style: SlideStyle;
}

export const SLIDE_STYLE_PRESETS: SlideStylePreset[] = [
  { id: 'black', name: 'White on black', style: { background: '#000000', text: '#ffffff' } },
  { id: 'white', name: 'Black on white', style: { background: '#ffffff', text: '#111111' } },
  { id: 'navy', name: 'White on navy', style: { background: '#0f1e3d', text: '#ffffff' } },
  { id: 'charcoal', name: 'White on charcoal', style: { background: '#26262b', text: '#ffffff' } },
  { id: 'plum', name: 'White on plum', style: { background: '#2e1530', text: '#ffffff' } },
  { id: 'forest', name: 'Cream on forest', style: { background: '#13291f', text: '#f6efd9' } },
];

export const DEFAULT_SLIDE_STYLE = SLIDE_STYLE_PRESETS[0].style;

const HEX = /^#[0-9a-f]{6}$/i;

function read(stored: unknown): SlideStyle {
  const saved = stored && typeof stored === 'object' ? (stored as Partial<SlideStyle>) : {};
  return {
    background: typeof saved.background === 'string' && HEX.test(saved.background) ? saved.background : DEFAULT_SLIDE_STYLE.background,
    text: typeof saved.text === 'string' && HEX.test(saved.text) ? saved.text : DEFAULT_SLIDE_STYLE.text,
    ...(typeof saved.image === 'string' && saved.image ? { image: saved.image } : {}),
  };
}

/** The preset a style is, if it's one of them (with no image). */
export function presetOf(style: SlideStyle): SlideStylePreset | undefined {
  if (style.image) return undefined;
  return SLIDE_STYLE_PRESETS.find(
    (p) => p.style.background.toLowerCase() === style.background.toLowerCase() && p.style.text.toLowerCase() === style.text.toLowerCase(),
  );
}

/** The slides' look, as this browser last chose. */
export function useSlideStyle(): [SlideStyle, (style: SlideStyle) => void] {
  return useStoredState('chordpro.slideStyle', read);
}
