CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text UNIQUE,
  phone         text UNIQUE,
  password_hash text,
  name          text NOT NULL DEFAULT '',
  role          text NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin','controller')),
  loyalty_points int NOT NULL DEFAULT 0 CHECK (loyalty_points >= 0),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (email IS NOT NULL OR phone IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS movies (
  id           serial PRIMARY KEY,
  slug         text UNIQUE NOT NULL,
  title        text NOT NULL,
  original_title text,
  synopsis     text NOT NULL DEFAULT '',
  duration_min int  NOT NULL CHECK (duration_min > 0),
  age_rating   int  NOT NULL DEFAULT 0,
  genres       text[] NOT NULL DEFAULT '{}',
  director     text NOT NULL DEFAULT '',
  cast_list    text[] NOT NULL DEFAULT '{}',
  year         int,
  rating_kp    numeric(3,1),
  rating_imdb  numeric(3,1),
  poster_url   text,
  backdrop_url text,
  trailer_url  text,
  trailer_url_4k text,
  accent       text NOT NULL DEFAULT '#7C5CFF',
  accent2      text NOT NULL DEFAULT '#22D3EE',
  is_premiere  boolean NOT NULL DEFAULT false,
  is_active    boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS halls (
  id       serial PRIMARY KEY,
  name     text NOT NULL,
  format   text NOT NULL CHECK (format IN ('2D','3D','IMAX','VIP')),
  capacity int  NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS seats (
  id        serial PRIMARY KEY,
  hall_id   int NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
  row_label text NOT NULL,
  number    int NOT NULL,
  category  text NOT NULL CHECK (category IN ('standard','vip','sofa')),
  x         numeric(6,2) NOT NULL,
  y         numeric(6,2) NOT NULL,
  UNIQUE (hall_id, row_label, number)
);

CREATE TABLE IF NOT EXISTS shows (
  id        serial PRIMARY KEY,
  movie_id  int NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  hall_id   int NOT NULL REFERENCES halls(id),
  starts_at timestamptz NOT NULL,
  ends_at   timestamptz NOT NULL,
  language  text NOT NULL DEFAULT 'ru',
  dubbed    boolean NOT NULL DEFAULT false,
  format    text NOT NULL DEFAULT '2D',
  status    text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','cancelled')),
  CHECK (ends_at > starts_at),
  EXCLUDE USING gist (hall_id WITH =, tstzrange(starts_at, ends_at) WITH &&) WHERE (status = 'scheduled')
);
CREATE INDEX IF NOT EXISTS idx_shows_starts ON shows (starts_at, movie_id);

CREATE TABLE IF NOT EXISTS show_prices (
  show_id  int NOT NULL REFERENCES shows(id) ON DELETE CASCADE,
  category text NOT NULL,
  price    int  NOT NULL CHECK (price >= 0),
  PRIMARY KEY (show_id, category)
);

CREATE TABLE IF NOT EXISTS pricing_rules (
  id          serial PRIMARY KEY,
  name        text NOT NULL,
  weekdays    int[],            -- 0=вс .. 6=сб, NULL = любой день
  time_from   time,
  time_to     time,
  hall_format text,             -- NULL = любой формат
  multiplier  numeric(4,2) NOT NULL CHECK (multiplier > 0)
);

CREATE TABLE IF NOT EXISTS promocodes (
  id          serial PRIMARY KEY,
  code        text UNIQUE NOT NULL,
  type        text NOT NULL CHECK (type IN ('percent','fixed')),
  value       int  NOT NULL CHECK (value > 0),
  valid_from  timestamptz,
  valid_to    timestamptz,
  usage_limit int,
  used_count  int NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS orders (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid REFERENCES users(id),
  email        text NOT NULL,
  show_id      int  NOT NULL REFERENCES shows(id),
  seat_ids     int[] NOT NULL,
  session_id   text NOT NULL,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','cancelled','failed','refunded')),
  subtotal     int NOT NULL,
  discount     int NOT NULL DEFAULT 0,
  bonus_used   int NOT NULL DEFAULT 0,
  total        int NOT NULL,
  promo_id     int REFERENCES promocodes(id),
  payment_ref  text UNIQUE,
  access_token text NOT NULL,
  expires_at   timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  paid_at      timestamptz
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_pending ON orders (expires_at) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS tickets (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id   uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  show_id    int  NOT NULL REFERENCES shows(id),
  seat_id    int  NOT NULL REFERENCES seats(id),
  price      int  NOT NULL,
  status     text NOT NULL DEFAULT 'valid' CHECK (status IN ('valid','used','refunded')),
  short_code text UNIQUE NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Одно место на один сеанс продаётся только один раз (пока билет не возвращён)
CREATE UNIQUE INDEX IF NOT EXISTS uq_ticket_show_seat ON tickets (show_id, seat_id) WHERE status IN ('valid','used');

CREATE TABLE IF NOT EXISTS payment_events (
  payment_ref text PRIMARY KEY,
  order_id    uuid NOT NULL,
  status      text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS loyalty_transactions (
  id       serial PRIMARY KEY,
  user_id  uuid NOT NULL REFERENCES users(id),
  order_id uuid REFERENCES orders(id),
  delta    int NOT NULL,
  reason   text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reviews (
  id        serial PRIMARY KEY,
  movie_id  int NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  user_id   uuid REFERENCES users(id),
  author    text NOT NULL,
  rating    int NOT NULL CHECK (rating BETWEEN 1 AND 10),
  body      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reviews_movie ON reviews (movie_id, created_at DESC);

CREATE TABLE IF NOT EXISTS outbox (
  id         serial PRIMARY KEY,
  kind       text NOT NULL,
  to_addr    text NOT NULL,
  subject    text NOT NULL,
  body       text NOT NULL,
  attachments text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS oauth_accounts (
  provider text NOT NULL,
  uid      text NOT NULL,
  user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (provider, uid)
);

CREATE TABLE IF NOT EXISTS settings (
  key   text PRIMARY KEY,
  value text NOT NULL
);

-- Восстановление пароля: одноразовые токены (в базе только SHA-256 хеш)
CREATE TABLE IF NOT EXISTS password_resets (
  id         serial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets (user_id);

-- Избранное («Хочу посмотреть»)
CREATE TABLE IF NOT EXISTS favorites (
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  movie_id   int  NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, movie_id)
);
CREATE INDEX IF NOT EXISTS idx_favorites_user ON favorites (user_id, created_at DESC);

-- Один отзыв на фильм от одного пользователя
CREATE UNIQUE INDEX IF NOT EXISTS uq_review_user_movie ON reviews (movie_id, user_id) WHERE user_id IS NOT NULL;
