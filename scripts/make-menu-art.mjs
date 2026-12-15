// Generates the built-in menu pictures (flat SVG illustrations) into client/public/menu/
// and the list the admin picker uses (client/src/lib/menuArt.ts).
// Run: node scripts/make-menu-art.mjs
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('client/public/menu');
fs.mkdirSync(OUT, { recursive: true });

const W = 240, H = 160;

/* ------------------------------------------------------------ parts (origin = bottom centre, ~100 tall) */

const bunTop = (color = '#f0a640') => `
  <path d="M-50,-50 Q-50,-98 0,-98 Q50,-98 50,-50 Z" fill="${color}"/>
  <path d="M-38,-62 Q-30,-88 0,-90" stroke="#ffd08a" stroke-width="5" fill="none" stroke-linecap="round" opacity=".7"/>
  ${[[-22, -80], [-6, -88], [12, -84], [26, -72], [-30, -66], [2, -72], [-12, -70], [20, -60]]
    .map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="3.2" ry="1.8" fill="#fff6dc" transform="rotate(${(x * 7) % 40 - 20} ${x} ${y})"/>`).join('')}`;
const bunBottom = () => `
  <path d="M-48,-14 H48 V-6 Q48,0 42,0 H-42 Q-48,0 -48,-6 Z" fill="#e39a3f"/>`;
const lettuce = (y) => `<path d="M-54,${y} q6,-7 12,0 q6,7 12,0 q6,-7 12,0 q6,7 12,0 q6,-7 12,0 q6,7 12,0 q6,-7 12,0 q6,7 12,0 q6,-7 12,0 v6 h-108 z" fill="#4caf3e"/>`;

function burger() {
  return `<g>${bunBottom()}
    <rect x="-50" y="-30" width="100" height="17" rx="8" fill="#6b3a1e"/>
    <path d="M-50,-32 H50 L38,-20 L28,-27 L16,-17 L4,-27 L-8,-19 L-20,-27 L-32,-19 L-50,-26 Z" fill="#ffc72c"/>
    ${lettuce(-38)}${bunTop()}</g>`;
}
function zinger() {
  const bumps = Array.from({ length: 12 }, (_, i) => -54 + i * 10).map((x) => `<circle cx="${x}" cy="-17" r="5.5" fill="#c2410c"/><circle cx="${x + 5}" cy="-37" r="5" fill="#c2410c"/>`).join('');
  return `<g>${bunBottom()}${bumps}
    <rect x="-56" y="-38" width="112" height="22" rx="10" fill="#d97706"/>
    <path d="M-44,-30 q8,4 16,0 M-10,-26 q8,4 16,0 M22,-30 q8,4 16,0" stroke="#f59e0b" stroke-width="3" fill="none"/>
    <path d="M-48,-40 H48 q-4,8 -10,4 q-6,8 -12,2 q-8,8 -14,1 q-8,7 -14,0 q-8,7 -14,0 q-6,6 -12,-1 Z" fill="#fffbeb"/>
    ${lettuce(-46)}<g transform="translate(0,-6)">${bunTop('#eea245')}</g></g>`;
}
function fries() {
  const sticks = [[-24, -8], [-15, 4], [-6, -6], [3, 6], [12, -3], [21, 5], [-19, 10], [8, 12], [17, -10]]
    .map(([x, r], i) => `<rect x="${x}" y="${-98 + (i % 3) * 6}" width="8" height="52" rx="2" fill="${i % 2 ? '#fcd34d' : '#fbbf24'}" stroke="#d97706" stroke-width="1" transform="rotate(${r} ${x + 4} -50)"/>`).join('');
  return `<g>${sticks}
    <path d="M-34,-58 L34,-58 L27,0 L-27,0 Z" fill="#dc2626"/>
    <path d="M-34,-58 Q0,-44 34,-58 L33,-52 Q0,-38 -33,-52 Z" fill="#b91c1c"/>
    <path d="M0,-38 l5,10 l11,1 l-8,7 l3,11 l-11,-6 l-11,6 l3,-11 l-8,-7 l11,-1 Z" fill="#fde68a"/></g>`;
}
function cup() {
  return `<g>
    <rect x="6" y="-104" width="6" height="34" fill="#ef4444" transform="rotate(12 9 -87)"/>
    <path d="M-26,-78 L26,-78 L20,0 L-20,0 Z" fill="#fff"/>
    <path d="M-24,-52 L24,-52 L22,-26 L-22,-26 Z" fill="#dc2626"/>
    <path d="M-14,-40 q14,-10 28,0" stroke="#fff" stroke-width="3" fill="none"/>
    <rect x="-30" y="-84" width="60" height="8" rx="3" fill="#e5e7eb"/></g>`;
}
function bottle(label, h = 100, liquid = '#3b1d0e', band = '#dc2626') {
  const s = h / 100;
  return `<g transform="scale(${s})">
    <rect x="-9" y="-106" width="18" height="9" rx="2" fill="${band}"/>
    <path d="M-8,-97 L8,-97 L9,-84 Q22,-74 22,-56 L22,-8 Q22,0 14,0 L-14,0 Q-22,0 -22,-8 L-22,-56 Q-22,-74 -9,-84 Z" fill="${liquid}"/>
    <path d="M-14,-70 Q-17,-50 -15,-20" stroke="#fff" stroke-width="3" fill="none" opacity=".35" stroke-linecap="round"/>
    <rect x="-22" y="-52" width="44" height="22" fill="${band}"/>
    <text x="0" y="-36.5" font-family="Arial,Helvetica,sans-serif" font-size="11" font-weight="700" fill="#fff" text-anchor="middle">${label}</text></g>`;
}
function water(label, h = 100) {
  const s = h / 100;
  return `<g transform="scale(${s})">
    <rect x="-9" y="-106" width="18" height="10" rx="2" fill="#1d4ed8"/>
    <path d="M-8,-96 L8,-96 L9,-86 Q20,-78 20,-62 L20,-8 Q20,0 12,0 L-12,0 Q-20,0 -20,-8 L-20,-62 Q-20,-78 -9,-86 Z" fill="#bfe3ff" stroke="#7cc0f5" stroke-width="1.5"/>
    <path d="M-20,-20 H20 M-20,-70 H20" stroke="#7cc0f5" stroke-width="1.5"/>
    <rect x="-20" y="-56" width="40" height="24" fill="#2563eb"/>
    <path d="M-12,-44 q6,-6 12,0 q6,6 12,0" stroke="#bfe3ff" stroke-width="2" fill="none"/>
    <text x="0" y="-12" font-family="Arial,Helvetica,sans-serif" font-size="9" font-weight="700" fill="#1e40af" text-anchor="middle">${label}</text></g>`;
}
function can() {
  return `<g>
    <rect x="-20" y="-66" width="40" height="66" rx="6" fill="#dc2626"/>
    <rect x="-17" y="-72" width="34" height="8" rx="3" fill="#d1d5db"/>
    <path d="M-20,-40 q20,-14 40,0 v8 q-20,-14 -40,0 Z" fill="#fff"/>
    <rect x="-20" y="-6" width="40" height="6" rx="3" fill="#9ca3af"/></g>`;
}
function pizza(r = 46) {
  const pep = [[-0.45, -0.3], [0.3, -0.45], [0.5, 0.2], [-0.15, 0.45], [0.05, -0.05], [-0.55, 0.25], [0.2, 0.55]]
    .map(([x, y]) => `<circle cx="${x * r}" cy="${y * r - r}" r="${r * 0.13}" fill="#b91c1c"/>`).join('');
  const olives = [[0.15, -0.6], [-0.35, 0.05], [0.55, -0.2], [-0.2, -0.65]]
    .map(([x, y]) => `<circle cx="${x * r}" cy="${y * r - r}" r="${r * 0.05}" fill="#1f2937"/>`).join('');
  const cuts = [0, 60, 120].map((a) => `<line x1="${-r * 0.9}" y1="${-r}" x2="${r * 0.9}" y2="${-r}" stroke="#e8a04a" stroke-width="1.5" transform="rotate(${a} 0 ${-r})"/>`).join('');
  return `<g><circle cx="0" cy="${-r}" r="${r}" fill="#e1993c"/><circle cx="0" cy="${-r}" r="${r * 0.85}" fill="#d9452b"/>
    <circle cx="0" cy="${-r}" r="${r * 0.8}" fill="#ffd166"/>${pep}${olives}${cuts}</g>`;
}
function noodles() {
  const strands = Array.from({ length: 7 }, (_, i) => `<path d="M${-26 + i * 8},-46 q4,-14 -2,-26 q-5,-10 3,-18" stroke="#fbbf24" stroke-width="4" fill="none" stroke-linecap="round"/>`).join('');
  return `<g>${strands}
    <path d="M-30,-58 L30,-58 L24,0 L-24,0 Z" fill="#fff"/>
    <path d="M-30,-58 L30,-58 L29,-48 L-29,-48 Z" fill="#dc2626"/>
    <circle cx="0" cy="-26" r="10" fill="none" stroke="#dc2626" stroke-width="3"/>
    <line x1="18" y1="-110" x2="4" y2="-40" stroke="#92400e" stroke-width="4" stroke-linecap="round"/>
    <line x1="28" y1="-108" x2="10" y2="-40" stroke="#b45309" stroke-width="4" stroke-linecap="round"/></g>`;
}
function bowl(fill) {
  return `<g>${fill}<path d="M-42,-34 H42 Q40,0 0,0 Q-40,0 -42,-34 Z" fill="#f8fafc" stroke="#cbd5e1" stroke-width="2"/>
    <path d="M-30,-20 H30" stroke="#2563eb" stroke-width="3"/></g>`;
}
const rice = () => bowl(`<ellipse cx="0" cy="-36" rx="40" ry="20" fill="#fffdf5"/>
  ${[[-20, -42], [-6, -48], [10, -44], [22, -38], [-12, -34], [4, -36]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="3" fill="${i % 2 ? '#16a34a' : '#f97316'}"/>`).join('')}`);
const manchurian = () => bowl(`<ellipse cx="0" cy="-36" rx="40" ry="14" fill="#7c2d12"/>
  ${[[-22, -44], [-6, -50], [10, -46], [24, -40], [0, -38], [-14, -38]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="8" fill="#9a3412"/><circle cx="${x - 2}" cy="${y - 3}" r="2" fill="#fdba74"/>`).join('')}
  <path d="M-18,-52 l4,-6 M14,-50 l3,-7" stroke="#16a34a" stroke-width="3" stroke-linecap="round"/>`);
const chiliDry = () => bowl(`<ellipse cx="0" cy="-36" rx="40" ry="14" fill="#991b1b"/>
  ${[[-22, -44], [-4, -48], [14, -44], [26, -38], [-12, -38]].map(([x, y]) => `<rect x="${x - 7}" y="${y - 6}" width="14" height="11" rx="3" fill="#ea580c"/>`).join('')}
  ${[[-16, -52], [8, -54], [22, -48]].map(([x, y]) => `<path d="M${x},${y} q6,-4 12,0" stroke="#16a34a" stroke-width="4" fill="none" stroke-linecap="round"/>`).join('')}`);
const pasta = () => bowl(`<ellipse cx="0" cy="-36" rx="40" ry="16" fill="#fde68a"/>
  ${[[-22, -44], [-6, -50], [10, -44], [24, -38], [-12, -36], [4, -38]].map(([x, y], i) => `<rect x="${x - 8}" y="${y - 3}" width="16" height="6" rx="3" fill="#f59e0b" transform="rotate(${i * 37} ${x} ${y})"/>`).join('')}
  <circle cx="-4" cy="-42" r="5" fill="#dc2626"/>`);
function badge(text, x = W - 30, y = 28) {
  return `<g><circle cx="${x}" cy="${y}" r="20" fill="#ea580c" stroke="#fff" stroke-width="3"/>
    <text x="${x}" y="${y + 6}" font-family="Arial,Helvetica,sans-serif" font-size="17" font-weight="900" fill="#fff" text-anchor="middle">${text}</text></g>`;
}

/* ------------------------------------------------------------ scenes */

const at = (part, x, scale = 1, base = H - 14) => `<g transform="translate(${x} ${base}) scale(${scale})">${part}</g>`;
function scene(body, bg = ['#fff7ed', '#fed7aa']) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bg[0]}"/><stop offset="1" stop-color="${bg[1]}"/></linearGradient>
<radialGradient id="s" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#000" stop-opacity=".18"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs>
<rect width="${W}" height="${H}" fill="url(#g)"/>
<ellipse cx="${W / 2}" cy="${H - 12}" rx="${W * 0.42}" ry="10" fill="url(#s)"/>
${body}
</svg>`;
}
const DRINK_BG = ['#eff6ff', '#bfdbfe'];

