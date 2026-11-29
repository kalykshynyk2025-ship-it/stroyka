import React from 'react';

export const PlayerAvatar: React.FC<{
  avatarId: string;
  color: string;
  size?: number;
}> = ({ avatarId, color, size = 36 }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      className="shrink-0 rounded-full"
      aria-hidden="true"
    >
      <circle cx="20" cy="20" r="19" fill={color} fillOpacity="0.16" stroke={color} strokeWidth="2" />
      {avatarId === 'architect' && (
        <g fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 28L20 11L28 28" />
          <path d="M14.5 23H25.5" />
          <circle cx="20" cy="11" r="2" fill={color} />
        </g>
      )}
      {avatarId === 'engineer' && (
        <g fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M11 22C11 16.5 15 13 20 13C25 13 29 16.5 29 22H11Z" />
          <path d="M9 22H31" />
          <path d="M15 26C16.5 28 23.5 28 25 26" />
        </g>
      )}
      {avatarId === 'mason' && (
        <g fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="11" y="14" width="18" height="6" rx="1.5" />
          <rect x="14" y="21" width="12" height="6" rx="1.5" />
          <line x1="20" y1="14" x2="20" y2="20" />
        </g>
      )}
      {avatarId === 'pilot' && (
        <g fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="11" y="15" width="8" height="6" rx="2.5" />
          <rect x="21" y="15" width="8" height="6" rx="2.5" />
          <line x1="19" y1="18" x2="21" y2="18" />
          <path d="M15 26C17.5 28 22.5 28 25 26" />
        </g>
      )}
      {avatarId === 'artist' && (
        <g fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 11L27 25H13L20 11Z" />
          <circle cx="20" cy="21" r="2.2" fill={color} />
        </g>
      )}
      {avatarId === 'captain' && (
        <g fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 24L14 14L20 18L26 14L28 24H12Z" />
          <line x1="12" y1="27" x2="28" y2="27" />
        </g>
      )}
    </svg>
  );
};
