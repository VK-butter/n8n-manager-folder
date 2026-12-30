// PROTOTYPE: flat poster artwork for the dashboard cards, carried over from the rejected "Launcher" variant (G).
import type { ComponentChildren } from 'preact';

const C = {
  sun: '#ffc61a',
  leaf: '#0a7d4a',
  sky: '#86d3ff',
  red: '#e5372c',
  cobalt: '#2b4eff',
  grape: '#6532d1',
  lilac: '#c8b4ff',
  pink: '#ffa6d0',
  orange: '#ff8b26',
  mint: '#a5ecc0',
  ink: '#19191c',
  paper: '#ffffff',
};

interface Art {
  bg: string;
  fg: string;
  glyph: ComponentChildren;
}

// Drawn on 100 x 100 and meant to run off the card's bottom edge.
// ponytail: keyed by mock id; production needs an icon picker, with the initial-letter card below as the default.
const ART: Record<string, Art> = {
  'dash-1': {
    bg: C.sun,
    fg: C.ink,
    glyph: (
      <>
        <path d="M6 76a44 44 0 0 1 88 0z" fill={C.ink} />
        <path d="M50 76H94a44 44 0 0 0-19-36z" fill={C.red} />
        <path d="M45 73 68 34l9 6-20 41z" fill={C.paper} />
        <circle cx="50" cy="77" r="11" fill={C.paper} />
      </>
    ),
  },
  'dash-2': {
    bg: C.leaf,
    fg: C.paper,
    glyph: (
      <>
        {[[4, 70], [36, 53], [36, 70], [68, 36], [68, 53], [68, 70], [68, 19]].map(([x, y]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width="28" height={y === 70 ? 40 : 14} rx="5" fill={y === 19 ? C.mint : C.sun} />
        ))}
      </>
    ),
  },
  'dash-3': {
    // "Kuma" is Japanese for bear
    bg: C.sky,
    fg: C.ink,
    glyph: (
      <>
        <circle cx="22" cy="34" r="15" fill={C.ink} />
        <circle cx="78" cy="34" r="15" fill={C.ink} />
        <circle cx="22" cy="34" r="6.5" fill={C.orange} />
        <circle cx="78" cy="34" r="6.5" fill={C.orange} />
        <path d="M10 66a40 40 0 0 1 80 0v40H10z" fill={C.ink} />
        <circle cx="34" cy="56" r="4.5" fill={C.paper} />
        <circle cx="66" cy="56" r="4.5" fill={C.paper} />
        <ellipse cx="50" cy="76" rx="20" ry="16" fill={C.paper} />
        <path d="M42 68h16l-8 9z" fill={C.ink} />
      </>
    ),
  },
  'dash-4': {
    bg: C.orange,
    fg: C.ink,
    glyph: (
      <>
        <circle cx="50" cy="27" r="15" fill={C.ink} />
        <path d="M43 36h14l5 24H38z" fill={C.ink} />
        <rect x="22" y="55" width="56" height="17" rx="5" fill={C.paper} />
        <rect x="22" y="78" width="56" height="7" rx="3.5" fill={C.ink} />
      </>
    ),
  },
  'dash-5': {
    bg: C.grape,
    fg: C.paper,
    glyph: (
      <>
        <path d="M50 32C40 23 26 22 14 25v48c12-3 26-2 36 7z" fill={C.paper} />
        <path d="M50 32c10-9 24-10 36-7v48c-12-3-26-2-36 7z" fill={C.lilac} />
        <path d="M66 23h11v29l-5.5-5-5.5 5z" fill={C.sun} />
      </>
    ),
  },
  sunrise: {
    bg: C.red,
    fg: C.paper,
    glyph: (
      <>
        <circle cx="50" cy="62" r="24" fill={C.sun} />
        {[0, 45, 90, 135, 180].map((a) => <rect key={a} x="4" y="59" width="16" height="6" rx="3" fill={C.paper} transform={`rotate(${a} 50 62)`} />)}
        <rect x="0" y="66" width="100" height="40" fill={C.ink} />
      </>
    ),
  },
  parcel: {
    bg: C.mint,
    fg: C.ink,
    glyph: (
      <>
        <path d="M12 40 50 24l38 16v50H12z" fill={C.ink} />
        <path d="M12 40 50 56l38-16-38-16z" fill={C.orange} />
        <path d="M31 32l38 16v15l-10-4V52L22 36z" fill={C.paper} />
      </>
    ),
  },
  coins: {
    bg: C.cobalt,
    fg: C.paper,
    glyph: (
      <>
        {[80, 66, 52, 38].map((y) => <ellipse key={y} cx="40" cy={y} rx="30" ry="12" fill={y % 28 === 24 ? C.sun : C.orange} stroke={C.ink} stroke-width="3" />)}
        <circle cx="78" cy="70" r="20" fill={C.sun} stroke={C.ink} stroke-width="3" />
      </>
    ),
  },
};

export const ARTWORKS = ['dash-1', 'dash-2', 'dash-3', 'dash-4', 'dash-5', 'sunrise', 'parcel', 'coins', 'letter-0', 'letter-1', 'letter-2', 'letter-3'];
export const randomArt = (not = '') => {
  const rest = ARTWORKS.filter((a) => a !== not);
  return rest[Math.floor(Math.random() * rest.length)]!;
};

const FALLBACKS: [bg: string, fg: string][] = [
  [C.cobalt, C.paper],
  [C.pink, C.ink],
  [C.lilac, C.ink],
  [C.mint, C.ink],
];

export function artFor(id: string, name: string): Art {
  if (ART[id]) return ART[id];
  const hash = [...name].reduce((n, ch) => n + ch.codePointAt(0)!, 0);
  const [bg, fg] = FALLBACKS[id.startsWith('letter-') ? Number(id.slice(7)) : hash % FALLBACKS.length];
  // Skip Thai leading vowels so the card shows the consonant people recognise.
  const initial = name.match(/[\p{L}\p{N}]/gu)?.find((ch) => !/[เ-ไ]/.test(ch)) ?? '?';
  return {
    bg,
    fg,
    glyph: (
      <>
        <circle cx="50" cy="54" r="38" fill={fg} />
        <text x="50" y="71" text-anchor="middle" font-size="48" font-weight="700" fill={bg}>
          {initial.toUpperCase()}
        </text>
      </>
    ),
  };
}
