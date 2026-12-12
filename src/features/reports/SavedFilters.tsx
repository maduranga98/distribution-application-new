import { useState } from 'react';
import { t } from '../../lib/i18n';
import { MAX_NAME_LENGTH, MAX_SAVED, type SavedFilter } from '../../lib/savedFilters';
import { Button, ConfirmDialog, IconButton, Input, Popover } from '../../ui';
import { CloseIcon } from '../../ui/icons';

type SavedFiltersProps = {
  saved: readonly SavedFilter[];
  onApply: (filter: SavedFilter) => void;
  onSave: (name: string) => void;
  onRemove: (name: string) => void;
};

/** Named filters kept in this browser: apply one, save the current set, or remove one. */
export function SavedFilters({ saved, onApply, onSave, onRemove }: SavedFiltersProps) {
  const [name, setName] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const full = saved.length >= MAX_SAVED;

  return (
    <>
      <Popover
        align="left"
        trigger={(props) => (
          <Button variant="secondary" {...props}>
            {t('reports.saved.button', { count: saved.length })}
          </Button>
        )}
      >
        {(close) => (
          <div className="flex w-72 flex-col gap-3 p-1">
            {saved.length === 0 ? (
              <p className="text-sm text-neutral-500">{t('reports.saved.empty')}</p>
            ) : (
              <ul className="flex flex-col">
                {saved.map((item) => (
                  <li key={item.name} className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onApply(item);
                        close();
                      }}
                      className="min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-left text-sm hover:bg-neutral-100"
                    >
                      {item.name}
                    </button>
                    <IconButton
                      label={t('reports.saved.remove', { name: item.name })}
                      icon={<CloseIcon className="size-4" />}
                      onClick={() => setRemoving(item.name)}
                      className="size-8"
                    />
                  </li>
                ))}
              </ul>
            )}
            <form
              className="flex gap-2 border-t border-neutral-100 pt-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (name.trim() === '') return;
                onSave(name);
                setName('');
              }}
            >
              <Input
                value={name}
                maxLength={MAX_NAME_LENGTH}
                onChange={(event) => setName(event.target.value)}
                placeholder={t('reports.saved.namePlaceholder')}
                aria-label={t('reports.saved.name')}
                disabled={full && !saved.some((item) => item.name === name.trim())}
              />
              <Button type="submit" size="sm" disabled={name.trim() === ''} className="h-10">
                {t('reports.saved.save')}
              </Button>
            </form>
            {full && (
              <p className="text-xs text-neutral-500">
                {t('reports.saved.full', { count: MAX_SAVED })}
              </p>
            )}
          </div>
        )}
      </Popover>
      <ConfirmDialog
        open={removing !== null}
        title={t('reports.saved.removeTitle', { name: removing ?? '' })}
        message={t('reports.saved.removeMessage')}
        confirmLabel={t('reports.saved.removeConfirm')}
        destructive
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing !== null) onRemove(removing);
          setRemoving(null);
        }}
      />
    </>
  );
}
