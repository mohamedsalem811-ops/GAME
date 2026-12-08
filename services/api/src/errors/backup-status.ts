import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { BackupStatus } from '@wasly/shared';

const read = (path: string) => readFile(path, 'utf8').then((s) => s.trim(), () => null);

/** "2026-12-08T04:30:12+00:00 the rest" → its time and the rest. */
function stamped(line: string | null) {
  if (!line) return null;
  const [at, ...rest] = line.split(' ');
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? null : { at: date.toISOString(), rest: rest.join(' ') };
}

export async function backupStatus(dir: string | undefined, offsiteConfigured: boolean): Promise<BackupStatus> {
  const none: BackupStatus = { available: false, lastBackupAt: null, lastOffsiteAt: null, offsiteConfigured, lastRestoreTest: null, restoreFailed: null };
  if (!dir) return none;
  const names = await readdir(dir).catch(() => null);
  if (!names) return none;
  const dumps = await Promise.all(names.filter((n) => /^wasly-.*\.dump$/.test(n)).map((n) => stat(join(dir, n)).then((s) => s.mtime, () => null)));
  const newest = dumps.filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  const offsite = stamped(await read(join(dir, '.offsite-ok')));
  const restore = stamped(await read(join(dir, '.restore-ok')));
  const failed = stamped(await read(join(dir, '.restore-failed')));
  return {
    available: true,
    lastBackupAt: newest?.toISOString() ?? null,
    lastOffsiteAt: offsite?.at ?? null,
    offsiteConfigured,
    lastRestoreTest: restore ? { at: restore.at, summary: restore.rest } : null,
    restoreFailed: failed ? { at: failed.at, reason: failed.rest } : null,
  };
}
