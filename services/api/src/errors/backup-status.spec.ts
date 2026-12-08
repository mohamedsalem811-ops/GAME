import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backupStatus } from './backup-status';

describe('backupStatus', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wasly-backups-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('is unavailable without a backup folder', async () => {
    expect((await backupStatus(undefined, false)).available).toBe(false);
    expect((await backupStatus(join(dir, 'nope'), false)).available).toBe(false);
  });

  it('reads the newest backup, the off-site copy and the restore test', async () => {
    writeFileSync(join(dir, 'wasly-2026-12-06.dump'), 'x');
    writeFileSync(join(dir, 'wasly-2026-12-07.dump'), 'x');
    writeFileSync(join(dir, 'wasly-2026-12-07.dump.part'), 'x');
    utimesSync(join(dir, 'wasly-2026-12-06.dump'), new Date('2026-12-06T03:31:00Z'), new Date('2026-12-06T03:31:00Z'));
    utimesSync(join(dir, 'wasly-2026-12-07.dump'), new Date('2026-12-07T03:31:00Z'), new Date('2026-12-07T03:31:00Z'));
    writeFileSync(join(dir, '.offsite-ok'), '2026-12-07T03:40:00+00:00\n');
    writeFileSync(join(dir, '.restore-ok'), '2026-12-06T04:31:00+00:00 wasly-2026-12-06.dump: 5 users, 20 orders, books balanced\n');
    const s = await backupStatus(dir, true);
    expect(s).toEqual({
      available: true,
      lastBackupAt: '2026-12-07T03:31:00.000Z',
      lastOffsiteAt: '2026-12-07T03:40:00.000Z',
      offsiteConfigured: true,
      lastRestoreTest: { at: '2026-12-06T04:31:00.000Z', summary: 'wasly-2026-12-06.dump: 5 users, 20 orders, books balanced' },
      restoreFailed: null,
    });
    writeFileSync(join(dir, '.restore-failed'), '2026-12-07T04:31:00+00:00 3 photo files missing\n');
    expect((await backupStatus(dir, true)).restoreFailed).toEqual({ at: '2026-12-07T04:31:00.000Z', reason: '3 photo files missing' });
  });
});
