import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (p) => fs.readFileSync(path.resolve(root, p), 'utf8');

test('H1 schema & migration agree on unique non-empty video_url index', () => {
  const schema = read('src/db/schema.ts');
  const migration = read('migrations/phase2_rls_and_integrity.sql');
  assert.match(schema, /uniqueIndex\('videos_unique_media_url_idx'\)/);
  assert.match(schema, /\.on\(table\.videoUrl\)/);
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS videos_unique_media_url_idx/);
});

test('H1 uploadEngine derives storage owner strictly from verified session', () => {
  const engine = read('src/lib/uploadEngine.ts');
  assert.match(engine, /const path = createFilePath\(authedOwnerId, file\);/);
  assert.doesNotMatch(engine, /authedOwnerId \|\| userId/);
});

test('H1 upload routes validate MIME and fail closed if ownership marker is missing or write fails', () => {
  const routes = read('src/server/routes.ts');
  const completeStart = routes.indexOf("apiRouter.post('/videos/upload/complete/:uploadId'");
  const completeEnd = routes.indexOf("apiRouter.post(\n  '/videos/upload',", completeStart);
  const completeBlock = routes.slice(completeStart, completeEnd);
  assert.match(completeBlock, /if \(!fs\.existsSync\(ownerFile\)\) \{\s*return res\.status\(403\)/);
  assert.match(completeBlock, /if \(!ALLOWED_VIDEO_UPLOAD_MIMES\.has\(cleanMime\)\)/);
  assert.match(completeBlock, /Could not record video ownership\. Please retry upload\./);
  assert.match(completeBlock, /await fs\.promises\.rm\(rawPath, \{ force: true \}\)/);

  const legacyEnd = routes.indexOf("apiRouter.get('/videos/media/:filename'", completeEnd);
  const legacyBlock = routes.slice(completeEnd, legacyEnd);
  assert.match(legacyBlock, /validateUploadedFile\(\{/);
  assert.match(legacyBlock, /category:\s*'video'/);
  assert.match(legacyBlock, /Could not record video ownership\. Please retry upload\./);
});

test('H1 GET /videos/media/:filename blocks non-media extensions, gates unpublished uploads, and checks all variants + specific videoId', () => {
  const routes = read('src/server/routes.ts');
  const mediaStart = routes.indexOf("apiRouter.get('/videos/media/:filename'");
  const mediaEnd = routes.indexOf("apiRouter.get('/videos',", mediaStart);
  const mediaBlock = routes.slice(mediaStart, mediaEnd);

  assert.match(mediaBlock, /safeName !== rawName/);
  assert.match(mediaBlock, /\\.\(mp4\|mov\|webm\|jpg\)\$\/i/);
  assert.match(mediaBlock, /extractLocalVideoBaseId\(safeName\)/);
  assert.match(mediaBlock, /localVideoVariantUrls\(baseId, safeName\)/);
  assert.match(mediaBlock, /inArray\(videos\.videoUrl, variantUrls\)/);
  assert.match(mediaBlock, /if \(matchingVideos\.length === 0\)/);
  assert.match(mediaBlock, /readLocalVideoOwnerId\(baseId\)/);
  assert.match(mediaBlock, /req\.query\.videoId/);
  assert.match(mediaBlock, /This media file does not belong to the requested listing\./);
});

test('H1 POST /videos fails closed on missing .owner, blocks non-video extensions, rejects duplicate variants/external URLs, and handles 23505', () => {
  const routes = read('src/server/routes.ts');
  const postStart = routes.indexOf("apiRouter.post('/videos', requireAuth");
  const postEnd = routes.indexOf("apiRouter.post('/videos/:id/view'", postStart);
  const postBlock = routes.slice(postStart, postEnd);

  assert.match(postBlock, /\\.\(mp4\|mov\|webm\)\$\/i/);
  assert.match(postBlock, /!fs\.existsSync\(targetFile\)/);
  assert.match(postBlock, /const ownerId = readLocalVideoOwnerId\(baseId\);/);
  assert.match(postBlock, /if \(user\.role !== 'admin' && ownerId !== user\.id\)/);
  assert.match(postBlock, /inArray\(videos\.videoUrl, variantUrls\)/);
  assert.match(postBlock, /split_part\(\$\{videos\.videoUrl\}, '\?', 1\)/);
  assert.match(postBlock, /error\?\.code === '23505'/);
  assert.match(postBlock, /sellerUserId: user\.id/);
});

test('H1 DELETE /videos/:id cleans up raw variants and .owner sidecar', () => {
  const routes = read('src/server/routes.ts');
  const delStart = routes.indexOf("apiRouter.delete('/videos/:id', requireAuth");
  const delEnd = routes.indexOf("logAdminAudit", delStart);
  const delBlock = routes.slice(delStart, delEnd);
  assert.match(delBlock, /extractLocalVideoBaseId/);
  assert.match(delBlock, /'-raw\.mp4', '-raw\.mov', '-raw\.webm', '-480\.mp4', '-poster\.jpg', '\.owner'/);
});
