import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import type { Readable } from 'node:stream';
import type { ByteRange, ObjectStat, ObjectStorage } from './types.js';

export class LocalObjectStorage implements ObjectStorage {
    public readonly backend = 'local' as const;
    private readonly baseDir: string;

    constructor(baseDir: string) {
        this.baseDir = resolve(baseDir);
    }

    private resolveSafe(key: string): string | null {
        const candidate = isAbsolute(key) ? resolve(key) : resolve(this.baseDir, key);
        const rel = relative(this.baseDir, candidate);
        if (rel.startsWith('..') || isAbsolute(rel)) {
            return null;
        }
        if (candidate !== this.baseDir && !candidate.startsWith(this.baseDir + sep)) {
            return null;
        }
        return candidate;
    }

    public async putBuffer(key: string, data: Buffer): Promise<string> {
        const abs = this.resolveSafe(key);
        if (!abs) throw new Error(`Refusing to write outside storage root: ${key}`);
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, data);
        return abs;
    }

    public async getBuffer(key: string): Promise<Buffer | null> {
        const abs = this.resolveSafe(key);
        if (!abs || !existsSync(abs)) return null;
        return readFileSync(abs);
    }

    public async getText(key: string): Promise<string | null> {
        const buf = await this.getBuffer(key);
        return buf ? buf.toString('utf8') : null;
    }

    public async stat(key: string): Promise<ObjectStat | null> {
        const abs = this.resolveSafe(key);
        if (!abs || !existsSync(abs)) return null;
        const st = statSync(abs);
        return {
            size: st.size,
            etag: `"${st.size}-${Math.trunc(st.mtimeMs)}"`,
            lastModified: st.mtime,
        };
    }

    public async createReadStream(key: string, range?: ByteRange): Promise<Readable | null> {
        const abs = this.resolveSafe(key);
        if (!abs || !existsSync(abs)) return null;
        return range
            ? createReadStream(abs, { start: range.start, end: range.end })
            : createReadStream(abs);
    }

    public async delete(key: string): Promise<boolean> {
        const abs = this.resolveSafe(key);
        if (!abs || !existsSync(abs)) return false;
        unlinkSync(abs);
        return true;
    }

    public async exists(key: string): Promise<boolean> {
        const abs = this.resolveSafe(key);
        return Boolean(abs && existsSync(abs));
    }
}
