// Minimal DOM builder. h('div.card.big', { onclick }, [children]).

type Child = Node | string | number | null | undefined | false;
type Props = Partial<Record<string, unknown>> & { style?: Partial<CSSStyleDeclaration> | string };

export function h<K extends keyof HTMLElementTagNameMap>(sel: string, props: Props | null = null, children: Child[] | Child = []): HTMLElementTagNameMap[K] {
  const [tag, ...classes] = sel.split('.');
  const el = document.createElement(tag || 'div') as HTMLElementTagNameMap[K];
  if (classes.length) el.className = classes.join(' ');
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null) continue;
      if (k === 'style') {
        if (typeof v === 'string') el.setAttribute('style', v);
        else Object.assign(el.style, v);
      } else if (k.startsWith('on') && typeof v === 'function') {
        el.addEventListener(k.slice(2), v as EventListener);
      } else if (k === 'html') {
        el.innerHTML = String(v);
      } else if (k in el && typeof v !== 'string') {
        (el as unknown as Record<string, unknown>)[k] = v;
      } else {
        el.setAttribute(k, String(v));
      }
    }
  }
  for (const c of Array.isArray(children) ? children : [children]) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;

export function clear(el: HTMLElement) {
  while (el.firstChild) el.firstChild.remove();
}

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Resolve on the next click of any of the given elements; returns the index. */
export function clickOnce(...els: HTMLElement[]): Promise<number> {
  return new Promise((resolve) => {
    const handlers = els.map((el, i) => {
      const fn = () => {
        els.forEach((e, j) => e.removeEventListener('click', handlers[j]));
        resolve(i);
      };
      el.addEventListener('click', fn);
      return fn;
    });
  });
}
