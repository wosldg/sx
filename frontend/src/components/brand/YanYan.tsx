"use client";

type YanYanPose = "idle" | "wave" | "walk" | "cheer" | "think";

export default function YanYan({
  pose = "idle",
  size = 96,
  speech,
  className = "",
}: {
  pose?: YanYanPose;
  size?: number;
  speech?: string;
  className?: string;
}) {
  const animationClass =
    pose === "walk" ? "yanyan-walk" : pose === "cheer" ? "yanyan-cheer" : "yanyan-bob";

  return (
    <div className={className} style={{ position: "relative", width: size, height: size * 0.92 }}>
      {speech ? (
        <div className="yanyan-speech" style={{ position: "absolute", left: 0, top: -10, zIndex: 2 }}>
          {speech}
        </div>
      ) : null}
      <svg
        aria-label="焰焰"
        className={animationClass}
        fill="none"
        height={size * 0.92}
        role="img"
        viewBox="0 0 240 210"
        width={size}
      >
        <ellipse cx="128" cy="188" fill="#e6d7c2" rx="58" ry="10" />
        <path d="M28 118c-18-28 6-68 38-58 8 28 8 48-6 64-10 10-24 8-32-6z" fill="#ff8a3d" />
        <path d="M18 62l12-32 14 26" fill="#ffe08a" />
        <path d="M22 54l18-10 2 16" fill="#fff4c8" />
        <ellipse cx="142" cy="142" fill="#ff8a3d" rx="52" ry="40" />
        <ellipse cx="148" cy="152" fill="#ffe8c8" rx="28" ry="22" />
        <circle cx="150" cy="86" fill="#ff8a3d" r="44" />
        <path d="M118 64L108 18l36 36" fill="#ff8a3d" />
        <path d="M118 60L112 28l22 28" fill="#c24b27" />
        <path d="M176 62l22-42 8 48" fill="#ff8a3d" />
        <path d="M180 60l16-28 2 30" fill="#c24b27" />
        <ellipse cx="138" cy="94" fill="#fff" rx="13" ry="14" />
        <ellipse cx="168" cy="94" fill="#fff" rx="13" ry="14" />
        <circle cx="141" cy="96" fill="#1a1410" r="6" />
        <circle cx="171" cy="96" fill="#1a1410" r="6" />
        <circle cx="143" cy="94" fill="#fff" r="2" />
        <circle cx="173" cy="94" fill="#fff" r="2" />
        {pose === "think" ? (
          <path d="M154 118c6 0 14 0 18-4" stroke="#1a1410" strokeLinecap="round" strokeWidth="3" />
        ) : (
          <path d="M148 118c8 10 24 10 32-1" stroke="#1a1410" strokeLinecap="round" strokeWidth="3" />
        )}
        <ellipse cx="154" cy="112" fill="#1a1410" rx="5" ry="3.2" />
        {pose === "wave" ? (
          <g>
            <ellipse cx="196" cy="120" fill="#e07030" rx="10" ry="8" transform="rotate(-25 196 120)" />
            <path d="M154 108c6 2 12 2 18 0" stroke="#1a1410" strokeLinecap="round" strokeWidth="3" />
          </g>
        ) : (
          <path d="M154 108c6 2 12 2 18 0" stroke="#1a1410" strokeLinecap="round" strokeWidth="3" />
        )}
        <ellipse cx="118" cy="176" fill="#e07030" rx="12" ry="9" />
        <ellipse cx="172" cy="178" fill="#e07030" rx="12" ry="9" />
      </svg>
    </div>
  );
}
