-- Skema Pangkalan Data PostgreSQL (Neon) untuk Alisa Studio
-- Jalankan keseluruhan skrip ini di dalam Neon SQL Editor -> Run

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
  avatar_color TEXT NOT NULL DEFAULT '#f59e0b',
  bio TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS items (
  id SERIAL PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('image', 'audio', 'pdf')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Umum',
  creator_name TEXT NOT NULL DEFAULT 'Alisa Syaputri binti Muhammad Farid Lim',
  file_url TEXT NOT NULL,
  cover_url TEXT NOT NULL DEFAULT '',
  duration_sec INTEGER NOT NULL DEFAULT 0,
  page_count INTEGER NOT NULL DEFAULT 0,
  file_size INTEGER NOT NULL DEFAULT 0,
  palette TEXT NOT NULL DEFAULT '',
  featured INTEGER NOT NULL DEFAULT 0,
  views INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS likes (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, item_id)
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_slug TEXT NOT NULL DEFAULT 'alisa-main',
  tier TEXT NOT NULL DEFAULT 'Ahli VIP',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, channel_slug)
);

CREATE TABLE IF NOT EXISTS comments (
  id SERIAL PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS site_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT INTO site_settings (key, value) VALUES
  ('studio_name', 'Alisa Studio'),
  ('studio_tagline', 'Ruang Eksklusif Seni Visual, Soundtrack Asli & Pustaka PDF Interaktif oleh Alisa Syaputri binti Muhammad Farid Lim'),
  ('creator_name', 'Alisa Syaputri binti Muhammad Farid Lim'),
  ('creator_badge', 'Pengasas & Admin Rasmi'),
  ('announcement', 'Selamat datang ke Alisa Studio — Koleksi Edisi Terhad 2026 kini dibuka!')
ON CONFLICT (key) DO NOTHING;
