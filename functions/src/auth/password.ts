import { randomInt } from 'node:crypto';

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnpqrstuvwxyz';
const DIGITS = '23456789';
const ALL = UPPER + LOWER + DIGITS;

function pick(source: string): string {
  return source.charAt(randomInt(source.length));
}

function shuffle(chars: string[]): string {
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    const swap = chars[i] as string;
    chars[i] = chars[j] as string;
    chars[j] = swap;
  }
  return chars.join('');
}

/** A random temporary password without look-alike characters, shown once. */
export function generateTemporaryPassword(length = 14): string {
  const chars = [pick(UPPER), pick(LOWER), pick(DIGITS)];
  while (chars.length < length) chars.push(pick(ALL));
  return shuffle(chars);
}

export const REP_PASSWORD_LENGTH = 6;

/** Whether the digits are too easy to guess: one repeated digit or a straight run. */
function isWeakPin(pin: string): boolean {
  const steps = new Set(
    Array.from(pin.slice(1), (digit, index) => Number(digit) - Number(pin[index])),
  );
  const [step] = steps;
  return steps.size === 1 && step !== undefined && Math.abs(step) <= 1;
}

/**
 * A rep's password: six random digits, easy to type on a phone. Firebase Auth
 * throttles repeated wrong attempts, which is what protects so short a secret.
 */
export function generateRepPassword(): string {
  let pin: string;
  do {
    pin = String(randomInt(0, 1_000_000)).padStart(REP_PASSWORD_LENGTH, '0');
  } while (isWeakPin(pin));
  return pin;
}

export const LOGIN_PASSWORD_LENGTH = 8;

/**
 * A distributor's or staff member's password: eight lower-case letters and
 * digits without look-alikes, short enough to type from a note.
 */
export function generateLoginPassword(): string {
  const chars = [pick(LOWER), pick(DIGITS)];
  while (chars.length < LOGIN_PASSWORD_LENGTH) chars.push(pick(LOWER + DIGITS));
  return shuffle(chars);
}
