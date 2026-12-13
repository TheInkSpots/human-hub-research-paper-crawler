import type { Readable } from 'node:stream';

export interface ByteRange {
    start: number;
    end: number;
}

export interface ObjectStat {
    size: number;
    etag: string;
    lastModified?: Date;
}

export interface ObjectStorage {
    readonly backend: 'local' | 'r2';
    putBuffer(key: string, data: Buffer, contentType?: string): Promise<string>;
    getBuffer(key: string): Promise<Buffer | null>;
    getText(key: string): Promise<string | null>;
    stat(key: string): Promise<ObjectStat | null>;
    createReadStream(key: string, range?: ByteRange): Promise<Readable | null>;
    delete(key: string): Promise<boolean>;
    exists(key: string): Promise<boolean>;
}
