import { useId } from 'react'

export function CscEmblem({ size = 38, className }: { size?: number; className?: string }) {
  const clipId = useId()
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 200 236"
      width={size}
      height={Math.round(size * 1.18)}
      className={className}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <path d="M 18 150 L 182 150 L 182 172 C 176 206, 142 224, 100 230 C 58 224, 24 206, 18 172 Z" />
        </clipPath>
      </defs>

      <g fill="#214b5e">
        <rect x="16" y="18" width="60" height="6" rx="3" />
        <rect x="124" y="18" width="60" height="6" rx="3" />
        <rect x="42" y="24" width="8" height="4" rx="2" />
        <rect x="150" y="24" width="8" height="4" rx="2" />
        <rect x="40" y="29" width="12" height="21" rx="5" />
        <rect x="148" y="29" width="12" height="21" rx="5" />
        <path d="M 48 31 L 78 31 Q 84 25 100 25 Q 116 25 122 31 L 152 31 L 152 40 L 128 42 Q 118 49 100 49 Q 82 49 72 42 L 48 40 Z" />
      </g>

      <g fill="none" stroke="#214b5e" strokeWidth="5.5" strokeLinecap="round">
        <path d="M 22 69 A 30 30 0 0 1 64 69" />
        <path d="M 31 79 A 18 18 0 0 1 55 79" />
      </g>
      <circle cx="43" cy="89" r="4.5" fill="#214b5e" />

      <g fill="#1b5c41">
        <path d="M 112 75 C 122 61, 145 60, 159 70 L 173 61 C 171 69, 171 81, 173 89 L 159 80 C 145 90, 122 89, 112 75 Z" />
        <circle cx="123" cy="73" r="2.6" fill="#ffffff" />
      </g>

      <g fill="#5d974e">
        <path d="M 68 134 C 50 131, 35 118, 33 98 C 51 100, 65 113, 68 134 Z" />
        <path d="M 70 132 C 62 110, 67 91, 80 80 C 88 94, 85 115, 70 132 Z" />
        <path d="M 73 139 C 82 125, 95 118, 106 119 C 102 132, 88 140, 73 139 Z" />
        <path d="M 68 131 L 73 131 L 73 162 L 68 162 Z" />
      </g>

      <g>
        <g stroke="#214b5e" strokeWidth="3.6" strokeLinecap="round">
          <line x1="125" y1="108" x2="125" y2="98" />
          <line x1="137" y1="108" x2="137" y2="96" />
          <line x1="149" y1="108" x2="149" y2="98" />
          <line x1="125" y1="149" x2="125" y2="159" />
          <line x1="137" y1="149" x2="137" y2="161" />
          <line x1="149" y1="149" x2="149" y2="159" />
          <line x1="114" y1="122" x2="104" y2="122" />
          <line x1="114" y1="135" x2="104" y2="135" />
          <line x1="160" y1="122" x2="170" y2="122" />
          <line x1="160" y1="135" x2="170" y2="135" />
        </g>
        <g fill="#214b5e">
          <circle cx="125" cy="97" r="3.1" />
          <circle cx="137" cy="95" r="3.1" />
          <circle cx="149" cy="97" r="3.1" />
          <circle cx="125" cy="160" r="3.1" />
          <circle cx="137" cy="162" r="3.1" />
          <circle cx="149" cy="160" r="3.1" />
          <circle cx="103" cy="122" r="3.1" />
          <circle cx="103" cy="135" r="3.1" />
          <circle cx="171" cy="122" r="3.1" />
          <circle cx="171" cy="135" r="3.1" />
        </g>
        <rect x="114" y="108" width="46" height="41" rx="6" fill="#ffffff" stroke="#214b5e" strokeWidth="4.8" />
        <text
          x="137"
          y="136.5"
          fontFamily="Manrope, Segoe UI, Arial, sans-serif"
          fontSize="21"
          fontWeight="800"
          textAnchor="middle"
          fill="#214b5e"
        >
          AI
        </text>
      </g>

      <g clipPath={`url(#${clipId})`}>
        <path d="M 10 154 Q 76 155 129 214 L 117 224 Q 67 172 10 170 Z" fill="#1b5c41" />
        <path d="M 10 177 Q 62 178 106 230 L 90 234 Q 52 192 10 190 Z" fill="#1b5c41" />
        <path d="M 10 197 Q 46 200 79 235 L 10 235 Z" fill="#1b5c41" />
        <path d="M 188 164 Q 134 170 96 218 L 118 236 L 188 236 Z" fill="#1b5c41" />
      </g>
    </svg>
  )
}

export function CscLogo({ height = 64 }: { height?: number }) {
  return (
    <div className="csc-logo" style={{ height }}>
      <CscEmblem size={Math.round(height * 0.85)} />
      <div className="csc-logo-text">
        <strong>CSC</strong>
        <span>Centro de Soluções Conectadas</span>
      </div>
    </div>
  )
}
