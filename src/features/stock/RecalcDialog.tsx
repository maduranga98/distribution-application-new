import { useState } from 'react';
import { recalcBalances } from '../../data/recalcBalances';
import { t } from '../../lib/i18n';
import { locationOptions } from '../../lib/stockLocations';
import type { StockLocationInfo } from '../../data/useStock';
import { Button, FormField, Modal, Select, useToast } from '../../ui';

type Props = { open: boolean; onClose: () => void; info: StockLocationInfo };

/** Owners only: rebuild the balances of one location from its movements. */
export function RecalcDialog(props: Props) {
  return props.open ? <Dialog {...props} /> : null;
}

function Dialog({ onClose, info }: Props) {
  const toast = useToast();
  const [location, setLocation] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const options = locationOptions(info.names);

  const run = async () => {
    if (!location) return;
    setRunning(true);
    setError(null);
    try {
      const result = await recalcBalances(location);
      toast.show(
        t('stock.recalc.done', { products: result.products, corrected: result.corrected }),
        { tone: 'success' },
      );
      onClose();
    } catch {
      setError(t('stock.recalc.error'));
    } finally {
      setRunning(false);
    }
  };

  return (
    <Modal
      open
      onClose={running ? () => undefined : onClose}
      size="sm"
      title={t('stock.recalc.title')}
      description={t('stock.recalc.body')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={running}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void run()} loading={running} disabled={!location}>
            {t('stock.recalc.run')}
          </Button>
        </>
      }
    >
      <FormField label={t('stock.adjust.location')} required>
        <Select
          value={location}
          onChange={(event) => setLocation(event.target.value)}
          placeholder={t('stock.adjust.chooseLocation')}
          options={options.map((option) => ({
            value: option.value,
            label: `${option.label} (${t(`stock.kind.${option.kind}` as const)})`,
          }))}
        />
      </FormField>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      )}
    </Modal>
  );
}
