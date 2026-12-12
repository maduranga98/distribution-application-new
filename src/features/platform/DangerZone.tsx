import { useId, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { exportCompanyData, setCompanyStatus } from '../../data/platformApi';
import { formatDateTime } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { suspendSchema, type PlatformCompany, type SuspendValues } from '../../lib/platform';
import { Button, ConfirmDialog, FormField, Modal, Textarea, useToast } from '../../ui';
import { fieldError } from '../settings/fieldError';
import { platformErrorMessage } from './errors';
import { zodFormResolver } from './resolver';

type ExportReady = { url: string; documents: number; expiresAt: string };

function Row({ title, body, action }: { title: string; body: string; action: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0">
      <div className="min-w-0 max-w-xl">
        <h3 className="text-sm font-semibold text-neutral-900">{title}</h3>
        <p className="mt-0.5 text-sm text-neutral-500">{body}</p>
      </div>
      {action}
    </div>
  );
}

/** Suspend or reactivate, and export everything. There is deliberately no delete. */
export function DangerZone({ company }: { company: PlatformCompany }) {
  const toast = useToast();
  const [suspending, setSuspending] = useState(false);
  const [reactivating, setReactivating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState<ExportReady | null>(null);
  const suspended = company.status === 'suspended';

  const change = async (status: 'active' | 'suspended', reason: string) => {
    setBusy(true);
    try {
      const result = await setCompanyStatus(company.id, status, reason);
      toast.show(
        t(status === 'suspended' ? 'platform.suspend.done' : 'platform.reactivate.done', {
          count: result.usersChanged,
        }),
        { tone: 'success' },
      );
      if (result.failed > 0) {
        toast.show(t('platform.status.partial', { count: result.failed }), {
          tone: 'error',
          durationMs: 0,
        });
      }
      setSuspending(false);
      setReactivating(false);
    } catch (error) {
      toast.show(platformErrorMessage(error, 'error.generic'), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const runExport = async () => {
    setExporting(true);
    try {
      setExported(await exportCompanyData(company.id));
    } catch (error) {
      toast.show(platformErrorMessage(error, 'platform.export.failed'), { tone: 'error' });
    } finally {
      setExporting(false);
    }
  };

  return (
    <section className="rounded-xl border border-red-200 bg-white">
      <div className="border-b border-red-100 px-5 py-3">
        <h2 className="text-sm font-semibold text-red-700">{t('platform.danger.title')}</h2>
      </div>
      <div className="divide-y divide-neutral-100 p-5">
        {suspended ? (
          <Row
            title={t('platform.danger.reactivate.title')}
            body={t('platform.danger.reactivate.body')}
            action={
              <Button variant="secondary" onClick={() => setReactivating(true)}>
                {t('platform.danger.reactivate.button')}
              </Button>
            }
          />
        ) : (
          <Row
            title={t('platform.danger.suspend.title')}
            body={t('platform.danger.suspend.body')}
            action={
              <Button variant="danger" onClick={() => setSuspending(true)}>
                {t('platform.danger.suspend.button')}
              </Button>
            }
          />
        )}
        <Row
          title={t('platform.danger.export.title')}
          body={t('platform.danger.export.body')}
          action={
            <Button variant="secondary" loading={exporting} onClick={() => void runExport()}>
              {t('platform.danger.export.button')}
            </Button>
          }
        />
      </div>
      <p className="border-t border-neutral-100 px-5 py-3 text-sm text-neutral-500">
        {t('platform.danger.noDelete')}
      </p>

      {suspending && (
        <SuspendModal
          name={company.name}
          busy={busy}
          onClose={() => setSuspending(false)}
          onConfirm={(reason) => void change('suspended', reason)}
        />
      )}
      <ConfirmDialog
        open={reactivating}
        title={t('platform.reactivate.title', { name: company.name })}
        message={t('platform.reactivate.body')}
        confirmLabel={t('platform.reactivate.confirm')}
        loading={busy}
        onConfirm={() => void change('active', '')}
        onCancel={() => setReactivating(false)}
      />
      <Modal
        open={exported !== null}
        onClose={() => setExported(null)}
        title={t('platform.export.title')}
        description={
          exported
            ? t('platform.export.body', {
                count: exported.documents,
                time: formatDateTime(exported.expiresAt),
              })
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setExported(null)}>
              {t('platform.export.close')}
            </Button>
            {exported && (
              <a
                href={exported.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center justify-center rounded-lg bg-accent-600 px-4 text-sm font-medium text-white hover:bg-accent-700"
              >
                {t('platform.export.download')}
              </a>
            )}
          </>
        }
      />
    </section>
  );
}

function SuspendModal({
  name,
  busy,
  onClose,
  onConfirm,
}: {
  name: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const formId = useId();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SuspendValues>({
    resolver: zodFormResolver(suspendSchema),
    defaultValues: { reason: '' },
  });
  const submit = handleSubmit(({ reason }) => onConfirm(reason.trim()));

  return (
    <Modal
      open
      onClose={onClose}
      title={t('platform.suspend.title', { name })}
      description={t('platform.suspend.body')}
      size="sm"
      role="alertdialog"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} variant="danger" loading={busy}>
            {t('platform.suspend.confirm')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={(event) => void submit(event)} noValidate className="pb-2">
        <FormField label={t('platform.suspend.reason')} error={fieldError(errors.reason)}>
          <Textarea rows={2} {...register('reason')} />
        </FormField>
      </form>
    </Modal>
  );
}
