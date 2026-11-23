// Copied from apps/work/src/phone/dom.ts (Cue): minimal DOM helpers. Text always goes through
// text nodes: channel and people names come from Slack and must never become markup.
type Attrs = Readonly<Record<string, string>>

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Node | string | null)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value)
  for (const child of children) if (child !== null) node.append(typeof child === 'string' ? document.createTextNode(child) : child)
  return node
}

export function button(label: string, onClick: () => void, kind: 'primary' | 'plain' = 'plain'): HTMLButtonElement {
  const b = el('button', { type: 'button', class: kind }, label)
  b.addEventListener('click', onClick)
  return b
}

export function link(label: string, href: string): HTMLAnchorElement {
  return el('a', { href, target: '_blank', rel: 'noopener', class: 'button primary' }, label)
}

export function section(title: string, ...children: (Node | string | null)[]): HTMLElement {
  return el('section', {}, el('h2', {}, title), ...children)
}

export function toggle(label: string, checked: boolean, disabled: boolean, onChange: (on: boolean) => void): HTMLLabelElement {
  const input = el('input', { type: 'checkbox', role: 'switch' })
  input.checked = checked
  input.disabled = disabled
  input.addEventListener('change', () => onChange(input.checked))
  return el('label', { class: `switch${disabled ? ' off' : ''}` }, input, el('span', {}, label))
}
