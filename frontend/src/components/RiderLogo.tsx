/**
 * HariCart Delivery Partner logo: a white location pin with a small bike inside, on a green rounded square.
 * Original artwork drawn in SVG (no external image needed).
 */
export function RiderLogo({ size = 56, withText = false, className = "" }: { size?: number; withText?: boolean; className?: string }) {
  return <span className={`inline-flex items-center gap-2.5 ${className}`}>
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="HariCart Delivery Partner" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="rider-logo-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1f9d55" />
          <stop offset="1" stopColor="#0f6b3a" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#rider-logo-bg)" />
      {/* Location pin */}
      <path d="M32 9c-9.4 0-17 7.3-17 16.4 0 11.6 14.2 25.6 15.8 27.1a1.7 1.7 0 0 0 2.4 0C34.8 51 49 37 49 25.4 49 16.3 41.4 9 32 9Z" fill="#ffffff" />
      {/* Bike inside the pin */}
      <g fill="none" stroke="#0f6b3a" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="24.5" cy="30" r="4.6" />
        <circle cx="39.5" cy="30" r="4.6" />
        <path d="M24.5 30 29 21.5h6.5L39.5 30" />
        <path d="M29 21.5 32.5 30h7" />
        <path d="M33.5 18.5h3.2l-1.2 3" />
        <path d="M27 19h4" />
      </g>
      {/* Small speed lines */}
      <g stroke="#ffffff" strokeWidth="2" strokeLinecap="round" opacity=".85">
        <path d="M8 40h6" />
        <path d="M6 45h8" />
      </g>
    </svg>
    {withText && <span className="leading-tight"><span className="block text-[11px] font-bold uppercase tracking-[.16em] text-emerald-700">HariCart</span><span className="block text-lg font-semibold text-emerald-950">Delivery Partner</span></span>}
  </span>;
}