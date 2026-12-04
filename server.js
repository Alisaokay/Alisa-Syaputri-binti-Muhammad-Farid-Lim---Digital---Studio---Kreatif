const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const { db } = require('./src/db');
const {
  COOKIE_NAME,
  hashPassword,
  verifyPassword,
  verifyToken,
  parseCookies,
  makeSessionCookie,
  clearSessionCookie,
} = require('./src/auth');
const { seedIfEmpty, UPLOADS_DIR, IMG_DIR, AUDIO_DIR, PDF_DIR } = require('./src/seed');
const { readRawBody, parseMultipart, saveUploadedFile } = require('./src/multipart');

const PORT = Number(process.env.PORT) || 3456;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.pdf': 'application/pdf',
  '.ico': 'image/x-icon',
};

const AVATAR_COLORS = ['#f59e0b', '#10b981', '#06b6d4', '#ec4899', '#8b5cf6', '#f97316'];

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

async function readJsonBody(req) {
  const buf = await readRawBody(req, 2 * 1024 * 1024);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new Error('Format JSON tidak sah.');
  }
}

function getCurrentUser(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[COOKIE_NAME];
  const payload = verifyToken(token);
  if (!payload || !payload.uid) return null;
  const user = db
    .prepare('SELECT id, username, display_name, email, role, avatar_color, bio, created_at FROM users WHERE id = ?')
    .get(payload.uid);
  return user || null;
}

function getSettingsMap() {
  const rows = db.prepare('SELECT key, value FROM site_settings').all();
  const map = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

function getItemsWithStats(userId, { type, category, q } = {}) {
  const conditions = [];
  const params = [];

  if (type && ['image', 'audio', 'pdf'].includes(type)) {
    conditions.push('i.type = ?');
    params.push(type);
  }
  if (category && category !== 'Semua') {
    conditions.push('i.category = ?');
    params.push(category);
  }
  if (q && q.trim()) {
    const like = `%${q.trim()}%`;
    conditions.push('(i.title LIKE ? OR i.description LIKE ? OR i.category LIKE ? OR i.creator_name LIKE ?)');
    params.push(like, like, like, like);
  }

  const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const rows = db
    .prepare(
      `
      SELECT
        i.*,
        (SELECT COUNT(*) FROM likes l WHERE l.item_id = i.id) AS like_count,
        (SELECT COUNT(*) FROM comments c WHERE c.item_id = i.id) AS comment_count
      FROM items i
      ${whereSql}
      ORDER BY i.featured DESC, i.created_at DESC, i.id DESC
    `
    )
    .all(...params);

  let likedSet = new Set();
  if (userId) {
    const likedRows = db.prepare('SELECT item_id FROM likes WHERE user_id = ?').all(userId);
    likedSet = new Set(likedRows.map((r) => r.item_id));
  }

  return rows.map((row) => ({
    ...row,
    liked: likedSet.has(row.id),
  }));
}

function getSubscriptionSummary(userId) {
  const count = db
    .prepare('SELECT COUNT(*) AS cnt FROM subscriptions WHERE channel_slug = ?')
    .get('alisa-main').cnt;
  let subscribed = false;
  let tier = null;
  if (userId) {
    const sub = db
      .prepare('SELECT tier FROM subscriptions WHERE user_id = ? AND channel_slug = ?')
      .get(userId, 'alisa-main');
    if (sub) {
      subscribed = true;
      tier = sub.tier;
    }
  }
  return { count, subscribed, tier };
}

function serveStaticFile(req, res, baseDir, relPath, inlineDisposition = true) {
  const safePath = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.join(baseDir, safePath);
  if (!fullPath.startsWith(path.resolve(baseDir))) {
    sendJson(res, 403, { error: 'Akses ditolak.' });
    return;
  }
  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    sendJson(res, 404, { error: 'Fail tidak dijumpai.' });
    return;
  }

  const stat = fs.statSync(fullPath);
  const ext = path.extname(fullPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const range = req.headers.range;

  const baseHeaders = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  };
  if (ext === '.pdf' && inlineDisposition) {
    baseHeaders['Content-Disposition'] = `inline; filename="${path.basename(fullPath)}"`;
  }

  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    if (match) {
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(parseInt(match[2], 10), stat.size - 1) : stat.size - 1;
      if (start >= stat.size || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        ...baseHeaders,
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Content-Length': end - start + 1,
      });
      fs.createReadStream(fullPath, { start, end }).pipe(res);
      return;
    }
  }

  res.writeHead(200, {
    ...baseHeaders,
    'Content-Length': stat.size,
  });
  fs.createReadStream(fullPath).pipe(res);
}

