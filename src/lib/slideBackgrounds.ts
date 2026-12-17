/** A picture behind the slides' words, drawn here rather than loaded: soft blooms of color. */
export interface SlideBackground {
  id: string;
  name: string;
  /** The words' color that reads best over it. */
  text: string;
  /** As a CSS background-image. */
  css: string;
}

function blooms(base: string, [a, b, c]: [string, string, string]): string {
  return [
    `radial-gradient(ellipse 60% 70% at 18% 28%, ${a} 0%, transparent 70%)`,
    `radial-gradient(ellipse 55% 60% at 82% 22%, ${b} 0%, transparent 70%)`,
    `radial-gradient(ellipse 70% 60% at 62% 88%, ${c} 0%, transparent 70%)`,
    `linear-gradient(${base}, ${base})`,
  ].join(', ');
}

export const SLIDE_BACKGROUNDS: SlideBackground[] = [
  { id: 'dawn', name: 'Dawn', text: '#ffffff', css: blooms('#1d1330', ['#c2410c', '#7c3aed', '#be185d']) },
  { id: 'ocean', name: 'Ocean', text: '#ffffff', css: blooms('#071a2b', ['#0e7490', '#1d4ed8', '#0f766e']) },
  { id: 'forest', name: 'Forest', text: '#ffffff', css: blooms('#0b1f14', ['#166534', '#3f6212', '#065f46']) },
  { id: 'ember', name: 'Ember', text: '#ffffff', css: blooms('#1f0a0a', ['#b91c1c', '#c2410c', '#78350f']) },
  { id: 'dusk', name: 'Dusk', text: '#ffffff', css: blooms('#120d26', ['#6d28d9', '#be185d', '#1e3a8a']) },
  { id: 'sky', name: 'Morning sky', text: '#111111', css: blooms('#e0f2fe', ['#93c5fd', '#fbcfe8', '#fde68a']) },
];

/** How a style names its picture: one of SLIDE_BACKGROUNDS, or the one uploaded in this browser. */
export const builtInImage = (id: string) => `builtin:${id}`;
export const UPLOADED_IMAGE = 'upload';

/** The picture a style names, as a CSS background-image, or undefined for none (or an uploaded
 * one that's gone). */
export function backdropOf(image: string | undefined, uploaded: string | null): string | undefined {
  if (!image) return undefined;
  if (image === UPLOADED_IMAGE) return uploaded ? `url("${uploaded}")` : undefined;
  return SLIDE_BACKGROUNDS.find((b) => builtInImage(b.id) === image)?.css;
}

/**
 * A picture file made small enough to keep in the browser: cropped to fill a 16:9 slide and saved
 * as a JPEG 1280 wide. It's shown blurred, so that's plenty.
 */
export async function shrinkPicture(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const width = 1280;
  const height = 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  const scale = Math.max(width / bitmap.width, height / bitmap.height);
  const w = bitmap.width * scale;
  const h = bitmap.height * scale;
  ctx.drawImage(bitmap, (width - w) / 2, (height - h) / 2, w, h);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.8);
}
