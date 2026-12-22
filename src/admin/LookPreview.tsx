// A small drawing of each look, for the buttons where you choose one.
const Y = "#ffd200",
  R = "#c42a18",
  B = "#155a7a",
  W = "#fff",
  K = "#14181a";

/** a little painting: a frame with a few blocks of colour */
function Art({ x, y, w, h, a, b, r = 0 }: { x: number; y: number; w: number; h: number; a: string; b: string; r?: number }) {
  return (
    <g transform={r ? `rotate(${r} ${x + w / 2} ${y + h / 2})` : undefined}>
      <rect x={x} y={y} width={w} height={h} fill={W} stroke={K} strokeWidth="1.5" />
      <rect x={x + 3} y={y + 3} width={w - 6} height={(h - 6) * 0.55} fill={a} />
      <rect x={x + 3} y={y + 3 + (h - 6) * 0.55} width={w - 6} height={(h - 6) * 0.45} fill={b} />
      <circle cx={x + w * 0.65} cy={y + h * 0.38} r={Math.min(w, h) * 0.13} fill={W} />
    </g>
  );
}

const DRAWINGS: Record<string, React.ReactNode> = {
  // one large picture, the others in a row below it
  plain: (
    <>
      <rect width="120" height="70" fill="#f4f5f2" />
      <Art x={38} y={6} w={44} h={40} a={B} b={Y} />
      <path d="M27 21l-5 5 5 5M93 21l5 5-5 5" fill="none" stroke={K} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="24" y="53" width="14" height="11" fill={R} />
      <rect x="41" y="53" width="14" height="11" fill={B} stroke={K} strokeWidth="2" />
      <rect x="58" y="53" width="14" height="11" fill={Y} />
      <rect x="75" y="53" width="14" height="11" fill={R} />
      <rect x="92" y="53" width="8" height="11" fill={B} />
    </>
  ),
  // works hanging on a washing line in the garden
  line: (
    <>
      <rect width="120" height="70" fill="#8ed3ea" />
      <rect y="56" width="120" height="14" fill="#7cb93f" />
      <path d="M0 12Q60 28 120 12" fill="none" stroke={K} strokeWidth="1.5" />
      <Art x={12} y={17} w={24} h={30} a={R} b={Y} r={-4} />
      <Art x={47} y={21} w={26} h={32} a={B} b={Y} />
      <Art x={84} y={17} w={24} h={30} a={Y} b={R} r={5} />
      <path d="M24 15v5M60 19v5M96 15v5" stroke={K} strokeWidth="3" />
    </>
  ),
  // one painting fills the screen, with a new one painted over it in strokes
  over: (
    <>
      <rect width="120" height="70" fill={B} />
      <circle cx="84" cy="22" r="11" fill={Y} />
      <path d="M-4 60C20 40 40 56 62 40S100 30 124 46" stroke={R} strokeWidth="16" fill="none" strokeLinecap="round" />
      <path d="M-4 28C18 18 34 30 52 20" stroke={R} strokeWidth="12" fill="none" strokeLinecap="round" />
      <path d="M30 70C44 58 58 66 74 54" stroke={W} strokeWidth="5" fill="none" strokeLinecap="round" opacity="0.9" />
    </>
  ),
  // canvases leaning against a wall, one in front of the other
  stack: (
    <>
      <rect width="120" height="70" fill="#dfe2dc" />
      <rect y="54" width="120" height="16" fill="#a9b6b6" />
      <Art x={52} y={8} w={40} h={50} a={B} b={Y} r={-6} />
      <Art x={40} y={13} w={40} h={48} a={Y} b={R} r={-3} />
      <Art x={28} y={18} w={40} h={44} a={R} b={B} />
    </>
  ),
  // every painting holds the next one, smaller and smaller
  dive: (
    <>
      <rect width="120" height="70" fill="#0f5d6b" />
      <rect x="22" y="6" width="76" height="58" fill={Y} />
      <rect x="36" y="16" width="48" height="38" fill={R} />
      <rect x="46" y="23" width="28" height="24" fill={B} />
      <rect x="53" y="29" width="14" height="12" fill={W} />
      <circle cx="14" cy="16" r="4" fill="none" stroke={W} strokeWidth="1.5" opacity="0.7" />
      <circle cx="106" cy="54" r="5" fill="none" stroke={W} strokeWidth="1.5" opacity="0.7" />
    </>
  ),
  // a painting cut into pieces that flip
  shards: (
    <>
      <rect width="120" height="70" fill="#3a3340" />
      <path d="M24 8H64L46 36Z" fill={Y} />
      <path d="M64 8H96L80 40Z" fill={R} />
      <path d="M24 8L46 36L24 62Z" fill={B} />
      <path d="M46 36L80 40L62 62H24Z" fill={W} />
      <path d="M80 40L96 8V62H62Z" fill={Y} />
      <path d="M86 46L104 42L98 62Z" fill={R} transform="rotate(14 98 50)" />
    </>
  ),
  // a dark floor, a torch finds a painting
  torch: (
    <>
      <defs>
        <radialGradient id="look-torch">
          <stop offset="0" stopColor="#fff6c8" stopOpacity="0.9" />
          <stop offset="1" stopColor="#fff6c8" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="120" height="70" fill={K} />
      <Art x={74} y={40} w={22} h={18} a={R} b={B} r={8} />
      <Art x={16} y={8} w={20} h={16} a={Y} b={B} r={-10} />
      <circle cx="58" cy="34" r="30" fill="url(#look-torch)" />
      <Art x={44} y={22} w={28} h={24} a={Y} b={R} r={-5} />
    </>
  ),
};

export default function LookPreview({ look }: { look: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 120 70" preserveAspectRatio="xMidYMid slice">
      {DRAWINGS[look]}
    </svg>
  );
}
