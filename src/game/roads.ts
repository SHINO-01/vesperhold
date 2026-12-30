/** How roads run and join, and how a timber deck is set out along one. Pure geometry, shared by the map and the mesh. */

export interface Pt { x: number; y: number }
/** One straight length of deck. `tx, ty` is the way it runs; the corners go round in order. */
export interface Bay { corners: Pt[]; tx: number; ty: number; from: Pt; to: Pt; mitreFrom: boolean; mitreTo: boolean }

/** Half the width of a deck, in metres. */
export const DECK = 1.75;
/** A track this close to an older road is drawn into it, and only leaves once it is well clear. */
const JOIN = 4.2;
const LEAVE = 7.5;

const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Averages a line over about four metres. The two ends stay where they are. */
export function ease(line: readonly Pt[]): Pt[] {
  const n = line.length;
  return line.map((_, i) => {
    const k = Math.min(5, i, n - 1 - i);
    let x = 0;
    let y = 0;
    for (let o = -k; o <= k; o++) {
      x += (line[i + o] as Pt).x;
      y += (line[i + o] as Pt).y;
    }
    return { x: x / (k * 2 + 1), y: y / (k * 2 + 1) };
  });
}

function straight(a: Pt, b: Pt): Pt[] {
  const n = Math.max(1, Math.ceil(dist(a, b) * 2));
  return Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }));
}

/**
 * Cuts a new road wherever it would run alongside an older one. What is left meets the older road
 * square on, so there is one road between two places and every meeting is a plain T.
 */
export function join(line: readonly Pt[], older: readonly (readonly Pt[])[]): Pt[][] {
  const nearest = (p: Pt): { d: number; at: Pt; road: number } => {
    let d = 1e9;
    let at = p;
    let road = -1;
    older.forEach((o, k) => {
      for (const q of o) {
        const e = dist(p, q);
        if (e < d) {
          d = e;
          at = q;
          road = k;
        }
      }
    });
    return { d, at, road };
  };
  const near = line.map(nearest);
  const out: Pt[][] = [];
  let piece: Pt[] = [];
  let on = (near[0]?.d ?? 99) < JOIN;
  let foot: { at: Pt; road: number } | null = on ? (near[0] as { at: Pt; road: number }) : null;
  const close = (end: { at: Pt; road: number } | null): void => {
    let part = piece;
    piece = [];
    if (end) {
      while (part.length > 0 && dist(part[part.length - 1] as Pt, end.at) < 5) part.pop();
      const last = part[part.length - 1];
      if (!last) return;
      const e = nearest(last);
      part = [...part, ...straight(last, e.at).slice(1)];
      // A short loop that leaves a road and comes straight back to it goes nowhere.
      if (foot && foot.road === e.road && part.length < 40) return;
    }
    if (part.length > 6) out.push(part);
  };
  line.forEach((p, i) => {
    const q = near[i] as { d: number; at: Pt; road: number };
    if (on) {
      if (foot && q.d < LEAVE && q.road !== foot.road) {
        // Two older roads run close together here. Bridge them, so the way through is never lost.
        if (dist(foot.at, q.at) > 1 && dist(foot.at, q.at) < 12) out.push(straight(foot.at, q.at));
      }
      if (q.d < LEAVE) {
        foot = { at: q.at, road: q.road };
        return;
      }
      on = false;
      foot = { at: q.at, road: q.road };
      piece = straight(q.at, p);
      return;
    }
    if (q.d < JOIN && i > 8) {
      close(q);
      on = true;
      foot = { at: q.at, road: q.road };
      return;
    }
    piece.push(p);
  });
  const end = line[line.length - 1];
  if (!on) close(null);
  else if (end && foot && dist(foot.at, end) > 1.5) out.push(straight(foot.at, end));
  return out;
}

