import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useReadySession } from '../../app/session-context';
import { PartialWriteError, type Progress } from '../../data/commitInChunks';
import { applyPriceChange, StalePriceChangeError } from '../../data/productsWrite';
import { t, type MessageKey } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import {
  applicableRows,
  isValidPercentChange,
  parsePercentToBasisPoints,
  previewPriceChange,
  PRICE_FIELDS,
  type PriceChangeRow,
  type PriceField,
} from '../../lib/pricing';
import type { Product } from '../../lib/products';
import {
  Badge,
  Button,
  Checkbox,
  DataTable,
  FormField,
  Input,
  Modal,
  Select,
  Spinner,
  useToast,
} from '../../ui';

type Props = {
  open: boolean;
  onClose: () => void;
  products: readonly Product[];
  onDone: () => void;
};

const DEFAULT_FIELDS: readonly PriceField[] = ['companyPrice', 'distributorPrice', 'mrp'];

export function BulkPriceModal(props: Props) {
  // Mounted only while open, so the form starts fresh every time.
  return props.open ? <Body {...props} /> : null;
}

function fieldLabel(field: PriceField): string {
  return t(`products.price.${field}` as MessageKey);
}

function rowStatus(row: PriceChangeRow): 'ok' | 'problem' | 'same' {
  if (row.changed.length === 0) return 'same';
  return row.issues.length > 0 ? 'problem' : 'ok';
}

function Body({ onClose, products, onDone }: Props) {
  const session = useReadySession();
  const toast = useToast();
  const [fields, setFields] = useState<readonly PriceField[]>(DEFAULT_FIELDS);
  const [direction, setDirection] = useState<'up' | 'down'>('up');
  const [percentText, setPercentText] = useState('');
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const magnitude = parsePercentToBasisPoints(percentText);
  const basisPoints = magnitude === null ? null : direction === 'up' ? magnitude : -magnitude;
  const valid = basisPoints !== null && basisPoints !== 0 && isValidPercentChange(basisPoints);

  const rows = useMemo(
    () => (valid && fields.length > 0 ? previewPriceChange(products, fields, basisPoints) : []),
    [valid, fields, products, basisPoints],
  );
  const counts = useMemo(() => {
    const result = { ok: 0, problem: 0, same: 0 };
    for (const row of rows) result[rowStatus(row)] += 1;
    return result;
  }, [rows]);

  const columns = useMemo<ColumnDef<PriceChangeRow>[]>(
    () => [
      { id: 'code', header: t('products.col.code'), accessorFn: (row) => row.code },
      { id: 'name', header: t('products.col.name'), accessorFn: (row) => row.name },
      ...fields.map((field): ColumnDef<PriceChangeRow> => ({
        id: field,
        header: fieldLabel(field),
        accessorFn: (row) => row.next[field],
        cell: ({ row }) =>
          row.original.old[field] === row.original.next[field] ? (
            <span className="text-neutral-500">{formatLkr(row.original.old[field])}</span>
          ) : (
            <span className="whitespace-nowrap">
              <span className="text-neutral-500 line-through">
                {formatLkr(row.original.old[field])}
              </span>{' '}
              <span className="font-medium">{formatLkr(row.original.next[field])}</span>
            </span>
          ),
        meta: {
          align: 'right',
          exportValue: (row) =>
            `${centsToDecimal(row.old[field])} -> ${centsToDecimal(row.next[field])}`,
        },
      })),
      {
        id: 'status',
        header: t('products.bulk.col.result'),
        accessorFn: (row) => t(`products.bulk.result.${rowStatus(row)}` as MessageKey),
        cell: ({ row }) => {
          const status = rowStatus(row.original);
          return (
            <Badge tone={status === 'ok' ? 'success' : status === 'problem' ? 'danger' : 'neutral'}>
              {t(`products.bulk.result.${status}` as MessageKey)}
            </Badge>
          );
        },
      },
    ],
    [fields],
  );

  const toggleField = (field: PriceField, on: boolean) =>
    setFields((current) =>
      PRICE_FIELDS.filter((item) => (item === field ? on : current.includes(item))),
    );

  const apply = async () => {
    setError(null);
    setSaving(true);
    try {
      const changed = await applyPriceChange({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        rows,
        onProgress: setProgress,
      });
      toast.show(t('products.bulk.priceDone', { count: changed }), { tone: 'success' });
      onDone();
      onClose();
    } catch (caught) {
      setError(
        caught instanceof StalePriceChangeError
          ? t('products.bulk.stale')
          : caught instanceof PartialWriteError
            ? t('products.bulk.partial', { done: caught.rowsDone, total: caught.rowsTotal })
            : t('products.error.save'),
      );
    } finally {
      setSaving(false);
    }
  };

  const applicable = applicableRows(rows).length;

  return (
    <Modal
      open
      onClose={saving ? () => undefined : onClose}
      size="lg"
      title={t('products.bulk.priceTitle', { count: products.length })}
      description={t('products.bulk.priceBody')}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={saving} disabled={applicable === 0} onClick={() => void apply()}>
            {t('products.bulk.priceApply', { count: applicable })}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5 pb-2">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-neutral-700">
            {t('products.bulk.fields')}
          </legend>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {PRICE_FIELDS.map((field) => (
              <Checkbox
                key={field}
                label={fieldLabel(field)}
                checked={fields.includes(field)}
                onChange={(event) => toggleField(field, event.target.checked)}
              />
            ))}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('products.bulk.direction')}>
            <Select
              value={direction}
              onChange={(event) => setDirection(event.target.value === 'down' ? 'down' : 'up')}
              options={[
                { value: 'up', label: t('products.bulk.increase') },
                { value: 'down', label: t('products.bulk.decrease') },
              ]}
            />
          </FormField>
          <FormField
            label={t('products.bulk.percent')}
            hint={t('products.bulk.percentHint')}
            error={percentText !== '' && !valid ? t('products.bulk.percentError') : undefined}
          >
            <Input
              inputMode="decimal"
              autoComplete="off"
              placeholder="5"
              value={percentText}
              onChange={(event) => setPercentText(event.target.value)}
            />
          </FormField>
        </div>

        {rows.length > 0 ? (
          <section className="flex flex-col gap-3" aria-label={t('products.bulk.preview')}>
            <p className="text-sm text-neutral-600" aria-live="polite">
              {t('products.bulk.summary', counts)}
            </p>
            {counts.problem > 0 && (
              <p className="text-sm text-amber-700">{t('products.bulk.problemNote')}</p>
            )}
            <DataTable
              columns={columns}
              data={rows}
              pageSize={10}
              exportFileName="price-change-preview"
              getRowId={(row) => row.id}
            />
          </section>
        ) : (
          <p className="rounded-lg border border-dashed border-neutral-300 px-4 py-6 text-center text-sm text-neutral-500">
            {fields.length === 0 ? t('products.bulk.noFields') : t('products.bulk.previewEmpty')}
          </p>
        )}

        {saving && progress && (
          <p className="flex items-center gap-2 text-sm text-neutral-600" role="status">
            <Spinner size="sm" />
            {t('products.import.progress', { batch: progress.batch, batches: progress.batches })}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
