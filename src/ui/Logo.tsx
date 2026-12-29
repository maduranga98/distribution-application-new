type MarkProps = {
  /** White tile with a teal route, for teal surfaces. */
  reversed?: boolean;
  className?: string;
};

/** The Distroman mark: a "D" drawn as a delivery route that ends at an amber stop. */
export function BrandMark({ reversed = false, className = 'size-8' }: MarkProps) {
  return (
    <svg viewBox="0 0 1024 1024" aria-hidden="true" className={`shrink-0 ${className}`}>
      <rect
        width="1024"
        height="1024"
        rx="256"
        className={reversed ? 'fill-white' : 'fill-accent-600'}
      />
      <path
        d="M416 768H320V256H480A256 256 0 0 1 701.7 640"
        fill="none"
        strokeWidth="96"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={reversed ? 'stroke-accent-600' : 'stroke-white'}
      />
      <circle cx="563" cy="755" r="67" className="fill-amber-500" />
    </svg>
  );
}

/** The full logo: mark and lowercase wordmark. */
export function BrandLogo({ reversed = false }: { reversed?: boolean }) {
  return (
    <span role="img" aria-label="Distroman" className="inline-flex items-center gap-2.5">
      <BrandMark reversed={reversed} />
      <span
        aria-hidden="true"
        className={`text-xl font-extrabold tracking-tight ${reversed ? 'text-white' : 'text-neutral-900'}`}
      >
        distroman
      </span>
    </span>
  );
}
