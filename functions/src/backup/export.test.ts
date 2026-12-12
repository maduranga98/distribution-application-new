import { describe, expect, it } from 'vitest';
import { backupDate, exportPrefix, resolveBucket } from './export';

describe('backup naming', () => {
  it('dates the folder in Colombo time, not UTC', () => {
    // 20:00 UTC on the 11th is 01:30 on the 12th in Colombo (UTC+5:30).
    expect(backupDate(new Date('2026-12-11T20:00:00Z'))).toBe('2026-12-12');
    expect(backupDate(new Date('2026-12-11T10:00:00Z'))).toBe('2026-12-11');
  });

  it('builds the export folder', () => {
    expect(exportPrefix('my-backups', new Date('2026-12-11T10:00:00Z'))).toBe(
      'gs://my-backups/2026-12-11',
    );
    expect(exportPrefix('gs://my-backups/', new Date('2026-12-11T10:00:00Z'))).toBe(
      'gs://my-backups/2026-12-11',
    );
  });

  it('rejects an unsafe bucket name', () => {
    expect(() => exportPrefix('Bad Bucket!', new Date())).toThrow();
    expect(() => exportPrefix('../etc', new Date())).toThrow();
  });

  it('defaults the bucket from the project', () => {
    expect(resolveBucket('', 'my-proj')).toBe('my-proj-firestore-backups');
    expect(resolveBucket(' custom ', 'my-proj')).toBe('custom');
  });
});
