-- AiLGNS 作战台专用 D1（ailgns-cockpit-db / COCKPIT_DB）正式迁移清单
CREATE TABLE IF NOT EXISTS ck_product (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT NOT NULL DEFAULT '📦',
  tier TEXT NOT NULL CHECK (tier IN ('S+','S','A','B')), impact INTEGER NOT NULL DEFAULT 60 CHECK (impact IN (100,60,20)),
  revenue_key TEXT NOT NULL DEFAULT '', stage TEXT NOT NULL DEFAULT 'live' CHECK (stage IN ('live','prelaunch','paused')),
  launch_at INTEGER NOT NULL DEFAULT 0, review_by INTEGER NOT NULL DEFAULT 0, admin_route TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ck_signal (
  id TEXT PRIMARY KEY, product_id TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('OK','BREACH','UNKNOWN')), reason_code TEXT NOT NULL DEFAULT '',
  count_val INTEGER NOT NULL DEFAULT 0, amount_str TEXT NOT NULL DEFAULT '0', need_str TEXT NOT NULL DEFAULT '0',
  observed_at INTEGER NOT NULL DEFAULT 0, ttl_sec INTEGER NOT NULL DEFAULT 180, heartbeat_at INTEGER NOT NULL DEFAULT 0,
  episode INTEGER NOT NULL DEFAULT 0, breach_streak INTEGER NOT NULL DEFAULT 0, ok_streak INTEGER NOT NULL DEFAULT 0,
  acked_episode INTEGER NOT NULL DEFAULT 0, acked_at INTEGER NOT NULL DEFAULT 0,
  mode TEXT NOT NULL DEFAULT 'shadow' CHECK (mode IN ('shadow','auto')),
  shadow_ok_days INTEGER NOT NULL DEFAULT 0, shadow_batches INTEGER NOT NULL DEFAULT 0,
  detail_json TEXT NOT NULL DEFAULT '{}', evaluated_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ck_step (
  id TEXT PRIMARY KEY, plan_date TEXT NOT NULL DEFAULT '', slot INTEGER NOT NULL DEFAULT 0,
  lane TEXT NOT NULL CHECK (lane IN ('p0','ops','strategic')), product_id TEXT NOT NULL, signal_id TEXT,
  episode INTEGER NOT NULL DEFAULT 0, title TEXT NOT NULL, action_hint TEXT NOT NULL DEFAULT '',
  admin_route TEXT NOT NULL DEFAULT '', verify_mode TEXT NOT NULL DEFAULT 'shadow' CHECK (verify_mode IN ('auto','shadow','manual')),
  owes_user INTEGER NOT NULL DEFAULT 0, deadline_at INTEGER NOT NULL DEFAULT 0, target_json TEXT NOT NULL DEFAULT '{}',
  score REAL NOT NULL DEFAULT 0, score_json TEXT NOT NULL DEFAULT '{}', evidence_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','doing','verifying','done','snoozed','expired','superseded')),
  snooze_until INTEGER NOT NULL DEFAULT 0, snooze_count INTEGER NOT NULL DEFAULT 0, ver INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, done_at INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_ck_step_slot ON ck_step(plan_date, slot) WHERE slot BETWEEN 1 AND 5;
CREATE UNIQUE INDEX IF NOT EXISTS ux_ck_step_sig_ep ON ck_step(signal_id, episode, lane) WHERE signal_id IS NOT NULL AND status NOT IN ('expired','superseded');
CREATE INDEX IF NOT EXISTS idx_ck_step_plan ON ck_step(plan_date, lane, slot);
CREATE INDEX IF NOT EXISTS idx_ck_step_status ON ck_step(status, owes_user);
CREATE TABLE IF NOT EXISTS ck_event (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, actor TEXT NOT NULL, type TEXT NOT NULL,
  ref_id TEXT NOT NULL DEFAULT '', from_state TEXT NOT NULL DEFAULT '', to_state TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '', data_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_ck_event_ts ON ck_event(ts DESC);
CREATE TABLE IF NOT EXISTS ck_asset (
  id TEXT PRIMARY KEY, source TEXT NOT NULL, native_id TEXT NOT NULL, kind INTEGER NOT NULL,
  product_id TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT 'unclaimed' CHECK (state IN ('unclaimed','claimed','ignored','suspected_offline')),
  miss_count INTEGER NOT NULL DEFAULT 0, last_seen_at INTEGER NOT NULL DEFAULT 0, meta_json TEXT NOT NULL DEFAULT '{}',
  UNIQUE(source, native_id)
);
CREATE TABLE IF NOT EXISTS ck_backlog (
  id TEXT PRIMARY KEY, legacy_id TEXT UNIQUE, product_id TEXT NOT NULL, title TEXT NOT NULL,
  action_hint TEXT NOT NULL DEFAULT '', deadline_at INTEGER NOT NULL DEFAULT 0,
  lane TEXT NOT NULL DEFAULT 'strategic' CHECK (lane IN ('ops','strategic')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','promoted','done','dropped')),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ck_outbox (
  dedupe_key TEXT PRIMARY KEY, channel TEXT NOT NULL, episode INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL, acked_at INTEGER NOT NULL DEFAULT 0, meta_json TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS ck_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ck_nonce (scope TEXT NOT NULL, nonce TEXT NOT NULL, expires_at INTEGER NOT NULL, PRIMARY KEY (scope, nonce));
CREATE INDEX IF NOT EXISTS idx_ck_nonce_exp ON ck_nonce(expires_at);
CREATE TRIGGER IF NOT EXISTS trg_ck_step_terminal BEFORE UPDATE ON ck_step WHEN OLD.status IN ('done','expired','superseded') BEGIN SELECT RAISE(ABORT, 'ck_step_terminal_immutable'); END;
CREATE TRIGGER IF NOT EXISTS trg_ck_step_target BEFORE UPDATE OF target_json ON ck_step WHEN OLD.target_json != NEW.target_json BEGIN SELECT RAISE(ABORT, 'ck_step_target_frozen'); END;
CREATE TRIGGER IF NOT EXISTS trg_ck_step_debt BEFORE UPDATE OF status ON ck_step WHEN OLD.owes_user = 1 AND NEW.status = 'expired' BEGIN SELECT RAISE(ABORT, 'ck_step_user_debt_cannot_expire'); END;
CREATE TRIGGER IF NOT EXISTS trg_ck_step_nodelete BEFORE DELETE ON ck_step BEGIN SELECT RAISE(ABORT, 'ck_step_no_delete'); END;
CREATE TRIGGER IF NOT EXISTS trg_ck_event_noupdate BEFORE UPDATE ON ck_event BEGIN SELECT RAISE(ABORT, 'ck_event_append_only'); END;
CREATE TRIGGER IF NOT EXISTS trg_ck_event_nodelete BEFORE DELETE ON ck_event BEGIN SELECT RAISE(ABORT, 'ck_event_append_only'); END;
