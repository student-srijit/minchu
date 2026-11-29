/** Stylised radar: villages, a storm cell sweeping north-east, and a phone ringing in its path. Pure SVG + CSS. */
export default function HeroVisual() {
  const villages = [
    [70, 250], [120, 210], [160, 290], [205, 240], [250, 180], [280, 270], [320, 220], [360, 160], [395, 250], [430, 200],
    [110, 320], [190, 340], [300, 330], [380, 310], [450, 300], [150, 150], [230, 120], [330, 110], [420, 130], [470, 230],
  ];
  return (
    <div className="relative aspect-[5/4] w-full overflow-hidden rounded-[28px] border border-line bg-[#0b1016] shadow-[0_40px_120px_rgba(0,0,0,0.55)]">
      <svg viewBox="0 0 520 416" className="absolute inset-0 h-full w-full" aria-hidden>
        <defs>
          <radialGradient id="storm" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#dc3c3d" stopOpacity="0.75" />
            <stop offset="55%" stopColor="#f18a59" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#f18a59" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="sweep" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#ffd23f" stopOpacity="0" />
            <stop offset="100%" stopColor="#ffd23f" stopOpacity="0.16" />
          </linearGradient>
          <pattern id="grid" width="26" height="26" patternUnits="userSpaceOnUse">
            <path d="M26 0H0V26" fill="none" stroke="#1a2430" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="520" height="416" fill="url(#grid)" />
        {/* river */}
        <path d="M-10 360 C 90 330, 140 380, 230 350 S 400 300, 540 330" fill="none" stroke="#173049" strokeWidth="6" />
        {/* forecast cone */}
        <path d="M60 330 L 215 150 L 330 220 L 150 380 Z" fill="#ffd23f" fillOpacity="0.05" stroke="#ffd23f" strokeOpacity="0.45" strokeDasharray="4 5" />
        {/* storm cell moving NE */}
        <g>
          <animateTransform attributeName="transform" type="translate" from="-40 60" to="150 -110" dur="14s" repeatCount="indefinite" />
          <circle cx="120" cy="300" r="70" fill="url(#storm)" />
          <circle cx="120" cy="300" r="34" fill="none" stroke="#dc3c3d" strokeWidth="1.5" />
          <text x="120" y="304" textAnchor="middle" fill="#ffd23f" fontSize="10" fontWeight="700" letterSpacing="0.06em">
            38 km/h NE
          </text>
          {[[-20, -12], [18, 10], [5, -30], [-8, 22], [30, -18]].map(([dx, dy], i) => (
            <path key={i} d={`M${123 + dx} ${288 + dy} l-5 9 h5 l-4 9`} stroke="#fff6c8" strokeWidth="1.6" fill="none" opacity="0">
              <animate attributeName="opacity" values="0;1;0;0" keyTimes="0;0.05;0.15;1" dur={`${1.7 + i * 0.37}s`} begin={`${i * 0.5}s`} repeatCount="indefinite" />
            </path>
          ))}
        </g>
        {villages.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={3} fill={i % 5 === 1 ? "#f18a59" : i % 7 === 3 ? "#dc3c3d" : i % 4 === 0 ? "#fbb315" : "#4a5c72"} />
        ))}
        {/* radar sweep */}
        <g style={{ transformOrigin: "260px 208px" }} className="animate-sweep">
          <path d="M260 208 L 520 208 A 260 260 0 0 0 476 63 Z" fill="url(#sweep)" />
        </g>
        <circle cx="260" cy="208" r="120" fill="none" stroke="#1f2b39" />
        <circle cx="260" cy="208" r="200" fill="none" stroke="#1a2430" />
        {/* Basamma's village */}
        <g>
          <circle cx="250" cy="180" r="7" fill="#f18a59" stroke="#0b1016" strokeWidth="2" />
          <circle cx="250" cy="180" r="7" fill="none" stroke="#f18a59" strokeWidth="2">
            <animate attributeName="r" values="7;22" dur="1.4s" repeatCount="indefinite" />
            <animate attributeName="opacity" values="0.9;0" dur="1.4s" repeatCount="indefinite" />
          </circle>
          <line x1="250" y1="180" x2="280" y2="196" stroke="#0aac23" strokeWidth="1.5" strokeDasharray="3 3" />
          <rect x="277" y="193" width="9" height="9" fill="#0aac23" rx="2" />
        </g>
      </svg>

      {/* phone card */}
      <div className="absolute right-[5%] top-[8%] w-[46%] max-w-[230px] rounded-2xl border border-line-2 bg-[#121a24]/95 p-3 shadow-2xl backdrop-blur animate-ring-shake [animation-duration:1.2s] [animation-iteration-count:3]">
        <div className="flex items-center gap-2">
          <span className="grid size-7 place-items-center rounded-full bg-good text-white">📞</span>
          <div className="leading-tight">
            <div className="text-[11px] font-semibold">Minchu ⚡ 1077</div>
            <div className="text-[10px] text-faint">calling Basamma · keypad phone</div>
          </div>
        </div>
        <p className="mt-2 font-kn text-[12px] leading-relaxed text-[#e9eef5]">ಮಿಂಚು ಎಚ್ಚರಿಕೆ! ಸುಮಾರು 25 ನಿಮಿಷದಲ್ಲಿ ನಿಮ್ಮ ಊರಿಗೆ ಗುಡುಗು-ಮಿಂಚು ಬರಲಿದೆ. ಹತ್ತಿರದ ಪಕ್ಕಾ ಕಟ್ಟಡಕ್ಕೆ ಹೋಗಿ: ಸರ್ಕಾರಿ ಆಸ್ಪತ್ರೆ ಜವಳಗೇರಾ, 350 ಮೀಟರ್…</p>
        <div className="mt-2 grid grid-cols-2 gap-1.5 text-center text-[10px] font-semibold">
          <span className="rounded-md bg-[#0aac23]/20 py-1 text-[#7ff08f]">1 · ಸುರಕ್ಷಿತ</span>
          <span className="rounded-md bg-[#e76624]/20 py-1 text-[#ffb08a]">2 · ಸಹಾಯ</span>
        </div>
      </div>

      <div className="absolute bottom-[6%] left-[5%] rounded-xl border border-line bg-[#121a24]/90 px-3 py-2 text-[11px] backdrop-blur">
        <div className="flex items-center gap-2">
          <span className="size-2 rounded-full bg-good" />
          <span className="text-muted">Basamma pressed</span>
          <b className="text-text">1 · safe</b>
          <span className="text-faint">· 1m 42s</span>
        </div>
      </div>
    </div>
  );
}
