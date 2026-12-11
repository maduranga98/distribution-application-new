import { useMemo, useState } from 'react';
import { useReadySession } from '../../app/session-context';
import {
  createCatalogItem,
  DuplicateNameError,
  InvalidNameError,
  renameCatalogItem,
  setCatalogItemActive,
} from '../../data/catalogWrite';
import { useCatalog } from '../../data/useProducts';
import { sortCatalog, type CatalogItem, type CatalogKind } from '../../lib/catalog';
import { t, type MessageKey } from '../../lib/i18n';
import { controlClass } from '../../ui/control';
import { Badge, Button, ConfirmDialog, Modal, Spinner, Tabs, useToast } from '../../ui';
import type { AuditActor } from '../../data/audit';

type Props = {
  open: boolean;
  onClose: () => void;
  /** Owners and managers may add, rename and deactivate; others only look. */
  canWrite: boolean;
};

export function CatalogListsModal({ open, onClose, canWrite }: Props) {
  const [tab, setTab] = useState<CatalogKind>('categories');
  return (
    <Modal open={open} onClose={onClose} size="md" title={t('products.catalog.title')}>
      <Tabs
        aria-label={t('products.catalog.tabs')}
        value={tab}
        onChange={(value) => setTab(value === 'brands' ? 'brands' : 'categories')}
        items={[
          {
            value: 'categories',
            label: t('products.catalog.categories'),
            content: <CatalogManager kind="categories" canWrite={canWrite} />,
          },
          {
            value: 'brands',
            label: t('products.catalog.brands'),
            content: <CatalogManager kind="brands" canWrite={canWrite} />,
          },
        ]}
      />
    </Modal>
  );
}

function useActor(): { companyId: string; actor: AuditActor } {
  const session = useReadySession();
  return {
    companyId: session.companyId,
    actor: {
      uid: session.user.uid,
      email: session.user.email,
      displayName: session.user.displayName,
      role: session.role,
    },
  };
}

function CatalogManager({ kind, canWrite }: { kind: CatalogKind; canWrite: boolean }) {
  const { companyId, actor } = useActor();
  const toast = useToast();
  const state = useCatalog(companyId, kind);
  const noun = kind === 'categories' ? 'category' : 'brand';
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deactivating, setDeactivating] = useState<CatalogItem | null>(null);

  const items = useMemo(() => (state.status === 'ready' ? sortCatalog(state.rows) : []), [state]);

  const describe = (caught: unknown): string =>
    caught instanceof DuplicateNameError
      ? t('products.catalog.duplicate')
      : caught instanceof InvalidNameError
        ? t('products.error.required')
        : t('error.generic');

  const add = async () => {
    setError(null);
    setAdding(true);
    try {
      await createCatalogItem({ companyId, actor, kind, name });
      setName('');
    } catch (caught) {
      setError(describe(caught));
    } finally {
      setAdding(false);
    }
  };

  const rename = async (item: CatalogItem, next: string) => {
    setRenameError(null);
    setSaving(true);
    try {
      await renameCatalogItem({ companyId, actor, kind, item, name: next });
      setEditing(null);
    } catch (caught) {
      setRenameError(describe(caught));
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (item: CatalogItem, active: boolean) => {
    setSaving(true);
    try {
      await setCatalogItemActive({ companyId, actor, kind, item, active });
      toast.show(t(active ? 'products.catalog.reactivated' : 'products.catalog.deactivated'), {
        tone: 'success',
      });
    } catch {
      toast.show(t('error.generic'), { tone: 'error' });
    } finally {
      setSaving(false);
      setDeactivating(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {canWrite && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={name}
              maxLength={60}
              aria-label={t(`products.catalog.name.${noun}` as MessageKey)}
              placeholder={t(`products.catalog.name.${noun}` as MessageKey)}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && name.trim() !== '' && !adding) {
                  event.preventDefault();
                  void add();
                }
              }}
              className={controlClass(error !== null)}
            />
            <Button loading={adding} disabled={name.trim() === ''} onClick={() => void add()}>
              {t('products.catalog.add')}
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </div>
      )}

      {state.status === 'loading' && (
        <div className="flex justify-center py-8 text-neutral-500">
          <Spinner />
        </div>
      )}
      {state.status === 'error' && (
        <p role="alert" className="text-sm text-red-600">
          {state.message}
        </p>
      )}
      {state.status === 'ready' && items.length === 0 && (
        <p className="py-6 text-center text-sm text-neutral-500">
          {t(`products.catalog.empty.${noun}` as MessageKey)}
        </p>
      )}
      {items.length > 0 && (
        <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-3 px-3 py-2.5">
              {editing?.id === item.id ? (
                <div className="flex flex-1 flex-col gap-1.5">
                  <div className="flex items-center gap-2">
                    <input
                      autoFocus
                      type="text"
                      value={editing.name}
                      maxLength={60}
                      aria-label={t('products.catalog.rename')}
                      onChange={(event) => setEditing({ id: item.id, name: event.target.value })}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && editing.name.trim() !== '') {
                          event.preventDefault();
                          void rename(item, editing.name);
                        }
                      }}
                      className={controlClass(renameError !== null)}
                    />
                    <Button
                      size="sm"
                      loading={saving}
                      disabled={editing.name.trim() === ''}
                      onClick={() => void rename(item, editing.name)}
                    >
                      {t('products.catalog.save')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditing(null);
                        setRenameError(null);
                      }}
                    >
                      {t('common.cancel')}
                    </Button>
                  </div>
                  {renameError && (
                    <p role="alert" className="text-sm text-red-600">
                      {renameError}
                    </p>
                  )}
                </div>
              ) : (
                <>
                  <span
                    className={`min-w-0 flex-1 truncate text-sm ${
                      item.active ? 'text-neutral-900' : 'text-neutral-500'
                    }`}
                  >
                    {item.name}
                  </span>
                  {!item.active && <Badge>{t('products.status.inactive')}</Badge>}
                  {canWrite && (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setRenameError(null);
                          setEditing({ id: item.id, name: item.name });
                        }}
                      >
                        {t('products.catalog.rename')}
                      </Button>
                      {item.active ? (
                        <Button size="sm" variant="ghost" onClick={() => setDeactivating(item)}>
                          {t('products.catalog.deactivate')}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={saving}
                          onClick={() => void toggle(item, true)}
                        >
                          {t('products.catalog.reactivate')}
                        </Button>
                      )}
                    </>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={deactivating !== null}
        title={t('products.catalog.deactivateTitle', { name: deactivating?.name ?? '' })}
        message={t('products.catalog.deactivateBody')}
        confirmLabel={t('products.catalog.deactivate')}
        destructive
        loading={saving}
        onConfirm={() => {
          if (deactivating) void toggle(deactivating, false);
        }}
        onCancel={() => setDeactivating(null)}
      />
    </div>
  );
}
