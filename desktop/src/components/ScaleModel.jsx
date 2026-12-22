/* The scale as an untextured clay model, like an object in a 3D viewport. The stack grows with
   the weight on the tray, and its outline turns peach while a reading is being sent. */
const D = { x: 58, y: -40 };   // how far depth moves a point

function Box({ x, y, w, h, top, side, front, r = 5, outline }) {
  const t = `M${x} ${y} l${D.x} ${D.y} h${w} l${-D.x} ${-D.y} Z`;
  const s = `M${x + w} ${y} l${D.x} ${D.y} v${h} l${-D.x} ${-D.y} Z`;
  const f = `M${x} ${y} h${w} v${h} h${-w} Z`;
  return (
    <g strokeLinejoin="round" strokeWidth={r}>
      {outline && <path d={`M${x} ${y} l${D.x} ${D.y} h${w} v${h} l${-D.x} ${-D.y} h${-w} Z`} fill="none" stroke="var(--ecs-accent)" strokeWidth={r + 4} />}
      <path d={s} fill={side} stroke={side} /><path d={t} fill={top} stroke={top} /><path d={f} fill={front} stroke={front} />
    </g>
  );
}

export default function ScaleModel({ net = 0, lcd = ['', ''], sending, loose, className = '' }) {
  const h = net > 0 ? Math.max(5, Math.min(1, net / 5000) * 150) : 0;
  const lines = Math.min(28, Math.floor(h / (loose ? 3 : 6)));
  const x = 104, w = 168, base = 206;
  return (
    <svg viewBox="0 0 440 330" className={className} role="img" aria-label={`Model of the scale with ${Math.round(net)} grams on the tray`}>
      <defs>
        <linearGradient id="c-front" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--ecs-clay-2)" /><stop offset="1" stopColor="var(--ecs-clay-3)" /></linearGradient>
        <linearGradient id="c-top" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="var(--ecs-clay-1)" /><stop offset="1" stopColor="var(--ecs-clay-2)" /></linearGradient>
      </defs>
      <path d="M44 306 l58 -40 h312 l-58 40 Z" fill="rgb(0 0 0 / .16)" />
      <Box x={36} y={234} w={304} h={66} r={12} top="url(#c-top)" side="var(--ecs-clay-4)" front="url(#c-front)" />
      <Box x={58} y={210} w={260} h={9} r={7} top="var(--ecs-clay-2)" side="var(--ecs-clay-4)" front="var(--ecs-clay-3)" />
      {h > 0 && (
        <>
          <Box x={x} y={base - h} w={w} h={h} r={2} top="#E4E4E7" side="var(--ecs-clay-2)" front="#D2D3D7" outline={sending} />
          <g stroke="#A9AAB0" strokeWidth="0.75">
            {Array.from({ length: lines }, (_, i) => { const y = base - ((i + 1) * h) / (lines + 1); return <path key={i} d={`M${x + (i % 3)} ${y} H${x + w} l${D.x} ${D.y}`} fill="none" />; })}
          </g>
        </>
      )}
      <rect x="54" y="244" width="178" height="46" rx="5" fill="var(--ecs-lcd)" />
      <text fill="var(--ecs-lcd-ink)" fontFamily="var(--ecs-mono)" fontSize="15" xmlSpace="preserve"><tspan x="65" y="263">{(lcd[0] || '').slice(0, 16)}</tspan><tspan x="65" y="281">{(lcd[1] || '').slice(0, 16)}</tspan></text>
      {[0, 1, 2].map((i) => [0, 1].map((j) => <rect key={`${i}${j}`} x={250 + i * 27} y={246 + j * 23} width="21" height="17" rx="4" fill="var(--ecs-clay-4)" />))}
    </svg>
  );
}
