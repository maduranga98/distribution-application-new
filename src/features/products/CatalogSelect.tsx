import { useState } from 'react';
import { useReadySession } from '../../app/session-context';
import { createCatalogItem, DuplicateNameError, InvalidNameError } from '../../data/catalogWrite';
import { selectableItems, type CatalogItem, type CatalogKind } from '../../lib/catalog';
import { controlClass } from '../../ui/control';
import { t, type MessageKey } from '../../lib/i18n';
import { Button, Select } from '../../ui';

type CatalogSelectProps = {
  kind: CatalogKind;
  items: readonly CatalogItem[];
  value: string;
  onChange: (id: string) => void;
  /** Whether an empty choice is offered (brand), or a choice is required (category). */
  optional: boolean;
  disabled?: boolean;
};

/**
 * A select of categories or brands with inline create: "New" opens a small
 * name field; saving creates the item and selects it.
 */
export function CatalogSelect({
  kind,
  items,
  value,
  onChange,
  optional,
  disabled,
}: CatalogSelectProps) {
  const session = useReadySession();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noun = kind === 'categories' ? 'category' : 'brand';

  const close = () => {
    setAdding(false);
    setName('');
    setError(null);
  };

  const create = async () => {
    setError(null);
    setSaving(true);
    try {
      const id = await createCatalogItem({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        kind,
        name,
      });
      onChange(id);
      close();
    } catch (caught) {
      setError(
        caught instanceof DuplicateNameError
          ? t('products.catalog.duplicate')
          : caught instanceof InvalidNameError
            ? t('products.error.required')
            : t('error.generic'),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Select
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          placeholder={
            optional
              ? t('products.catalog.none')
              : t(`products.catalog.choose.${noun}` as MessageKey)
          }
          options={selectableItems(items, value).map((item) => ({
            value: item.id,
            label: item.active ? item.name : `${item.name} (${t('products.status.inactive')})`,
          }))}
        />
        {!adding && (
          <Button variant="secondary" disabled={disabled} onClick={() => setAdding(true)}>
            {t('products.catalog.new')}
          </Button>
        )}
      </div>
      {adding && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <input
              autoFocus
              type="text"
              value={name}
              maxLength={60}
              aria-label={t(`products.catalog.name.${noun}` as MessageKey)}
              placeholder={t(`products.catalog.name.${noun}` as MessageKey)}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                // Enter adds the item; it must not submit the product form.
                if (event.key === 'Enter') {
                  event.preventDefault();
                  if (name.trim() !== '' && !saving) void create();
                } else if (event.key === 'Escape') {
                  event.stopPropagation();
                  close();
                }
              }}
              className={controlClass(error !== null)}
            />
            <Button loading={saving} disabled={name.trim() === ''} onClick={() => void create()}>
              {t('products.catalog.add')}
            </Button>
            <Button variant="ghost" disabled={saving} onClick={close}>
              {t('common.cancel')}
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
