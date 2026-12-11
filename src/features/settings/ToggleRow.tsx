import { Controller, type Control, type FieldValues, type Path } from 'react-hook-form';
import { Switch } from '../../ui';

type ToggleRowProps<V extends FieldValues> = {
  control: Control<V>;
  name: Path<V>;
  label: string;
  description?: string;
};

/** A form-bound on/off switch with an optional explanation underneath. */
export function ToggleRow<V extends FieldValues>({
  control,
  name,
  label,
  description,
}: ToggleRowProps<V>) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <div>
          <Switch checked={field.value === true} onChange={field.onChange} label={label} />
          {description && <p className="mt-1 pl-14 text-sm text-neutral-500">{description}</p>}
        </div>
      )}
    />
  );
}
