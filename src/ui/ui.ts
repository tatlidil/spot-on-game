// Overlay layers, modal confirm, toasts.

import { h } from './dom.ts';
import { sfx } from '../core/deps.ts';

const root = () => document.getElementById('ui')!;

/** A fresh full-screen overlay layer (pointer-events pass through except on its children). */
export function layer(cls = ''): HTMLElement {
  const el = h(`div.layer${cls ? '.' + cls : ''}`);
  root().append(el);
  return el;
}

export function confirmBox(title: string, body: string, yes: string, no: string): Promise<boolean> {
  return new Promise((resolve) => {
    const yesB = h('button.btn.primary.danger', null, yes);
    const noB = h('button.btn', null, no);
    const m = h('div.modal', null, [
      h('div.modal-card', null, [h('div.modal-title', null, title), h('div.modal-body', null, body), h('div.modal-actions', null, [noB, yesB])]),
    ]);
    const done = (v: boolean) => {
      sfx.tap();
      m.classList.add('out');
      setTimeout(() => m.remove(), 200);
      resolve(v);
    };
    yesB.onclick = () => done(true);
    noB.onclick = () => done(false);
    m.addEventListener('pointerdown', (e) => {
      if (e.target === m) done(false);
    });
    document.getElementById('modals')!.append(m);
    sfx.pop();
  });
}

export function toast(text: string, ms = 1800) {
  const t = h('div.toast', null, text);
  document.getElementById('modals')!.append(t);
  requestAnimationFrame(() => t.classList.add('in'));
  setTimeout(() => {
    t.classList.remove('in');
    setTimeout(() => t.remove(), 300);
  }, ms);
}
