/** First-run setup checklist: which steps exist and which are done. */

import type { CompanyMode } from './access';
import type { MessageKey } from './i18n';
import type { CompanyDoc } from './settings';

export const SETUP_STEPS = ['profile', 'distributor', 'product', 'store', 'rep'] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

type StepDefinition = {
  titleKey: MessageKey;
  descriptionKey: MessageKey;
  to: string;
  /** Hidden in direct mode, where the only distributor is the company itself. */
  principalOnly: boolean;
};

export const SETUP_DEFINITIONS: Record<SetupStep, StepDefinition> = {
  profile: {
    titleKey: 'setup.profile.title',
    descriptionKey: 'setup.profile.description',
    to: '/settings?tab=company',
    principalOnly: false,
  },
  distributor: {
    titleKey: 'setup.distributor.title',
    descriptionKey: 'setup.distributor.description',
    to: '/distributors',
    principalOnly: true,
  },
  product: {
    titleKey: 'setup.product.title',
    descriptionKey: 'setup.product.description',
    to: '/products',
    principalOnly: false,
  },
  store: {
    titleKey: 'setup.store.title',
    descriptionKey: 'setup.store.description',
    to: '/stores',
    principalOnly: false,
  },
  rep: {
    titleKey: 'setup.rep.title',
    descriptionKey: 'setup.rep.description',
    to: '/team',
    principalOnly: false,
  },
};

/** The profile counts as done once the name, address and phone are filled in. */
export function isProfileComplete(doc: CompanyDoc): boolean {
  return (
    doc.name.trim() !== '' && doc.settings.address.trim() !== '' && doc.settings.phone.trim() !== ''
  );
}

export type ChecklistItem = StepDefinition & { step: SetupStep; done: boolean };

/** The steps that apply to this mode, each marked done or not. */
export function buildChecklist(
  mode: CompanyMode,
  done: Record<SetupStep, boolean>,
): ChecklistItem[] {
  return SETUP_STEPS.filter(
    (step) => mode === 'principal' || !SETUP_DEFINITIONS[step].principalOnly,
  ).map((step) => ({ step, done: done[step], ...SETUP_DEFINITIONS[step] }));
}
