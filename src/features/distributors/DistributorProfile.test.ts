import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseDistributor } from '../../lib/distributors';
import { can } from '../../lib/permissions';
import { t } from '../../lib/i18n';

// Server-render the real components with the data and session hooks replaced. Effects
// do not run, so every Firestore-backed child simply shows its loading state.
const mocks = vi.hoisted(() => ({
  role: 'distributor' as 'owner' | 'distributor',
  mode: 'principal' as 'principal' | 'direct',
  sees: true,
}));

vi.mock('../../firebase', () => ({ auth: {}, db: {}, functions: {}, storage: {} }));
vi.mock('../../app/session-context', () => ({
  useReadySession: () => ({
    companyId: 'co-a',
    role: mocks.role,
    distributorId: mocks.role === 'distributor' ? 'd1' : null,
    company: { mode: mocks.mode },
    user: { uid: 'u1', email: 'u@example.com', displayName: 'U' },
  }),
}));
vi.mock('../../app/useCan', async () => {
  const permissions = await import('../../lib/permissions');
  return {
    useCan: (action: Parameters<typeof can>[1]) => permissions.can(mocks.role, action),
  };
});
vi.mock('../../data/useCompanySettings', () => ({
  useCompanySettings: () => ({
    status: 'ready',
    doc: { settings: { companySeesShopData: mocks.sees, defaultPaymentTermsDays: 30 } },
  }),
}));
vi.mock('../../data/useDistributors', () => ({
  useDistributor: () => ({
    status: 'ready',
    distributor: parseDistributor('d1', {
      code: 'KDY',
      name: 'Kandy Foods',
      ownerName: 'Nimal Perera',
      phone: '+94771234567',
      smsNumber: '+94771234567',
      email: 'nimal@example.com',
      address: '1 Temple Road',
      area: 'Kandy',
      vatNumber: 'VAT-778899',
      creditLimit: 100_000_000,
      tradeDiscountPercent: 7,
      paymentTermsDays: 21,
      notes: 'Closed on poya',
      active: true,
      balance: 250_000,
    }),
  }),
  useDistributors: () => ({ status: 'ready', distributors: [] }),
}));

const { DistributorProfile } = await import('./DistributorProfile');
const { DistributorFormModal } = await import('./DistributorFormModal');
const { ToastProvider } = await import('../../ui');
const { parseDistributor: parse } = await import('../../lib/distributors');

function render(element: ReactElement, url = '/'): string {
  return renderToStaticMarkup(
    createElement(
      ToastProvider,
      null,
      createElement(MemoryRouter, { initialEntries: [url] }, element),
    ),
  );
}

function profile(audience: 'staff' | 'self', url = '/'): string {
  return render(
    createElement(DistributorProfile, {
      distributorId: 'd1',
      audience,
      // What the staff page passes: its own actions, shown only for staff.
      renderActions: () => createElement('button', null, 'STAFF-ACTIONS'),
    }),
    url,
  );
}

beforeEach(() => {
  mocks.role = 'distributor';
  mocks.mode = 'principal';
  mocks.sees = true;
});

