import React from 'react';

function CategoryArt({ category }) {
  const normalized = String(category || '').toLowerCase();

  if (normalized.includes('coconut')) {
    return (
      <>
        <circle cx="47" cy="49" r="27" fill="#8b5a35" />
        <circle cx="47" cy="49" r="20" fill="#fff9e8" />
        <circle cx="47" cy="49" r="14" fill="#d9c49a" />
        <path d="M35 29c8-8 22-9 31-2" fill="none" stroke="#5f3d28" strokeWidth="5" strokeLinecap="round" />
      </>
    );
  }

  if (normalized.includes('flax')) {
    return (
      <>
        <ellipse cx="33" cy="34" rx="10" ry="18" fill="#8a6348" transform="rotate(-28 33 34)" />
        <ellipse cx="63" cy="30" rx="10" ry="18" fill="#6f4b38" transform="rotate(32 63 30)" />
        <ellipse cx="48" cy="58" rx="11" ry="19" fill="#9b7251" transform="rotate(8 48 58)" />
        <ellipse cx="70" cy="66" rx="9" ry="16" fill="#75503c" transform="rotate(48 70 66)" />
        <ellipse cx="27" cy="68" rx="9" ry="16" fill="#75503c" transform="rotate(-40 27 68)" />
      </>
    );
  }

  if (normalized.includes('sunflower')) {
    return (
      <>
        <circle cx="48" cy="48" r="16" fill="#8b5a28" />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
          <ellipse
            key={angle}
            cx="48"
            cy="20"
            rx="9"
            ry="15"
            fill="#e7b74f"
            transform={`rotate(${angle} 48 48)`}
          />
        ))}
        <circle cx="48" cy="48" r="8" fill="#5e4029" />
      </>
    );
  }

  if (normalized.includes('sesame')) {
    return (
      <>
        {[
          [30, 29], [49, 24], [68, 31], [27, 49], [48, 47], [70, 52],
          [32, 70], [52, 68], [71, 72],
        ].map(([x, y], index) => (
          <ellipse key={index} cx={x} cy={y} rx="7" ry="11" fill="#e0c88d" transform={`rotate(${index * 23} ${x} ${y})`} />
        ))}
      </>
    );
  }

  if (normalized.includes('groundnut')) {
    return (
      <>
        <path d="M25 59c7-34 40-40 48-13 5 17-14 35-29 28-12-5-21-7-19-15Z" fill="#b07a45" />
        <path d="M31 60c9-18 23-27 36-23" fill="none" stroke="#e1b77d" strokeWidth="5" strokeLinecap="round" />
        <path d="M52 31c13 2 22 12 23 24" fill="none" stroke="#81522f" strokeWidth="3" strokeLinecap="round" />
      </>
    );
  }

  if (normalized.includes('olive')) {
    return (
      <>
        <path d="M22 76c19-20 33-35 55-55" fill="none" stroke="#617743" strokeWidth="4" strokeLinecap="round" />
        <ellipse cx="32" cy="61" rx="13" ry="7" fill="#99a869" transform="rotate(-35 32 61)" />
        <ellipse cx="49" cy="48" rx="13" ry="7" fill="#809854" transform="rotate(-35 49 48)" />
        <ellipse cx="66" cy="34" rx="13" ry="7" fill="#a6b77a" transform="rotate(-35 66 34)" />
        <circle cx="43" cy="57" r="8" fill="#4d6030" />
        <circle cx="62" cy="40" r="8" fill="#4d6030" />
      </>
    );
  }

  if (normalized.includes('castor')) {
    return (
      <>
        <path d="M49 18c14 11 21 27 16 43-4 13-15 20-28 13-12-7-17-22-11-35 5-12 14-18 23-21Z" fill="#8f6b49" />
        <circle cx="49" cy="38" r="8" fill="#c69a65" />
        <circle cx="38" cy="55" r="6" fill="#c69a65" />
        <circle cx="58" cy="59" r="6" fill="#c69a65" />
        <circle cx="49" cy="72" r="5" fill="#c69a65" />
      </>
    );
  }

  if (normalized.includes('almond')) {
    return (
      <>
        <path d="M45 18c16 13 25 29 20 47-4 14-17 20-30 13-13-7-16-22-9-35 6-12 13-20 19-25Z" fill="#b98252" />
        <path d="M47 26c10 11 15 25 11 42" fill="none" stroke="#e0b689" strokeWidth="4" strokeLinecap="round" />
        <path d="M37 31c-6 12-6 26 0 37" fill="none" stroke="#8f603d" strokeWidth="3" strokeLinecap="round" />
      </>
    );
  }

  return (
    <>
      <path d="M48 20c17 18 24 31 19 45-4 12-13 18-24 18-11-1-19-8-21-20-3-14 8-29 26-43Z" fill="#e5ad44" />
      <path d="M48 31c8 12 10 24 5 37" fill="none" stroke="#fff1bd" strokeWidth="5" strokeLinecap="round" />
    </>
  );
}

export function CategoryIllustration({ category }) {
  return (
    <div className="category-illustration" aria-hidden="true">
      <svg viewBox="0 0 96 96" role="img">
        <circle cx="48" cy="48" r="43" fill="#fff7df" opacity="0.88" />
        <CategoryArt category={category} />
      </svg>
    </div>
  );
}
