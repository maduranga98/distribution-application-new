import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { t } from '../../../src/lib/i18n';
import { Button } from '../../../src/ui/Button';
import { Input } from '../../../src/ui/Input';
import { Modal } from '../../../src/ui/Modal';

export function Header({ title, back }: { title: string; back?: boolean }) {
  const navigate = useNavigate();
  return (
    <header className="mb-4 flex items-center gap-2">
      {back && (
        <Button variant="ghost" size="sm" onClick={() => navigate(-1)}>
          ← {t('common.back')}
        </Button>
      )}
      <h1 className="min-w-0 truncate text-lg font-semibold">{title}</h1>
    </header>
  );
}

export function List({ children }: { children: ReactNode }) {
  return (
    <ul className="divide-y divide-neutral-200 overflow-hidden rounded-xl border border-neutral-200 bg-white">
      {children}
    </ul>
  );
}

export function Search({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <Input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={label}
      aria-label={label}
    />
  );
}

/** A confirmation for anything that cannot be edited afterwards. */
export function Confirm({
  open,
  message,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  message: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={t('common.confirm')}
      role="alertdialog"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button onClick={onConfirm}>{t('common.confirm')}</Button>
        </>
      }
    >
      <p className="text-sm text-neutral-700">{message}</p>
    </Modal>
  );
}
