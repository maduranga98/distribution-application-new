import { describe, expect, it } from 'vitest';
import {
  newestTime,
  notificationKey,
  parseNotification,
  sortNewestFirst,
  unreadCount,
} from './orderNotifications';

const note = (id: string, time: number | null) =>
  parseNotification(id, {
    audience: 'company',
    orderId: 'o1',
    orderNo: 'ORD-000001',
    status: 'placed',
    createdAt: time === null ? null : new Date(time),
  });

describe('parseNotification', () => {
  it('reads a stored notification', () => {
    const parsed = parseNotification('n1', {
      audience: 'distributor',
      orderId: 'o1',
      orderNo: 'ORD-000007',
      status: 'accepted',
      distributorName: 'Kandy Traders',
      lineCount: 3,
    });
    expect(parsed).toMatchObject({
      id: 'n1',
      audience: 'distributor',
      orderNo: 'ORD-000007',
      status: 'accepted',
      lineCount: 3,
    });
  });

  it('survives junk', () => {
    expect(parseNotification('n', null)).toMatchObject({
      audience: 'company',
      status: 'placed',
      orderNo: '',
      lineCount: 0,
    });
  });
});

describe('notificationKey for cheque reminders', () => {
  it('tells due cheques from stale ones', () => {
    const base = { status: 'placed', audience: 'distributor', kind: 'cheques' } as const;
    expect(notificationKey({ ...base, variant: 'due' })).toBe('notifications.cheques.due');
    expect(notificationKey({ ...base, variant: 'stale' })).toBe('notifications.cheques.stale');
  });
});

describe('notificationKey', () => {
  it('has a message for every status a bell can show', () => {
    expect(notificationKey({ status: 'placed', audience: 'company' })).toBe(
      'notifications.order.placed',
    );
    expect(notificationKey({ status: 'dispatched', audience: 'distributor' })).toBe(
      'notifications.order.dispatched',
    );
  });

  it('tells who cancelled', () => {
    expect(notificationKey({ status: 'cancelled', audience: 'company' })).toBe(
      'notifications.order.cancelledByDistributor',
    );
    expect(notificationKey({ status: 'cancelled', audience: 'distributor' })).toBe(
      'notifications.order.cancelledByCompany',
    );
  });
});

describe('unread tracking', () => {
  const notes = [note('a', 1000), note('b', 3000), note('c', 2000), note('d', null)];

  it('sorts newest first, undated last', () => {
    expect(sortNewestFirst(notes).map((n) => n.id)).toEqual(['b', 'c', 'a', 'd']);
  });

  it('counts only what arrived after the last look', () => {
    expect(unreadCount(notes, 0)).toBe(3);
    expect(unreadCount(notes, 2000)).toBe(1);
    expect(unreadCount(notes, 3000)).toBe(0);
  });

  it('finds the time to remember', () => {
    expect(newestTime(notes, 0)).toBe(3000);
    expect(newestTime([], 500)).toBe(500);
  });
});

describe('sms failure notifications', () => {
  it('are told apart from order events and get their own text', () => {
    const note = parseNotification('sms_1_failed', {
      kind: 'sms',
      audience: 'company',
      orderNo: 'ORD-1',
    });
    expect(note.kind).toBe('sms');
    expect(parseNotification('n', { audience: 'company' }).kind).toBe('order');
    expect(notificationKey(note)).toBe('notifications.sms.failed');
  });
});

describe('loading notifications', () => {
  it('are told apart from order events and get their own text', () => {
    const note = parseNotification('n', {
      kind: 'loading',
      audience: 'distributor',
      loadingId: 'l1',
      loadingNo: 'LD-000007',
      status: 'cancelled',
    });
    expect(note.kind).toBe('loading');
    expect(note.loadingId).toBe('l1');
    expect(note.loadingNo).toBe('LD-000007');
    expect(notificationKey(note)).toBe('notifications.loading.cancelled');
  });
});
