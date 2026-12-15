const base = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

export const IconBack = () => (
  <svg {...base}>
    <path d="M15 5l-7 7 7 7" />
  </svg>
);
export const IconWalk = () => (
  <svg {...base}>
    <circle cx="13" cy="4.5" r="1.8" />
    <path d="M9 21l2.5-6.5L14 17v4M7.5 12l2-4.5 4 1 2.5 3.5M11.5 14.5l-1-4" />
  </svg>
);
export const IconCube = () => (
  <svg {...base}>
    <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
    <path d="M4 7.5l8 4.5 8-4.5M12 12v9" />
  </svg>
);
export const IconLink = () => (
  <svg {...base}>
    <path d="M10 14a4 4 0 005.66 0l3-3a4 4 0 00-5.66-5.66l-1 1" />
    <path d="M14 10a4 4 0 00-5.66 0l-3 3a4 4 0 005.66 5.66l1-1" />
  </svg>
);
export const IconExpand = () => (
  <svg {...base}>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </svg>
);
export const IconSettings = () => (
  <svg {...base}>
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="10" cy="17" r="2" />
  </svg>
);
export const IconHelp = () => (
  <svg {...base}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.1-1.5 2.2M12 17h.01" />
  </svg>
);
export const IconInfo = () => (
  <svg {...base}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v6M12 7.5h.01" />
  </svg>
);
export const IconMap = () => (
  <svg {...base}>
    <path d="M9 4L3 6.5v13.5L9 17.5l6 2.5 6-2.5V4l-6 2.5L9 4zM9 4v13.5M15 6.5V20" />
  </svg>
);
export const IconHome = () => (
  <svg {...base}>
    <path d="M4 11l8-7 8 7M6 9.5V20h12V9.5" />
  </svg>
);
export const IconClose = () => (
  <svg {...base}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);
export const IconSearch = () => (
  <svg {...base}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M20 20l-4.2-4.2" />
  </svg>
);
export const IconPin = () => (
  <svg {...base}>
    <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0113 0c0 5.4-6.5 11-6.5 11z" />
    <circle cx="12" cy="10" r="2.3" />
  </svg>
);

/** Big direction arrow for turn by turn guidance. */
export function TurnArrow({ turn }: { turn: 'straight' | 'left' | 'right' | 'around' | 'arrive' }) {
  const p = { ...base, width: 30, height: 30, strokeWidth: 2.4 };
  if (turn === 'arrive')
    return (
      <svg {...p}>
        <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0113 0c0 5.4-6.5 11-6.5 11z" />
        <circle cx="12" cy="10" r="2.3" />
      </svg>
    );
  if (turn === 'around')
    return (
      <svg {...p}>
        <path d="M8 20V10a4 4 0 018 0v4M12 11l4 4 4-4" />
      </svg>
    );
  const rot = turn === 'left' ? -90 : turn === 'right' ? 90 : 0;
  return (
    <svg {...p} style={{ transform: `rotate(${rot}deg)` }}>
      <path d="M12 20V5M6 11l6-6 6 6" />
    </svg>
  );
}
export const IconPlay = () => (
  <svg {...base} width={14} height={14}>
    <path d="M7 5l12 7-12 7V5z" fill="currentColor" />
  </svg>
);
export const IconRoom = () => (
  <svg {...base}>
    <path d="M4 4h16v16H4z" />
    <path d="M4 13h6v7M14 4v6h6" />
  </svg>
);
export const IconTag = () => (
  <svg {...base}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const IconStar = () => (
  <svg {...base}>
    <path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z" />
  </svg>
);
export const IconTrash = () => (
  <svg {...base} width={15} height={15}>
    <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" />
  </svg>
);
export const IconPhone = () => (
  <svg {...base}>
    <rect x="7" y="2.5" width="10" height="19" rx="2" />
    <path d="M11 18.5h2" />
  </svg>
);
/** A question for Claude. */
export const IconAsk = () => (
  <svg {...base}>
    <path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7l-4.5 3.5V16H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" />
    <path d="M10 9.2a2 2 0 1 1 2.6 1.9c-.4.1-.6.5-.6.9v.4M12 14.2v.1" />
  </svg>
);
/** Something Claude spotted in the scan. */
export const IconEye = () => (
  <svg {...base}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="2.8" />
  </svg>
);
export const IconMore = () => (
  <svg {...base}>
    <circle cx="5.5" cy="12" r="1.2" fill="currentColor" />
    <circle cx="12" cy="12" r="1.2" fill="currentColor" />
    <circle cx="18.5" cy="12" r="1.2" fill="currentColor" />
  </svg>
);
export const IconRoute = () => (
  <svg {...base}>
    <circle cx="6" cy="18" r="2" />
    <circle cx="18" cy="6" r="2" />
    <path d="M8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7" />
  </svg>
);