const art = {
  // deals
  'solo-1': ['Solo deal (1)', scene(at(fries(), 62, 0.9) + at(burger(), 122, 0.95) + at(cup(), 190, 0.95))],
  'solo-2': ['Solo deal (2)', scene(at(fries(), 52, 0.85) + at(burger(), 104, 0.8, H - 52) + at(burger(), 132, 0.85) + at(cup(), 196, 0.9)) + '' ],
  'solo-3': ['Solo deal (3)', scene(at(burger(), 90, 0.75, H - 50) + at(burger(), 140, 0.75, H - 50) + at(burger(), 115, 0.8) + at(fries(), 44, 0.8) + at(cup(), 198, 0.85))],
  'burger-1': ['Zinger deal (1)', scene(at(fries(), 62, 0.9) + at(zinger(), 122, 0.9) + at(cup(), 192, 0.95))],
  'burger-2': ['Zinger deal (2)', scene(at(fries(), 50, 0.85) + at(zinger(), 106, 0.75, H - 54) + at(zinger(), 134, 0.8) + at(cup(), 198, 0.9))],
  'burger-3': ['Zinger deal (3)', scene(at(zinger(), 92, 0.7, H - 52) + at(zinger(), 142, 0.7, H - 52) + at(zinger(), 117, 0.78) + at(fries(), 44, 0.8) + at(cup(), 200, 0.85))],
  'combo': ['Combo: 4 burgers + 1L', scene(at(burger(), 70, 0.62, H - 58) + at(burger(), 130, 0.62, H - 58) + at(burger(), 70, 0.65) + at(burger(), 130, 0.65) + at(bottle('1 L', 115), 198, 1))],
  'chinese-1': ['Chinese deal (1)', scene(at(chiliDry(), 62, 0.8) + at(rice(), 112, 0.65, H - 50) + at(noodles(), 150, 0.8) + at(can(), 206, 0.9))],
  'chinese-2': ['Chinese deal (2)', scene(at(rice(), 46, 0.6, H - 46) + at(manchurian(), 96, 0.62, H - 46) + at(chiliDry(), 62, 0.7) + at(noodles(), 140, 0.8) + at(bottle('1 L', 110), 202, 1))],
  'chinese-3': ['Chinese platter', scene(`<ellipse cx="${W / 2 - 16}" cy="${H - 34}" rx="96" ry="30" fill="#f8fafc" stroke="#cbd5e1" stroke-width="3"/>` +
    at(rice(), 50, 0.55, H - 44) + at(manchurian(), 98, 0.55, H - 52) + at(chiliDry(), 146, 0.55, H - 44) + at(pasta(), 74, 0.55, H - 22) + at(noodles(), 124, 0.6, H - 18) + at(bottle('1 L', 110), 212, 0.95))],
  'pizza-1': ['Small pizzas', scene(at(pizza(32), 64) + at(pizza(32), 136) + at(can(), 204, 0.95))],
  'pizza-2': ['Medium pizzas', scene(at(pizza(40), 58) + at(pizza(40), 142, 1, H - 22) + at(bottle('Cola', 100), 212, 0.95))],
  'pizza-3': ['Large pizzas', scene(at(pizza(48), 62, 1, H - 14) + at(pizza(48), 146, 1, H - 26) + at(bottle('1.5 L', 125), 214, 1))],
  // singles
  'burger': ['Crunch burger', scene(at(burger(), W / 2, 1.2))],
  'zinger': ['Zinger burger', scene(at(zinger(), W / 2, 1.1))],
  'fries': ['Fries', scene(at(fries(), W / 2, 1.25))],
  'pizza': ['Pizza', scene(at(pizza(62), W / 2, 1, H - 10))],
  'noodles': ['Chow mein', scene(at(noodles(), W / 2, 1.15))],
  'rice': ['Fried rice', scene(at(rice(), W / 2, 1.5))],
  // drinks
  'water-small': ['Water 500ml', scene(at(water('500ml', 90), W / 2, 1.2), DRINK_BG)],
  'water-large': ['Water 1.5 L', scene(at(water('1.5 L', 120), W / 2, 1.05), DRINK_BG)],
  'water-both': ['Water bottles', scene(at(water('1.5 L', 115), 96, 1.05) + at(water('500ml', 85), 150, 1.05), DRINK_BG)],
  'drink-regular': ['Regular drink (cup)', scene(at(cup(), W / 2, 1.3), DRINK_BG)],
  'drink-can': ['Can drink', scene(at(can(), W / 2, 1.6), DRINK_BG)],
  'drink-345': ['Cold drink 345ml', scene(at(bottle('345ml', 85), W / 2, 1.2), DRINK_BG)],
  'drink-500': ['Cold drink 500ml', scene(at(bottle('500ml', 95), W / 2, 1.2), DRINK_BG)],
  'drink-1l': ['Cold drink 1 L', scene(at(bottle('1 L', 110), W / 2, 1.15), DRINK_BG)],
  'drink-1500': ['Cold drink 1.5 L', scene(at(bottle('1.5 L', 120), W / 2, 1.1), DRINK_BG)],
  'drink-2250': ['Cold drink 2.25 L', scene(at(bottle('2.25 L', 130), W / 2, 1.05), DRINK_BG)],
  'drinks': ['Drinks (group)', scene(at(water('500ml', 80), 50, 1.05) + at(bottle('1.5 L', 115), 104, 1.05) + at(can(), 152, 1) + at(cup(), 198, 0.95), DRINK_BG)],
};

// Count badges on multi-person deals.
for (const [k, n] of [['solo-2', 2], ['solo-3', 3], ['burger-2', 2], ['burger-3', 3]]) art[k][1] = art[k][1].replace('</svg>', badge('×' + n) + '\n</svg>');

for (const [name, [, svg]] of Object.entries(art)) fs.writeFileSync(path.join(OUT, `${name}.svg`), svg);

fs.writeFileSync(path.resolve('client/src/lib/menuArt.ts'),
  `// Generated by scripts/make-menu-art.mjs — built-in menu pictures (shipped with the app, work offline).\n` +
  `export const MENU_ART: { url: string; label: string }[] = ${JSON.stringify(Object.entries(art).map(([k, [label]]) => ({ url: `/menu/${k}.svg`, label })), null, 2)};\n`);
console.log(`wrote ${Object.keys(art).length} pictures to ${OUT}`);
