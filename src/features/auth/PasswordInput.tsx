import { forwardRef } from 'react';
import { t } from '../../lib/i18n';
import { Input, type InputProps } from '../../ui/Input';

type PasswordInputProps = Omit<InputProps, 'type'> & {
  visible: boolean;
  onToggle: () => void;
};

/** A password field with a Show / Hide switch inside it. */
export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  function PasswordInput({ visible, onToggle, ...rest }, ref) {
    return (
      <div className="relative">
        <Input
          ref={ref}
          type={visible ? 'text' : 'password'}
          autoComplete="current-password"
          className="h-11 w-full pr-16"
          {...rest}
        />
        <button
          type="button"
          onClick={onToggle}
          aria-pressed={visible}
          className="absolute inset-y-1 right-1 rounded-md px-3 text-sm font-medium text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
        >
          {visible ? t('auth.hidePassword') : t('auth.showPassword')}
        </button>
      </div>
    );
  },
);
