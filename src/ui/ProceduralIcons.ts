/** Every icon, seal and ornament in the interface, drawn as inline SVG. No image files. */
import { hashString, mulberry32 } from '../engine/Prng.ts';
import { FACTIONS, type FactionId } from '../game/content/factions.ts';

const NS = 'http://www.w3.org/2000/svg';

/**
 * 24-unit glyphs. Each entry is a list of paths; a leading letter picks the treatment:
 * `s` strokes in the current colour, `f` fills in it, `t` fills in the tint, `d` fills in the dark tint.
 */
type Glyph = { tint?: string; dark?: string; p: readonly string[] };
const G: Record<string, Glyph> = {
  /* flora */
  bloom: { tint: '#9fb98a', dark: '#6b7f5c', p: ['tM12 4c2 2 2 4 0 6-2-2-2-4 0-6z', 'tM5 8c3 0 5 1 6 4-3 0-5-1-6-4z', 'tM19 8c-3 0-5 1-6 4 3 0 5-1 6-4z', 'dM12 10a2 2 0 100 4 2 2 0 000-4z', 's M12 14v7M12 18c-2 0-3-1-4-2'] },
  thistle: { tint: '#a34a42', dark: '#5a6b45', p: ['tM8 9l1-5 2 3 1-4 1 4 2-3 1 5z', 'dM8 9h8l-1 4H9z', 's M12 13v8M12 17l-4-2M12 19l4-3'] },
  moss: { tint: '#7d8d5a', dark: '#c0b27e', p: ['tM3 19c1-5 4-7 6-6 1-4 6-4 7 0 3-1 5 2 5 6z', 'dM9 11a1 1 0 100-2 1 1 0 000 2zM14 9a1 1 0 100-2 1 1 0 000 2z', 's M9 13v-2M14 12V9'] },
  berry: { tint: '#4b4162', p: ['tM8 12a3 3 0 100 6 3 3 0 000-6zM16 11a3 3 0 100 6 3 3 0 000-6zM12 15a3 3 0 100 6 3 3 0 000-6z', 's M8 12l4-8 4 7M12 4v11M12 4l4-1'] },
  fern: { tint: '#b7bfa8', p: ['s M12 22C12 14 13 8 17 3', 'tM13 9l-6-1 5 4zM12 13l-7 0 6 3zM12 17l-6 2 6 1zM14 9l6 1-6 2zM13 13l6 2-6 1z'] },
  sap: { tint: '#b98f4e', p: ['tM12 4c4 5 5 7 5 10a5 5 0 01-10 0c0-3 1-5 5-10z', 's M10 15c0 1 1 2 2 2'] },
  cap: { tint: '#c5663a', dark: '#c9b48e', p: ['tM3 13c0-6 5-9 9-9s9 3 9 9z', 'dM10 13h4l1 8H9z', 's M8 9l1 1M13 7l1 1M17 10l0 0'] },
  clover: { tint: '#7f9a62', p: ['tM12 11c-4-1-5-6-2-7 2 0 2 3 2 7zM12 11c4-1 5-6 2-7-2 0-2 3-2 7zM12 12c-4 1-7-2-6-4 1-2 4 0 6 4zM12 12c4 1 7-2 6-4-1-2-4 0-6 4z', 's M12 12c0 4 0 7-2 9'] },
  reed: { tint: '#a98c5b', p: ['s M7 22V9M12 22V6M17 22V10M12 14l5-4', 'tM6 3h2v7H6zM11 2h2v7h-2zM16 5h2v7h-2z'] },
  vine: { tint: '#4f4a48', p: ['s M6 22c-1-8 10-6 8-12-1-4-7-2-6 1M14 10c3-1 4-4 3-7', 'tM9 16l-4-2 3 4zM14 12l5 1-4 2z'] },
  /* brews */
  flask: { tint: '#8fa7a4', p: ['tM8 13h8l2 5c0 2-1 3-3 3H9c-2 0-3-1-3-3z', 's M9 3h6M10 3v6l-4 9c0 2 1 3 3 3h6c2 0 3-1 3-3l-4-9V3'] },
  ink: { tint: '#2c2633', p: ['tM6 11h12v9H6z', 's M9 7h6v4H9zM6 11h12v9H6zM14 7l5-5'] },
  grease: { tint: '#9b9678', p: ['tM5 11h14v7c0 2-14 2-14 0z', 's M4 8h16v3H4zM5 11v7c0 2 14 2 14 0v-7'] },
  incense: { tint: '#b1563a', p: ['tM8 16h8l-1 5H9z', 's M12 16v-6M12 10c-3-2 3-4 0-7M15 12c-2-2 2-3 0-5'] },
  tongue: { tint: '#a45550', p: ['tM8 11h8v5a4 4 0 01-8 0z', 's M4 9c4-3 12-3 16 0-4 3-12 3-16 0zM12 11v6'] },
  blight: { tint: '#5e6b3f', p: ['tM7 12h10v8H7z', 's M9 3h6v5l3 4v9H6v-9l3-4zM10 14l4 4M14 14l-4 4'] },
  /* parts */
  lard: { tint: '#d2c19b', p: ['tM4 14c0-5 5-8 9-7 5 0 8 4 7 8-1 5-16 5-16-1z', 's M8 13c2-2 5-2 7 0'] },
  hide: { tint: '#7d5b43', p: ['tM5 4l4 2h6l4-2-1 6 2 9-5-2-3 4-3-4-5 2 2-9z'] },
  bile: { tint: '#8a8a3c', p: ['tM7 11h10v9H7z', 's M9 3h6v4H9zM7 9h10v12H7zM10 14h0M13 17h0'] },
  fish: { tint: '#7f8a86', p: ['tM3 12c4-6 11-6 14 0-3 6-10 6-14 0zM16 12l5-4v8z', 'f M7 11a1 1 0 100 1z'] },
  beetle: { tint: '#3a4350', p: ['tM12 7c5 0 6 5 5 9-1 3-3 5-5 5s-4-2-5-5c-1-4 0-9 5-9z', 's M12 8v13M7 12l-4-2M7 16l-4 2M17 12l4-2M17 16l4 2M10 7L8 3M14 7l2-4'] },
  ash: { tint: '#8b8684', p: ['tM3 19c3-5 5-4 8-8 3 4 6 3 10 8z', 'f M8 8h1v1H8zM14 5h1v1h-1zM17 9h1v1h-1z'] },
  antler: { p: ['s M12 22c0-6-1-9-5-12M7 10V4M7 10L3 8M9 13l-5 1M12 18c1-6 3-9 6-10M18 8V3M18 8l3-1'] },
  capsule: { tint: '#a08a5c', p: ['tM8 6h8v12H8z', 's M8 6c0-3 8-3 8 0v12c0 3-8 3-8 0zM8 9h8M8 15h8'] },
  dust: { tint: '#d6bd7e', p: ['tM6 20c1-3 3-4 6-4s5 1 6 4z', 'f M12 12h1v1h-1zM9 9h1v1H9zM15 8h1v1h-1zM12 4h1v1h-1zM7 13h1v1H7zM17 12h1v1h-1z'] },
  bat: { tint: '#5b4c4a', p: ['tM7 21c-3-6-2-13 4-18 5 4 8 11 5 18-3-2-6-2-9 0z', 's M11 8c-2 3-2 7-1 10'] },
  scale: { tint: '#7d3f33', p: ['tM12 3c5 2 7 6 7 10 0 4-3 7-7 9-4-2-7-5-7-9 0-4 2-8 7-10z', 's M12 6v13M8 10l4 3 4-3M8 14l4 3 4-3'] },
  bone: { tint: '#cfc3a4', p: ['tM5 5a2 2 0 013-1 2 2 0 011 3l8 8a2 2 0 013 1 2 2 0 01-2 3 2 2 0 01-3 2 2 2 0 01-1-3L6 10a2 2 0 01-3-1 2 2 0 012-4z'] },
  salt: { tint: '#d8d3c4', p: ['tM12 3l4 7-4 4-4-4zM6 13l4 3-1 5-6-2zM18 12l3 6-6 3-1-5z'] },
  plate: { tint: '#77706a', p: ['tM6 4l6 2 6-2v9c0 4-3 6-6 8-3-2-6-4-6-8z', 's M12 6v14M8 9l2 1M9 14l1 1'] },
  sigil: { tint: '#6f628c', p: ['tM12 3a9 9 0 100 18 9 9 0 000-18z', 's M7 8l10 9M12 7v4M12 14v3'] },
  /* goods */
  crate: { tint: '#8c6b45', p: ['tM4 6h16v13H4z', 's M4 6h16v13H4zM4 10h16M4 15h16M8 6v13M16 6v13'] },
  spike: { tint: '#b99a56', p: ['tM10 3h4l1 9-3 10-3-10z', 's M7 6h10M8 9h8'] },
  linen: { tint: '#cdbf9f', p: ['tM4 9c0-3 4-4 8-4s8 1 8 4v6c0 3-4 4-8 4s-8-1-8-4z', 's M4 9c0 3 16 3 16 0M9 14h5M11.500 11.500v5'] },
  page: { tint: '#cdbf9f', p: ['tM5 3h11l3 3v15H5z', 's M8 8h8M8 12h3M14 12h2M8 16h8', 'f M8 11h7v2H8z'] },
  /* skills */
  strike: { p: ['s M5 19L18 6M18 6l1-3-3 1M7 14l3 3M5 19l2-2'] },
  shield: { tint: '#6d747a', p: ['tM12 3l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6z', 's M12 3v19M4 10h16'] },
  cleave: { p: ['s M4 16C7 6 15 3 21 5M7 18c2-6 7-9 12-9', 'f M19 3l3 2-3 2z'] },
  siphon: { tint: '#6d5fa0', p: ['tM12 9a3 3 0 100 6 3 3 0 000-6z', 's M12 3c6 0 9 4 9 9M12 21c-6 0-9-4-9-9M18 6l1 4M6 18l-1-4'] },
  flare: { tint: '#c5663a', p: ['tM12 3c1 5 6 6 5 12-1 4-3 6-5 6s-5-2-5-6c0-3 2-4 2-7 2 1 3 2 3-5z', 's M12 20c-2 0-2-4 0-6 2 2 2 6 0 6z'] },
  anchor: { p: ['s M12 6v15M12 6a2 2 0 100-4 2 2 0 000 4zM7 10h10M4 14c0 4 4 7 8 7s8-3 8-7M4 14l-1 3M20 14l1 3'] },
  snare: { p: ['s M4 20c2-8 14-8 16-16M4 4c2 8 14 8 16 16M8 10l-2 2M15 13l3 1M10 14l-1 3M14 9l1-3'] },
  poultice: { tint: '#8b9a62', p: ['tM6 11c0-3 12-3 12 0v7c0 3-12 3-12 0z', 's M12 12v6M9 15h6M9 8c1-3 5-3 6 0'] },
  hex: { tint: '#cfcabb', p: ['s M12 3l8 5v8l-8 5-8-5V8z', 'tM12 8l3 4-3 4-3-4z'] },
  whistle: { tint: '#a08a5c', p: ['tM3 10h11a5 5 0 11-5 5v-1H3z', 's M16 6l2-3M19 8l3-2'] },
  caltrop: { p: ['s M12 12V3M12 12l-8 6M12 12l8 6M12 12l3-2', 'f M12 2l1 3h-2zM3 19l1-3 2 2zM21 19l-1-3-2 2z'] },
  lantern: { tint: '#d9a24a', p: ['tM8 9h8v9H8z', 's M8 9h8v9H8zM7 20h10M9 9l1-3h4l1 3M12 6V3M12 12v3'] },
  /* interface */
  pack: { p: ['s M6 9c0-3 2-5 6-5s6 2 6 5v11H6zM9 4V2h6v2M6 13h12M10 13v3h4v-3'] },
  cauldron: { p: ['s M4 10h16M5 10c0 6 2 9 7 9s7-3 7-9M7 19l-1 3M17 19l1 3M9 6c-1-1 1-2 0-4M14 6c-1-1 1-2 0-4'] },
  book: { p: ['s M12 6c-2-2-5-2-9-2v14c4 0 7 0 9 2 2-2 5-2 9-2V4c-4 0-7 0-9 2zM12 6v14M6 8h3M6 11h3M15 8h3'] },
  map: { p: ['s M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14'] },
  gear: { p: ['s M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3'] },
  hand: { p: ['s M8 12V5a1.500 1.500 0 013 0v5M11 10V4a1.500 1.500 0 013 0v6M14 10V6a1.500 1.500 0 013 0v8c0 5-2 7-5 7s-5-1-7-5l-2-4c1-1 3-1 5 2'] },
  crouch: { p: ['s M14 5a2 2 0 100-4 2 2 0 000 4zM14 7l-6 3 1 5 5 1-1 6M8 10l-3 4M15 9l4 3M9 15l-4 6'] },
  run: { p: ['s M15 5a2 2 0 100-4 2 2 0 000 4zM14 7l-4 5 4 3v7M10 12l-3 6-4 1M14 8l3 4h4M12 7L8 8l-2 3'] },
  chat: { p: ['s M4 5h16v11h-9l-4 4v-4H4zM8 9h8M8 12h5'] },
  lute: { tint: '#8c6b45', p: ['tM9 12c4 0 6 3 5 6s-5 4-8 2-2-8 3-8z', 's M13 13l6-8M17 3l4 4M8 16l2 2'] },
  mask: { p: ['s M4 5c5 2 11 2 16 0 0 8-2 15-8 16C6 20 4 13 4 5zM8 11c1-1 2-1 3 0M13 11c1-1 2-1 3 0M9 16c2 1 4 1 6 0'] },
  close: { p: ['s M5 5l14 14M19 5L5 19'] },
  peers: { p: ['s M8 11a3 3 0 100-6 3 3 0 000 6zM16 11a3 3 0 100-6 3 3 0 000 6zM2 20c0-4 3-6 6-6s6 2 6 6M14 14c4-1 8 1 8 6'] },
  /* sigils */
  tower: { p: ['s M7 21V9H5V4h3v2h2V4h4v2h2V4h3v5h-2v12zM10 21v-5a2 2 0 014 0v5'] },
  eye: { p: ['s M2 12c5-7 15-7 20 0-5 7-15 7-20 0zM12 9a3 3 0 100 6 3 3 0 000-6zM12 2v3M6 3l1 3M18 3l-1 3'] },
  thorn: { p: ['s M12 22V3M12 8c-4 0-6-2-6-5M12 13c4 0 6-2 6-5M12 18c-4 0-6-2-6-5M8 9l-3 1M16 14l3 1'] },
  wyrm: { p: ['s M4 18c4 3 9 1 8-3s-6-4-5-8 7-5 11-2l3-1-1 4c-3 2-6 0-8 1s-1 3 2 4 5 5 2 8M17 6h0'] },
  coin: { p: ['s M12 3a9 9 0 100 18 9 9 0 000-18zM12 6a6 6 0 100 12 6 6 0 000-12zM10 9h4v6h-4z'] },
  quill: { p: ['s M4 21C6 12 12 5 20 3c0 7-5 12-12 13M4 21l6-8M13 8l3 3'] },
};

