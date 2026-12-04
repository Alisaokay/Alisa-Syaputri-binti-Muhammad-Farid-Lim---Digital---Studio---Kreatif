const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');
const IMG_DIR = path.join(UPLOADS_DIR, 'images');
const AUDIO_DIR = path.join(UPLOADS_DIR, 'audio');
const PDF_DIR = path.join(UPLOADS_DIR, 'pdfs');

function isR2Enabled() {
  return Boolean(
    process.env.R2_ACCOUNT_ID &&
      process.env.R2_ACCESS_KEY_ID &&
      process.env.R2_SECRET_ACCESS_KEY &&
      process.env.R2_BUCKET_NAME &&
      process.env.R2_PUBLIC_URL
  );
}

let s3Client = null;
function getR2Client() {
  if (s3Client) return s3Client;
  const { S3Client } = require('@aws-sdk/client-s3');
  s3Client = new S3Client({
    region: 'auto',
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    },
  });
  return s3Client;
}

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.pdf': 'application/pdf',
};

function makeSafeFilename(filename, allowedExts) {
  const rawExt = path.extname(filename || '').toLowerCase();
  if (!allowedExts.includes(rawExt)) {
    throw new Error(`Format fail tidak disokong (${rawExt || 'tiada sambungan'}). Dibenarkan: ${allowedExts.join(', ')}`);
  }
  const safeBase =
    path
      .basename(filename, rawExt)
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'karya';
  return {
    uniqueName: `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeBase}${rawExt}`,
    contentType: MIME_BY_EXT[rawExt] || 'application/octet-stream',
  };
}

async function saveMediaFile(fileObj, folderName, allowedExts) {
  const { uniqueName, contentType } = makeSafeFilename(fileObj.filename, allowedExts);
  const size = fileObj.buffer.length;

  if (isR2Enabled()) {
    const { PutObjectCommand } = require('@aws-sdk/client-s3');
    const key = `${folderName}/${uniqueName}`;
    await getR2Client().send(
      new PutObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: key,
        Body: fileObj.buffer,
        ContentType: contentType,
      })
    );
    const baseUrl = process.env.R2_PUBLIC_URL.replace(/\/+$/, '');
    return { url: `${baseUrl}/${key}`, size };
  }

  const destDir = path.join(UPLOADS_DIR, folderName);
  fs.mkdirSync(destDir, { recursive: true });
  fs.writeFileSync(path.join(destDir, uniqueName), fileObj.buffer);
  return { url: `/uploads/${folderName}/${uniqueName}`, size };
}

async function deleteMediaFile(fileUrl) {
  if (!fileUrl || typeof fileUrl !== 'string') return;

  if (isR2Enabled() && process.env.R2_PUBLIC_URL) {
    const baseUrl = process.env.R2_PUBLIC_URL.replace(/\/+$/, '');
    if (fileUrl.startsWith(baseUrl + '/')) {
      const key = fileUrl.slice(baseUrl.length + 1);
      try {
        const { DeleteObjectCommand } = require('@aws-sdk/client-s3');
        await getR2Client().send(
          new DeleteObjectCommand({
            Bucket: process.env.R2_BUCKET_NAME,
            Key: key,
          })
        );
      } catch {
        // ignore R2 cleanup error
      }
      return;
    }
  }

  if (fileUrl.startsWith('/uploads/')) {
    const rel = fileUrl.slice('/uploads/'.length);
    const fullPath = path.join(UPLOADS_DIR, rel);
    if (fullPath.startsWith(path.resolve(UPLOADS_DIR)) && fs.existsSync(fullPath)) {
      try {
        fs.unlinkSync(fullPath);
      } catch {
        // ignore local cleanup error
      }
    }
  }
}

module.exports = {
  UPLOADS_DIR,
  IMG_DIR,
  AUDIO_DIR,
  PDF_DIR,
  isR2Enabled,
  saveMediaFile,
  deleteMediaFile,
};
