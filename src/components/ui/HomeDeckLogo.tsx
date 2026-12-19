interface HomeDeckLogoProps {
  className?: string;
}

export function HomeDeckLogo({ className = 'w-7 h-7' }: HomeDeckLogoProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id="hd-bg" x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#327A65" />
          <stop offset="100%" stopColor="#1E4B3E" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="url(#hd-bg)" />
      <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="7.25" stroke="#FAF6F0" strokeOpacity="0.14" strokeWidth="1.5" />
      {/* Roofline (Home) */}
      <path
        d="M8.5 14.75L16 8.5L23.5 14.75"
        stroke="#FAF6F0"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Stacked modular planes (Deck) */}
      <rect x="9.5" y="16.75" width="13" height="3.1" rx="1.55" fill="#FAF6F0" />
      <rect x="11.75" y="21.25" width="8.5" height="2.6" rx="1.3" fill="#FAF6F0" fillOpacity="0.6" />
    </svg>
  );
}
