/** Home-page card art for Turbo Trails (hand-written SVG, ~3 KB, no download). */
export const RACING_ART = `<svg viewBox="0 0 300 400" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
<defs>
<linearGradient id="rs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#12062e"/><stop offset=".55" stop-color="#4a1470"/><stop offset="1" stop-color="#ff3d8b"/></linearGradient>
<linearGradient id="rsun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe45c"/><stop offset=".6" stop-color="#ff7a59"/><stop offset="1" stop-color="#ff2d95"/></linearGradient>
<linearGradient id="rg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b0636"/><stop offset="1" stop-color="#07020f"/></linearGradient>
<linearGradient id="rcar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff5fb8"/><stop offset="1" stop-color="#b3156a"/></linearGradient>
<mask id="rm"><rect width="300" height="400" fill="#fff"/><g fill="#000"><rect y="160" width="300" height="3"/><rect y="172" width="300" height="4"/><rect y="186" width="300" height="5"/><rect y="201" width="300" height="6"/></g></mask>
<filter id="rb" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4"/></filter>
</defs>
<rect width="300" height="400" fill="url(#rs)"/>
<g fill="#fff" opacity=".8"><circle cx="30" cy="40" r="1"/><circle cx="80" cy="22" r="1.2"/><circle cx="140" cy="60" r=".8"/><circle cx="210" cy="30" r="1.1"/><circle cx="260" cy="75" r=".9"/><circle cx="50" cy="105" r=".8"/><circle cx="240" cy="120" r="1"/></g>
<g transform="translate(150 104) scale(.8) translate(-150 -214)">
<circle cx="150" cy="170" r="78" fill="url(#rsun)" mask="url(#rm)"/>
<circle cx="150" cy="170" r="92" fill="#ff4fa0" opacity=".25" filter="url(#rb)"/>
<path d="M0 214 L18 196 L30 204 L46 170 L58 178 L70 150 L84 172 L96 186 L112 178 L120 214Z M180 214 L190 182 L204 190 L214 156 L228 160 L236 138 L250 166 L262 176 L276 158 L288 188 L300 180 L300 214Z" fill="#2a0b4a"/>
<g fill="#ff3d9a" opacity=".9"><rect x="44" y="176" width="3" height="3"/><rect x="72" y="160" width="3" height="3"/><rect x="78" y="168" width="3" height="3"/><rect x="216" y="166" width="3" height="3"/><rect x="238" y="148" width="3" height="3"/><rect x="244" y="160" width="3" height="3"/></g>
<rect x="-200" y="214" width="700" height="400" fill="url(#rg)"/>
<g stroke="#ff2fd0" stroke-width="1.2" opacity=".55" fill="none">
<path d="M-200 226H500M-200 242H500M-200 264H500M-200 294H500M-200 336H500M-200 392H500M-200 470H500"/>
<path d="M150 214 L-300 560M150 214 L-120 560M150 214 L20 560M150 214 L280 560M150 214 L420 560M150 214 L600 560"/>
</g>
<path d="M140 214 L160 214 L320 480 L-20 480Z" fill="#0d0420"/>
<path d="M140 214 L-20 480" stroke="#22e3ff" stroke-width="3"/><path d="M160 214 L320 480" stroke="#22e3ff" stroke-width="3"/>
<path d="M140 214 L-20 480 M160 214 L320 480" stroke="#22e3ff" stroke-width="8" opacity=".35" filter="url(#rb)"/>
<g fill="#ffe45c"><path d="M149 230h2l1 14h-4z"/><path d="M148 262h4l2 22h-8z"/></g>
<ellipse cx="150" cy="372" rx="96" ry="14" fill="#ff2d95" opacity=".55" filter="url(#rb)"/>
<g transform="translate(150 336)">
<path d="M-84 30 L-86 2 L-70 -16 L-42 -22 L-30 -46 L30 -46 L42 -22 L70 -16 L86 2 L84 30Z" fill="url(#rcar)"/>
<path d="M-26 -42 L26 -42 L36 -22 L-36 -22Z" fill="#1a0a2a"/>
<g stroke="#ff5fb8" stroke-width="2"><path d="M-30 -36H30M-32 -30H32M-34 -25H34"/></g>
<rect x="-80" y="-6" width="160" height="12" rx="2" fill="#2a0612"/>
<rect x="-76" y="-4" width="40" height="8" fill="#ff2a3c"/><rect x="36" y="-4" width="40" height="8" fill="#ff2a3c"/><rect x="-20" y="-3" width="40" height="6" fill="#ff8a3c"/>
<rect x="-76" y="-4" width="152" height="8" fill="#ff2a3c" opacity=".55" filter="url(#rb)"/>
<rect x="-92" y="-20" width="184" height="6" rx="2" fill="#1a0a2a"/>
<rect x="-80" y="30" width="26" height="14" rx="3" fill="#120818"/><rect x="54" y="30" width="26" height="14" rx="3" fill="#120818"/>
<ellipse cx="-30" cy="40" rx="8" ry="5" fill="#ffd36b"/><ellipse cx="30" cy="40" rx="8" ry="5" fill="#ffd36b"/>
<ellipse cx="-30" cy="46" rx="10" ry="12" fill="#7fd3ff" opacity=".6" filter="url(#rb)"/><ellipse cx="30" cy="46" rx="10" ry="12" fill="#7fd3ff" opacity=".6" filter="url(#rb)"/>
</g>
</g>
</svg>`;
