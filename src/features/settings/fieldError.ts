import type { FieldError } from 'react-hook-form';
import { isMessageKey, t } from '../../lib/i18n';

/** Translates a Zod message key from a field error for display. */
export function fieldError(error: FieldError | undefined): string | undefined {
  if (!error) return undefined;
  return isMessageKey(error.message) ? t(error.message) : t('error.generic');
}
