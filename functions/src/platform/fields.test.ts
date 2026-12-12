import { describe, expect, it } from 'vitest';
import { companyNameKey, escapeHtml, isValidTimeZone } from './fields';

describe('companyNameKey', () => {
  // The same cases are asserted in src/lib/platform.test.ts: the browser and the
  // server must agree on what counts as the same name.
  it('treats case, spacing and punctuation as the same name', () => {
    expect(companyNameKey('Acme Foods (Pvt) Ltd.')).toBe('acme-foods-pvt-ltd');
    expect(companyNameKey('  ACME   foods pvt ltd ')).toBe('acme-foods-pvt-ltd');
  });

  it('keeps names in other scripts apart', () => {
    expect(companyNameKey('ශ්‍රී ලංකා ආහාර')).not.toBe('');
    expect(companyNameKey('ශ්‍රී ලංකා ආහාර')).not.toBe(companyNameKey('ශ්‍රී ලංකා'));
  });

  it('is empty for a name with no letters or digits, and never contains a slash', () => {
    expect(companyNameKey('--- / ---')).toBe('');
    expect(companyNameKey('a/b')).toBe('a-b');
  });

  it('folds full-width characters', () => {
    expect(companyNameKey('ＡＣＭＥ １')).toBe('acme-1');
  });
});

describe('isValidTimeZone', () => {
  it('knows IANA zones', () => {
    expect(isValidTimeZone('Asia/Colombo')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
  });
});

describe('escapeHtml', () => {
  it('escapes markup', () => {
    expect(escapeHtml(`<a href="x">Tom & 'Jerry'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;',
    );
  });
});
