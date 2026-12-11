import { useState } from 'react';
import { useReadySession } from '../../app/session-context';
import { setProductsCategory } from '../../data/productsWrite';
import { useCatalog } from '../../data/useProducts';
import type { CatalogItem } from '../../lib/catalog';
import { t } from '../../lib/i18n';
import type { Product } from '../../lib/products';
import { Button, FormField, Modal, useToast } from '../../ui';
import { CatalogSelect } from './CatalogSelect';

type Props = {
  open: boolean;
  onClose: () => void;
  products: readonly Product[];
  onDone: () => void;
};

const NONE: readonly CatalogItem[] = [];

export function BulkCategoryModal(props: Props) {
  // Mounted only while open, so the choice starts empty every time.
  return props.open ? <Body {...props} /> : null;
}

function Body({ onClose, products, onDone }: Props) {
  const session = useReadySession();
  const toast = useToast();
  const categories = useCatalog(session.companyId, 'categories');
  const [categoryId, setCategoryId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const apply = async () => {
    setError(null);
    setSaving(true);
    try {
      const changed = await setProductsCategory({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        products,
        categoryId,
      });
      toast.show(t('products.bulk.categoryDone', { count: changed }), { tone: 'success' });
      onDone();
      onClose();
    } catch {
      setError(t('products.error.save'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={t('products.bulk.categoryTitle', { count: products.length })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={saving} disabled={categoryId === ''} onClick={() => void apply()}>
            {t('products.bulk.categoryApply')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 pb-2">
        <FormField label={t('products.form.category')} required>
          <CatalogSelect
            kind="categories"
            items={categories.status === 'ready' ? categories.rows : NONE}
            value={categoryId}
            onChange={setCategoryId}
            optional={false}
          />
        </FormField>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
