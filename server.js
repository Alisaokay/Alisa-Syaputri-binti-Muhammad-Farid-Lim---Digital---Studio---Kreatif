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
const { seedIfEmpty } = require('./src/seed');
const { UPLOADS_DIR, saveMediaFile, deleteMediaFile } = require('./src/storage');
const { readRawBody, parseMultipart } = require('./src/multipart');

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

async function getCurrentUser(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[COOKIE_NAME];
  const payload = verifyToken(token);
  if (!payload || !payload.uid) return null;
  const user = await db.get(
    'SELECT id, username, display_name, email, role, avatar_color, bio, created_at FROM users WHERE id = ?',
    [payload.uid]
  );
  return user || null;
}

async function getSettingsMap() {
  const rows = await db.all('SELECT key, value FROM site_settings');
  const map = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

async function getItemsWithStats(userId, { type, category, q } = {}) {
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

  const rows = await db.all(
    `
    SELECT
      i.*,
      (SELECT COUNT(*) FROM likes l WHERE l.item_id = i.id) AS like_count,
      (SELECT COUNT(*) FROM comments c WHERE c.item_id = i.id) AS comment_count
    FROM items i
    ${whereSql}
    ORDER BY i.featured DESC, i.created_at DESC, i.id DESC
    `,
    params
  );

  let likedSet = new Set();
  if (userId) {
    const likedRows = await db.all('SELECT item_id FROM likes WHERE user_id = ?', [userId]);
    likedSet = new Set(likedRows.map((r) => Number(r.item_id)));
  }

  return rows.map((row) => ({
    ...row,
    id: Number(row.id),
    like_count: Number(row.like_count || 0),
    comment_count: Number(row.comment_count || 0),
    views: Number(row.views || 0),
    liked: likedSet.has(Number(row.id)),
  }));
}

async function getSubscriptionSummary(userId) {
  const row = await db.get('SELECT COUNT(*) AS cnt FROM subscriptions WHERE channel_slug = ?', ['alisa-main']);
  const count = Number(row?.cnt || 0);
  let subscribed = false;
  let tier = null;
  if (userId) {
    const sub = await db.get(
      'SELECT tier FROM subscriptions WHERE user_id = ? AND channel_slug = ?',
      [userId, 'alisa-main']
    );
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

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method.toUpperCase();
  const user = await getCurrentUser(req);

  try {
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, time: new Date().toISOString() });
    }

    if (method === 'GET' && pathname === '/api/bootstrap') {
      const items = await getItemsWithStats(user?.id);
      const settings = await getSettingsMap();
      const subscription = await getSubscriptionSummary(user?.id);
      const totalLikes = Number((await db.get('SELECT COUNT(*) AS cnt FROM likes'))?.cnt || 0);
      const totalComments = Number((await db.get('SELECT COUNT(*) AS cnt FROM comments'))?.cnt || 0);
      const totalUsers = Number((await db.get('SELECT COUNT(*) AS cnt FROM users'))?.cnt || 0);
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
        subscription: await getSubscriptionSummary(user?.id),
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

      const dup = await db.get('SELECT id FROM users WHERE username = ? OR email = ?', [username, email]);
      if (dup) {
        return sendJson(res, 409, { error: 'Nama pengguna atau e-mel ini telah berdaftar.' });
      }

      const { salt, hash } = hashPassword(password);
      const color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
      const info = await db.run(
        `INSERT INTO users (username, display_name, email, password_hash, salt, role, avatar_color, bio)
         VALUES (?, ?, ?, ?, ?, 'user', ?, ?)`,
        [username, displayName, email, hash, salt, color, bio || 'Ahli komuniti Alisa Studio.']
      );

      const created = await db.get(
        'SELECT id, username, display_name, email, role, avatar_color, bio, created_at FROM users WHERE id = ?',
        [info.lastInsertRowid]
      );

      return sendJson(res, 201, { user: created }, { 'Set-Cookie': makeSessionCookie(created) });
    }

    if (method === 'POST' && pathname === '/api/auth/login') {
      const body = await readJsonBody(req);
      const identifier = String(body.identifier || body.username || body.email || '').trim().toLowerCase();
      const password = String(body.password || '');

      if (!identifier || !password) {
        return sendJson(res, 400, { error: 'Sila masukkan nama pengguna/e-mel dan kata laluan.' });
      }

      const found = await db.get(
        'SELECT * FROM users WHERE lower(username) = ? OR lower(email) = ? LIMIT 1',
        [identifier, identifier]
      );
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
      const found = await db.get('SELECT salt, password_hash FROM users WHERE id = ?', [user.id]);
      if (!found || !verifyPassword(currentPassword, found.salt, found.password_hash)) {
        return sendJson(res, 401, { error: 'Kata laluan semasa tidak tepat.' });
      }
      const { salt, hash } = hashPassword(newPassword);
      await db.run('UPDATE users SET salt = ?, password_hash = ? WHERE id = ?', [salt, hash, user.id]);
      return sendJson(res, 200, { ok: true });
    }

    // PUBLIC ITEMS LIST
    if (method === 'GET' && pathname === '/api/items') {
      const items = await getItemsWithStats(user?.id, {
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
      await db.run('UPDATE items SET views = views + 1 WHERE id = ?', [id]);
      const row = await db.get('SELECT views FROM items WHERE id = ?', [id]);
      if (!row) return sendJson(res, 404, { error: 'Karya tidak ditemui.' });
      return sendJson(res, 200, { views: Number(row.views) });
    }

    // LIKE TOGGLE
    const likeMatch = /^\/api\/items\/(\d+)\/like$/.exec(pathname);
    if (method === 'POST' && likeMatch) {
      if (!user) {
        return sendJson(res, 401, { error: 'Sila daftar atau log masuk untuk memberi Like.' });
      }
      const itemId = Number(likeMatch[1]);
      const item = await db.get('SELECT id FROM items WHERE id = ?', [itemId]);
      if (!item) return sendJson(res, 404, { error: 'Karya tidak ditemui.' });

      const existing = await db.get('SELECT id FROM likes WHERE user_id = ? AND item_id = ?', [user.id, itemId]);
      let liked;
      if (existing) {
        await db.run('DELETE FROM likes WHERE id = ?', [existing.id]);
        liked = false;
      } else {
        await db.run('INSERT INTO likes (user_id, item_id) VALUES (?, ?)', [user.id, itemId]);
        liked = true;
      }
      const likeCount = Number((await db.get('SELECT COUNT(*) AS cnt FROM likes WHERE item_id = ?', [itemId]))?.cnt || 0);
      return sendJson(res, 200, { liked, likeCount });
    }

    // COMMENTS
    const commentsMatch = /^\/api\/items\/(\d+)\/comments$/.exec(pathname);
    if (commentsMatch) {
      const itemId = Number(commentsMatch[1]);
      if (method === 'GET') {
        const comments = await db.all(
          `
          SELECT
            c.id, c.item_id, c.user_id, c.content, c.created_at,
            u.username, u.display_name, u.role, u.avatar_color
          FROM comments c
          JOIN users u ON u.id = c.user_id
          WHERE c.item_id = ?
          ORDER BY c.created_at DESC, c.id DESC
          `,
          [itemId]
        );
        return sendJson(res, 200, { comments });
      }

      if (method === 'POST') {
        if (!user) {
          return sendJson(res, 401, { error: 'Sila daftar atau log masuk untuk menghantar komen.' });
        }
        const item = await db.get('SELECT id FROM items WHERE id = ?', [itemId]);
        if (!item) return sendJson(res, 404, { error: 'Karya tidak ditemui.' });

        const body = await readJsonBody(req);
        const content = String(body.content || '').trim();
        if (!content) return sendJson(res, 400, { error: 'Komen tidak boleh kosong.' });
        if (content.length > 1000) return sendJson(res, 400, { error: 'Komen terlalu panjang (maksimum 1000 aksara).' });

        const info = await db.run(
          'INSERT INTO comments (item_id, user_id, content) VALUES (?, ?, ?)',
          [itemId, user.id, content]
        );

        const created = await db.get(
          `
          SELECT
            c.id, c.item_id, c.user_id, c.content, c.created_at,
            u.username, u.display_name, u.role, u.avatar_color
          FROM comments c
          JOIN users u ON u.id = c.user_id
          WHERE c.id = ?
          `,
          [info.lastInsertRowid]
        );
        const commentCount = Number(
          (await db.get('SELECT COUNT(*) AS cnt FROM comments WHERE item_id = ?', [itemId]))?.cnt || 0
        );
        return sendJson(res, 201, { comment: created, commentCount });
      }
    }

    const deleteCommentMatch = /^\/api\/comments\/(\d+)$/.exec(pathname);
    if (method === 'DELETE' && deleteCommentMatch) {
      if (!user) return sendJson(res, 401, { error: 'Sila log masuk dahulu.' });
      const commentId = Number(deleteCommentMatch[1]);
      const comment = await db.get('SELECT * FROM comments WHERE id = ?', [commentId]);
      if (!comment) return sendJson(res, 404, { error: 'Komen tidak ditemui.' });
      if (user.role !== 'admin' && Number(comment.user_id) !== Number(user.id)) {
        return sendJson(res, 403, { error: 'Anda tidak mempunyai kebenaran memadam komen ini.' });
      }
      await db.run('DELETE FROM comments WHERE id = ?', [commentId]);
      const commentCount = Number(
        (await db.get('SELECT COUNT(*) AS cnt FROM comments WHERE item_id = ?', [comment.item_id]))?.cnt || 0
      );
      return sendJson(res, 200, { ok: true, itemId: comment.item_id, commentCount });
    }

    // SUBSCRIPTIONS
    if (method === 'GET' && pathname === '/api/subscriptions/status') {
      return sendJson(res, 200, await getSubscriptionSummary(user?.id));
    }

    if (method === 'POST' && pathname === '/api/subscriptions/toggle') {
      if (!user) {
        return sendJson(res, 401, { error: 'Sila daftar atau log masuk untuk Subscribe saluran ini.' });
      }
      const body = await readJsonBody(req);
      const tier = String(body.tier || 'Ahli VIP').trim().slice(0, 40) || 'Ahli VIP';
      const existing = await db.get(
        'SELECT id FROM subscriptions WHERE user_id = ? AND channel_slug = ?',
        [user.id, 'alisa-main']
      );
      if (existing) {
        await db.run('DELETE FROM subscriptions WHERE id = ?', [existing.id]);
      } else {
        await db.run('INSERT INTO subscriptions (user_id, channel_slug, tier) VALUES (?, ?, ?)', [
          user.id,
          'alisa-main',
          tier,
        ]);
      }
      return sendJson(res, 200, await getSubscriptionSummary(user.id));
    }

    // ADMIN ROUTES
    if (pathname.startsWith('/api/admin')) {
      if (!user) return sendJson(res, 401, { error: 'Sila log masuk sebagai Admin.' });
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Akses terhad kepada Admin sahaja.' });
      }

      if (method === 'GET' && pathname === '/api/admin/overview') {
        const users = await db.all(
          `SELECT
            u.id, u.username, u.display_name, u.email, u.role, u.avatar_color, u.bio, u.created_at,
            EXISTS(SELECT 1 FROM subscriptions s WHERE s.user_id = u.id AND s.channel_slug = 'alisa-main') AS is_subscribed,
            (SELECT COUNT(*) FROM likes l WHERE l.user_id = u.id) AS total_likes,
            (SELECT COUNT(*) FROM comments c WHERE c.user_id = u.id) AS total_comments
          FROM users u
          ORDER BY u.role ASC, u.created_at DESC`
        );

        const recentComments = await db.all(
          `SELECT
            c.id, c.item_id, c.content, c.created_at,
            u.display_name, u.username, u.avatar_color,
            i.title AS item_title, i.type AS item_type
          FROM comments c
          JOIN users u ON u.id = c.user_id
          JOIN items i ON i.id = c.item_id
          ORDER BY c.created_at DESC, c.id DESC
          LIMIT 40`
        );

        const totalViews = Number((await db.get('SELECT COALESCE(SUM(views), 0) AS total FROM items'))?.total || 0);
        return sendJson(res, 200, {
          users,
          recentComments,
          totalViews,
          settings: await getSettingsMap(),
        });
      }

      if (method === 'PATCH' && pathname === '/api/admin/settings') {
        const body = await readJsonBody(req);
        const allowedKeys = ['studio_name', 'studio_tagline', 'creator_name', 'creator_badge', 'announcement'];
        const upsertSql = db.isPostgres
          ? 'INSERT INTO site_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value'
          : 'INSERT OR REPLACE INTO site_settings (key, value) VALUES (?, ?)';
        for (const k of allowedKeys) {
          if (typeof body[k] === 'string') {
            await db.run(upsertSql, [k, body[k].trim()]);
          }
        }
        return sendJson(res, 200, { settings: await getSettingsMap() });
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
          const folderByType = {
            image: 'images',
            audio: 'audio',
            pdf: 'pdfs',
          };
          const saved = await saveMediaFile(files.file, folderByType[type], allowedByType[type]);
          fileUrl = saved.url;
          fileSize = saved.size;
        }

        if (!fileUrl) {
          return sendJson(res, 400, { error: 'Sila muat naik fail atau masukkan pautan fail yang sah.' });
        }

        let coverUrl = String(fields.cover_url || '').trim();
        if (files.cover) {
          const savedCover = await saveMediaFile(files.cover, 'images', ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);
          coverUrl = savedCover.url;
        } else if (type === 'image') {
          coverUrl = fileUrl;
        } else if (!coverUrl) {
          coverUrl = type === 'audio' ? '/uploads/images/alunan-harmoni.svg' : '/uploads/images/gerbang-warisan.svg';
        }

        const info = await db.run(
          `INSERT INTO items (
            type, title, description, category, creator_name,
            file_url, cover_url, duration_sec, page_count, file_size,
            featured, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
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
            user.id,
          ]
        );

        const createdItem = await db.get('SELECT * FROM items WHERE id = ?', [info.lastInsertRowid]);
        return sendJson(res, 201, {
          item: { ...createdItem, like_count: 0, comment_count: 0, liked: false },
        });
      }

      const adminItemMatch = /^\/api\/admin\/items\/(\d+)$/.exec(pathname);
      if (adminItemMatch) {
        const itemId = Number(adminItemMatch[1]);
        const existing = await db.get('SELECT * FROM items WHERE id = ?', [itemId]);
        if (!existing) return sendJson(res, 404, { error: 'Karya tidak ditemui.' });

        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : existing.title;
          const description = typeof body.description === 'string' ? body.description.trim() : existing.description;
          const category = typeof body.category === 'string' && body.category.trim() ? body.category.trim() : existing.category;
          const featured = typeof body.featured === 'boolean' ? (body.featured ? 1 : 0) : existing.featured;

          await db.run('UPDATE items SET title = ?, description = ?, category = ?, featured = ? WHERE id = ?', [
            title,
            description,
            category,
            featured,
            itemId,
          ]);
          const updated = await db.get(
            `SELECT i.*,
              (SELECT COUNT(*) FROM likes l WHERE l.item_id = i.id) AS like_count,
              (SELECT COUNT(*) FROM comments c WHERE c.item_id = i.id) AS comment_count
             FROM items i WHERE i.id = ?`,
            [itemId]
          );
          return sendJson(res, 200, { item: updated });
        }

        if (method === 'DELETE') {
          await db.run('DELETE FROM items WHERE id = ?', [itemId]);
          await deleteMediaFile(existing.file_url);
          if (existing.cover_url && existing.cover_url !== existing.file_url) {
            const refs = Number(
              (await db.get('SELECT COUNT(*) AS cnt FROM items WHERE cover_url = ?', [existing.cover_url]))?.cnt || 0
            );
            if (refs === 0) await deleteMediaFile(existing.cover_url);
          }
          return sendJson(res, 200, { ok: true, deletedId: itemId });
        }
      }

      const adminUserRoleMatch = /^\/api\/admin\/users\/(\d+)\/role$/.exec(pathname);
      if (method === 'PATCH' && adminUserRoleMatch) {
        const targetId = Number(adminUserRoleMatch[1]);
        const body = await readJsonBody(req);
        const role = body.role === 'admin' ? 'admin' : 'user';
        if (targetId === Number(user.id) && role !== 'admin') {
          const adminCount = Number((await db.get("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'"))?.cnt || 0);
          if (adminCount <= 1) {
            return sendJson(res, 400, { error: 'Tidak boleh menurunkan pangkat Admin terakhir.' });
          }
        }
        await db.run('UPDATE users SET role = ? WHERE id = ?', [role, targetId]);
        return sendJson(res, 200, { ok: true });
      }

      const adminUserDelMatch = /^\/api\/admin\/users\/(\d+)$/.exec(pathname);
      if (method === 'DELETE' && adminUserDelMatch) {
        const targetId = Number(adminUserDelMatch[1]);
        if (targetId === Number(user.id)) {
          return sendJson(res, 400, { error: 'Anda tidak boleh memadam akaun anda sendiri.' });
        }
        await db.run('DELETE FROM users WHERE id = ?', [targetId]);
        return sendJson(res, 200, { ok: true });
      }
    }

    return sendJson(res, 404, { error: 'Laluan API tidak ditemui.' });
  } catch (err) {
    console.error('[API ERROR]', err);
    return sendJson(res, 400, { error: err.message || 'Ralat pelayan dalaman.' });
  }
}

async function createAppServer() {
  await seedIfEmpty();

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

    serveStaticFile(req, res, PUBLIC_DIR, 'index.html', true);
  });
}

if (require.main === module) {
  createAppServer()
    .then((server) => {
      server.listen(PORT, () => {
        console.log(`Alisa Studio platform sedang berjalan di http://localhost:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Gagal memulakan pelayan:', err);
      process.exit(1);
    });
}

module.exports = { createAppServer };
