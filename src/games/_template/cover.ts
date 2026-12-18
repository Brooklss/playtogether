/** Home-page card art for the template game (hand-written SVG). Replace it in your own game. */
export const TEMPLATE_ART = `<svg viewBox="0 0 300 400" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
<defs>
<linearGradient id="ob" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#062b3a"/><stop offset=".5" stop-color="#0f5b6b"/><stop offset="1" stop-color="#3b1670"/></linearGradient>
<radialGradient id="oo" cx=".35" cy=".35" r=".7"><stop offset="0" stop-color="#fff"/><stop offset=".25" stop-color="#7ff7e8"/><stop offset="1" stop-color="#0aa59a"/></radialGradient>
<radialGradient id="op" cx=".35" cy=".35" r=".7"><stop offset="0" stop-color="#fff"/><stop offset=".25" stop-color="#ffb0e6"/><stop offset="1" stop-color="#c2187a"/></radialGradient>
<radialGradient id="oy" cx=".35" cy=".35" r=".7"><stop offset="0" stop-color="#fff"/><stop offset=".25" stop-color="#ffe79a"/><stop offset="1" stop-color="#e08a00"/></radialGradient>
<filter id="obl" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6"/></filter>
</defs>
<rect width="300" height="400" fill="url(#ob)"/>
<g stroke="#5ff4ff" stroke-width="1" opacity=".25" fill="none"><path d="M0 250H300M0 280H300M0 320H300M0 372H300M150 220L-60 400M150 220L60 400M150 220L240 400M150 220L360 400"/></g>
<g filter="url(#obl)" opacity=".7"><circle cx="90" cy="250" r="36" fill="#2ef2dd"/><circle cx="212" cy="300" r="30" fill="#ff4fb8"/><circle cx="150" cy="150" r="26" fill="#ffc83d"/></g>
<circle cx="90" cy="250" r="34" fill="url(#oo)"/><circle cx="212" cy="300" r="28" fill="url(#op)"/><circle cx="150" cy="150" r="24" fill="url(#oy)"/>
<g fill="#b8fff7" stroke="#fff" stroke-width="1.5"><path d="M60 110 l12 -16 l12 16 l-12 18z"/><path d="M230 170 l10 -13 l10 13 l-10 15z"/><path d="M200 80 l8 -11 l8 11 l-8 12z"/></g>
<g fill="#fff" opacity=".7"><circle cx="40" cy="60" r="1.5"/><circle cx="260" cy="110" r="1.2"/><circle cx="120" cy="330" r="1.4"/><circle cx="270" cy="360" r="1"/></g>
</svg>`;
