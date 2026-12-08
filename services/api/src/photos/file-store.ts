import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';

/**
 * Where photo files live. On the server: a private folder on a Docker volume,
 * included in the daily backup. Behind this interface so the files can move to
 * S3-compatible storage later without changing anything else.
 */
export interface FileStore {
  put(key: string, data: Buffer): Promise<void>;
  /** Null when the file is missing. */
  read(key: string): Promise<Buffer | null>;
  remove(key: string): Promise<void>;
}

export const FILE_STORE = Symbol('FILE_STORE');

/** Keys we create ourselves look like photos/2026/12/<uuid>.jpg or voice/2026/12/<uuid>.m4a; nothing else is accepted. */
const KEY = /^[a-z]+\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.(jpg|m4a)$/;

export class DiskFileStore implements FileStore {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  private path(key: string): string {
    if (!KEY.test(key)) throw new Error(`Bad file key: ${key}`);
    return join(this.root, key);
  }

  async put(key: string, data: Buffer) {
    const path = this.path(key);
    await mkdir(dirname(path), { recursive: true });
    // Write then rename, so a crash never leaves half a photo.
    const tmp = `${path}.${randomBytes(4).toString('hex')}.tmp`;
    await writeFile(tmp, data, { mode: 0o600 });
    await rename(tmp, path);
  }

  async read(key: string) {
    try {
      return await readFile(this.path(key));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  async remove(key: string) {
    await rm(this.path(key), { force: true });
  }
}
