import { t } from '../../lib/i18n';
import { BrandLogo } from '../../ui/Logo';

const POINTS = ['auth.brand.stock', 'auth.brand.money', 'auth.brand.field'] as const;

/** The teal half of the sign-in screen on wide displays. */
export function BrandPanel() {
  return (
    <aside className="relative hidden overflow-hidden bg-accent-600 p-12 text-white lg:flex lg:flex-col lg:justify-between xl:p-16">
      <BrandLogo reversed />

      <div className="relative max-w-md">
        <p className="text-4xl font-extrabold leading-tight tracking-tight">
          {t('auth.brand.headline')}
        </p>
        <ul className="mt-8 flex flex-col gap-4">
          {POINTS.map((key) => (
            <li key={key} className="flex items-center gap-3 text-base text-white/90">
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-amber-500" />
              {t(key)}
            </li>
          ))}
        </ul>
      </div>

      <p lang="si" className="relative text-sm leading-6 text-white/80">
        {t('auth.brand.tagline')}
      </p>

      {/* The logo's delivery route and stop, oversized and faint. */}
      <svg
        viewBox="0 0 1024 1024"
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -right-24 size-[28rem]"
      >
        <path
          d="M416 768H320V256H480A256 256 0 0 1 701.7 640"
          fill="none"
          strokeWidth="96"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="stroke-white/10"
        />
        <circle cx="563" cy="755" r="67" className="fill-amber-500/60" />
      </svg>
    </aside>
  );
}
