import { useState } from 'react';
import { Input } from '../../ui';

type Props = {
  value: number;
  /** Text to number, or null when the text is not a valid value. */
  parse: (text: string) => number | null;
  format: (value: number) => string;
  /** Called with NaN while the text is empty or invalid, so validation catches it. */
  onChange: (value: number) => void;
  onBlur?: () => void;
  'aria-label'?: string;
};

/** A text field that keeps what the user types ("2.") while storing a whole number. */
export function NumberField({ value, parse, format, onChange, onBlur, ...rest }: Props) {
  const [text, setText] = useState(() =>
    Number.isFinite(value) && value > 0 ? format(value) : '',
  );
  return (
    <Input
      inputMode="decimal"
      autoComplete="off"
      className="text-right tabular-nums"
      value={text}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        onChange(parse(next) ?? Number.NaN);
      }}
      onBlur={onBlur}
      {...rest}
    />
  );
}
