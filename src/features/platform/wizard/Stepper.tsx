import { t } from '../../../lib/i18n';
import { WIZARD_STEPS, type WizardStep } from '../../../lib/platform';

type StepperProps = { current: WizardStep };

/** Shows where the person is in the four steps. Not clickable: Next and Back move through them. */
export function Stepper({ current }: StepperProps) {
  const index = WIZARD_STEPS.indexOf(current);
  return (
    <nav aria-label={t('platform.step.nav')} className="mb-6">
      <p className="mb-2 text-sm text-neutral-500 sm:hidden">
        {t('platform.step.progress', { current: index + 1, total: WIZARD_STEPS.length })}
      </p>
      <ol className="flex gap-2">
        {WIZARD_STEPS.map((step, position) => {
          const done = position < index;
          const active = position === index;
          return (
            <li
              key={step}
              aria-current={active ? 'step' : undefined}
              className="flex min-w-0 flex-1 flex-col gap-1.5"
            >
              <span
                className={`h-1 rounded-full ${
                  done || active ? 'bg-accent-600' : 'bg-neutral-200'
                }`}
              />
              <span
                className={`hidden truncate text-sm sm:block ${
                  active ? 'font-medium text-neutral-900' : 'text-neutral-500'
                }`}
              >
                {position + 1}. {t(`platform.step.${step}`)}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
