import { t } from '../../../src/lib/i18n';
import { formatLkr } from '../../../src/lib/money';
import type { CartLine } from '../../../src/lib/repBilling';
import { Button } from '../../../src/ui/Button';
import { FormField } from '../../../src/ui/FormField';
import { Input } from '../../../src/ui/Input';

type Props = {
  line: CartLine;
  hint: string;
  total: number;
  maxDiscount: number;
  onChange: (line: CartLine) => void;
  onRemove: () => void;
};

const whole = (text: string) => Number(text.replace(/\D/g, '').slice(0, 6));

export function CartRow({ line, hint, total, maxDiscount, onChange, onRemove }: Props) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-neutral-200 bg-white p-3">
      <div className="flex items-start justify-between gap-3 text-sm">
        <span className="font-medium">
          {line.name}
          <span className="block font-normal text-neutral-500">
            {formatLkr(line.unitPrice)} · {hint}
          </span>
        </span>
        <span className="shrink-0 font-semibold">{formatLkr(total)}</span>
      </div>
      <div className="flex items-end gap-2">
        <FormField label={t('repApp.bill.qty')} className="flex-1">
          <Input
            inputMode="numeric"
            value={line.qty === 0 ? '' : String(line.qty)}
            onChange={(e) => onChange({ ...line, qty: whole(e.target.value) })}
          />
        </FormField>
        {maxDiscount > 0 && (
          <FormField label={t('repApp.bill.discount')} className="flex-1">
            <Input
              inputMode="numeric"
              value={line.discountPercent === 0 ? '' : String(line.discountPercent)}
              onChange={(e) => onChange({ ...line, discountPercent: whole(e.target.value) })}
            />
          </FormField>
        )}
        <Button variant="ghost" onClick={onRemove}>
          {t('repApp.bill.remove')}
        </Button>
      </div>
    </div>
  );
}
