import { useId, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { usePlatformCompanies } from '../../data/usePlatformCompanies';
import { t } from '../../lib/i18n';
import { switchCompanySchema, type SwitchCompanyValues } from '../../lib/platform';
import { Button, FormField, Modal, Select } from '../../ui';
import { fieldError } from '../settings/fieldError';
import { zodFormResolver } from './resolver';

type Props = { open: boolean; onClose: () => void };

/** Picks a company and opens it in read-only support mode. */
export function SwitchCompanyModal({ open, onClose }: Props) {
  // Mounted only while open, so the form starts empty every time.
  return open ? <Content onClose={onClose} /> : null;
}

function Content({ onClose }: { onClose: () => void }) {
  const formId = useId();
  const navigate = useNavigate();
  const state = usePlatformCompanies();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SwitchCompanyValues>({
    resolver: zodFormResolver(switchCompanySchema),
    defaultValues: { companyId: '' },
  });

  const options = useMemo(
    () =>
      state.status === 'ready'
        ? [...state.companies]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((company) => ({
              value: company.id,
              label:
                company.status === 'suspended'
                  ? `${company.name} (${t('platform.status.suspended')})`
                  : company.name,
            }))
        : [],
    [state],
  );

  const submit = handleSubmit(({ companyId }) => {
    onClose();
    navigate(`/platform/support/${companyId}`);
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={t('platform.switch.title')}
      description={t('platform.switch.body')}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} disabled={options.length === 0}>
            {t('platform.switch.open')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={(event) => void submit(event)} noValidate className="pb-2">
        {state.status === 'loading' && (
          <p role="status" className="text-sm text-neutral-500">
            {t('common.loading')}
          </p>
        )}
        {state.status === 'error' && (
          <p role="alert" className="text-sm text-red-600">
            {state.message}
          </p>
        )}
        {state.status === 'ready' && options.length === 0 && (
          <p className="text-sm text-neutral-500">{t('platform.switch.none')}</p>
        )}
        {options.length > 0 && (
          <FormField
            label={t('platform.switch.company')}
            error={fieldError(errors.companyId)}
            required
          >
            <Select
              options={options}
              placeholder={t('platform.switch.placeholder')}
              {...register('companyId')}
            />
          </FormField>
        )}
      </form>
    </Modal>
  );
}
