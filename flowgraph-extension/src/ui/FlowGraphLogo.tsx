import React from 'react';

export function FlowGraphLogo() {
  return (
    <span className="fg-symbol" aria-hidden="true">
      <svg
        className="fg-symbol-svg"
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          className="fg-logo-f"
          d="M14 47V21.5Q14 17 18.5 17H27.8M14 32H24.8"
          strokeWidth="4.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          className="fg-logo-g"
          d="M49.6 21.6C48 18.2 45.2 17 41.4 17H40.4C35.8 17 33.5 19.8 33.5 24.4V39.6C33.5 44.2 35.8 47 40.4 47H43.8C48 47 50 44.5 50 40.2V32H42.5"
          strokeWidth="4.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle
          className="point"
          cx="42.5"
          cy="32"
          r="2.9"
          strokeWidth="2.1"
        />
      </svg>
    </span>
  );
}
