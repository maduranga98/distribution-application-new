import { describe, expect, it } from 'vitest';
import { inviteMessage } from './invite';

describe('inviteMessage', () => {
  const message = inviteMessage({
    companyName: 'Acme <Foods>',
    ownerName: 'Nimal "N" Perera',
    link: 'https://example.com/reset?a=1&b=2',
  });

  it('puts the company and the link in the text', () => {
    expect(message.subject).toBe('Your Acme <Foods> account is ready');
    expect(message.text).toContain('Hello Nimal "N" Perera,');
    expect(message.text).toContain('https://example.com/reset?a=1&b=2');
  });

  it('escapes everything it puts in the HTML', () => {
    expect(message.html).not.toContain('<Foods>');
    expect(message.html).toContain('Acme &lt;Foods&gt;');
    expect(message.html).toContain('Nimal &quot;N&quot; Perera');
    expect(message.html).toContain('href="https://example.com/reset?a=1&amp;b=2"');
  });
});
