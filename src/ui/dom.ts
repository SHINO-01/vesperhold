/** Small DOM helpers. Text always goes in as text, never as HTML, because names and chat come from strangers. */
type Child = Node | string | number | null | undefined | false;
type Props = Partial<Record<string, string | number | boolean | ((e: Event) => void)>>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const k in props) {
    const v = props[k];
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') e.addEventListener(k, v);
    else if (k === 'class') e.className = String(v);
    else if (k === 'value' && 'value' in e) (e as unknown as HTMLInputElement).value = String(v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, String(v));
  }
  add(e, kids);
  return e;
}
export function add(e: Element, kids: (Child | Child[])[]): void {
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) e.append(typeof k === 'number' ? String(k) : k);
}
export const button = (label: string, run: () => void, cls = '', disabled = false): HTMLButtonElement =>
  h('button', { type: 'button', class: `btn ${cls}`, disabled, click: run }, label);
export function setText(e: Node, s: string): void {
  if (e.textContent !== s) e.textContent = s;
}
export function ago(t: number, now = Date.now()): string {
  const m = Math.max(0, Math.floor((now - t) / 60_000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const hours = Math.floor(m / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} days ago`;
}