const el = (tag: string, attrs: Record<string, string>): SVGElement => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k] as string);
  return e;
};

export function icon(name: string, size = 24, label = ''): SVGSVGElement {
  const g = G[name] ?? (G['page'] as Glyph);
  const svg = el('svg', { viewBox: '0 0 24 24', width: String(size), height: String(size), class: 'ico' }) as SVGSVGElement;
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else svg.setAttribute('aria-hidden', 'true');
  for (const p of g.p) {
    const mode = p[0];
    const d = p.slice(1).trim();
    if (mode === 's') svg.append(el('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    else svg.append(el('path', { d, fill: mode === 't' ? g.tint ?? 'currentColor' : mode === 'd' ? g.dark ?? 'currentColor' : 'currentColor' }));
  }
  return svg;
}

/** A blob of wax, pressed by hand: no two factions pour alike, but each always pours the same. */
export function waxSeal(f: FactionId, size = 56): SVGSVGElement {
  const def = FACTIONS[f];
  const rng = mulberry32(hashString(`wax:${f}`));
  const n = 14;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = 25 + rng() * 5 + (rng() > 0.82 ? 4 : 0);
    pts.push([32 + Math.cos(a) * r, 32 + Math.sin(a) * r]);
  }
  const mid = (a: [number, number], b: [number, number]): string => `${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`;
  let d = `M${mid(pts[n - 1] as [number, number], pts[0] as [number, number])}`;
  for (let i = 0; i < n; i++) {
    const p = pts[i] as [number, number];
    d += `Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${mid(p, pts[(i + 1) % n] as [number, number])}`;
  }
  const svg = el('svg', { viewBox: '0 0 64 64', width: String(size), height: String(size), role: 'img', 'aria-label': `Seal of ${def.name}` }) as SVGSVGElement;
  svg.append(
    el('path', { d, fill: '#000', opacity: '0.3', transform: 'translate(1.5 2.5)' }),
    el('path', { d, fill: def.ink }),
    el('path', { d, fill: 'none', stroke: '#fff', 'stroke-opacity': '0.16', 'stroke-width': '2', transform: 'translate(32 32) scale(.93) translate(-32.6 -32.8)' }),
    el('circle', { cx: '32', cy: '32', r: '20', fill: '#000', opacity: '0.14' }),
    el('circle', { cx: '32', cy: '32', r: '20', fill: 'none', stroke: '#000', 'stroke-opacity': '0.3', 'stroke-width': '1.4' }),
  );
  const sig = G[def.sigil] as Glyph;
  for (const [dx, dy, color, op] of [[0.7, 0.9, '#fff', '0.22'], [0, 0, '#000', '0.55']] as const) {
    const g = el('g', { transform: `translate(${17 + dx} ${17 + dy}) scale(1.25)`, opacity: op });
    for (const p of sig.p) g.append(el('path', { d: p.slice(1).trim(), fill: 'none', stroke: color, 'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    svg.append(g);
  }
  return svg;
}

export function compassRose(size = 90): SVGSVGElement {
  const svg = el('svg', { viewBox: '-50 -50 100 100', width: String(size), height: String(size), 'aria-hidden': 'true' }) as SVGSVGElement;
  svg.append(el('circle', { r: '30', fill: 'none', stroke: 'currentColor', 'stroke-width': '0.8' }), el('circle', { r: '27.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '0.4' }));
  for (let i = 0; i < 8; i++) {
    const long = i % 2 === 0;
    const l = long ? 40 : 24;
    const g = el('g', { transform: `rotate(${i * 45})` });
    g.append(
      el('path', { d: `M0 ${-l}L${long ? 5 : 3.4} ${long ? -5 : -3.4}L0 0z`, fill: 'currentColor' }),
      el('path', { d: `M0 ${-l}L${long ? -5 : -3.4} ${long ? -5 : -3.4}L0 0z`, fill: 'none', stroke: 'currentColor', 'stroke-width': '0.8' }),
    );
    svg.append(g);
  }
  const n = el('text', { y: '-42', 'text-anchor': 'middle', 'font-size': '9', fill: 'currentColor', 'font-family': 'Georgia, serif' });
  n.textContent = 'N';
  svg.append(n);
  return svg;
}
export const iconNames = (): string[] => Object.keys(G);
