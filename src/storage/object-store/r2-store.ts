import {
    DeleteObjectCommand,
    GetObjectCommand,
    HeadObjectCommand,
    PutObjectCommand,
    S3Client,
} from '@aws-sdk/client-s3';
import { Readable } from 'node:stream';
import type { ByteRange, ObjectStat, ObjectStorage } from './types.js';

export interface R2StorageConfig {
    endpoint: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
}

/**
 * Cloudflare R2 object storage adapter (S3-compatible API).
 * Supports HTTP Range streaming for instant in-browser PDF seeking when deployed
 * inside stateless Cloudflare Containers.
 */
export class R2ObjectStorage implements ObjectStorage {
    public readonly backend = 'r2' as const;
    private readonly client: S3Client;
    private readonly bucket: string;

    constructor(config: R2StorageConfig) {
        this.bucket = config.bucket;
        this.client = new S3Client({
            region: 'auto',
            endpoint: config.endpoint,
            credentials: {
                accessKeyId: config.accessKeyId,
                secretAccessKey: config.secretAccessKey,
            },
        });
    }

    private normalizeKey(key: string): string {
        return key.replace(/^\/+/, '');
    }

    public async putBuffer(
        key: string,
        data: Buffer,
        contentType = 'application/octet-stream',
    ): Promise<string> {
        const normalized = this.normalizeKey(key);
        await this.client.send(
            new PutObjectCommand({
                Bucket: this.bucket,
                Key: normalized,
                Body: data,
                ContentType: contentType,
            }),
        );
        return normalized;
    }

    public async getBuffer(key: string): Promise<Buffer | null> {
        const stream = await this.createReadStream(key);
        if (!stream) return null;
        const chunks: Buffer[] = [];
        for await (const chunk of stream) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        return Buffer.concat(chunks);
    }

    public async getText(key: string): Promise<string | null> {
        const buf = await this.getBuffer(key);
        return buf ? buf.toString('utf8') : null;
    }

    public async stat(key: string): Promise<ObjectStat | null> {
        try {
            const head = await this.client.send(
                new HeadObjectCommand({
                    Bucket: this.bucket,
                    Key: this.normalizeKey(key),
                }),
            );
            return {
                size: Number(head.ContentLength ?? 0),
                etag: head.ETag ?? `"${head.ContentLength ?? 0}"`,
                lastModified: head.LastModified,
            };
        } catch {
            return null;
        }
    }

    public async createReadStream(key: string, range?: ByteRange): Promise<Readable | null> {
        try {
            const res = await this.client.send(
                new GetObjectCommand({
                    Bucket: this.bucket,
                    Key: this.normalizeKey(key),
                    ...(range ? { Range: `bytes=${range.start}-${range.end}` } : {}),
                }),
            );
            if (!res.Body) return null;
            if (res.Body instanceof Readable) return res.Body;
            const bytes = await res.Body.transformToByteArray();
            return Readable.from(Buffer.from(bytes));
        } catch {
            return null;
        }
    }

    public async delete(key: string): Promise<boolean> {
        try {
            await this.client.send(
                new DeleteObjectCommand({
                    Bucket: this.bucket,
                    Key: this.normalizeKey(key),
                }),
            );
            return true;
        } catch {
            return false;
        }
    }

    public async exists(key: string): Promise<boolean> {
        return (await this.stat(key)) !== null;
    }
}
