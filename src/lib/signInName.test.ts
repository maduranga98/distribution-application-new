import { describe, expect, it } from 'vitest';
import * as server from '../../functions/src/auth/signInName';
import {
  USERNAME_DOMAIN,
  USERNAME_PATTERN,
  isSignInName,
  signInField,
  signInName,
  toAuthEmail,
} from './signInName';

describe('sign-in names', () => {
  it('matches the functions', () => {
    expect(USERNAME_DOMAIN).toBe(server.USERNAME_DOMAIN);
    expect(USERNAME_PATTERN).toEqual(server.USERNAME_PATTERN);
    expect(toAuthEmail('Kandy.Foods ')).toBe(server.usernameEmail('kandy.foods'));
  });

  it('leaves an email alone and hides the username domain', () => {
    expect(toAuthEmail('Boss@Co.lk')).toBe('boss@co.lk');
    expect(signInName(toAuthEmail('nimal'))).toBe('nimal');
    expect(signInName('boss@co.lk')).toBe('boss@co.lk');
  });

  it('accepts usernames and real emails only', () => {
    for (const good of ['nimal', 'kandy-foods', 'a.b_2', 'a@b.lk']) {
      expect(isSignInName(good)).toBe(true);
    }
    for (const bad of ['ab', '1234', 'has space', 'x@login.distroman.local', 'a@b']) {
      expect(isSignInName(bad)).toBe(false);
    }
    expect(signInField(' Nimal ')).toEqual({ username: 'nimal' });
    expect(signInField('A@B.lk')).toEqual({ email: 'a@b.lk' });
  });
});
