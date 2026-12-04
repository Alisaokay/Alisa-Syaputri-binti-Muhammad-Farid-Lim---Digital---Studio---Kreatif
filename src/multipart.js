const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MAX_BODY_BYTES = 60 * 1024 * 1024; // 60 MB

function readRawBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limit) {
        req.destroy();
        reject(new Error('Saiz muat naik melebihi had 60MB.'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function parseMultipart(buffer, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType || '');
  if (!match) {
    throw new Error('Boundary multipart tidak sah.');
  }
  const boundary = match[1] || match[2];
  const boundaryBuf = Buffer.from(`--${boundary}`);
  const headerSep = Buffer.from('\r\n\r\n');

  const fields = {};
  const files = {};

  let start = buffer.indexOf(boundaryBuf);
  if (start === -1) return { fields, files };

  while (start !== -1) {
    start += boundaryBuf.length;
    // Check for closing "--"
    if (buffer[start] === 45 && buffer[start + 1] === 45) break;
    // Skip leading CRLF
    if (buffer[start] === 13 && buffer[start + 1] === 10) start += 2;

    const nextBoundary = buffer.indexOf(boundaryBuf, start);
    if (nextBoundary === -1) break;

    const part = buffer.subarray(start, nextBoundary);
    const sepIdx = part.indexOf(headerSep);
    if (sepIdx !== -1) {
      const headerStr = part.subarray(0, sepIdx).toString('utf8');
      // Trim trailing CRLF before next boundary
      let bodyEnd = part.length;
      if (bodyEnd >= 2 && part[bodyEnd - 2] === 13 && part[bodyEnd - 1] === 10) {
        bodyEnd -= 2;
      }
      const bodyBuf = part.subarray(sepIdx + 4, bodyEnd);

      const nameMatch = /name="([^"]+)"/i.exec(headerStr);
      const fileMatch = /filename="([^"]*)"/i.exec(headerStr);
      const typeMatch = /Content-Type:\s*([^\r\n;]+)/i.exec(headerStr);

      if (nameMatch) {
        const fieldName = nameMatch[1];
        if (fileMatch && fileMatch[1]) {
          files[fieldName] = {
            filename: path.basename(fileMatch[1]),
            mimeType: (typeMatch ? typeMatch[1].trim() : 'application/octet-stream').toLowerCase(),
            buffer: bodyBuf,
          };
        } else if (!fileMatch) {
          fields[fieldName] = bodyBuf.toString('utf8');
        }
      }
    }
    start = nextBoundary;
  }

  return { fields, files };
}

function saveUploadedFile(fileObj, destDir, allowedExts) {
  const rawExt = path.extname(fileObj.filename).toLowerCase();
  if (!allowedExts.includes(rawExt)) {
    throw new Error(`Format fail tidak disokong (${rawExt || 'tiada sambungan'}). Dibenarkan: ${allowedExts.join(', ')}`);
  }
  const safeBase = path
    .basename(fileObj.filename, rawExt)
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'karya';
  const uniqueName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeBase}${rawExt}`;
  fs.mkdirSync(destDir, { recursive: true });
  const fullPath = path.join(destDir, uniqueName);
  fs.writeFileSync(fullPath, fileObj.buffer);
  return { uniqueName, fullPath, size: fileObj.buffer.length };
}

module.exports = {
  readRawBody,
  parseMultipart,
  saveUploadedFile,
};
