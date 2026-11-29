import React from 'react';

export const LogoTowerIcon: React.FC<{ size?: number }> = ({ size = 40 }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="shrink-0">
    <defs>
      <linearGradient id="logoGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#946DF5" />
        <stop offset="100%" stopColor="#7548E8" />
      </linearGradient>
    </defs>
    <rect x="4" y="4" width="40" height="40" rx="12" fill="url(#logoGrad)" />
    <rect x="12" y="29" width="24" height="8" rx="2" fill="#D95B4D" stroke="#F5E8D0" strokeWidth="1.5" />
    <rect x="15" y="20" width="18" height="8" rx="2" fill="#A96D43" stroke="#F5E8D0" strokeWidth="1.5" />
    <polygon points="24,9 33,19 15,19" fill="#B7F542" stroke="#F5E8D0" strokeWidth="1.5" strokeLinejoin="round" />
  </svg>
);

export const Coin3DIcon: React.FC<{ size?: number }> = ({ size = 24 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" className="shrink-0">
    <circle cx="14" cy="15" r="11" fill="#C97C10" />
    <circle cx="14" cy="13" r="11" fill="#FFB83D" stroke="#FFF3C4" strokeWidth="1.5" />
    <circle cx="14" cy="13" r="7.5" fill="none" stroke="#D97706" strokeWidth="1.5" />
    <path d="M14 8.5L15.4 11.4L18.5 11.8L16.2 14L16.8 17.1L14 15.6L11.2 17.1L11.8 14L9.5 11.8L12.6 11.4Z" fill="#FFF7D6" />
  </svg>
);

export const Icon3DPlay: React.FC = () => (
  <svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true" className="shrink-0">
    <circle cx="18" cy="19" r="15" fill="#542DC2" />
    <circle cx="18" cy="17" r="15" fill="#7548E8" />
    <path d="M14.5 11.5L25.5 17.5L14.5 23.5Z" fill="#B7F542" stroke="#FFFFFF" strokeWidth="1.4" strokeLinejoin="round" />
  </svg>
);

export const Icon3DCreateRoom: React.FC = () => (
  <svg width="32" height="32" viewBox="0 0 36 36" aria-hidden="true" className="shrink-0">
    <polygon points="18,6 31,13 18,20 5,13" fill="#FFF3D1" />
    <polygon points="5,13 18,20 18,31 5,24" fill="#D95B4D" />
    <polygon points="31,13 18,20 18,31 31,24" fill="#A96D43" />
    <circle cx="27" cy="25" r="7" fill="#7548E8" stroke="#FFFFFF" strokeWidth="1.5" />
    <path d="M27 21.5V28.5M23.5 25H30.5" stroke="#B7F542" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

export const Icon3DJoinRoom: React.FC = () => (
  <svg width="32" height="32" viewBox="0 0 36 36" aria-hidden="true" className="shrink-0">
    <rect x="7" y="6" width="16" height="24" rx="4" fill="#542DC2" />
    <rect x="9" y="8" width="12" height="20" rx="2.5" fill="#48C9D8" />
    <path d="M29 18H16M24 13L29 18L24 23" fill="none" stroke="#FFB83D" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const Icon3DSandbox: React.FC = () => (
  <svg width="32" height="32" viewBox="0 0 36 36" aria-hidden="true" className="shrink-0">
    <rect x="6" y="18" width="12" height="12" rx="3" fill="#D95B4D" stroke="#FFFFFF" strokeWidth="1.4" />
    <rect x="18" y="18" width="12" height="12" rx="3" fill="#A96D43" stroke="#FFFFFF" strokeWidth="1.4" />
    <polygon points="18,5 26,17 10,17" fill="#FFB83D" stroke="#FFFFFF" strokeWidth="1.4" strokeLinejoin="round" />
  </svg>
);

export const Icon3DFriends: React.FC = () => (
  <svg width="32" height="32" viewBox="0 0 36 36" aria-hidden="true" className="shrink-0">
    <circle cx="13" cy="14" r="5" fill="#48C9D8" stroke="#7548E8" strokeWidth="1.5" />
    <path d="M5.5 28C5.5 23.5 8.8 20.5 13 20.5C17.2 20.5 20.5 23.5 20.5 28" fill="#48C9D8" stroke="#7548E8" strokeWidth="1.5" strokeLinecap="round" />
    <circle cx="24" cy="15" r="4.5" fill="#FFB83D" stroke="#7548E8" strokeWidth="1.5" />
    <path d="M18 28C18 24 20.7 21.5 24 21.5C27.3 21.5 30 24 30 28" fill="#FFB83D" stroke="#7548E8" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);
