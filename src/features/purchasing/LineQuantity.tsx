import { useState } from 'react';
import { materialQtyToText, parseMaterialQty, type MaterialUnit } from '../../lib/materials';
import type { ItemKind } from '../../lib/purchasing';
import type { BaseUnit } from '../../lib/units';
import { Input, QuantityInput } from '../../ui';

type Props = {
  kind: ItemKind;
  unit: string;
  packSize: number;
  value: number;
  onChange: (value: number) => void;
};

/** Cases and loose units for a product; a decimal in kg, L, m or pieces for a material. */
export function LineQuantity({ kind, unit, packSize, value, onChange }: Props) {
  const [text, setText] = useState(() =>
    kind === 'material' && value > 0 ? materialQtyToText(value, unit as MaterialUnit) : '',
  );
  if (kind === 'product') {
    return (
      <QuantityInput
        value={value}
        onChange={onChange}
        packSize={packSize}
        unit={unit as BaseUnit}
      />
    );
  }
  return (
    <Input
      inputMode="decimal"
      autoComplete="off"
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        onChange(parseMaterialQty(event.target.value, unit as MaterialUnit) ?? 0);
      }}
    />
  );
}
