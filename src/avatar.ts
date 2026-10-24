// avatar.ts — the face on your mallet and on the game-over card: your 2D Bitmoji when Snapchat
// gives one, otherwise Rookie, an original fallback character. The 2D Bitmoji is a square image:
// it is ALWAYS drawn whole (contain-fit), never zoomed or cropped.

/** Rookie: an original sporty kid in a sweatband, framed like a 2D Bitmoji (head and shoulders). */
export function rookieSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <path d="M16 100 Q18 76 50 72 Q82 76 84 100Z" fill="#2a63c9"/>
  <path d="M38 74 Q50 84 62 74 L60 72 Q50 78 40 72Z" fill="#ffffff"/>
  <rect x="43" y="62" width="14" height="13" rx="5" fill="#d99b74"/>
  <ellipse cx="50" cy="45" rx="25" ry="27" fill="#eab28c"/>
  <path d="M25 40 Q24 14 50 13 Q77 13 76 40 Q70 30 62 27 Q60 33 52 30 Q44 34 38 28 Q32 33 25 40Z" fill="#3b2416"/>
  <rect x="25" y="31" width="51" height="8" rx="4" fill="#ffd23f"/>
  <rect x="25" y="34" width="51" height="2.2" fill="#f2a900"/>
  <circle cx="40.5" cy="47" r="3.6" fill="#23262e"/><circle cx="59.5" cy="47" r="3.6" fill="#23262e"/>
  <circle cx="41.7" cy="45.8" r="1.2" fill="#fff"/><circle cx="60.7" cy="45.8" r="1.2" fill="#fff"/>
  <path d="M35 41 Q40.5 38.5 45 41" stroke="#3b2416" stroke-width="2.4" fill="none" stroke-linecap="round"/>
  <path d="M55 41 Q59.5 38.5 65 41" stroke="#3b2416" stroke-width="2.4" fill="none" stroke-linecap="round"/>
  <ellipse cx="33" cy="55" rx="4.5" ry="2.6" fill="#ff8f8f" opacity=".5"/><ellipse cx="67" cy="55" rx="4.5" ry="2.6" fill="#ff8f8f" opacity=".5"/>
  <path d="M41 56 Q50 65 59 56" stroke="#7a3a2a" stroke-width="3" fill="#fff" stroke-linecap="round" stroke-linejoin="round"/>
  <ellipse cx="24.5" cy="48" rx="3.5" ry="5" fill="#e0a580"/><ellipse cx="75.5" cy="48" rx="3.5" ry="5" fill="#e0a580"/>
</svg>`;
}

/** Test builds on desktop: a stand-in "Bitmoji" with an opaque square background, so a crop shows. */
export function standInSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#7fb8ff"/><rect x="2" y="2" width="96" height="96" fill="none" stroke="#ff2d55" stroke-width="4"/><circle cx="50" cy="44" r="24" fill="#f1c27d"/><path d="M26 40 Q50 8 74 40 Q62 26 50 28 Q38 26 26 40" fill="#4a2c1a"/><circle cx="41" cy="45" r="3" fill="#222"/><circle cx="59" cy="45" r="3" fill="#222"/><path d="M41 55 Q50 62 59 55" stroke="#222" stroke-width="3" fill="none"/><path d="M18 100 Q22 74 50 72 Q78 74 82 100Z" fill="#ffd23f"/></svg>`;
}

export function svgImage(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(img);
    img.src = "data:image/svg+xml," + encodeURIComponent(svg);
  });
}

/**
 * Draws the WHOLE image inside a size x size box centred on (cx, cy): contain-fit, never cropped.
 * Returns the drawn rectangle (tests check it).
 */
export function drawContain(c: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, cx: number, cy: number, size: number): { x: number; y: number; w: number; h: number } {
  const iw = (img as HTMLImageElement).naturalWidth || img.width || 1;
  const ih = (img as HTMLImageElement).naturalHeight || img.height || 1;
  const k = Math.min(size / iw, size / ih);
  const w = iw * k;
  const h = ih * k;
  const r = { x: cx - w / 2, y: cy - h / 2, w, h };
  c.drawImage(img, r.x, r.y, r.w, r.h);
  return r;
}
