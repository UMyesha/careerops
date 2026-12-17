/** Ordered, append-only schema migrations. Never edit a shipped migration; add a new one. */
export const MIGRATIONS: { id: number; name: string; sql: string[] }[] = [
  {
    id: 1,
    name: "initial",
    sql: [
      `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)`,
      // One row per polled source: aggregated feed or a single employer ATS board.
      `CREATE TABLE IF NOT EXISTS sources (
        key TEXT PRIMARY KEY,
        kind TEXT NOT NULL,              -- feed | ats
        name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'new', -- new|healthy|healthy_no_new|temp_unavailable|stale|broken|disabled|needs_review
        last_attempt_at TEXT,
        last_success_at TEXT,
        last_failure_at TEXT,
        consecutive_failures INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        last_data_change_at TEXT,
        last_new_job_at TEXT,
        etag TEXT,
        last_modified TEXT,
        content_hash TEXT,
        total_listings INTEGER,
        relevant_listings INTEGER,
        unique_companies INTEGER,
        new_listings_total INTEGER NOT NULL DEFAULT 0,
        baseline_done INTEGER NOT NULL DEFAULT 0,
        alerted_status TEXT,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS employers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        name_norm TEXT NOT NULL,
        ats TEXT NOT NULL,
        token TEXT NOT NULL,
        categories TEXT NOT NULL DEFAULT '["other_tech"]',
        tags TEXT NOT NULL DEFAULT '[]',
        priority TEXT NOT NULL DEFAULT 'normal',
        status TEXT NOT NULL DEFAULT 'candidate', -- candidate|active|paused|blacklisted|failed
        origin TEXT NOT NULL,                    -- watchlist|discovered:<source>
        validated_at TEXT,
        validation_jobs INTEGER,
        validation_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(ats, token)
      )`,
      `CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY,
        ats_key TEXT UNIQUE,
        canonical_url TEXT,
        url TEXT NOT NULL,
        company TEXT NOT NULL,
        company_norm TEXT NOT NULL,
        title TEXT NOT NULL,
        title_norm TEXT NOT NULL,
        locations TEXT NOT NULL DEFAULT '[]',
        location_class TEXT,
        remote_type TEXT,
        employment_type TEXT,
        department TEXT,
        requisition_id TEXT,
        category TEXT NOT NULL,
        tags TEXT NOT NULL DEFAULT '[]',
        description TEXT,
        description_source TEXT,
        compensation TEXT,
        deadline TEXT,
        employer_posted_at TEXT,
        employer_updated_at TEXT,
        upstream_published_at TEXT,
        first_seen_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        last_verified_at TEXT,
        notified_at TEXT,
        status TEXT NOT NULL DEFAULT 'open',      -- open|removed_upstream|closed
        closed_at TEXT,
        reopened_count INTEGER NOT NULL DEFAULT 0,
        dup_class TEXT NOT NULL DEFAULT 'unique', -- unique|potential_duplicate|reposted
        dup_of TEXT,
        official INTEGER NOT NULL DEFAULT 0,
        content_hash TEXT,
        baseline INTEGER NOT NULL DEFAULT 0,
        eligibility TEXT,
        score INTEGER,
        priority TEXT,
        assessment TEXT,
        upstream_hints TEXT,
        user_status TEXT NOT NULL DEFAULT 'discovered',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS jobs_canonical_url ON jobs(canonical_url)`,
      `CREATE INDEX IF NOT EXISTS jobs_company_title ON jobs(company_norm, title_norm)`,
      `CREATE INDEX IF NOT EXISTS jobs_first_seen ON jobs(first_seen_at)`,
      `CREATE INDEX IF NOT EXISTS jobs_priority ON jobs(priority, status)`,
      // Provenance: every source occurrence of a job.
      `CREATE TABLE IF NOT EXISTS job_sources (
        source_key TEXT NOT NULL,
        source_job_id TEXT NOT NULL,
        job_id TEXT NOT NULL,
        url TEXT,
        raw_hash TEXT,
        first_seen_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        removed_at TEXT,
        PRIMARY KEY (source_key, source_job_id)
      )`,
      `CREATE INDEX IF NOT EXISTS job_sources_job ON job_sources(job_id)`,
      // Notification outbox (delivery tracking + duplicate prevention).
      `CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        dedupe_key TEXT NOT NULL UNIQUE,         -- e.g. job:<id>:new, status:<source>:<state>:<ts>
        job_id TEXT,
        channel TEXT NOT NULL,
        payload TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',  -- pending|sending|sent|failed|dead|suppressed
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        discord_message_id TEXT,
        created_at TEXT NOT NULL,
        sending_at TEXT,
        sent_at TEXT,
        retry_resent INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE INDEX IF NOT EXISTS notifications_status ON notifications(status)`,
      `CREATE TABLE IF NOT EXISTS runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        trigger TEXT NOT NULL,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        status TEXT NOT NULL DEFAULT 'running',  -- running|ok|partial|failed
        interval_since_prev_s INTEGER,
        sources_due INTEGER, sources_ok INTEGER, sources_failed INTEGER, sources_not_modified INTEGER, sources_deferred INTEGER,
        jobs_new INTEGER, jobs_updated INTEGER, jobs_removed INTEGER, dups_confirmed INTEGER, dups_potential INTEGER,
        alerts_sent INTEGER, alerts_failed INTEGER,
        duration_ms INTEGER,
        notes TEXT
      )`,
      // Manual application tracking (Phase 5 UI; schema created now for stability).
      `CREATE TABLE IF NOT EXISTS applications (
        job_id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        applied_at TEXT,
        resume_version TEXT,
        recruiter TEXT,
        interview_dates TEXT,
        assessment_deadline TEXT,
        follow_up_at TEXT,
        notes TEXT,
        updated_at TEXT NOT NULL
      )`,
      // Cached on-demand AI analyses keyed by job content hash (never recomputed for unchanged listings).
      `CREATE TABLE IF NOT EXISTS analyses (
        job_id TEXT NOT NULL,
        kind TEXT NOT NULL,          -- analyze|prep|network
        content_hash TEXT NOT NULL,
        body TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (job_id, kind, content_hash)
      )`,
    ],
  },
  {
    id: 2,
    name: "employer_discovery",
    sql: [
      `ALTER TABLE employers ADD COLUMN next_check_at TEXT`,
      `ALTER TABLE employers ADD COLUMN relevant_jobs INTEGER`,
      `CREATE INDEX IF NOT EXISTS employers_status ON employers(status, next_check_at)`,
    ],
  },
  {
    id: 3,
    name: "run_metrics",
    sql: [
      `ALTER TABLE runs ADD COLUMN http_requests INTEGER`,
      `ALTER TABLE runs ADD COLUMN http_bytes INTEGER`,
      `ALTER TABLE runs ADD COLUMN http_throttled INTEGER`,
      `ALTER TABLE runs ADD COLUMN db_writes_est INTEGER`,
    ],
  },
  {
    id: 4,
    name: "opportunities",
    sql: [
      `CREATE TABLE IF NOT EXISTS programs (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, url TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'unknown',   -- open|upcoming|closed|unknown|unreachable (extracted from the official page)
        deadline TEXT, facts TEXT, facts_hash TEXT,
        last_checked_at TEXT, last_ok_at TEXT, last_changed_at TEXT, last_error TEXT, consecutive_failures INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE TABLE IF NOT EXISTS opp_postings (
        id TEXT PRIMARY KEY, program_id TEXT NOT NULL, title TEXT NOT NULL, location TEXT, url TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open', first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS opp_events (
        id TEXT PRIMARY KEY, source TEXT NOT NULL, name TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT,
        location TEXT, format TEXT, url TEXT NOT NULL, first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL
      )`,
    ],
  },
  {
    id: 5,
    name: "read_indexes",
    sql: [
      `CREATE INDEX IF NOT EXISTS notifications_job ON notifications(job_id)`,
      `CREATE INDEX IF NOT EXISTS notifications_status_created ON notifications(status, created_at)`,
    ],
  },
];
