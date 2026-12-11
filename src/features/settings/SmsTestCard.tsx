import { useState } from 'react';
import { sendTestSms, smsErrorMessage } from '../../data/smsApi';
import { t } from '../../lib/i18n';
import { Button, Card, FormField, Input, useToast } from '../../ui';

/** Owner only: sends one test message to one number and says what happened. */
export function SmsTestCard() {
  const toast = useToast();
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setError(null);
    setBusy(true);
    try {
      const result = await sendTestSms(to.trim());
      if (result.outcome === 'sent') {
        toast.show(t('settings.messaging.test.sent'), { tone: 'success' });
      } else {
        setError(t('settings.messaging.test.notSent'));
      }
    } catch (caught) {
      setError(smsErrorMessage(caught));
    }
    setBusy(false);
  };

  return (
    <Card title={t('settings.messaging.test.title')} className="mt-4">
      <p className="mb-4 text-sm text-neutral-500">{t('settings.messaging.test.hint')}</p>
      <div className="flex flex-wrap items-end gap-3">
        <FormField
          label={t('settings.messaging.test.number')}
          className="w-56"
          error={error ?? undefined}
        >
          <Input
            type="tel"
            inputMode="tel"
            placeholder="07XXXXXXXX"
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
        </FormField>
        <Button
          type="button"
          onClick={() => void send()}
          loading={busy}
          disabled={to.trim() === ''}
        >
          {t('settings.messaging.test.send')}
        </Button>
      </div>
    </Card>
  );
}
