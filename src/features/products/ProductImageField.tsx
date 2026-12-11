import { useRef } from 'react';
import { t } from '../../lib/i18n';
import { Button } from '../../ui';

type ProductImageFieldProps = {
  /** What to show: the pending preview, else the saved image. Empty shows a placeholder. */
  src: string;
  disabled: boolean;
  busy: boolean;
  error: string | null;
  onPick: (file: File) => void;
  onRemove: () => void;
};

export function ProductImageField({
  src,
  disabled,
  busy,
  error,
  onPick,
  onRemove,
}: ProductImageFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div>
      <p className="text-sm font-medium text-neutral-700">{t('products.form.image')}</p>
      <div className="mt-1.5 flex items-center gap-4">
        <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-neutral-200 bg-neutral-50">
          {src ? (
            <img src={src} alt={t('products.form.imageAlt')} className="size-full object-contain" />
          ) : (
            <span aria-hidden="true" className="text-2xl font-semibold text-neutral-300">
              –
            </span>
          )}
        </div>
        <div className="flex flex-col items-start gap-2">
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={busy}
              disabled={disabled}
              onClick={() => inputRef.current?.click()}
            >
              {src ? t('products.form.imageReplace') : t('products.form.imageUpload')}
            </Button>
            {src && (
              <Button variant="ghost" size="sm" disabled={disabled || busy} onClick={onRemove}>
                {t('products.form.imageRemove')}
              </Button>
            )}
          </div>
          <p className="text-sm text-neutral-500">{t('products.form.imageHint')}</p>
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
