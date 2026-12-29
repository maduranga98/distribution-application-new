import { useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { postMaterialMovement } from '../../data/materialsApi';
import { t, type MessageKey } from '../../lib/i18n';
import {
  MATERIAL_MOVE_KINDS,
  formatMaterialQty,
  isIncoming,
  needsNote,
  parseMaterialQty,
  type Material,
  type MaterialBalance,
  type MaterialMoveKind,
} from '../../lib/materials';
import type { Store } from '../../lib/stores';
import { Button, FormField, Input, Modal, MoneyInput, Select, useToast } from '../../ui';

type Props = {
  materials: readonly Material[];
  balances: readonly MaterialBalance[];
  stores: readonly Store[];
  initialMaterialId: string;
  initialStoreId: string;
  onClose: () => void;
};

type Errors = Partial<Record<'material' | 'store' | 'qty' | 'note', MessageKey>>;

/** Records what arrived, was used, was wasted or was found different on a count. */
export function MaterialMoveModal({
  materials,
  balances,
  stores,
  initialMaterialId,
  initialStoreId,
  onClose,
}: Props) {
  const session = useReadySession();
  const toast = useToast();
  const formId = useId();
  // One id per opened form: pressing Save again after a lost reply posts nothing twice.
  const [requestId] = useState(() => crypto.randomUUID());
  const [kind, setKind] = useState<MaterialMoveKind>('receive');
  const [materialId, setMaterialId] = useState(initialMaterialId);
  const defaultStore = stores.find((store) => store.active && store.isDefault) ?? stores[0];
  const [storeId, setStoreId] = useState(initialStoreId || (defaultStore?.id ?? ''));
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState<number | null>(null);
  const [supplier, setSupplier] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<MessageKey | null>(null);
  const [saving, setSaving] = useState(false);

  const material = materials.find((item) => item.id === materialId);
  const unit = material?.unit ?? 'kg';
  const onHand =
    balances.find((row) => row.materialId === materialId && row.storeId === storeId)?.qty ?? 0;
  const showPrice = kind === 'receive' && session.role !== 'store';
  const supplierText = supplier ?? material?.supplier ?? '';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const qty = parseMaterialQty(quantity, unit);
    const found: Errors = {};
    if (!material) found.material = 'materials.error.material';
    if (!storeId) found.store = 'materials.error.store';
    if (qty === null || qty === 0) found.qty = 'materials.error.quantity';
    else if (!isIncoming(kind) && qty > onHand) found.qty = 'materials.error.short';
    if (needsNote(kind) && note.trim() === '') found.note = 'materials.error.note';
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0 || qty === null) return;

    setSaving(true);
    try {
      await postMaterialMovement({
        requestId,
        kind,
        storeId,
        materialId,
        qty,
        unitCost: showPrice && price !== null && price > 0 ? price : null,
        supplier: kind === 'receive' ? supplierText.trim() : '',
        note: note.trim(),
      });
      toast.show(t('materials.move.saved'), { tone: 'success' });
      onClose();
    } catch (caught) {
      const code = (caught as { code?: string }).code;
      setFailure(
        code === 'functions/failed-precondition' ? 'materials.error.short' : 'materials.error.save',
      );
      setSaving(false);
    }
  };

  const error = (key: keyof Errors) => (errors[key] ? t(errors[key]) : undefined);

  return (
    <Modal
      open
      onClose={onClose}
      title={t('materials.move.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {t('materials.move.save')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5 pb-2">
        <FormField label={t('materials.move.kind')}>
          <Select
            value={kind}
            onChange={(event) => setKind(event.target.value as MaterialMoveKind)}
            options={MATERIAL_MOVE_KINDS.map((value) => ({
              value,
              label: t(`materials.kind.${value}` as MessageKey),
            }))}
          />
        </FormField>
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField label={t('materials.move.material')} error={error('material')} required>
            <Select
              value={materialId}
              onChange={(event) => {
                setMaterialId(event.target.value);
                setSupplier(null);
              }}
              placeholder={t('materials.move.chooseMaterial')}
              options={materials
                .filter((item) => item.active || !isIncoming(kind))
                .map((item) => ({ value: item.id, label: `${item.code} · ${item.name}` }))}
            />
          </FormField>
          <FormField label={t('materials.move.store')} error={error('store')} required>
            <Select
              value={storeId}
              onChange={(event) => setStoreId(event.target.value)}
              options={stores.map((store) => ({ value: store.id, label: store.name }))}
            />
          </FormField>
        </div>
        <FormField
          label={t('materials.move.quantity', { unit: unit === 'l' ? 'L' : unit })}
          hint={
            material
              ? t('materials.move.onHand', { qty: formatMaterialQty(onHand, unit) })
              : undefined
          }
          error={error('qty')}
          required
        >
          <Input
            inputMode="decimal"
            autoComplete="off"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
        </FormField>
        {kind === 'receive' && session.company.mode === 'principal' && (
          <Link to="/purchasing" className="text-sm font-medium text-accent-700 hover:underline">
            {t('materials.move.usePurchasing')}
          </Link>
        )}
        {kind === 'receive' && (
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField label={t('materials.move.supplier')}>
              <Input
                maxLength={120}
                value={supplierText}
                onChange={(event) => setSupplier(event.target.value)}
              />
            </FormField>
            {showPrice && (
              <FormField
                label={t('materials.move.price', { unit: unit === 'l' ? 'L' : unit })}
                hint={t('materials.move.priceHint')}
              >
                <MoneyInput value={price} onChange={setPrice} />
              </FormField>
            )}
          </div>
        )}
        <FormField
          label={t('materials.move.note')}
          error={error('note')}
          required={needsNote(kind)}
        >
          <Input maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} />
        </FormField>
        {failure && (
          <p role="alert" className="text-sm text-red-600">
            {t(failure)}
          </p>
        )}
      </form>
    </Modal>
  );
}
