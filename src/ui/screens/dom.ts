/** DOM building that only ever sets text, so data strings are never parsed as markup. */
export interface Props {
  class?: string;
  text?: string;
  /** Stable identity, used to keep focus across re-renders. */
  key?: string;
  disabled?: boolean;
  pressed?: boolean;
  onClick?: () => void;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: (Node | string | null | false)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.class) node.className = props.class;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.key) node.dataset.key = props.key;
  if (props.disabled) (node as HTMLButtonElement).disabled = true;
  if (props.pressed !== undefined) node.setAttribute('aria-pressed', String(props.pressed));
  if (node instanceof HTMLButtonElement) node.type = 'button';
  if (props.onClick) node.addEventListener('click', props.onClick);
  for (const child of children) if (child !== null && child !== false) node.append(child);
  return node;
}

export type Direction = 'up' | 'down' | 'left' | 'right';

/** The nearest control in a direction, by centre distance with sideways offset weighted more. */
export function neighbour(items: readonly HTMLElement[], from: HTMLElement, direction: Direction): HTMLElement | null {
  const centre = (e: HTMLElement) => {
    const r = e.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const a = centre(from);
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const item of items) {
    if (item === from) continue;
    const b = centre(item);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const along = direction === 'left' ? -dx : direction === 'right' ? dx : direction === 'up' ? -dy : dy;
    const across = direction === 'left' || direction === 'right' ? Math.abs(dy) : Math.abs(dx);
    if (along <= 1) continue;
    const score = along + across * 3;
    if (score < bestScore) {
      best = item;
      bestScore = score;
    }
  }
  return best;
}

export const GHOST_CLICK_MS = 500;

/**
 * A tap that revealed a screen still delivers its click afterwards, to whatever now lies under the
 * finger. Keyboard and gamepad activations report detail 0 and always pass.
 */
export const isGhostClick = (detail: number, sinceShownMs: number): boolean =>
  detail > 0 && sinceShownMs < GHOST_CLICK_MS;
