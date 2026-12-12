import { platformErrorCode, platformErrorText } from '../../data/platformApi';
import { t, type MessageKey } from '../../lib/i18n';

/**
 * A sentence for a failed platform call. The server writes its own short,
 * plain-English sentence for problems a person can act on (a name that is
 * taken, the last admin that cannot be disabled), so those are shown as sent.
 */
export function platformErrorMessage(error: unknown, fallback: MessageKey): string {
  switch (platformErrorCode(error)) {
    case 'permission-denied':
    case 'unauthenticated':
      return t('platform.error.denied');
    case 'not-found':
      return t('platform.error.notFound');
    case 'already-exists':
    case 'failed-precondition':
    case 'invalid-argument': {
      const text = platformErrorText(error);
      return text !== '' ? text : t(fallback);
    }
    default:
      return t(fallback);
  }
}
