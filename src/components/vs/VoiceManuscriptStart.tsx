import { memo, useId, type CSSProperties } from 'react';

// Both ends stay anchored. The crests travel at different speeds, without a frame loop.
function strand(t: number, phase: number, rear: boolean) {
  const swing = Math.sin(phase);
  const lift = Math.sin(phase + Math.PI / 2);
  const point = (n: number) => Math.round(n * 10) / 10;
  if (rear) {
    const a = point(129 - 45 * t + 9 * swing);
    const b = point(43 + 48 * t - 8 * lift);
    return `M5 83 C91 83 127 ${a} ${point(178 - 16 * lift)} ${a} C230 ${a} 243 ${b} ${point(294 - 18 * swing)} ${b} S386 83 436 83`;
  }
  const left = point(83 + (41 - 92 * t) * (1 + .22 * swing));
  const middle = point(83 + (98 * t - 61) * (.9 + .19 * lift));
  const right = point(83 + (47 - 76 * t) * (1 - .24 * swing));
  return `M2 83 C72 83 90 ${left} ${point(132 + 15 * lift)} ${left} S195 ${middle} ${point(235 + 17 * swing)} ${middle} C284 ${middle} ${point(302 - 26 * t)} ${right} ${point(342 - 12 * lift)} ${right} S387 83 438 83`;
}

const threads = Array.from({ length: 69 }, (_, index) => {
  const rear = index >= 44;
  const t = rear ? (index - 44) / 24 : index / 43;
  const frames = Array.from({ length: 4 }, (_, n) => strand(t, n * Math.PI / 2, rear));
  const style = Object.fromEntries(frames.map((d, i) => ['--strand-' + i, `path("${d}")`])) as CSSProperties;
  return { d: frames[0], style, opacity: rear ? .32 : .36 + Math.abs(t - .5) * .4 };
});

function VoiceManuscriptStart({ longForm }: { longForm: boolean }) {
  const ribbonId = 'voice-ink-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  return (
    <div className="vs-manuscript-start" aria-hidden="true">
      <svg viewBox="0 0 440 156" fill="none" focusable="false">
        <defs>
          <linearGradient id={ribbonId} x1="0" y1="0" x2="440" y2="0" gradientUnits="userSpaceOnUse">
            <stop stopColor="#35c9ef" stopOpacity="0"/>
            <stop offset=".12" stopColor="#1bc3f6"/>
            <stop offset=".33" stopColor="#137cfb"/>
            <stop offset=".51" stopColor="#5454f5"/>
            <stop offset=".72" stopColor="#aa57f4"/>
            <stop offset=".88" stopColor="#fc80ae"/>
            <stop offset="1" stopColor="#fc83a9" stopOpacity="0"/>
          </linearGradient>
        </defs>
        <g stroke={`url(#${ribbonId})`} strokeLinecap="round">
          {threads.map((thread, i) => <path key={i} strokeWidth=".95" {...thread} />)}
        </g>
      </svg>
      <strong>{longForm ? '输入或粘贴长文' : '输入或粘贴文案'}</strong>
      <span>也可以将 TXT 文稿拖到这里</span>
    </div>
  );
}
export default memo(VoiceManuscriptStart);
