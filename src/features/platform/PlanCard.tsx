import { useId } from 'react';
import { useForm } from 'react-hook-form';
import { setCompanyPlan } from '../../data/platformApi';
import { t } from '../../lib/i18n';
import { PLANS, planSchema, type PlanValues, type PlatformCompany } from '../../lib/platform';
import { Button, Card, FormField, Select, useToast } from '../../ui';
import { fieldError } from '../settings/fieldError';
import { platformErrorMessage } from './errors';
import { zodFormResolver } from './resolver';

/** Changes the company's plan. */
export function PlanCard({ company }: { company: PlatformCompany }) {
  const toast = useToast();
  const formId = useId();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<PlanValues>({
    resolver: zodFormResolver(planSchema),
    values: { plan: company.plan },
  });

  const submit = handleSubmit(async ({ plan }) => {
    try {
      await setCompanyPlan(company.id, plan);
      toast.show(t('platform.plan.saved'), { tone: 'success' });
    } catch (error) {
      toast.show(platformErrorMessage(error, 'error.generic'), { tone: 'error' });
    }
  });

  return (
    <Card title={t('platform.plan.title')}>
      <form
        id={formId}
        onSubmit={(event) => void submit(event)}
        noValidate
        className="flex items-end gap-3"
      >
        <FormField
          label={t('platform.field.plan')}
          error={fieldError(errors.plan)}
          className="flex-1"
        >
          <Select
            options={PLANS.map((plan) => ({ value: plan, label: t(`platform.plan.${plan}`) }))}
            {...register('plan')}
          />
        </FormField>
        <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
          {t('platform.plan.save')}
        </Button>
      </form>
    </Card>
  );
}
