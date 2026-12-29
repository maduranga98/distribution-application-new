import { useId, useState, type FormEvent } from 'react';
import { saveAccessProfile } from '../../data/accessApi';
import type { AccessProfile } from '../../data/useAccessProfiles';
import { AREAS, type Area } from '../../lib/accessAreas';
import { t } from '../../lib/i18n';
import { Button, Checkbox, FormField, Input, Modal, useToast } from '../../ui';

type Props = { profile: AccessProfile | null; onClose: () => void };

export function AccessProfileModal({ profile, onClose }: Props) {
  const formId = useId();
  const toast = useToast();
  const [name, setName] = useState(profile?.name ?? '');
  const [off, setOff] = useState<Area[]>(profile?.off ?? []);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const short = name.trim().length < 2;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (short) return;
    setSaving(true);
    try {
      await saveAccessProfile(profile?.id ?? null, name.trim(), off);
      toast.show(t('access.saved'), { tone: 'success' });
      onClose();
    } catch {
      toast.show(t('access.error'), { tone: 'error' });
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={profile ? t('access.edit') : t('access.new')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {t('access.save')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5 pb-2">
        <FormField
          label={t('access.name')}
          error={tried && short ? t('team.error.required') : undefined}
          required
        >
          <Input value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />
        </FormField>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium text-neutral-700">
            {t('access.areas')}
          </legend>
          {AREAS.map((area) => (
            <Checkbox
              key={area}
              label={t(`access.area.${area}`)}
              checked={!off.includes(area)}
              onChange={(event) =>
                setOff(event.target.checked ? off.filter((a) => a !== area) : [...off, area])
              }
            />
          ))}
        </fieldset>
      </form>
    </Modal>
  );
}
