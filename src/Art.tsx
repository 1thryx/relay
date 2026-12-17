export function Mark() {
  return (
    <svg
      width="33"
      height="30"
      viewBox="0 0 34 30"
      fill="none"
      aria-label="Rivlea"
    >
      <path d="M1 13.7 11.5 1h11l-5 6H32l-5.5 6.7z" fill="#9A91FF" />
      <path d="M33 16.3 22.5 29h-11l5-6H2l5.5-6.7z" fill="var(--accent)" />
    </svg>
  );
}
export function DriveLogo({ size = 21 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 36 32" aria-hidden>
      <path fill="#0066da" d="M0 26 3.3 32h8.1l4-7-4-6.7H4z" />
      <path fill="#00ac47" d="M11.9 1 1 20a6 6 0 0 0 0 6l2.7 4.6L18 6 15 0z" />
      <path fill="#ea4335" d="M24.2 1 35 20a6 6 0 0 1 0 6l-2.6 4.6L18 6l3-6z" />
      <path fill="#00832d" d="m12 1 6 10.5L24 1Q23 0 21 0h-6q-2 0-3 1" />
      <path
        fill="#2684fc"
        d="M10 21h16l6.4 9.6Q31.4 32 29 32H7q-2.4 0-3.4-1.4z"
      />
      <path
        fill="#0066da"
        d="M.6 21h11.9L6.3 32Q4 32 3 30L.8 26a5 5 0 0 1-.2-5"
      />
      <path fill="#ffba00" d="M24 1 35.4 21H23.6L18 11.5z" />
      <path
        fill="#ea4335"
        d="M35.4 21H23.6l6.2 11q2-.3 3-2l2.3-4a6 6 0 0 0 .3-5"
      />
    </svg>
  );
}
export function Google() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17">
      <path
        fill="#4285F4"
        d="M23.5 12.3q0-1.2-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.8c2.3-2 3.6-5.1 3.6-8.8"
      />
      <path
        fill="#34A853"
        d="M12 24c3.3 0 6.1-1.1 8.1-3l-4-3c-1 .7-2.4 1.1-4.1 1.1-3.2 0-5.9-2.1-6.9-5H1v3.2A12 12 0 0 0 12 24"
      />
      <path
        fill="#FBBC05"
        d="M5.2 14.3a7.5 7.5 0 0 1 0-4.6V6.5H1.3a12 12 0 0 0 0 11z"
      />
      <path
        fill="#EA4335"
        d="M12 4.8c1.9 0 3.4.6 4.7 1.8l3.5-3.4A11.8 11.8 0 0 0 1.3 6.5l3.9 3.2A7.2 7.2 0 0 1 12 4.8"
      />
    </svg>
  );
}
export function FolderArt() {
  return (
    <svg className="art" viewBox="0 0 300 165" fill="none" aria-hidden>
      <defs>
        <linearGradient id="front" x1=".2" x2=".55" y1="0" y2="1">
          <stop stopColor="#a7a1ff" />
          <stop offset=".3" stopColor="#897fff" />
          <stop offset=".97" stopColor="#6256e9" />
        </linearGradient>
        <linearGradient id="back" x2="1" y2=".7">
          <stop stopColor="#8c80ff" />
          <stop offset="1" stopColor="#4135ab" />
        </linearGradient>
        <linearGradient id="paper" x2="0" y2="1">
          <stop stopColor="#fff" />
          <stop offset="1" stopColor="#b7b7df" />
        </linearGradient>
        <linearGradient id="sky" x2=".55" y2="1">
          <stop stopColor="#84ddff" />
          <stop offset="1" stopColor="#3789ed" />
        </linearGradient>
        <linearGradient id="coral" x2=".35" y2="1">
          <stop stopColor="#ffc095" />
          <stop offset="1" stopColor="#fa7182" />
        </linearGradient>
        <filter id="shadow" x="-40%" y="-40%" width="180%" height="210%">
          <feDropShadow
            dx="1"
            dy="5"
            stdDeviation="5"
            floodColor="#10083d"
            floodOpacity=".42"
          />
        </filter>
        <radialGradient id="base">
          <stop stopColor="#07051c" stopOpacity=".8" />
          <stop offset="1" stopColor="#100729" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="151" cy="146" rx="97" ry="11" fill="url(#base)" />
      <g stroke="#9388f4" strokeLinecap="round">
        <path
          d="M95 117C59 126 14 101 45 86S80 115 49 103 5 68 24 50M203 108C236 115 268 88 249 79S230 102 258 89 293 47 276 42"
          strokeDasharray="3 5"
          opacity=".54"
        />
        <path
          d="M66 41v10m-5-5h10m175 69v10m-5-5h10M208 15v6m-3-3h6"
          strokeWidth="1.7"
        />
      </g>
      <g fill="#aca3ff">
        <circle cx="35" cy="118" r="2.4" />
        <circle cx="267" cy="66" r="1.9" />
        <circle cx="105" cy="17" r="1.5" />
        <path d="m237 29 2 7 7 2-7 2-2 7-2-7-7-2 7-2zM67 78l1.6 5.4L74 85l-5.4 1.6L67 92l-1.6-5.4L60 85l5.4-1.6z" />
      </g>
      <g filter="url(#shadow)">
        <path
          d="M85 63q-1-10 9-10h32q5 0 9 5l5 6h65q9 0 9 9l-6 60q-1 10-11 10H105q-11 0-12-9z"
          fill="url(#back)"
          stroke="#afa9ff"
          strokeWidth="1.5"
        />
      </g>
      <g transform="rotate(7 156 58)" filter="url(#shadow)">
        <path
          d="M128 19q0-7 7-7h39l14 14v69h-60z"
          fill="url(#paper)"
          stroke="#fff"
        />
        <path d="M173 12v10q0 5 5 5h10" fill="#c0c1e0" />
        <path
          d="M140 33h22m-22 9h34m-34 8h31m-31 8h21"
          stroke="#9595c8"
          strokeWidth="3.8"
          strokeLinecap="round"
        />
      </g>
      <g transform="rotate(-16 117 72)" filter="url(#shadow)">
        <rect
          x="92"
          y="36"
          width="54"
          height="65"
          rx="7"
          fill="url(#sky)"
          stroke="#b7ebff"
          strokeWidth="1.4"
        />
        <circle cx="108" cy="51" r="5" fill="#fff" />
        <path
          d="m92 76 12-11q3-3 6 0l7 7 14-14q3-3 6 0l9 10v28H92z"
          fill="#e5f5ff"
        />
        <path d="M92 79l16-14 24 20-39 7" fill="#bce2ff" />
      </g>
      <g transform="rotate(17 192 77)" filter="url(#shadow)">
        <rect
          x="171"
          y="45"
          width="48"
          height="56"
          rx="7"
          fill="url(#coral)"
          stroke="#ffe0c2"
          strokeWidth="1.4"
        />
        <path d="M190 59q0-3 3-1l13 8q2 1 0 3l-13 8q-3 2-3-1z" fill="white" />
      </g>
      <g filter="url(#shadow)">
        <path
          d="M89 87q-1-8 8-8h42q6 0 11-6l3-3q4-4 10-4h49q10 0 8 10l-10 59q-2 10-12 10h-91q-10 0-11-10z"
          fill="url(#front)"
          stroke="#b7afff"
          strokeWidth="1.5"
        />
        <path
          d="M90 90q-1-8 8-8h41q7 0 13-6l4-4q3-3 9-3h47"
          stroke="#fff"
          strokeOpacity=".24"
          strokeWidth="2"
        />
      </g>
      <path
        d="M153 127V96m-13 13 13-13 13 13"
        stroke="#4c41cb"
        strokeOpacity=".45"
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M153 124V94m-13 13 13-13 13 13"
        stroke="#fff"
        strokeWidth="6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
