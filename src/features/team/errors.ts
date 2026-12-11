import { apiErrorCode } from '../../data/teamApi';
import { t } from '../../lib/i18n';

/**
 * A message for a failed callable. Preconditions carry a sentence meant for
 * people (for example "This vehicle is assigned to another rep"), so it is shown.
 */
export function teamErrorMessage(error: unknown, fallback: string): string {
  switch (apiErrorCode(error)) {
    case 'already-exists':
      return t('team.error.exists');
    case 'permission-denied':
      return t('team.error.denied');
    case 'not-found':
      return t('team.error.notFound');
    case 'failed-precondition': {
      const message =
        typeof error === 'object' && error !== null && 'message' in error
          ? (error as { message: unknown }).message
          : null;
      return typeof message === 'string' && message !== '' ? message : fallback;
    }
    default:
      return fallback;
  }
}
