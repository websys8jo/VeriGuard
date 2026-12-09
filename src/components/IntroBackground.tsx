const NODES = [
  { id: 1, x: 80, y: 60 }, { id: 2, x: 180, y: 140 }, { id: 3, x: 140, y: 230 },
  { id: 4, x: 260, y: 90 }, { id: 5, x: 340, y: 200 }, { id: 6, x: 420, y: 50 },
  { id: 7, x: 480, y: 170 }, { id: 8, x: 560, y: 260 }, { id: 9, x: 620, y: 110 },
  { id: 10, x: 700, y: 40 }, { id: 11, x: 760, y: 190 }, { id: 12, x: 840, y: 90 },
  { id: 13, x: 900, y: 240 }, { id: 14, x: 960, y: 150 }, { id: 15, x: 1040, y: 70 },
  { id: 16, x: 1100, y: 200 }, { id: 17, x: 600, y: 330 }, { id: 18, x: 880, y: 340 },
  { id: 19, x: 300, y: 320 }, { id: 20, x: 1140, y: 100 },
];

const EDGES: [number, number][] = [
  [1, 2], [2, 3], [2, 4], [4, 6], [4, 5], [5, 3], [5, 8], [6, 9], [6, 10],
  [9, 7], [7, 8], [9, 11], [9, 12], [12, 10], [12, 13], [13, 14], [14, 11],
  [14, 15], [15, 16], [15, 20], [16, 13], [8, 17], [13, 18], [5, 19],
];

// A node tagged "active" to suggest the rule the model is currently weighing.
const ACTIVE = new Set([6, 9, 14, 15]);

const byId = new Map(NODES.map((n) => [n.id, n]));

/**
 * Ambient texture behind the hero text: a loose, sparse graph — the one
 * thing this product actually is (rule trees, embedding neighborhoods).
 * Static, not a looping animation; kept low-contrast enough to sit under
 * body text in both themes without a scrim.
 */
export function IntroBackground() {
  return (
    <svg
      viewBox="0 0 1200 420"
      preserveAspectRatio="xMidYMid slice"
      className="intro-bg"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="introFade" cx="38%" cy="42%" r="75%">
          <stop offset="0%" stopColor="white" stopOpacity="0.35" />
          <stop offset="55%" stopColor="white" stopOpacity="0.85" />
          <stop offset="100%" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <mask id="introMask">
          <rect width="1200" height="420" fill="url(#introFade)" />
        </mask>
      </defs>
      <g mask="url(#introMask)">
        {EDGES.map(([a, b]) => {
          const n1 = byId.get(a)!;
          const n2 = byId.get(b)!;
          return <line key={`${a}-${b}`} x1={n1.x} y1={n1.y} x2={n2.x} y2={n2.y} className="intro-bg-edge" />;
        })}
        {NODES.map((n) => (
          <circle key={n.id} cx={n.x} cy={n.y} r={ACTIVE.has(n.id) ? 4 : 2.5} className={ACTIVE.has(n.id) ? "intro-bg-node-active" : "intro-bg-node"} />
        ))}
      </g>
    </svg>
  );
}
