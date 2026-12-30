export type Child = Node | string | null | false;
export type Props = Record<string, string | boolean | ((event: Event) => void)>;

/** Builds an element. Text always goes in as text, never as markup. */
export function el(tag: string, props: Props = {}, ...children: Child[]): HTMLElement {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (typeof value === 'function') node.addEventListener(key, value);
    else if (typeof value === 'boolean') node.toggleAttribute(key, value);
    else if (key === 'tone') node.style.setProperty('--tone', value);
    else node.setAttribute(key, value);
  }
  for (const child of children) if (child !== null && child !== false) node.append(child);
  return node;
}
