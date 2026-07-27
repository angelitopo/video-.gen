import { CreateBucketCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export const buckets = {
  uploads: "uploads",
  assets: "assets",
  final: "final",
  backups: "backups"
} as const;

export type BucketName = typeof buckets[keyof typeof buckets];

export type StorageObjectRef = {
  bucket: BucketName;
  key: string;
  uri: `s3://${BucketName}/${string}`;
};

const bucketValues = new Set<string>(Object.values(buckets));

export function isBucketName(value: string): value is BucketName {
  return bucketValues.has(value);
}

export function assertBucketName(value: string): BucketName {
  if (!isBucketName(value)) {
    throw new Error(`Unsupported storage bucket: ${value}`);
  }
  return value;
}

export function normalizeObjectKey(key: string): string {
  const normalized = key
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .split("/")
    .filter((part) => part.length > 0 && part !== "." && part !== "..")
    .map((part) => part.replace(/\s+/g, "-"))
    .join("/");

  if (normalized.length < 1) {
    throw new Error("Object key is required");
  }
  return normalized;
}

export function buildObjectKey(...parts: string[]): string {
  return normalizeObjectKey(parts.join("/"));
}

export function createObjectRef(params: {
  bucket: BucketName | string;
  key: string;
}): StorageObjectRef {
  const bucket = assertBucketName(params.bucket);
  const key = normalizeObjectKey(params.key);
  return {
    bucket,
    key,
    uri: `s3://${bucket}/${key}`
  };
}

export function parseObjectUri(uri: string): StorageObjectRef {
  const match = /^s3:\/\/([^/]+)\/(.+)$/.exec(uri.trim());
  if (!match) {
    throw new Error(`Unsupported object URI: ${uri}`);
  }

  const [, bucket, key] = match;
  return createObjectRef({ bucket: bucket ?? "", key: key ?? "" });
}

export function createS3Client() {
  return new S3Client({
    region: process.env.S3_REGION ?? "us-east-1",
    endpoint: process.env.S3_ENDPOINT ?? "http://localhost:9000",
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.MINIO_ROOT_USER ?? "adforge",
      secretAccessKey: process.env.MINIO_ROOT_PASSWORD ?? "adforge"
    }
  });
}

export async function ensureBucket(params: {
  bucket: BucketName;
  client?: S3Client;
}) {
  const client = params.client ?? createS3Client();
  try {
    await client.send(new HeadBucketCommand({ Bucket: params.bucket }));
  } catch {
    await client.send(new CreateBucketCommand({ Bucket: params.bucket }));
  }
}

export async function putObject(params: {
  bucket: BucketName;
  key: string;
  body: Buffer | Uint8Array | string;
  contentType?: string;
  client?: S3Client;
}) {
  const client = params.client ?? createS3Client();
  await ensureBucket({ bucket: params.bucket, client });
  await client.send(new PutObjectCommand({
    Bucket: params.bucket,
    Key: params.key,
    Body: params.body,
    ContentType: params.contentType
  }));
}

export async function getObject(params: {
  bucket: BucketName;
  key: string;
  range?: string;
  client?: S3Client;
}) {
  const client = params.client ?? createS3Client();
  return client.send(new GetObjectCommand({
    Bucket: params.bucket,
    Key: params.key,
    Range: params.range
  }));
}

export async function presignGetObject(params: {
  bucket: BucketName;
  key: string;
  expiresIn?: number;
  client?: S3Client;
}) {
  const client = params.client ?? createS3Client();
  return getSignedUrl(client, new GetObjectCommand({
    Bucket: params.bucket,
    Key: params.key
  }), { expiresIn: params.expiresIn ?? 900 });
}
