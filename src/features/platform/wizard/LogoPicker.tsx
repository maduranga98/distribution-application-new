import { useRef } from 'react';
import { t } from '../../../lib/i18n';
import { Button } from '../../../ui';

type LogoPickerProps = {
  previewUrl: string | null;
  companyName: string;
  busy: boolean;
  error: string | null;
  onPick: (file: File) => void;
  onRemove: () => void;
};

/** Chooses the optional logo. The file is resized in the browser before it is sent. */
export function LogoPicker({
  previewUrl,
  companyName,
  busy,
  error,
  onPick,
  onRemove,
}: LogoPickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const initial = companyName.trim().charAt(0).toUpperCase();

  return (
    <div>
      <p className="text-sm font-medium text-neutral-700">{t('platform.field.logo')}</p>
      <div className="mt-1.5 flex items-center gap-4">
        <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-neutral-200 bg-neutral-50">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt={t('platform.logo.alt')}
              className="size-full object-contain"
            />
          ) : (
            <span aria-hidden="true" className="text-2xl font-semibold text-neutral-400">
              {initial || '–'}
            </span>
          )}
        </div>
        <div className="flex flex-col items-start gap-2">
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={busy}
              onClick={() => inputRef.current?.click()}
            >
              {previewUrl ? t('platform.logo.replace') : t('platform.logo.choose')}
            </Button>
            {previewUrl && (
              <Button variant="ghost" size="sm" disabled={busy} onClick={onRemove}>
                {t('platform.logo.remove')}
              </Button>
            )}
          </div>
          <p className="text-sm text-neutral-500">{t('platform.logo.hint')}</p>
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onPick(file);
        }}
      />
    </div>
  );
}
