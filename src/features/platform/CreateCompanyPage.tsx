import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import {
  checkAvailability,
  createCompany,
  platformErrorCode,
  platformErrorText,
} from '../../data/platformApi';
import { t } from '../../lib/i18n';
import {
  STEP_FIELDS,
  WIZARD_STEPS,
  emptyWizardValues,
  toCreateCompanyPayload,
  type CreatedCompany,
  type WizardStep,
  type WizardValues,
} from '../../lib/platform';
import { Button, Card, PageHeader } from '../../ui';
import { platformErrorMessage } from './errors';
import { wizardResolver } from './wizardResolver';
import { CompanyStep } from './wizard/CompanyStep';
import { CreatedCard } from './wizard/CreatedCard';
import { prepareLogo, type PreparedLogo } from './wizard/logo';
import { OwnerStep } from './wizard/OwnerStep';
import { ReviewStep } from './wizard/ReviewStep';
import { SetupStep } from './wizard/SetupStep';
import { Stepper } from './wizard/Stepper';

/**
 * The three-step create-company wizard with a final review. The name and the
 * owner email are checked with the server as the person moves on; createCompany
 * checks them again, which is what really guarantees they are unique.
 */
export function CreateCompanyPage() {
  const navigate = useNavigate();
  const form = useForm<WizardValues>({
    resolver: wizardResolver,
    defaultValues: emptyWizardValues(),
    mode: 'onTouched',
  });
  const [step, setStep] = useState<WizardStep>('company');
  const [logo, setLogo] = useState<PreparedLogo | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedCompany | null>(null);

  // Preview URLs hold memory until revoked.
  const logoRef = useRef<PreparedLogo | null>(null);
  useEffect(
    () => () => {
      if (logoRef.current) URL.revokeObjectURL(logoRef.current.previewUrl);
    },
    [],
  );
  const replaceLogo = (next: PreparedLogo | null) => {
    if (logoRef.current) URL.revokeObjectURL(logoRef.current.previewUrl);
    logoRef.current = next;
    setLogo(next);
  };

  const pickLogo = async (file: File) => {
    setLogoError(null);
    setLogoBusy(true);
    try {
      replaceLogo(await prepareLogo(file));
    } catch {
      setLogoError(t('platform.logo.error'));
    } finally {
      setLogoBusy(false);
    }
  };

  const goNext = async () => {
    if (step === 'review') return;
    setError(null);
    if (!(await form.trigger([...STEP_FIELDS[step]]))) return;

    if (step === 'company' || step === 'owner') {
      setChecking(true);
      try {
        const values = form.getValues();
        if (step === 'company') {
          const answer = await checkAvailability({ name: values.name.trim() });
          if (answer.nameTaken) {
            form.setError('name', { type: 'validate', message: 'platform.error.nameTaken' });
            return;
          }
        } else {
          const answer = await checkAvailability({
            ownerEmail: values.ownerEmail.trim().toLowerCase(),
          });
          if (answer.emailTaken) {
            form.setError('ownerEmail', { type: 'validate', message: 'platform.error.emailTaken' });
            return;
          }
        }
      } catch {
        setError(t('platform.error.checkFailed'));
        return;
      } finally {
        setChecking(false);
      }
    }
    setStep(WIZARD_STEPS[WIZARD_STEPS.indexOf(step) + 1] ?? 'review');
  };

  const goBack = () => {
    setError(null);
    setStep(WIZARD_STEPS[Math.max(0, WIZARD_STEPS.indexOf(step) - 1)] ?? 'company');
  };

  const submit = async () => {
    setError(null);
    let payload;
    try {
      payload = toCreateCompanyPayload(form.getValues(), logo?.payload ?? null);
    } catch {
      setError(t('platform.error.createFailed'));
      return;
    }
    setSubmitting(true);
    try {
      setCreated(await createCompany(payload));
    } catch (failure) {
      setError(platformErrorMessage(failure, 'platform.error.createFailed'));
      if (platformErrorCode(failure) === 'already-exists') {
        // Somebody took the name or the email since the check: send the person to fix it.
        if (/name/i.test(platformErrorText(failure))) {
          form.setError('name', { type: 'validate', message: 'platform.error.nameTaken' });
          setStep('company');
        } else {
          form.setError('ownerEmail', { type: 'validate', message: 'platform.error.emailTaken' });
          setStep('owner');
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void (step === 'review' ? submit() : goNext());
  };

  const startAnother = () => {
    form.reset(emptyWizardValues());
    replaceLogo(null);
    setLogoError(null);
    setError(null);
    setCreated(null);
    setStep('company');
  };

  if (created) {
    return (
      <div className="max-w-3xl">
        <PageHeader title={t('platform.create.title')} />
        <CreatedCard
          result={created}
          onOpen={() => navigate(`/platform/companies/${created.companyId}`)}
          onAnother={startAnother}
        />
      </div>
    );
  }

  return (
    <div className="max-w-3xl">
      <PageHeader
        title={t('platform.create.title')}
        description={t('platform.create.description')}
      />
      <Stepper current={step} />
      <form onSubmit={onSubmit} noValidate>
        <Card>
          {step === 'company' && (
            <CompanyStep
              form={form}
              logoPreview={logo?.previewUrl ?? null}
              logoBusy={logoBusy}
              logoError={logoError}
              onPickLogo={(file) => void pickLogo(file)}
              onRemoveLogo={() => replaceLogo(null)}
            />
          )}
          {step === 'setup' && <SetupStep form={form} />}
          {step === 'owner' && <OwnerStep form={form} />}
          {step === 'review' && (
            <ReviewStep
              values={form.getValues()}
              logoPreview={logo?.previewUrl ?? null}
              onEdit={(target) => {
                setError(null);
                setStep(target);
              }}
            />
          )}
          {error && (
            <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
          <div className="mt-6 flex justify-between gap-2 border-t border-neutral-100 pt-4">
            {step === 'company' ? (
              <span />
            ) : (
              <Button variant="secondary" onClick={goBack} disabled={submitting || checking}>
                {t('common.back')}
              </Button>
            )}
            {step === 'review' ? (
              <Button type="submit" loading={submitting}>
                {t('platform.wizard.create')}
              </Button>
            ) : (
              <Button type="submit" loading={checking}>
                {checking ? t('platform.wizard.checking') : t('platform.wizard.next')}
              </Button>
            )}
          </div>
        </Card>
      </form>
    </div>
  );
}
