import { SLIDE_BACKGROUNDS, UPLOADED_IMAGE, builtInImage } from '../lib/slideBackgrounds';
import { useStoredState } from './useStoredState';

/** How slides look on the screen. */
export interface SlideStyle {
  /** The background color, behind any image. */
  background: string;
  text: string;
  /** A picture behind the words, blurred and darkened or lightened so they stay readable: one of
   * SLIDE_BACKGROUNDS (builtInImage) or the one uploaded in this browser (UPLOADED_IMAGE). */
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
const IMAGES = new Set([UPLOADED_IMAGE, ...SLIDE_BACKGROUNDS.map((b) => builtInImage(b.id))]);

function read(stored: unknown): SlideStyle {
  const saved = stored && typeof stored === 'object' ? (stored as Partial<SlideStyle>) : {};
  return {
    background: typeof saved.background === 'string' && HEX.test(saved.background) ? saved.background : DEFAULT_SLIDE_STYLE.background,
    text: typeof saved.text === 'string' && HEX.test(saved.text) ? saved.text : DEFAULT_SLIDE_STYLE.text,
    ...(typeof saved.image === 'string' && IMAGES.has(saved.image) ? { image: saved.image } : {}),
  };
}

/** The preset a style's colors are, if they're one of them. */
export function presetOf(style: SlideStyle): SlideStylePreset | undefined {
  return SLIDE_STYLE_PRESETS.find(
    (p) => p.style.background.toLowerCase() === style.background.toLowerCase() && p.style.text.toLowerCase() === style.text.toLowerCase(),
  );
}

/** The slides' look, as this browser last chose. */
export function useSlideStyle(): [SlideStyle, (style: SlideStyle) => void] {
  return useStoredState('chordpro.slideStyle', read);
}

/** A picture uploaded for the slides' background, kept in this browser (as a small JPEG data URL). */
export function useUploadedPicture(): [string | null, (picture: string | null) => void] {
  return useStoredState('chordpro.slidePicture', (stored) => (typeof stored === 'string' && stored.startsWith('data:image/') ? stored : null));
}