describe("DistributorProfile audience 'self'", () => {
  it('shows name, code and area, and the edit-contact action', () => {
    const html = profile('self');
    expect(html).toContain('Kandy Foods');
    expect(html).toContain('KDY · Kandy');
    expect(html).toContain(t('distributors.contact.edit'));
  });

  it('hides every staff action and the active badge', () => {
    const html = profile('self');
    expect(html).not.toContain('STAFF-ACTIONS');
    for (const key of [
      'distributors.deactivate.action',
      'distributors.reactivate.action',
      'distributors.users.create',
      'distributors.status.active',
    ] as const) {
      expect(html).not.toContain(`>${t(key)}<`);
    }
    // The staff "Edit" button, which opens the whole form.
    expect(html).not.toContain(`>${t('distributors.edit')}<`);
  });

  it('shows the read-only terms card with the discount, days, VAT number and a note', () => {
    mocks.role = 'distributor';
    const html = profile('self');
    expect(html).toContain(t('distributors.terms.title'));
    expect(html).toContain('7%');
    expect(html).toContain('21 days');
    expect(html).toContain('VAT-778899');
    expect(html).toContain(t('distributors.terms.note'));
    // Read-only: the card holds no form control.
    const card = html.slice(html.indexOf(t('distributors.terms.title')));
    expect(card.slice(0, card.indexOf('</section>'))).not.toMatch(
      /<(input|button|textarea|select)/,
    );
  });

  it('keeps the same overview cards staff have', () => {
    const html = profile('self');
    for (const key of [
      'distributors.overview.balance',
      'distributors.overview.creditLimit',
      'distributors.overview.lastOrder',
      'distributors.overview.lastBill',
    ] as const) {
      expect(html).toContain(t(key));
    }
  });

  it('always lists the customers tab, even when the company does not see shop data', () => {
    mocks.sees = false;
    expect(profile('self')).toContain(`>${t('distributors.tab.customers')}<`);
  });

  it('has no create-login button on the users tab', () => {
    const html = profile('self', '/?tab=users');
    expect(html).toContain(t('distributors.users.title'));
    expect(html).not.toContain(t('distributors.users.create'));
  });

  it('opens no edit form until asked', () => {
    expect(profile('self')).not.toContain('role="dialog"');
  });
});

describe("DistributorProfile audience 'staff'", () => {
  beforeEach(() => {
    mocks.role = 'owner';
  });

  it('shows the badge and the actions the page passes, and no distributor-only items', () => {
    const html = profile('staff');
    expect(html).toContain('STAFF-ACTIONS');
    expect(html).toContain(t('distributors.status.active'));
    expect(html).not.toContain(t('distributors.contact.edit'));
    expect(html).not.toContain(t('distributors.terms.title'));
  });

  it('hides the customers tab when the company does not see shop data', () => {
    mocks.sees = false;
    expect(profile('staff')).not.toContain(`>${t('distributors.tab.customers')}<`);
    mocks.sees = true;
    expect(profile('staff')).toContain(`>${t('distributors.tab.customers')}<`);
  });

  it('lets staff with user.create make a login from the users tab', () => {
    expect(profile('staff', '/?tab=users')).toContain(t('distributors.users.create'));
  });

  it('falls back to overview for an unknown ?tab=', () => {
    expect(profile('staff', '/?tab=nope')).toContain(t('distributors.overview.balance'));
  });
});

describe('DistributorFormModal in contact mode', () => {
  const distributor = parse('d1', {
    code: 'KDY',
    name: 'Kandy Foods',
    ownerName: 'Nimal Perera',
    phone: '+94771234567',
    smsNumber: '+94771234567',
    creditLimit: 100_000_000,
    tradeDiscountPercent: 7,
    paymentTermsDays: 21,
    active: true,
  });
  const modal = (mode?: 'contact') =>
    render(
      createElement(DistributorFormModal, {
        open: true,
        onClose: () => undefined,
        distributor,
        distributors: [],
        defaultPaymentTermsDays: 30,
        mode,
      }),
    );
  const fieldNames = (html: string) =>
    [...html.matchAll(/<(?:input|textarea|select)[^>]*\sname="([^"]+)"/g)].map((m) => m[1]);

  it('renders only phone, SMS number, email, address and notes', () => {
    expect(fieldNames(modal('contact')).sort()).toEqual(
      ['address', 'email', 'notes', 'phone', 'smsNumber'].sort(),
    );
  });

  it('does not render the restricted fields at all, not even disabled', () => {
    const html = modal('contact');
    for (const name of [
      'code',
      'name',
      'ownerName',
      'area',
      'vatNumber',
      'creditLimit',
      'tradeDiscountPercent',
      'paymentTermsDays',
      'active',
    ]) {
      expect(html).not.toContain(`name="${name}"`);
    }
    expect(html).not.toContain('disabled=""');
    for (const key of [
      'distributors.form.creditLimit',
      'distributors.form.discount',
      'distributors.form.terms',
      'distributors.form.active',
    ] as const) {
      expect(html).not.toContain(t(key));
    }
    expect(html).toContain(t('distributors.contact.title'));
  });

  it('still renders every field in the staff form', () => {
    expect(fieldNames(modal()).length).toBeGreaterThan(10);
    expect(modal()).toContain('name="tradeDiscountPercent"');
  });
});
