CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text UNIQUE,
  phone         text UNIQUE,
  name          text NOT NULL DEFAULT '',
  password_hash text,
  role          text NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin','controller')),
  loyalty_points integer NOT NULL DEFAULT 0 CHECK (loyalty_points >= 0),
  telegram_id   text UNIQUE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (email IS NOT NULL OR phone IS NOT NULL OR telegram_id IS NOT NULL)
);

CREATE TABLE movies (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title         text NOT NULL,
  slug          text NOT NULL UNIQUE,
  synopsis      text NOT NULL DEFAULT '',
  duration_min  integer NOT NULL CHECK (duration_min > 0),
  age_rating    text NOT NULL DEFAULT '12+',
  genres        text[] NOT NULL DEFAULT '{}',
  poster_url    text,
  backdrop_url  text,
  trailer_url   text,
  trailer_url_hd text,
  trailer_url_4k text,
  kinopoisk_rating numeric(3,1),
  imdb_rating   numeric(3,1),
  director      text,
  cast_names    text[] NOT NULL DEFAULT '{}',
  release_date  date,
  is_active     boolean NOT NULL DEFAULT true,
  is_premiere   boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE halls (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name      text NOT NULL UNIQUE,
  format    text NOT NULL DEFAULT '2D' CHECK (format IN ('2D','3D','IMAX','VIP')),
  layout    jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE seats (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hall_id   uuid NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
  row_label text NOT NULL,
  number    integer NOT NULL,
  category  text NOT NULL DEFAULT 'standard' CHECK (category IN ('standard','vip','sofa')),
  x         numeric(6,2) NOT NULL,
  y         numeric(6,2) NOT NULL,
  UNIQUE (hall_id, row_label, number)
);

CREATE TABLE shows (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  movie_id   uuid NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  hall_id    uuid NOT NULL REFERENCES halls(id) ON DELETE RESTRICT,
  starts_at  timestamptz NOT NULL,
  ends_at    timestamptz NOT NULL,
  language   text NOT NULL DEFAULT 'ru',
  is_dubbed  boolean NOT NULL DEFAULT false,
  format     text NOT NULL DEFAULT '2D',
  status     text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','cancelled')),
  CHECK (ends_at > starts_at),
  CONSTRAINT shows_no_overlap EXCLUDE USING gist (hall_id WITH =, tstzrange(starts_at, ends_at) WITH &&) WHERE (status = 'scheduled')
);
CREATE INDEX idx_shows_starts ON shows (starts_at, movie_id);

CREATE TABLE show_prices (
  show_id   uuid NOT NULL REFERENCES shows(id) ON DELETE CASCADE,
  category  text NOT NULL CHECK (category IN ('standard','vip','sofa')),
  price     integer NOT NULL CHECK (price >= 0),
  PRIMARY KEY (show_id, category)
);

CREATE TABLE pricing_rules (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  weekdays    integer[] NOT NULL DEFAULT '{0,1,2,3,4,5,6}',
  time_from   time NOT NULL DEFAULT '00:00',
  time_to     time NOT NULL DEFAULT '23:59',
  hall_format text,
  multiplier  numeric(4,2) NOT NULL DEFAULT 1.00 CHECK (multiplier > 0)
);

CREATE TABLE base_prices (
  hall_format text NOT NULL,
  category    text NOT NULL,
  price       integer NOT NULL,
  PRIMARY KEY (hall_format, category)
);

CREATE TABLE promocodes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE,
  type        text NOT NULL CHECK (type IN ('percent','fixed')),
  value       integer NOT NULL CHECK (value > 0),
  valid_from  timestamptz,
  valid_to    timestamptz,
  usage_limit integer,
  used_count  integer NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true
);

CREATE TABLE orders (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  session_id   text NOT NULL,
  email        text NOT NULL,
  show_id      uuid NOT NULL REFERENCES shows(id),
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','cancelled','expired','refunded')),
  subtotal     integer NOT NULL,
  discount     integer NOT NULL DEFAULT 0,
  bonus_used   integer NOT NULL DEFAULT 0,
  total        integer NOT NULL,
  promo_id     uuid REFERENCES promocodes(id),
  seat_ids     uuid[] NOT NULL,
  access_token text NOT NULL DEFAULT encode(gen_random_bytes(16), 'hex'),
  payment_ref  text UNIQUE,
  expires_at   timestamptz NOT NULL,
  paid_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_orders_user ON orders (user_id, created_at DESC);

CREATE TABLE tickets (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id  uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  show_id   uuid NOT NULL REFERENCES shows(id),
  seat_id   uuid NOT NULL REFERENCES seats(id),
  price     integer NOT NULL,
  status    text NOT NULL DEFAULT 'valid' CHECK (status IN ('valid','used','refunded')),
  used_at   timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Одно место на один сеанс продаётся только один раз (пока билет не возвращён)
CREATE UNIQUE INDEX uq_ticket_show_seat ON tickets (show_id, seat_id) WHERE status IN ('valid','used');

CREATE TABLE loyalty_transactions (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id  uuid REFERENCES orders(id) ON DELETE SET NULL,
  delta     integer NOT NULL,
  reason    text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reviews (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  movie_id  uuid NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating    integer NOT NULL CHECK (rating BETWEEN 1 AND 10),
  body      text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (movie_id, user_id)
);

CREATE TABLE settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL
);
INSERT INTO settings(key, value) VALUES
  ('refund_min_minutes', '60'),
  ('cashback_percent', '5'),
  ('hold_seconds', '600');
