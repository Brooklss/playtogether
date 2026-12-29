import { h } from './dom';

const line = (d: string, w = 2) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

export const ICONS = {
  gear: line('<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/>'),
  users: line('<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>'),
  target: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4"/></svg>',
  pad: line('<path d="M7.5 7h9a5 5 0 0 1 4.9 4l1 4.6a2.6 2.6 0 0 1-4.6 2.1L15.6 15H8.4l-2.2 2.7a2.6 2.6 0 0 1-4.6-2.1l1-4.6a5 5 0 0 1 4.9-4z"/><path d="M8.5 9.5v3M7 11h3M15 10h.01M17 12h.01"/>'),
  dice: line('<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" stroke-width="2.6"/>'),
  crown: line('<path d="M3.5 7.5l4.5 4L12 5l4 6.5 4.5-4L18.5 18.5h-13z"/>'),
  play: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>',
  link: line('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>'),
  share: line('<path d="M12 15V3M7.5 7.5L12 3l4.5 4.5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>'),
  chat: line('<path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.4 9 9 0 0 1-3.8-.8L3 21l1.9-5.4A8.2 8.2 0 0 1 4 11.5 8.4 8.4 0 0 1 12.5 3 8.4 8.4 0 0 1 21 11.5z"/>'),
  ticket: line('<path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2.5a1.5 1.5 0 0 0 0 3V16a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2.5a1.5 1.5 0 0 0 0-3z"/><path d="M14.5 6v2M14.5 11v2M14.5 16v2"/>'),
  back: line('<path d="M15 18l-6-6 6-6"/>', 2.5),
  expand: line('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', 2.2),
  shrink: line('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>', 2.2),
} as const;

export const icon = (name: keyof typeof ICONS, cls = 'ic') => {
  const s = h('span', { class: cls, 'aria-hidden': 'true' });
  s.innerHTML = ICONS[name];
  return s;
};
