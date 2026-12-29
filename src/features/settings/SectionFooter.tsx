import { formatDateTime } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { Button } from '../../ui';

type SectionFooterProps = {
  saving: boolean;
  dirty: boolean;
  savedAt: Date | null;
  error: string | null;
  readOnly: boolean;
  onDiscard: () => void;
};

/** Save bar for a settings tab: Save, Discard, and a live Saved / error note. */
export function SectionFooter({
  saving,
  dirty,
  savedAt,
  error,
  readOnly,
  onDiscard,
}: SectionFooterProps) {
  if (readOnly) {
    return <p className="mt-6 text-sm text-neutral-500">{t('settings.readOnly')}</p>;
  }
  return (
    // Stays at the bottom of the screen, so Save is reachable from any part of a long form.
    <div className="sticky -bottom-4 z-10 mt-4 flex flex-wrap items-center gap-3 border-t border-neutral-200 bg-neutral-50 py-3 md:-bottom-6">
      <Button type="submit" loading={saving} disabled={!dirty}>
        {t('settings.save')}
      </Button>
      {dirty && !saving && (
        <Button variant="ghost" onClick={onDiscard}>
          {t('settings.discard')}
        </Button>
      )}
      <p aria-live="polite" className="text-sm">
        {error ? (
          <span role="alert" className="text-red-600">
            {error}
          </span>
        ) : savedAt && !dirty ? (
          <span className="text-green-700">
            {t('settings.savedAt', { time: formatDateTime(savedAt) })}
          </span>
        ) : dirty ? (
          <span className="text-neutral-500">{t('settings.unsaved')}</span>
        ) : null}
      </p>
    </div>
  );
}
