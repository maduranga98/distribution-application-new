import { t } from '../../lib/i18n';
import { CopyButton } from './CopyButton';

type SecretRevealProps = {
  label: string;
  value: string;
  /** Say it is shown once. */
  note?: string;
};

/** A secret (a temporary password or a link) with a copy button. It lives only in the page's state. */
export function SecretReveal({ label, value, note }: SecretRevealProps) {
  return (
    <div>
      <p className="text-sm text-neutral-500">{label}</p>
      <div className="mt-1 flex items-center gap-2">
        <code
          aria-label={label}
          className="min-w-0 flex-1 select-all break-all rounded-lg bg-neutral-100 px-3 py-2 font-mono text-sm text-neutral-900"
        >
          {value}
        </code>
        <CopyButton text={value} label={t('platform.copy')} />
      </div>
      {note && <p className="mt-1.5 text-sm text-amber-700">{note}</p>}
    </div>
  );
}
