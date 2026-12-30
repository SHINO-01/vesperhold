/** The MessagePack subset the Go server contract uses: nil, bool, numbers, strings, binary, arrays, string-keyed maps. */
export type Packable = null | boolean | number | string | Uint8Array | readonly Packable[] | { readonly [k: string]: Packable | undefined };

const enc = new TextEncoder();
const dec = new TextDecoder();

export function pack(v: Packable): Uint8Array<ArrayBuffer> {
  const out: number[] = [];
  const u16 = (n: number): void => void out.push((n >> 8) & 255, n & 255);
  const u32 = (n: number): void => void out.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
  const put = (b: Uint8Array): void => {
    for (const x of b) out.push(x);
  };
  const write = (x: Packable): void => {
    if (x === null) out.push(0xc0);
    else if (typeof x === 'boolean') out.push(x ? 0xc3 : 0xc2);
    else if (typeof x === 'number') {
      if (Number.isInteger(x) && x >= 0 && x < 128) out.push(x);
      else if (Number.isInteger(x) && x < 0 && x >= -32) out.push(x & 255);
      else if (Number.isInteger(x) && x >= 0 && x <= 0xffffffff) {
        if (x < 256) out.push(0xcc, x);
        else if (x < 65536) { out.push(0xcd); u16(x); }
        else { out.push(0xce); u32(x); }
      } else {
        const d = new DataView(new ArrayBuffer(8));
        d.setFloat64(0, x);
        out.push(0xcb);
        put(new Uint8Array(d.buffer));
      }
    } else if (typeof x === 'string') {
      const b = enc.encode(x);
      if (b.length < 32) out.push(0xa0 | b.length);
      else if (b.length < 256) out.push(0xd9, b.length);
      else if (b.length < 65536) { out.push(0xda); u16(b.length); }
      else { out.push(0xdb); u32(b.length); }
      put(b);
    } else if (x instanceof Uint8Array) {
      if (x.length < 256) out.push(0xc4, x.length);
      else if (x.length < 65536) { out.push(0xc5); u16(x.length); }
      else { out.push(0xc6); u32(x.length); }
      put(x);
    } else if (isList(x)) {
      if (x.length < 16) out.push(0x90 | x.length);
      else if (x.length < 65536) { out.push(0xdc); u16(x.length); }
      else { out.push(0xdd); u32(x.length); }
      for (const i of x) write(i);
    } else {
      const keys = Object.keys(x).filter((k) => x[k] !== undefined);
      if (keys.length < 16) out.push(0x80 | keys.length);
      else { out.push(0xde); u16(keys.length); }
      for (const k of keys) {
        write(k);
        write(x[k] as Packable);
      }
    }
  };
  write(v);
  return new Uint8Array(out);
}
const isList = (v: Packable): v is readonly Packable[] => Array.isArray(v);

export function unpack(bytes: Uint8Array): unknown {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let o = 0;
  const take = (n: number): Uint8Array => {
    if (o + n > bytes.length) throw new Error('MessagePack data ends early');
    const s = bytes.subarray(o, o + n);
    o += n;
    return s;
  };
  const num = (n: number, read: (at: number) => number): number => {
    const at = o;
    take(n);
    return read(at);
  };
  const u8 = (): number => num(1, (a) => v.getUint8(a));
  const u16 = (): number => num(2, (a) => v.getUint16(a));
  const u32 = (): number => num(4, (a) => v.getUint32(a));
  const list = (n: number, depth: number): unknown[] => {
    const a: unknown[] = [];
    for (let i = 0; i < n; i++) a.push(read(depth + 1));
    return a;
  };
  const map = (n: number, depth: number): Record<string, unknown> => {
    const m = Object.create(null) as Record<string, unknown>;
    for (let i = 0; i < n; i++) {
      const k = read(depth + 1);
      if (typeof k !== 'string') throw new Error('MessagePack map keys must be strings');
      m[k] = read(depth + 1);
    }
    return m;
  };
  const read = (depth: number): unknown => {
    if (depth > 24) throw new Error('MessagePack data is nested too deeply');
    const t = u8();
    if (t < 0x80) return t;
    if (t < 0x90) return map(t & 15, depth);
    if (t < 0xa0) return list(t & 15, depth);
    if (t < 0xc0) return dec.decode(take(t & 31));
    if (t >= 0xe0) return t - 256;
    switch (t) {
      case 0xc0: return null;
      case 0xc2: return false;
      case 0xc3: return true;
      case 0xc4: return take(u8()).slice();
      case 0xc5: return take(u16()).slice();
      case 0xc6: return take(u32()).slice();
      case 0xca: return num(4, (a) => v.getFloat32(a));
      case 0xcb: return num(8, (a) => v.getFloat64(a));
      case 0xcc: return u8();
      case 0xcd: return u16();
      case 0xce: return u32();
      case 0xd0: return num(1, (a) => v.getInt8(a));
      case 0xd1: return num(2, (a) => v.getInt16(a));
      case 0xd2: return num(4, (a) => v.getInt32(a));
      case 0xd9: return dec.decode(take(u8()));
      case 0xda: return dec.decode(take(u16()));
      case 0xdb: return dec.decode(take(u32()));
      case 0xdc: return list(u16(), depth);
      case 0xdd: return list(u32(), depth);
      case 0xde: return map(u16(), depth);
      default: throw new Error(`Unsupported MessagePack type 0x${t.toString(16)}`);
    }
  };
  const out = read(0);
  if (o !== bytes.length) throw new Error('MessagePack data has trailing bytes');
  return out;
}
