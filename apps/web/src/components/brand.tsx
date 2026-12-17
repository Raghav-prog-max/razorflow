/** The mark is a razor-thin diagonal through a flow line: a cut through the path of money. */
export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="0.75" y="0.75" width="22.5" height="22.5" rx="6.25" fill="#13161c" stroke="rgb(255 255 255 / 0.14)" strokeWidth="1.5" />
      <path d="M5 15.5c3.2 0 4.2-7 7-7s3.8 7 7 7" stroke="#8b93ff" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M16.5 4.5L7.5 19.5" stroke="#eceef2" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <Mark />
      {!compact && <span className="text-[15px] font-semibold tracking-[-0.02em]">RazorFlow</span>}
    </span>
  );
}