function tryDeleteLocalUpload(fileUrl) {
  if (!fileUrl || typeof fileUrl !== 'string' || !fileUrl.startsWith('/uploads/')) return;
  const rel = fileUrl.slice('/uploads/'.length);
  const fullPath = path.join(UPLOADS_DIR, rel);
  if (fullPath.startsWith(path.resolve(UPLOADS_DIR)) && fs.existsSync(fullPath)) {
    try {
      fs.unlinkSync(fullPath);
    } catch {
      // ignore cleanup failure
    }
  }
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method.toUpperCase();
  const user = getCurrentUser(req);

  try {
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, time: new Date().toISOString() });
    }

    if (method === 'GET' && pathname === '/api/bootstrap') {
      const items = getItemsWithStats(user?.id);
      const settings = getSettingsMap();
      const subscription = getSubscriptionSummary(user?.id);
      const totalLikes = db.prepare('SELECT COUNT(*) AS cnt FROM likes').get().cnt;
      const totalComments = db.prepare('SELECT COUNT(*) AS cnt FROM comments').get().cnt;
      const totalUsers = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
      return sendJson(res, 200, {
        user,
        settings,
        subscription,
        stats: {
          images: items.filter((i) => i.type === 'image').length,
          audios: items.filter((i) => i.type === 'audio').length,
          pdfs: items.filter((i) => i.type === 'pdf').length,
          likes: totalLikes,
          comments: totalComments,
          users: totalUsers,
          subscribers: subscription.count,
        },
        items,
      });
    }

    // AUTH ROUTES
    if (method === 'GET' && pathname === '/api/auth/me') {
      return sendJson(res, 200, {
        user,
        subscription: getSubscriptionSummary(user?.id),
      });
    }

    if (method === 'POST' && pathname === '/api/auth/register') {
      const body = await readJsonBody(req);
      const username = String(body.username || '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
      const displayName = String(body.displayName || body.display_name || '').trim();
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const bio = String(body.bio || '').trim().slice(0, 240);

      if (!username || username.length < 3) {
        return sendJson(res, 400, { error: 'Nama pengguna sekurang-kurangnya 3 aksara (huruf/nombor).' });
      }
      if (!displayName || displayName.length < 2) {
        return sendJson(res, 400, { error: 'Sila masukkan nama paparan anda.' });
      }
      if (!email || !email.includes('@')) {
        return sendJson(res, 400, { error: 'Alamat e-mel tidak sah.' });
      }
      if (password.length < 6) {
        return sendJson(res, 400, { error: 'Kata laluan mestilah sekurang-kurangnya 6 aksara.' });
      }

      const dup = db.prepare('SELECT id FROM users WHERE username = ? OR email = ?').get(username, email);
      if (dup) {
        return sendJson(res, 409, { error: 'Nama pengguna atau e-mel ini telah berdaftar.' });
      }

      const { salt, hash } = hashPassword(password);
      const color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
      const info = db
        .prepare(
          `INSERT INTO users (username, display_name, email, password_hash, salt, role, avatar_color, bio)
           VALUES (?, ?, ?, ?, ?, 'user', ?, ?)`
        )
        .run(username, displayName, email, hash, salt, color, bio || 'Ahli komuniti Alisa Studio.');

      const created = db
        .prepare('SELECT id, username, display_name, email, role, avatar_color, bio, created_at FROM users WHERE id = ?')
        .get(Number(info.lastInsertRowid));

      return sendJson(res, 201, { user: created }, { 'Set-Cookie': makeSessionCookie(created) });
    }

    if (method === 'POST' && pathname === '/api/auth/login') {
      const body = await readJsonBody(req);
      const identifier = String(body.identifier || body.username || body.email || '').trim().toLowerCase();
      const password = String(body.password || '');

      if (!identifier || !password) {
        return sendJson(res, 400, { error: 'Sila masukkan nama pengguna/e-mel dan kata laluan.' });
      }

      const found = db
        .prepare('SELECT * FROM users WHERE lower(username) = ? OR lower(email) = ? LIMIT 1')
        .get(identifier, identifier);
      if (!found || !verifyPassword(password, found.salt, found.password_hash)) {
        return sendJson(res, 401, { error: 'Nama pengguna atau kata laluan tidak tepat.' });
      }

      const safeUser = {
        id: found.id,
        username: found.username,
        display_name: found.display_name,
        email: found.email,
        role: found.role,
        avatar_color: found.avatar_color,
        bio: found.bio,
        created_at: found.created_at,
      };
      return sendJson(res, 200, { user: safeUser }, { 'Set-Cookie': makeSessionCookie(safeUser) });
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie() });
    }

    if (method === 'PATCH' && pathname === '/api/auth/password') {
      if (!user) return sendJson(res, 401, { error: 'Sila log masuk dahulu.' });
      const body = await readJsonBody(req);
      const currentPassword = String(body.currentPassword || '');
      const newPassword = String(body.newPassword || '');
      if (newPassword.length < 6) {
        return sendJson(res, 400, { error: 'Kata laluan baharu sekurang-kurangnya 6 aksara.' });
      }
      const found = db.prepare('SELECT salt, password_hash FROM users WHERE id = ?').get(user.id);
      if (!found || !verifyPassword(currentPassword, found.salt, found.password_hash)) {
        return sendJson(res, 401, { error: 'Kata laluan semasa tidak tepat.' });
      }
      const { salt, hash } = hashPassword(newPassword);
      db.prepare('UPDATE users SET salt = ?, password_hash = ? WHERE id = ?').run(salt, hash, user.id);
      return sendJson(res, 200, { ok: true });
    }

    // PUBLIC ITEMS LIST
    if (method === 'GET' && pathname === '/api/items') {
      const items = getItemsWithStats(user?.id, {
        type: urlObj.searchParams.get('type'),
        category: urlObj.searchParams.get('category'),
        q: urlObj.searchParams.get('q'),
      });
      return sendJson(res, 200, { items });
    }

    // ITEM VIEW COUNTER
    const viewMatch = /^\/api\/items\/(\d+)\/view$/.exec(pathname);
    if (method === 'POST' && viewMatch) {
      const id = Number(viewMatch[1]);
      db.prepare('UPDATE items SET views = views + 1 WHERE id = ?').run(id);
      const row = db.prepare('SELECT views FROM items WHERE id = ?').get(id);
      if (!row) return sendJson(res, 404, { error: 'Karya tidak ditemui.' });
      return sendJson(res, 200, { views: row.views });
    }

    // LIKE TOGGLE
    const likeMatch = /^\/api\/items\/(\d+)\/like$/.exec(pathname);
    if (method === 'POST' && likeMatch) {
      if (!user) {
        return sendJson(res, 401, { error: 'Sila daftar atau log masuk untuk memberi Like.' });
      }
      const itemId = Number(likeMatch[1]);
      const item = db.prepare('SELECT id FROM items WHERE id = ?').get(itemId);
      if (!item) return sendJson(res, 404, { error: 'Karya tidak ditemui.' });

      const existing = db.prepare('SELECT id FROM likes WHERE user_id = ? AND item_id = ?').get(user.id, itemId);
      let liked;
      if (existing) {
        db.prepare('DELETE FROM likes WHERE id = ?').run(existing.id);
        liked = false;
      } else {
        db.prepare('INSERT INTO likes (user_id, item_id) VALUES (?, ?)').run(user.id, itemId);
        liked = true;
      }
      const likeCount = db.prepare('SELECT COUNT(*) AS cnt FROM likes WHERE item_id = ?').get(itemId).cnt;
      return sendJson(res, 200, { liked, likeCount });
    }

    // COMMENTS
    const commentsMatch = /^\/api\/items\/(\d+)\/comments$/.exec(pathname);
    if (commentsMatch) {
      const itemId = Number(commentsMatch[1]);
      if (method === 'GET') {
        const comments = db
          .prepare(
            `
            SELECT
              c.id, c.item_id, c.user_id, c.content, c.created_at,
              u.username, u.display_name, u.role, u.avatar_color
            FROM comments c
            JOIN users u ON u.id = c.user_id
            WHERE c.item_id = ?
            ORDER BY c.created_at DESC, c.id DESC
          `
          )
          .all(itemId);
        return sendJson(res, 200, { comments });
      }

      if (method === 'POST') {
        if (!user) {
          return sendJson(res, 401, { error: 'Sila daftar atau log masuk untuk menghantar komen.' });
        }
        const item = db.prepare('SELECT id FROM items WHERE id = ?').get(itemId);
        if (!item) return sendJson(res, 404, { error: 'Karya tidak ditemui.' });

        const body = await readJsonBody(req);
        const content = String(body.content || '').trim();
        if (!content) return sendJson(res, 400, { error: 'Komen tidak boleh kosong.' });
        if (content.length > 1000) return sendJson(res, 400, { error: 'Komen terlalu panjang (maksimum 1000 aksara).' });

        const info = db
          .prepare('INSERT INTO comments (item_id, user_id, content) VALUES (?, ?, ?)')
          .run(itemId, user.id, content);

        const created = db
          .prepare(
            `
            SELECT
              c.id, c.item_id, c.user_id, c.content, c.created_at,
              u.username, u.display_name, u.role, u.avatar_color
            FROM comments c
            JOIN users u ON u.id = c.user_id
            WHERE c.id = ?
          `
          )
          .get(Number(info.lastInsertRowid));
        const commentCount = db.prepare('SELECT COUNT(*) AS cnt FROM comments WHERE item_id = ?').get(itemId).cnt;
        return sendJson(res, 201, { comment: created, commentCount });
      }
    }

    const deleteCommentMatch = /^\/api\/comments\/(\d+)$/.exec(pathname);
    if (method === 'DELETE' && deleteCommentMatch) {
      if (!user) return sendJson(res, 401, { error: 'Sila log masuk dahulu.' });
      const commentId = Number(deleteCommentMatch[1]);
      const comment = db.prepare('SELECT * FROM comments WHERE id = ?').get(commentId);
      if (!comment) return sendJson(res, 404, { error: 'Komen tidak ditemui.' });
      if (user.role !== 'admin' && comment.user_id !== user.id) {
        return sendJson(res, 403, { error: 'Anda tidak mempunyai kebenaran memadam komen ini.' });
      }
      db.prepare('DELETE FROM comments WHERE id = ?').run(commentId);
      const commentCount = db.prepare('SELECT COUNT(*) AS cnt FROM comments WHERE item_id = ?').get(comment.item_id).cnt;
      return sendJson(res, 200, { ok: true, itemId: comment.item_id, commentCount });
    }

    // SUBSCRIPTIONS
    if (method === 'GET' && pathname === '/api/subscriptions/status') {
      return sendJson(res, 200, getSubscriptionSummary(user?.id));
    }

    if (method === 'POST' && pathname === '/api/subscriptions/toggle') {
      if (!user) {
        return sendJson(res, 401, { error: 'Sila daftar atau log masuk untuk Subscribe saluran ini.' });
      }
      const body = await readJsonBody(req);
      const tier = String(body.tier || 'Ahli VIP').trim().slice(0, 40) || 'Ahli VIP';
      const existing = db
        .prepare('SELECT id FROM subscriptions WHERE user_id = ? AND channel_slug = ?')
        .get(user.id, 'alisa-main');
      if (existing) {
        db.prepare('DELETE FROM subscriptions WHERE id = ?').run(existing.id);
      } else {
        db.prepare('INSERT INTO subscriptions (user_id, channel_slug, tier) VALUES (?, ?, ?)').run(
          user.id,
          'alisa-main',
          tier
        );
      }
      return sendJson(res, 200, getSubscriptionSummary(user.id));
    }

    // ADMIN ROUTES
    if (pathname.startsWith('/api/admin')) {
      if (!user) return sendJson(res, 401, { error: 'Sila log masuk sebagai Admin.' });
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Akses terhad kepada Admin sahaja.' });
      }

      if (method === 'GET' && pathname === '/api/admin/overview') {
        const users = db
          .prepare(
            `SELECT
              u.id, u.username, u.display_name, u.email, u.role, u.avatar_color, u.bio, u.created_at,
              EXISTS(SELECT 1 FROM subscriptions s WHERE s.user_id = u.id AND s.channel_slug = 'alisa-main') AS is_subscribed,
              (SELECT COUNT(*) FROM likes l WHERE l.user_id = u.id) AS total_likes,
              (SELECT COUNT(*) FROM comments c WHERE c.user_id = u.id) AS total_comments
            FROM users u
            ORDER BY u.role ASC, u.created_at DESC`
          )
          .all();

        const recentComments = db
          .prepare(
            `SELECT
              c.id, c.item_id, c.content, c.created_at,
              u.display_name, u.username, u.avatar_color,
              i.title AS item_title, i.type AS item_type
            FROM comments c
            JOIN users u ON u.id = c.user_id
            JOIN items i ON i.id = c.item_id
            ORDER BY c.created_at DESC, c.id DESC
            LIMIT 40`
          )
          .all();

        const totalViews = db.prepare('SELECT COALESCE(SUM(views), 0) AS total FROM items').get().total;
        return sendJson(res, 200, {
          users,
          recentComments,
          totalViews,
          settings: getSettingsMap(),
        });
      }

      if (method === 'PATCH' && pathname === '/api/admin/settings') {
        const body = await readJsonBody(req);
        const allowedKeys = ['studio_name', 'studio_tagline', 'creator_name', 'creator_badge', 'announcement'];
        const stmt = db.prepare('INSERT OR REPLACE INTO site_settings (key, value) VALUES (?, ?)');
        for (const k of allowedKeys) {
          if (typeof body[k] === 'string') {
            stmt.run(k, body[k].trim());
          }
        }
        return sendJson(res, 200, { settings: getSettingsMap() });
      }

      if (method === 'POST' && pathname === '/api/admin/items') {
        const ct = req.headers['content-type'] || '';
        let fields = {};
        let files = {};

        if (ct.includes('multipart/form-data')) {
          const raw = await readRawBody(req);
          const parsed = parseMultipart(raw, ct);
          fields = parsed.fields;
          files = parsed.files;
        } else {
          fields = await readJsonBody(req);
        }

        const type = String(fields.type || '').trim();
        const title = String(fields.title || '').trim();
        const description = String(fields.description || '').trim();
        const category = String(fields.category || 'Umum').trim() || 'Umum';
        const creatorName = String(fields.creator_name || user.display_name).trim() || user.display_name;
        const featured = fields.featured === '1' || fields.featured === true || fields.featured === 'true' ? 1 : 0;
        const durationSec = Math.max(0, parseInt(fields.duration_sec || '0', 10) || 0);
        const pageCount = Math.max(0, parseInt(fields.page_count || '0', 10) || 0);

        if (!['image', 'audio', 'pdf'].includes(type)) {
          return sendJson(res, 400, { error: 'Jenis karya mestilah image, audio atau pdf.' });
        }
        if (!title) {
          return sendJson(res, 400, { error: 'Tajuk karya wajib diisi.' });
        }

        let fileUrl = String(fields.file_url || '').trim();
        let fileSize = 0;

        if (files.file) {
          const allowedByType = {
            image: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'],
            audio: ['.mp3', '.wav', '.ogg', '.m4a'],
            pdf: ['.pdf'],
          };
          const dirByType = {
            image: IMG_DIR,
            audio: AUDIO_DIR,
            pdf: PDF_DIR,
          };
          const urlPrefixByType = {
            image: '/uploads/images/',
            audio: '/uploads/audio/',
            pdf: '/uploads/pdfs/',
          };
          const saved = saveUploadedFile(files.file, dirByType[type], allowedByType[type]);
          fileUrl = `${urlPrefixByType[type]}${saved.uniqueName}`;
          fileSize = saved.size;
        }

        if (!fileUrl) {
          return sendJson(res, 400, { error: 'Sila muat naik fail atau masukkan pautan fail yang sah.' });
        }

        let coverUrl = String(fields.cover_url || '').trim();
        if (files.cover) {
          const savedCover = saveUploadedFile(files.cover, IMG_DIR, ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);
          coverUrl = `/uploads/images/${savedCover.uniqueName}`;
        } else if (type === 'image') {
          coverUrl = fileUrl;
        } else if (!coverUrl) {
          coverUrl = type === 'audio' ? '/uploads/images/alunan-harmoni.svg' : '/uploads/images/gerbang-warisan.svg';
        }

        const info = db
          .prepare(
            `INSERT INTO items (
              type, title, description, category, creator_name,
              file_url, cover_url, duration_sec, page_count, file_size,
              featured, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            type,
            title,
            description,
            category,
            creatorName,
            fileUrl,
            coverUrl,
            durationSec,
            pageCount,
            fileSize,
            featured,
            user.id
          );

        const createdItem = db.prepare('SELECT * FROM items WHERE id = ?').get(Number(info.lastInsertRowid));
        return sendJson(res, 201, {
          item: { ...createdItem, like_count: 0, comment_count: 0, liked: false },
        });
      }

      const adminItemMatch = /^\/api\/admin\/items\/(\d+)$/.exec(pathname);
      if (adminItemMatch) {
        const itemId = Number(adminItemMatch[1]);
        const existing = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
        if (!existing) return sendJson(res, 404, { error: 'Karya tidak ditemui.' });

        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : existing.title;
          const description = typeof body.description === 'string' ? body.description.trim() : existing.description;
          const category = typeof body.category === 'string' && body.category.trim() ? body.category.trim() : existing.category;
          const featured = typeof body.featured === 'boolean' ? (body.featured ? 1 : 0) : existing.featured;

          db.prepare('UPDATE items SET title = ?, description = ?, category = ?, featured = ? WHERE id = ?').run(
            title,
            description,
            category,
            featured,
            itemId
          );
          const updated = db
            .prepare(
              `SELECT i.*,
                (SELECT COUNT(*) FROM likes l WHERE l.item_id = i.id) AS like_count,
                (SELECT COUNT(*) FROM comments c WHERE c.item_id = i.id) AS comment_count
               FROM items i WHERE i.id = ?`
            )
            .get(itemId);
          return sendJson(res, 200, { item: updated });
        }

        if (method === 'DELETE') {
          db.prepare('DELETE FROM items WHERE id = ?').run(itemId);
          tryDeleteLocalUpload(existing.file_url);
          if (existing.cover_url && existing.cover_url !== existing.file_url) {
            // Only delete cover if no other item references it
            const refs = db.prepare('SELECT COUNT(*) AS cnt FROM items WHERE cover_url = ?').get(existing.cover_url).cnt;
            if (refs === 0) tryDeleteLocalUpload(existing.cover_url);
          }
          return sendJson(res, 200, { ok: true, deletedId: itemId });
        }
      }

      const adminUserRoleMatch = /^\/api\/admin\/users\/(\d+)\/role$/.exec(pathname);
      if (method === 'PATCH' && adminUserRoleMatch) {
        const targetId = Number(adminUserRoleMatch[1]);
        const body = await readJsonBody(req);
        const role = body.role === 'admin' ? 'admin' : 'user';
        if (targetId === user.id && role !== 'admin') {
          const adminCount = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'").get().cnt;
          if (adminCount <= 1) {
            return sendJson(res, 400, { error: 'Tidak boleh menurunkan pangkat Admin terakhir.' });
          }
        }
        db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, targetId);
        return sendJson(res, 200, { ok: true });
      }

      const adminUserDelMatch = /^\/api\/admin\/users\/(\d+)$/.exec(pathname);
      if (method === 'DELETE' && adminUserDelMatch) {
        const targetId = Number(adminUserDelMatch[1]);
        if (targetId === user.id) {
          return sendJson(res, 400, { error: 'Anda tidak boleh memadam akaun anda sendiri.' });
        }
        db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
        return sendJson(res, 200, { ok: true });
      }
    }

    return sendJson(res, 404, { error: 'Laluan API tidak ditemui.' });
  } catch (err) {
    console.error('[API ERROR]', err);
    return sendJson(res, 400, { error: err.message || 'Ralat pelayan dalaman.' });
  }
}

function createAppServer() {
  seedIfEmpty();

  return http.createServer((req, res) => {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(urlObj.pathname);

    if (pathname.startsWith('/api/')) {
      handleApi(req, res, urlObj);
      return;
    }

    if (pathname.startsWith('/uploads/')) {
      const rel = pathname.slice('/uploads/'.length);
      serveStaticFile(req, res, UPLOADS_DIR, rel, true);
      return;
    }

    const staticRel = pathname === '/' ? 'index.html' : pathname.slice(1);
    const candidate = path.join(PUBLIC_DIR, staticRel);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      serveStaticFile(req, res, PUBLIC_DIR, staticRel, true);
      return;
    }

    // SPA fallback
    serveStaticFile(req, res, PUBLIC_DIR, 'index.html', true);
  });
}

if (require.main === module) {
  const server = createAppServer();
  server.listen(PORT, () => {
    console.log(`Alisa Studio platform sedang berjalan di http://localhost:${PORT}`);
  });
}

module.exports = { createAppServer };
