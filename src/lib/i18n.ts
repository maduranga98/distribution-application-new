import { en, type Dictionary, type MessageKey } from './en';

export type { MessageKey };

export function isMessageKey(value: unknown): value is MessageKey {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(en, value);
}

export type MessageParams = Record<string, string | number>;

let dictionary: Dictionary = en;

/** Swap the active dictionary (used when more languages are added). */
export function setDictionary(next: Dictionary): void {
  dictionary = next;
}

/**
 * Translate a key, replacing `{name}` placeholders with params.
 * Unknown placeholders are left untouched so gaps are visible.
 */
export function t(key: MessageKey, params?: MessageParams): string {
  const template = dictionary[key] ?? en[key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}
