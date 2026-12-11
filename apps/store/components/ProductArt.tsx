import type { Art } from '@/lib/catalog';

/** Flat product illustrations drawn on a 200×200 grid. */
export function ProductArt({ art, accent, tile, className = '', label }: { art: Art; accent: string; tile: string; className?: string; label: string }) {
  const steel = '#C9CED1';
  const dark = '#23282B';
  const wood = '#B98B5E';
  return (
    <svg viewBox="0 0 200 200" className={className} role="img" aria-label={label} style={{ background: tile }}>
      <ellipse cx="100" cy="172" rx="58" ry="7" fill="#000" opacity="0.07" />
      {art === 'grinder' && (
        <g>
          <path d="M72 30h56l-8 38H80z" fill="#fff" opacity="0.75" />
          <path d="M80 44h40l-3 18H83z" fill={wood} opacity="0.55" />
          <rect x="70" y="66" width="60" height="24" rx="4" fill={accent} />
          <rect x="66" y="88" width="68" height="80" rx="8" fill={accent} />
          <rect x="80" y="112" width="40" height="42" rx="5" fill="#fff" opacity="0.18" />
          <rect x="84" y="134" width="32" height="18" rx="3" fill={wood} opacity="0.8" />
          <circle cx="122" cy="98" r="5" fill="#fff" opacity="0.85" />
        </g>
      )}
      {art === 'grinder-pro' && (
        <g>
          <path d="M84 26h32l-4 26H88z" fill="#fff" opacity="0.7" />
          <rect x="70" y="50" width="60" height="30" rx="15" fill={steel} />
          <circle cx="100" cy="65" r="9" fill={accent} />
          <rect x="72" y="78" width="56" height="90" rx="6" fill={accent} />
          <rect x="86" y="122" width="28" height="34" rx="4" fill={steel} />
          <rect x="128" y="96" width="10" height="20" rx="3" fill={steel} />
        </g>
      )}
      {art === 'hand-grinder' && (
        <g>
          <rect x="82" y="58" width="36" height="110" rx="10" fill={accent} />
          <rect x="82" y="96" width="36" height="8" fill="#fff" opacity="0.25" />
          <rect x="94" y="40" width="12" height="20" rx="3" fill={steel} />
          <path d="M100 42 L150 30" stroke={steel} strokeWidth="6" strokeLinecap="round" />
          <circle cx="152" cy="30" r="9" fill={wood} />
        </g>
      )}
      {art === 'kettle' && (
        <g>
          <rect x="62" y="158" width="76" height="12" rx="4" fill={dark} />
          <rect x="70" y="150" width="60" height="10" rx="3" fill="#fff" opacity="0.5" />
          <path d="M66 82h68l-4 70H70z" fill={accent} />
          <rect x="72" y="74" width="56" height="10" rx="4" fill={accent} />
          <circle cx="100" cy="70" r="5" fill={accent} />
          <path d="M66 96 C40 96 34 70 26 54" stroke={accent} strokeWidth="7" fill="none" strokeLinecap="round" />
          <path d="M134 86 h12 a8 8 0 0 1 8 8 v34 a8 8 0 0 1 -8 8 h-12" stroke={wood} strokeWidth="8" fill="none" />
          <rect x="86" y="160" width="16" height="6" rx="2" fill="#7FD1B9" />
        </g>
      )}
      {art === 'stovetop-kettle' && (
        <g>
          <path d="M60 100 Q60 70 100 70 Q140 70 140 100 L144 160 H56 Z" fill={steel} />
          <path d="M70 108h60" stroke="#fff" strokeWidth="3" opacity="0.6" />
          <ellipse cx="100" cy="70" rx="22" ry="5" fill={accent} />
          <circle cx="100" cy="62" r="6" fill={dark} />
          <path d="M60 120 C38 118 30 92 22 78" stroke={steel} strokeWidth="7" fill="none" strokeLinecap="round" />
          <path d="M140 92 q22 2 18 40" stroke={dark} strokeWidth="8" fill="none" strokeLinecap="round" />
        </g>
      )}
      {art === 'dripper' && (
        <g>
          <path d="M60 64h80l-26 62H86z" fill="#fff" />
          <path d="M66 64h68" stroke={accent} strokeWidth="4" />
          <path d="M80 78l10 38M100 76v44M120 78l-10 38" stroke={accent} strokeWidth="2" opacity="0.35" />
          <rect x="70" y="124" width="60" height="8" rx="3" fill="#fff" />
          <path d="M140 74 q18 4 10 26" stroke="#fff" strokeWidth="7" fill="none" strokeLinecap="round" />
          <path d="M78 134h44l-4 34H82z" fill={accent} opacity="0.9" />
        </g>
      )}
      {art === 'flat-dripper' && (
        <g>
          <path d="M58 66h84l-16 52H74z" fill={steel} />
          <path d="M64 66h72" stroke="#fff" strokeWidth="3" />
          <rect x="66" y="116" width="68" height="8" rx="3" fill={dark} />
          <path d="M80 126h40l-3 42H83z" fill="#fff" opacity="0.8" />
          <path d="M84 150h32v14H86z" fill="#6B4A2E" opacity="0.8" />
        </g>
      )}
      {art === 'filters' && (
        <g>
          <path d="M56 70h88l-24 92H80z" fill="#F7F1E3" />
          <path d="M64 80h72l-21 80H85z" fill="#EFE4CB" />
          <path d="M72 92h56l-17 66H89z" fill="#E6D8B8" />
          <path d="M56 70h88" stroke={accent} strokeWidth="3" />
        </g>
      )}
      {art === 'espresso' && (
        <g>
          <rect x="46" y="40" width="108" height="128" rx="8" fill={steel} />
          <rect x="46" y="40" width="108" height="20" rx="8" fill={accent} />
          <rect x="56" y="70" width="88" height="10" rx="3" fill={accent} />
          <circle cx="132" cy="96" r="10" fill="#fff" />
          <path d="M132 96 l5 -5" stroke={dark} strokeWidth="2" />
          <rect x="70" y="86" width="34" height="12" rx="4" fill={dark} />
          <rect x="102" y="88" width="30" height="8" rx="4" fill={wood} />
          <rect x="76" y="118" width="22" height="22" rx="3" fill="#fff" />
          <rect x="56" y="150" width="88" height="8" rx="2" fill={dark} opacity="0.7" />
          <path d="M60 86 v40" stroke={dark} strokeWidth="3" />
        </g>
      )}
      {art === 'scale' && (
        <g>
          <rect x="40" y="118" width="120" height="40" rx="8" fill={accent} />
          <rect x="48" y="112" width="104" height="10" rx="4" fill="#3A4650" />
          <rect x="62" y="130" width="52" height="16" rx="3" fill="#0F1418" />
          <text x="68" y="143" fontSize="12" fill="#7FD1B9" fontFamily="monospace">18.4</text>
          <circle cx="132" cy="138" r="6" fill="#fff" opacity="0.8" />
        </g>
      )}
      {art === 'press' && (
        <g>
          <rect x="72" y="58" width="56" height="106" rx="8" fill={steel} />
          <rect x="72" y="70" width="56" height="6" fill="#fff" opacity="0.6" />
          <rect x="70" y="50" width="60" height="10" rx="4" fill={accent} />
          <rect x="97" y="28" width="6" height="24" fill={accent} />
          <circle cx="100" cy="26" r="7" fill={accent} />
          <path d="M128 78 q22 2 18 50 q-2 10 -18 10" stroke={accent} strokeWidth="8" fill="none" />
        </g>
      )}
      {art === 'cold-brew' && (
        <g>
          <rect x="66" y="56" width="68" height="110" rx="10" fill="#fff" opacity="0.6" />
          <rect x="72" y="92" width="56" height="68" rx="6" fill="#5B3A1E" opacity="0.85" />
          <rect x="88" y="62" width="24" height="96" rx="4" fill={steel} opacity="0.9" />
          <rect x="62" y="44" width="76" height="16" rx="5" fill={accent} />
        </g>
      )}
      {art === 'bag' && (
        <g>
          <path d="M64 50h72l6 118H58z" fill={accent} />
          <path d="M64 50h72v12H64z" fill="#000" opacity="0.18" />
          <rect x="74" y="92" width="52" height="48" rx="3" fill="#fff" opacity="0.92" />
          <rect x="82" y="102" width="36" height="5" rx="2" fill={accent} />
          <rect x="82" y="112" width="26" height="4" rx="2" fill={accent} opacity="0.4" />
          <rect x="82" y="120" width="30" height="4" rx="2" fill={accent} opacity="0.4" />
          <circle cx="100" cy="74" r="4" fill="#fff" opacity="0.5" />
        </g>
      )}
    </svg>
  );
}
