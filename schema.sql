-- ToonBG Studio D1 Schema (Hybrid AI, Credits, Guest Tracking & Search Index)

CREATE TABLE IF NOT EXISTS IMAGES (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  image_url TEXT NOT NULL,
  file_size INTEGER DEFAULT 0,
  width INTEGER DEFAULT 0,
  height INTEGER DEFAULT 0,
  aspect_ratio TEXT DEFAULT 'Not Available',
  format TEXT DEFAULT 'Not Available',
  category TEXT DEFAULT 'Village',
  tags TEXT DEFAULT '[]',
  upload_date INTEGER DEFAULT 0,
  downloads INTEGER DEFAULT 0,
  views INTEGER DEFAULT 0,
  average_rating REAL DEFAULT 0,
  total_ratings INTEGER DEFAULT 0,
  quality_label TEXT DEFAULT 'Not Available',
  embedding_json TEXT DEFAULT '',
  indexed_at INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS USERS (
  id TEXT PRIMARY KEY,
  guest_id TEXT UNIQUE NOT NULL,
  created_at INTEGER NOT NULL,
  status TEXT DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS DAILY_CREDITS (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE NOT NULL,
  credit_balance INTEGER NOT NULL,
  last_reset_date TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES USERS(id)
);

CREATE TABLE IF NOT EXISTS CREDIT_HISTORY (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  credits_used INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES USERS(id)
);

CREATE TABLE IF NOT EXISTS IMAGE_RATINGS (
  id TEXT PRIMARY KEY,
  image_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  rating INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS AI_USAGE (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  request_type TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS AI_SETTINGS (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_credit_history_user ON CREDIT_HISTORY(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_usage_created ON AI_USAGE(created_at, status);
CREATE INDEX IF NOT EXISTS idx_images_category ON IMAGES(category);
