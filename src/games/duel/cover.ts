/**
 * Home-page card art for Crownbreakers (hand-written SVG): two fighters
 * squaring up under a crown that has split in two.
 */
export const DUEL_ART = `<svg viewBox="0 0 300 400" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
<defs>
<linearGradient id="dlb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#14070c"/><stop offset=".55" stop-color="#4a0f1c"/><stop offset="1" stop-color="#120509"/></linearGradient>
<radialGradient id="dlg" cx=".5" cy=".36" r=".55"><stop offset="0" stop-color="#ffcf5a" stop-opacity=".85"/><stop offset=".35" stop-color="#ff5a2d" stop-opacity=".35"/><stop offset="1" stop-color="#ff2d46" stop-opacity="0"/></radialGradient>
<linearGradient id="dlc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2c2"/><stop offset=".45" stop-color="#f2b705"/><stop offset="1" stop-color="#8a5a00"/></linearGradient>
<linearGradient id="dlf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a0c13"/><stop offset="1" stop-color="#050203"/></linearGradient>
<filter id="dlbl" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>
</defs>
<rect width="300" height="400" fill="url(#dlb)"/>
<rect width="300" height="400" fill="url(#dlg)"/>
<g stroke="#ff8a1f" stroke-width="1" opacity=".18"><path d="M150 140L-40 400M150 140L40 400M150 140L120 400M150 140L180 400M150 140L260 400M150 140L340 400"/></g>
<path d="M0 318H300V400H0z" fill="url(#dlf)"/>
<path d="M0 318H300" stroke="#ff8a1f" stroke-opacity=".45" stroke-width="1.5"/>
<g filter="url(#dlbl)" opacity=".8"><path d="M104 118l12-40 22 26 12-34 12 34 22-26 12 40z" fill="#ffb000"/></g>
<g transform="translate(-9 0) rotate(-9 120 104)"><path d="M100 120l10-38 20 24 12-30 4 10-8 16 6 6-6 12z" fill="url(#dlc)" stroke="#fff3cf" stroke-width="1.5" stroke-linejoin="round"/><circle cx="110" cy="80" r="4" fill="#ff2d46"/></g>
<g transform="translate(9 0) rotate(9 180 104)"><path d="M200 120l-10-38-20 24-12-30-4 10 8 16-6 6 6 12z" fill="url(#dlc)" stroke="#fff3cf" stroke-width="1.5" stroke-linejoin="round"/><circle cx="190" cy="80" r="4" fill="#4cc4ff"/></g>
<g fill="#ffe7a0"><path d="M146 92l4 8-3 6 5 9-4 4" fill="none" stroke="#fff6d8" stroke-width="2" stroke-linecap="round"/><rect x="138" y="126" width="5" height="5" transform="rotate(30 140 128)"/><rect x="156" y="134" width="4" height="4" transform="rotate(15 158 136)"/><rect x="148" y="146" width="3" height="3"/></g>
<g fill="#07090d">
<path d="M58 318l10-62c-8-6-14-18-12-34l8-30c2-10 10-16 20-17l6-1c-6-5-8-12-6-20 3-10 13-14 22-10 8 4 11 13 8 21-2 5-6 9-11 10l14 4c8 3 12 9 13 16l2 12 22 6c6 2 7 8 3 11l-6 4c-3 2-7 2-10 1l-16-6-2 14 6 30-6 52h-14l-2-48-6-22-10 22-2 48z"/>
<path d="M242 318l-8-60c6-8 10-20 8-34l-6-28c-2-10-9-16-18-17l-6-1c6-5 8-12 6-20-3-10-13-14-22-10-8 4-11 13-8 21 2 5 6 9 11 10l-14 4c-8 3-12 9-13 16l-2 12-26 10c-6 2-7 8-3 11l5 3c4 2 8 2 11 0l18-10 2 14-6 30 6 50h14l2-46 6-22 10 22 2 46z"/>
</g>
<g stroke="#ff2d46" stroke-width="2.5" fill="none" opacity=".9"><path d="M86 196l-14 8"/></g>
<g stroke="#4cc4ff" stroke-width="2.5" fill="none" opacity=".9"><path d="M214 196l14 8"/></g>
<path d="M58 318l10-62" stroke="#ff2d46" stroke-opacity=".55" stroke-width="2"/>
<path d="M242 318l-8-60" stroke="#4cc4ff" stroke-opacity=".55" stroke-width="2"/>
<g fill="#ffcf5a" opacity=".85"><circle cx="40" cy="60" r="1.6"/><circle cx="262" cy="74" r="1.3"/><circle cx="76" cy="150" r="1.1"/><circle cx="230" cy="160" r="1.4"/><circle cx="150" cy="210" r="1.2"/><circle cx="24" cy="236" r="1"/><circle cx="280" cy="250" r="1.2"/></g>
</svg>`;
