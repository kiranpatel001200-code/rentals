import fs from 'node:fs/promises';
import path from 'node:path';

const SUPABASE_URL = (process.env.SUPABASE_URL || 'https://abppfpgazlngdhrejrog.supabase.co').replace(/\/$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const OUTPUT_DIR = process.argv[2] ? path.resolve(process.argv[2]) : '';
const PAGE_SIZE = 1000;

if (!SERVICE_KEY) throw new Error('SUPABASE_SERVICE_ROLE_KEY is required.');
if (!OUTPUT_DIR) throw new Error('Pass the backup output directory as the first argument.');

const storageRoot = path.resolve(OUTPUT_DIR, 'storage');
const downloaded = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function headers(extra = {}) {
  return { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, ...extra };
}

async function apiJson(url, options = {}) {
  let response;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    response = await fetch(url, { ...options, headers: headers(options.headers || {}) });
    if (response.ok) return response.json();
    if ((response.status === 429 || response.status >= 500) && attempt < 4) {
      await sleep(500 * (2 ** attempt));
      continue;
    }
    const detail = (await response.text()).slice(0, 800);
    throw new Error(`Supabase API request failed (${response.status}): ${detail}`);
  }
  throw new Error(`Supabase API request failed: ${response?.status || 'unknown status'}`);
}

function encodeObjectPath(value) {
  return value.split('/').map((part) => encodeURIComponent(part)).join('/');
}

function localObjectPath(bucket, objectName) {
  const destination = path.resolve(storageRoot, bucket, ...objectName.split('/'));
  const prefix = `${storageRoot}${path.sep}`;
  if (!destination.startsWith(prefix)) throw new Error(`Unsafe Storage object path rejected: ${bucket}/${objectName}`);
  return destination;
}

async function downloadObject(bucket, objectName, metadata) {
  const url = `${SUPABASE_URL}/storage/v1/object/${encodeURIComponent(bucket)}/${encodeObjectPath(objectName)}`;
  let response;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    response = await fetch(url, { headers: headers() });
    if (response.ok) break;
    if ((response.status === 429 || response.status >= 500) && attempt < 4) {
      await sleep(500 * (2 ** attempt));
      continue;
    }
    const detail = (await response.text()).slice(0, 600);
    throw new Error(`Could not download ${bucket}/${objectName} (${response.status}): ${detail}`);
  }
  if (!response?.ok) throw new Error(`Could not download ${bucket}/${objectName}.`);
  const destination = localObjectPath(bucket, objectName);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  const bytes = Buffer.from(await response.arrayBuffer());
  await fs.writeFile(destination, bytes, { flag: 'wx' });
  downloaded.push({
    bucket, path: objectName, size_bytes: bytes.length,
    content_type: metadata?.mimetype || response.headers.get('content-type') || null,
    last_modified: metadata?.lastModified || null,
    e_tag: metadata?.eTag || response.headers.get('etag') || null,
  });
}

async function listFolder(bucket, prefix = '', depth = 0) {
  if (depth > 40) throw new Error(`Storage folder nesting exceeded safety limit in bucket ${bucket}.`);
  let offset = 0;
  while (true) {
    const entries = await apiJson(`${SUPABASE_URL}/storage/v1/object/list/${encodeURIComponent(bucket)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix, limit: PAGE_SIZE, offset, sortBy: { column: 'name', order: 'asc' } }),
    });
    if (!Array.isArray(entries)) throw new Error(`Unexpected Storage listing response for ${bucket}/${prefix}.`);
    for (const item of entries) {
      if (!item || typeof item.name !== 'string' || item.name === '.' || item.name === '..' || item.name.includes('/') || item.name.includes('\\') || item.name.startsWith('/')) {
        throw new Error(`Invalid Storage object entry returned for ${bucket}/${prefix}.`);
      }
      const objectName = prefix ? `${prefix}${item.name}` : item.name;
      if (item.id == null && item.metadata == null) await listFolder(bucket, `${objectName}/`, depth + 1);
      else {
        await downloadObject(bucket, objectName, item.metadata || {});
        if (downloaded.length % 25 === 0) console.log(`Storage files downloaded: ${downloaded.length}`);
      }
    }
    offset += entries.length;
    if (entries.length < PAGE_SIZE) break;
  }
}

async function main() {
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  const buckets = await apiJson(`${SUPABASE_URL}/storage/v1/bucket`);
  if (!Array.isArray(buckets)) throw new Error('Unexpected Storage bucket response; refusing an incomplete backup.');
  const safeBuckets = buckets.map((bucket) => ({
    id: bucket.id, name: bucket.name, public: bucket.public,
    file_size_limit: bucket.file_size_limit ?? null,
    allowed_mime_types: bucket.allowed_mime_types ?? null,
    created_at: bucket.created_at ?? null, updated_at: bucket.updated_at ?? null,
  }));
  await fs.writeFile(path.join(OUTPUT_DIR, 'storage-buckets.json'), `${JSON.stringify(safeBuckets, null, 2)}\n`, { flag: 'wx' });
  for (const bucket of safeBuckets) {
    console.log(`Backing up Storage bucket: ${bucket.name}`);
    await listFolder(bucket.name);
  }
  await fs.writeFile(path.join(OUTPUT_DIR, 'storage-index.json'), `${JSON.stringify({
    exported_at: new Date().toISOString(), bucket_count: safeBuckets.length,
    buckets: safeBuckets.map((bucket) => bucket.name), object_count: downloaded.length, objects: downloaded,
  }, null, 2)}\n`, { flag: 'wx' });
  const summary = { storage_bucket_count: safeBuckets.length, storage_object_count: downloaded.length };
  await fs.writeFile(path.join(OUTPUT_DIR, 'storage-export-summary.json'), `${JSON.stringify(summary, null, 2)}\n`, { flag: 'wx' });
  console.log(`Storage backup complete: ${safeBuckets.length} bucket(s), ${downloaded.length} file(s).`);
}

main().catch((error) => {
  console.error(`BACKUP FAILED: ${error.message}`);
  process.exitCode = 1;
});
