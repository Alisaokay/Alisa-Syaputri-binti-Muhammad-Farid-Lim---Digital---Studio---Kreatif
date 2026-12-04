const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const { hashPassword } = require('./auth');

const DATA_DIR = path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'alisa-studio.db');
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('admin', 'user')),
    avatar_color TEXT NOT NULL DEFAULT '#f59e0b',
    bio TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL CHECK(type IN ('image', 'audio', 'pdf')),
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Umum',
    creator_name TEXT NOT NULL DEFAULT 'Admin Studio',
    file_url TEXT NOT NULL,
    cover_url TEXT NOT NULL DEFAULT '',
    duration_sec INTEGER NOT NULL DEFAULT 0,
    page_count INTEGER NOT NULL DEFAULT 0,
    file_size INTEGER NOT NULL DEFAULT 0,
    palette TEXT NOT NULL DEFAULT '',
    featured INTEGER NOT NULL DEFAULT 0,
    views INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS likes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, item_id)
  );

  CREATE TABLE IF NOT EXISTS subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    channel_slug TEXT NOT NULL DEFAULT 'alisa-main',
    tier TEXT NOT NULL DEFAULT 'VIP Ahli',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, channel_slug)
  );

  CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

function initDefaults() {
  const adminExists = db.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get('admin');
  let adminId;
  if (!adminExists) {
    const { salt, hash } = hashPassword('admin123');
    const info = db.prepare(`
      INSERT INTO users (username, display_name, email, password_hash, salt, role, avatar_color, bio)
      VALUES (?, ?, ?, ?, ?, 'admin', '#f59e0b', ?)
    `).run(
      'admin',
      'Alisa Syaputri binti Muhammad Farid Lim',
      'admin@alisastudio.my',
      hash,
      salt,
      'Pengasas & pentadbir rasmi Alisa Studio.'
    );
    adminId = Number(info.lastInsertRowid);
  } else {
    adminId = adminExists.id;
  }

  const demoUser = db.prepare('SELECT id FROM users WHERE username = ?').get('aina');
  if (!demoUser) {
    const { salt, hash } = hashPassword('user123');
    db.prepare(`
      INSERT INTO users (username, display_name, email, password_hash, salt, role, avatar_color, bio)
      VALUES (?, ?, ?, ?, ?, 'user', '#10b981', ?)
    `).run(
      'aina',
      'Aina Sofea',
      'aina@example.com',
      hash,
      salt,
      'Peminat seni visual, muzik ambient & e-buku kreatif.'
    );
  }

  const defaultSettings = {
    studio_name: 'Alisa Studio',
    studio_tagline: 'Ruang Eksklusif Seni Visual, Soundtrack Asli & Pustaka PDF Interaktif oleh Alisa Syaputri binti Muhammad Farid Lim',
    creator_name: 'Alisa Syaputri binti Muhammad Farid Lim',
    creator_badge: 'Pengasas & Admin Rasmi',
    announcement: 'Selamat datang ke Alisa Studio — Koleksi Edisi Terhad 2026 kini dibuka!',
  };

  const upsertSetting = db.prepare('INSERT OR IGNORE INTO site_settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(defaultSettings)) {
    upsertSetting.run(k, v);
  }

  return adminId;
}

module.exports = {
  db,
  initDefaults,
};
