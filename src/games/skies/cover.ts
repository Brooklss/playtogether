/** Home-page card art for Kindred Skies (300×400 SVG, drawn by hand in code). */
export const SKIES_ART = `<svg viewBox="0 0 300 400" xmlns="http://www.w3.org/2000/svg">
<defs>
  <linearGradient id="ksky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3d5bd9"/><stop offset=".55" stop-color="#8fb8ff"/><stop offset="1" stop-color="#ffd6e8"/></linearGradient>
  <radialGradient id="ksun" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff6d8"/><stop offset="1" stop-color="#fff6d8" stop-opacity="0"/></radialGradient>
  <linearGradient id="krock" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a5642"/><stop offset="1" stop-color="#3d2d3f"/></linearGradient>
</defs>
<rect width="300" height="400" fill="url(#ksky)"/>
<circle cx="225" cy="70" r="70" fill="url(#ksun)"/>
<g opacity=".9" fill="#fff"><ellipse cx="60" cy="120" rx="40" ry="12"/><ellipse cx="85" cy="112" rx="26" ry="14"/><ellipse cx="250" cy="160" rx="34" ry="10"/></g>
<!-- clock tower -->
<g transform="translate(205 40)">
  <path d="M-20 0 L0 -26 L20 0 Z" fill="#6c5ce7"/><rect x="-16" y="0" width="32" height="92" fill="#e7dcc8"/>
  <circle cx="0" cy="26" r="11" fill="#fff8e6" stroke="#e8b54c" stroke-width="3"/><path d="M0 26 L0 18 M0 26 L6 29" stroke="#3c4356" stroke-width="2.5" stroke-linecap="round"/>
</g>
<!-- far island -->
<g transform="translate(205 140)"><ellipse cx="0" cy="0" rx="46" ry="8" fill="#79c95a"/><path d="M-44 2 Q0 70 44 2 Z" fill="url(#krock)"/></g>
<!-- main island -->
<g transform="translate(120 250)">
  <path d="M-110 0 Q-60 120 -10 150 Q30 110 110 0 Z" fill="url(#krock)"/>
  <ellipse cx="0" cy="0" rx="112" ry="20" fill="#7bd65a"/><ellipse cx="0" cy="-4" rx="104" ry="15" fill="#8ee07a"/>
  <circle cx="-78" cy="-34" r="20" fill="#4fbf6a"/><rect x="-81" y="-18" width="6" height="18" fill="#7a4e33"/><circle cx="-66" cy="-44" r="14" fill="#8ee07a"/>
  <!-- gear -->
  <g transform="translate(70 -22)" fill="#e8b54c"><circle r="18"/><g stroke="#e8b54c" stroke-width="7"><path d="M0 -24 V24 M-24 0 H24 M-17 -17 L17 17 M-17 17 L17 -17"/></g><circle r="7" fill="#b9852c"/></g>
</g>
<!-- Rook -->
<g transform="translate(92 200)">
  <ellipse cx="0" cy="40" rx="20" ry="5" fill="#000" opacity=".2"/>
  <rect x="-18" y="-6" width="36" height="40" rx="16" fill="#ff8a3d"/><ellipse cx="0" cy="16" rx="9" ry="11" fill="#e8b54c"/>
  <circle cx="0" cy="-16" r="15" fill="#ff8a3d"/><rect x="-11" y="-20" width="22" height="7" rx="3" fill="#5b3a29"/>
  <circle cx="-5" cy="-16.5" r="2.2" fill="#ffcf6b"/><circle cx="5" cy="-16.5" r="2.2" fill="#ffcf6b"/>
  <path d="M0 -31 V-40" stroke="#e8b54c" stroke-width="3"/><circle cx="0" cy="-41" r="3" fill="#ffcf6b"/>
  <circle cx="-24" cy="14" r="9" fill="#e8b54c"/><circle cx="24" cy="10" r="9" fill="#e8b54c"/>
</g>
<!-- Wren gliding -->
<g transform="translate(160 150) rotate(-8)">
  <path d="M0 0 L-58 -10 L-46 6 L-30 2 L-20 12 L0 10 Z" fill="#ff5fa2"/><path d="M0 0 L58 -10 L46 6 L30 2 L20 12 L0 10 Z" fill="#ff5fa2"/>
  <path d="M-10 24 L0 -4 L10 24 Z" fill="#2ee6c8"/><circle cx="0" cy="-10" r="9" fill="#ffe0bd"/>
  <path d="M-10 -10 Q0 -26 10 -10 L6 -22 Z" fill="#2ee6c8"/><path d="M-10 -10 A10 10 0 0 1 10 -10" fill="#2ee6c8"/>
  <circle cx="-3" cy="-9" r="1.4" fill="#1b1b2f"/><circle cx="3" cy="-9" r="1.4" fill="#1b1b2f"/>
</g>
<!-- sparkles -->
<g fill="#ffd84d"><path d="M40 60 l4 10 l10 4 l-10 4 l-4 10 l-4 -10 l-10 -4 l10 -4 Z"/><path d="M250 230 l3 7 l7 3 l-7 3 l-3 7 l-3 -7 l-7 -3 l7 -3 Z"/></g>
</svg>`;