/** Drops the points a line can do without, until no bend is too tight to build. */
export function corners(line: readonly Pt[]): Pt[] {
  const keep = (a: number, b: number): number[] => {
    const p = line[a] as Pt;
    const q = line[b] as Pt;
    const l = dist(p, q) || 1;
    let far = 0.55;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const r = line[i] as Pt;
      const d = Math.abs((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)) / l;
      if (d > far) {
        far = d;
        at = i;
      }
    }
    return at < 0 ? [] : [...keep(a, at), at, ...keep(at, b)];
  };
  const v = [0, ...keep(0, line.length - 1), line.length - 1].map((i) => line[i] as Pt);
  const bend = (i: number): number => {
    const [a, b, c] = [v[i - 1], v[i], v[i + 1]];
    if (!a || !b || !c) return 0;
    const t = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
    return Math.abs(Math.atan2(Math.sin(t), Math.cos(t)));
  };
  for (;;) {
    let bad = -1;
    for (let i = 0; i + 1 < v.length && bad < 0; i++) {
      const need = DECK * (Math.tan(Math.min(1.4, bend(i) / 2)) + Math.tan(Math.min(1.4, bend(i + 1) / 2))) + 1.4;
      if (dist(v[i] as Pt, v[i + 1] as Pt) < need) bad = i;
    }
    if (bad < 0 || v.length < 3) return v;
    // Of the two ends of the cramped length, give up the one that matters less to the shape.
    const cost = (i: number): number => (i <= 0 || i >= v.length - 1 ? 1e9 : bend(i));
    v.splice(cost(bad) <= cost(bad + 1) ? bad : bad + 1, 1);
  }
}

/** Straight bays along a run of corners, mitred together at each bend. */
export function bays(v: readonly Pt[], half = DECK): Bay[] {
  const way = v.slice(1).map((q, i) => {
    const p = v[i] as Pt;
    const l = dist(p, q) || 1;
    return { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
  });
  /** Where the edges cross at corner `i`: half the mitre line. */
  const mitre = (i: number): Pt => {
    const a = way[i - 1] ?? (way[i] as Pt);
    const b = way[i] ?? (way[i - 1] as Pt);
    const l = Math.hypot(a.x + b.x, a.y + b.y) || 1;
    const nx = -(a.y + b.y) / l;
    const ny = (a.x + b.x) / l;
    const k = half / Math.max(0.35, nx * -a.y + ny * a.x);
    return { x: nx * k, y: ny * k };
  };
  return way.map((t, i) => {
    const p = v[i] as Pt;
    const q = v[i + 1] as Pt;
    const m = mitre(i);
    const n = mitre(i + 1);
    return {
      corners: [{ x: p.x - m.x, y: p.y - m.y }, { x: q.x - n.x, y: q.y - n.y }, { x: q.x + n.x, y: q.y + n.y }, { x: p.x + m.x, y: p.y + m.y }],
      tx: t.x, ty: t.y, from: p, to: q, mitreFrom: i > 0, mitreTo: i < way.length - 1,
    };
  });
}

/** How far inside a bay a point lies. Negative outside. */
export function inset(b: Bay, x: number, y: number): number {
  let d = 1e9;
  for (let i = 0; i < 4; i++) {
    const p = b.corners[i] as Pt;
    const q = b.corners[(i + 1) % 4] as Pt;
    const l = dist(p, q) || 1;
    d = Math.min(d, ((q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x)) / l);
  }
  return d;
}

/** The part of a convex shape on the left of the line from p to q, or on the right of it. */
export function clip(shape: readonly Pt[], p: Pt, q: Pt, left: boolean, shift = 0): Pt[] {
  const l = dist(p, q) || 1;
  const side = (r: Pt): number => (((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)) / l) * (left ? 1 : -1) - shift;
  const out: Pt[] = [];
  shape.forEach((a, i) => {
    const b = shape[(i + 1) % shape.length] as Pt;
    const da = side(a);
    const db = side(b);
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) out.push({ x: a.x + ((b.x - a.x) * da) / (da - db), y: a.y + ((b.y - a.y) * da) / (da - db) });
  });
  return out;
}
export function area(s: readonly Pt[]): number {
  let a = 0;
  s.forEach((p, i) => {
    const q = s[(i + 1) % s.length] as Pt;
    a += p.x * q.y - q.x * p.y;
  });
  return a / 2;
}
/** A convex shape less a bay, in convex pieces. `gap` leaves a joint between them. */
export function outside(shape: readonly Pt[], b: Bay, gap: number): Pt[][] {
  const out: Pt[][] = [];
  let rest: Pt[] = [...shape];
  for (let i = 0; i < 4 && rest.length > 2; i++) {
    const p = b.corners[i] as Pt;
    const q = b.corners[(i + 1) % 4] as Pt;
    const off = clip(rest, p, q, false, gap);
    if (off.length > 2) out.push(off);
    rest = clip(rest, p, q, true, -gap);
  }
  // Nothing shared: leave the shape whole.
  return rest.length < 3 || Math.abs(area(rest)) < 1e-4 ? [[...shape]] : out;
}
