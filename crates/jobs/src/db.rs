use chrono::{DateTime, Utc};
use clean_core::{
    AppSettings, CleanupJobRecord, CleanupRunStatus, DriveInfo, DriveSpaceDelta, JobItemRecord,
    PlanActionKind, QueueItemStatus, Recoverability, ScanSnapshot,
};
use rusqlite::{params, Connection, OptionalExtension};
use scanner::{CachedFileHash, HashCacheMap};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Debug, thiserror::Error)]
pub enum JobDbError {
    #[error("SQLite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("JSON serialization error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("Run not found: {0}")]
    RunNotFound(String),
}

pub struct JobDb {
    conn: Mutex<Connection>,
}

impl JobDb {
    pub fn open(path: &Path) -> Result<Self, JobDbError> {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let conn = Connection::open(path)?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        let _ = db.prune_hash_cache(64 * 1024, 50_000);
        Ok(db)
    }

    pub fn open_in_memory() -> Result<Self, JobDbError> {
        let conn = Connection::open_in_memory()?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        Ok(db)
    }

    fn init_schema(&self) -> Result<(), JobDbError> {
        let conn = self.conn.lock().unwrap();
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS cleanup_runs (
                id TEXT PRIMARY KEY,
                started_at TEXT NOT NULL,
                finished_at TEXT,
                status TEXT NOT NULL,
                drives_before_json TEXT NOT NULL,
                drives_after_json TEXT NOT NULL,
                drive_deltas_json TEXT NOT NULL,
                disclaimer TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS job_items (
                id TEXT PRIMARY KEY,
                run_id TEXT NOT NULL,
                seq INTEGER NOT NULL,
                item_type TEXT NOT NULL,
                target_id TEXT NOT NULL,
                display_name TEXT NOT NULL,
                path TEXT,
                trashed_path TEXT,
                drive_id TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                status TEXT NOT NULL,
                error_message TEXT,
                recoverable TEXT NOT NULL,
                expected_modified_at TEXT,
                expected_blake3 TEXT,
                updated_at TEXT NOT NULL,
                FOREIGN KEY(run_id) REFERENCES cleanup_runs(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS pinned_apps (
                app_id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                pinned_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS scan_snapshots (
                id TEXT PRIMARY KEY,
                created_at TEXT NOT NULL,
                root_path TEXT NOT NULL,
                root_paths_json TEXT,
                folder_sizes_json TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS file_hash_cache (
                path TEXT PRIMARY KEY,
                size_bytes INTEGER NOT NULL,
                modified_at TEXT,
                blake3_hash BLOB NOT NULL
            );
            ",
        )?;
        // Backwards-compatible migration for existing databases
        let _ = conn.execute("ALTER TABLE job_items ADD COLUMN trashed_path TEXT", []);
        let _ = conn.execute("ALTER TABLE job_items ADD COLUMN expected_modified_at TEXT", []);
        let _ = conn.execute("ALTER TABLE job_items ADD COLUMN expected_blake3 TEXT", []);
        let _ = conn.execute("ALTER TABLE scan_snapshots ADD COLUMN root_paths_json TEXT", []);
        Ok(())
    }

    pub fn insert_run(&self, run: &CleanupJobRecord) -> Result<(), JobDbError> {
        let conn = self.conn.lock().unwrap();
        let tx = conn.unchecked_transaction()?;
        tx.execute(
            "INSERT INTO cleanup_runs (id, started_at, finished_at, status, drives_before_json, drives_after_json, drive_deltas_json, disclaimer)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                run.run_id,
                run.started_at.to_rfc3339(),
                run.finished_at.map(|d| d.to_rfc3339()),
                serde_json::to_string(&run.status)?,
                serde_json::to_string(&run.drives_before)?,
                serde_json::to_string(&run.drives_after)?,
                serde_json::to_string(&run.drive_deltas)?,
                run.disclaimer,
            ],
        )?;

        {
            let mut stmt = tx.prepare(
                "INSERT INTO job_items (id, run_id, seq, item_type, target_id, display_name, path, trashed_path, drive_id, size_bytes, status, error_message, recoverable, expected_modified_at, expected_blake3, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
            )?;
            for (seq, item) in run.items.iter().enumerate() {
                stmt.execute(params![
                    item.id,
                    run.run_id,
                    seq as i64,
                    serde_json::to_string(&item.item_type)?,
                    item.target_id,
                    item.display_name,
                    item.path.as_ref().map(|p| p.to_string_lossy().to_string()),
                    item.trashed_path.as_ref().map(|p| p.to_string_lossy().to_string()),
                    item.drive_id,
                    item.size_bytes as i64,
                    serde_json::to_string(&item.status)?,
                    item.error_message,
                    serde_json::to_string(&item.recoverable)?,
                    item.expected_modified_at.map(|d| d.to_rfc3339()),
                    item.expected_blake3,
                    item.updated_at.to_rfc3339(),
                ])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn update_job_item_outcome(
        &self,
        item_id: &str,
        status: QueueItemStatus,
        error_message: Option<&str>,
        trashed_path: Option<&Path>,
    ) -> Result<(), JobDbError> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE job_items SET status = ?1, error_message = ?2, trashed_path = COALESCE(?3, trashed_path), updated_at = ?4 WHERE id = ?5",
            params![
                serde_json::to_string(&status)?,
                error_message,
                trashed_path.map(|p| p.to_string_lossy().to_string()),
                Utc::now().to_rfc3339(),
                item_id,
            ],
        )?;
        Ok(())
    }

    pub fn update_job_item_status(
        &self,
        item_id: &str,
        status: QueueItemStatus,
        error_message: Option<&str>,
    ) -> Result<(), JobDbError> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE job_items SET status = ?1, error_message = ?2, updated_at = ?3 WHERE id = ?4",
            params![
                serde_json::to_string(&status)?,
                error_message,
                Utc::now().to_rfc3339(),
                item_id,
            ],
        )?;
        Ok(())
    }

    pub fn update_job_item_trashed_path(
        &self,
        item_id: &str,
        trashed_path: Option<&Path>,
    ) -> Result<(), JobDbError> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE job_items SET trashed_path = ?1 WHERE id = ?2",
            params![
                trashed_path.map(|p| p.to_string_lossy().to_string()),
                item_id
            ],
        )?;
        Ok(())
    }

    pub fn finish_run(
        &self,
        run_id: &str,
        status: CleanupRunStatus,
        drives_after: &[DriveInfo],
        drive_deltas: &[DriveSpaceDelta],
    ) -> Result<(), JobDbError> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE cleanup_runs SET finished_at = ?1, status = ?2, drives_after_json = ?3, drive_deltas_json = ?4 WHERE id = ?5",
            params![
                Utc::now().to_rfc3339(),
                serde_json::to_string(&status)?,
                serde_json::to_string(drives_after)?,
                serde_json::to_string(drive_deltas)?,
                run_id,
            ],
        )?;
        Ok(())
    }

    pub fn get_run(&self, run_id: &str) -> Result<CleanupJobRecord, JobDbError> {
        let conn = self.conn.lock().unwrap();
        let row: Option<(String, String, Option<String>, String, String, String, String, String)> = conn
            .query_row(
                "SELECT id, started_at, finished_at, status, drives_before_json, drives_after_json, drive_deltas_json, disclaimer
                 FROM cleanup_runs WHERE id = ?1",
                params![run_id],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                        r.get(6)?,
                        r.get(7)?,
                    ))
                },
            )
            .optional()?;

        let Some((id, started_s, finished_s, status_s, db_s, da_s, dd_s, disclaimer)) = row else {
            return Err(JobDbError::RunNotFound(run_id.to_string()));
        };

        let items = Self::load_items_locked(&conn, &id)?;
        Ok(CleanupJobRecord {
            run_id: id,
            started_at: parse_dt(&started_s),
            finished_at: finished_s.as_deref().map(parse_dt),
            status: serde_json::from_str(&status_s)?,
            drives_before: serde_json::from_str(&db_s)?,
            drives_after: serde_json::from_str(&da_s)?,
            drive_deltas: serde_json::from_str(&dd_s)?,
            items,
            disclaimer,
        })
    }

    pub fn list_runs(&self) -> Result<Vec<CleanupJobRecord>, JobDbError> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, started_at, finished_at, status, drives_before_json, drives_after_json, drive_deltas_json, disclaimer
             FROM cleanup_runs ORDER BY started_at DESC LIMIT 100",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, String>(7)?,
            ))
        })?;

        let mut runs = Vec::new();
        for row in rows {
            let (id, started_s, finished_s, status_s, db_s, da_s, dd_s, disclaimer) = row?;
            let items = Self::load_items_locked(&conn, &id)?;
            runs.push(CleanupJobRecord {
                run_id: id,
                started_at: parse_dt(&started_s),
                finished_at: finished_s.as_deref().map(parse_dt),
                status: serde_json::from_str(&status_s)?,
                drives_before: serde_json::from_str(&db_s)?,
                drives_after: serde_json::from_str(&da_s)?,
                drive_deltas: serde_json::from_str(&dd_s)?,
                items,
                disclaimer,
            });
        }
        Ok(runs)
    }

    fn load_items_locked(conn: &Connection, run_id: &str) -> Result<Vec<JobItemRecord>, JobDbError> {
        let mut stmt = conn.prepare(
            "SELECT id, run_id, item_type, target_id, display_name, path, trashed_path, drive_id, size_bytes, status, error_message, recoverable, expected_modified_at, expected_blake3, updated_at
             FROM job_items WHERE run_id = ?1 ORDER BY seq ASC",
        )?;
        let rows = stmt.query_map(params![run_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, Option<String>>(5)?,
                r.get::<_, Option<String>>(6)?,
                r.get::<_, String>(7)?,
                r.get::<_, i64>(8)?,
                r.get::<_, String>(9)?,
                r.get::<_, Option<String>>(10)?,
                r.get::<_, String>(11)?,
                r.get::<_, Option<String>>(12)?,
                r.get::<_, Option<String>>(13)?,
                r.get::<_, String>(14)?,
            ))
        })?;

        let mut items = Vec::new();
        for row in rows {
            let (
                id,
                run_id,
                item_type_s,
                target_id,
                display_name,
                path_s,
                trashed_s,
                drive_id,
                size_bytes,
                status_s,
                error_message,
                rec_s,
                expected_modified_at_s,
                expected_blake3,
                updated_s,
            ) = row?;

            let item_type: PlanActionKind = serde_json::from_str(&item_type_s)?;
            let status: QueueItemStatus = serde_json::from_str(&status_s)?;
            let recoverable: Recoverability = serde_json::from_str(&rec_s)?;
            items.push(JobItemRecord {
                id,
                run_id,
                item_type,
                target_id,
                display_name,
                path: path_s.map(std::path::PathBuf::from),
                trashed_path: trashed_s.map(std::path::PathBuf::from),
                drive_id,
                size_bytes: size_bytes.max(0) as u64,
                status,
                error_message,
                recoverable,
                expected_modified_at: expected_modified_at_s.as_deref().map(parse_dt),
                expected_blake3,
                updated_at: parse_dt(&updated_s),
            });
        }
        Ok(items)
    }

    pub fn clear_history(&self) -> Result<(), JobDbError> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM job_items", [])?;
        conn.execute("DELETE FROM cleanup_runs", [])?;
        conn.execute("DELETE FROM scan_snapshots", [])?;
        conn.execute("DELETE FROM file_hash_cache", [])?;
        Ok(())
    }

    pub fn load_hash_cache(&self) -> Result<HashCacheMap, JobDbError> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT path, size_bytes, modified_at, blake3_hash FROM file_hash_cache",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, Vec<u8>>(3)?,
            ))
        })?;

        let mut map = HashCacheMap::new();
        for row in rows {
            let (path_s, size_i, mod_s, hash_vec) = row?;
            if hash_vec.len() == 32 {
                let mut arr = [0u8; 32];
                arr.copy_from_slice(&hash_vec);
                map.insert(
                    PathBuf::from(path_s),
                    CachedFileHash {
                        size_bytes: size_i.max(0) as u64,
                        modified_at: mod_s.as_deref().map(parse_dt),
                        full_blake3: arr,
                    },
                );
            }
        }
        Ok(map)
    }

    pub fn upsert_hash_cache(&self, entries: &[(PathBuf, CachedFileHash)]) -> Result<(), JobDbError> {
        if entries.is_empty() {
            return Ok(());
        }
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction()?;
        {
            let mut stmt = tx.prepare(
                "INSERT OR REPLACE INTO file_hash_cache (path, size_bytes, modified_at, blake3_hash)
                 VALUES (?1, ?2, ?3, ?4)",
            )?;
            for (path, entry) in entries {
                stmt.execute(params![
                    path.to_string_lossy().to_string(),
                    entry.size_bytes as i64,
                    entry.modified_at.map(|d| d.to_rfc3339()),
                    &entry.full_blake3[..],
                ])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    /// Prunes tiny or excessive entries from `file_hash_cache` and compacts the SQLite file.
    pub fn prune_hash_cache(&self, min_size_bytes: u64, max_rows: usize) -> Result<usize, JobDbError> {
        let conn = self.conn.lock().unwrap();
        let small_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM file_hash_cache WHERE size_bytes < ?1",
            params![min_size_bytes as i64],
            |r| r.get(0),
        )?;
        let total_count: i64 =
            conn.query_row("SELECT COUNT(*) FROM file_hash_cache", [], |r| r.get(0))?;

        if small_count == 0 && (total_count as usize) <= max_rows {
            return Ok(0);
        }

        let mut deleted = conn.execute(
            "DELETE FROM file_hash_cache WHERE size_bytes < ?1",
            params![min_size_bytes as i64],
        )?;

        let remaining: i64 =
            conn.query_row("SELECT COUNT(*) FROM file_hash_cache", [], |r| r.get(0))?;
        if (remaining as usize) > max_rows {
            deleted += conn.execute(
                "DELETE FROM file_hash_cache WHERE path NOT IN (
                    SELECT path FROM file_hash_cache ORDER BY size_bytes DESC LIMIT ?1
                 )",
                params![max_rows as i64],
            )?;
        }

        let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE); VACUUM;");
        Ok(deleted)
    }

    pub fn checkpoint_wal(&self) -> Result<(), JobDbError> {
        let conn = self.conn.lock().unwrap();
        conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
        Ok(())
    }

    pub fn set_app_pinned(&self, app_id: &str, name: &str, pinned: bool) -> Result<(), JobDbError> {
        let conn = self.conn.lock().unwrap();
        if pinned {
            conn.execute(
                "INSERT OR REPLACE INTO pinned_apps (app_id, name, pinned_at) VALUES (?1, ?2, ?3)",
                params![app_id, name, Utc::now().to_rfc3339()],
            )?;
        } else {
            conn.execute("DELETE FROM pinned_apps WHERE app_id = ?1", params![app_id])?;
        }
        Ok(())
    }

    pub fn list_pinned_app_ids(&self) -> Result<Vec<(String, String)>, JobDbError> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare("SELECT app_id, name FROM pinned_apps ORDER BY pinned_at DESC")?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn save_snapshot(&self, snap: &ScanSnapshot) -> Result<(), JobDbError> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT OR REPLACE INTO scan_snapshots (id, created_at, root_path, root_paths_json, folder_sizes_json) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                snap.id,
                snap.created_at.to_rfc3339(),
                snap.root_paths.first().map(|path| path.to_string_lossy().to_string()).unwrap_or_default(),
                serde_json::to_string(&snap.root_paths)?,
                serde_json::to_string(&snap.folder_sizes)?,
            ],
        )?;
        Ok(())
    }

    pub fn list_recent_snapshots(&self, limit: usize) -> Result<Vec<ScanSnapshot>, JobDbError> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, created_at, root_paths_json, folder_sizes_json FROM scan_snapshots ORDER BY created_at DESC LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit as i64], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, String>(3)?,
            ))
        })?;
        let mut out = Vec::new();
        for row in rows {
            let (id, created_s, roots_json, sizes_s) = row?;
            out.push(ScanSnapshot {
                id,
                created_at: parse_dt(&created_s),
                // Older rows only stored the first root, which cannot prove the full scope.
                // Keep that scope unknown so growth is never compared across uncertain roots.
                root_paths: roots_json
                    .map(|json| serde_json::from_str(&json))
                    .transpose()?
                    .unwrap_or_default(),
                folder_sizes: serde_json::from_str(&sizes_s)?,
            });
        }
        Ok(out)
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<(), JobDbError> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value_json) VALUES ('app_settings', ?1)",
            params![serde_json::to_string(settings)?],
        )?;
        Ok(())
    }

    pub fn load_settings(&self) -> Result<AppSettings, JobDbError> {
        let conn = self.conn.lock().unwrap();
        let val: Option<String> = conn
            .query_row(
                "SELECT value_json FROM settings WHERE key = 'app_settings'",
                [],
                |r| r.get(0),
            )
            .optional()?;
        match val {
            Some(s) => Ok(serde_json::from_str(&s)?),
            None => Ok(AppSettings::default()),
        }
    }
}

fn parse_dt(s: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(s)
        .map(|d| d.with_timezone(&Utc))
        .unwrap_or_else(|_| Utc::now())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_existing_job_items_with_snapshot_columns() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE job_items (
                id TEXT PRIMARY KEY, run_id TEXT NOT NULL, seq INTEGER NOT NULL,
                item_type TEXT NOT NULL, target_id TEXT NOT NULL, display_name TEXT NOT NULL,
                path TEXT, drive_id TEXT NOT NULL, size_bytes INTEGER NOT NULL,
                status TEXT NOT NULL, error_message TEXT, recoverable TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );",
        )
        .unwrap();
        let db = JobDb {
            conn: Mutex::new(conn),
        };

        db.init_schema().unwrap();
        let conn = db.conn.lock().unwrap();
        let mut stmt = conn.prepare("PRAGMA table_info(job_items)").unwrap();
        let column_names = stmt
            .query_map([], |row| row.get::<_, String>(1))
            .unwrap()
            .map(Result::unwrap)
            .collect::<Vec<_>>();

        assert!(column_names.iter().any(|name| name == "trashed_path"));
        assert!(column_names
            .iter()
            .any(|name| name == "expected_modified_at"));
        assert!(column_names.iter().any(|name| name == "expected_blake3"));
    }

    #[test]
    fn migrates_legacy_scan_scope_as_unknown_and_round_trips_all_new_roots() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE scan_snapshots (
                id TEXT PRIMARY KEY,
                created_at TEXT NOT NULL,
                root_path TEXT NOT NULL,
                folder_sizes_json TEXT NOT NULL
            );
            INSERT INTO scan_snapshots (id, created_at, root_path, folder_sizes_json)
            VALUES ('legacy', '2026-12-23T12:00:00Z', '/Users/demo', '[]');",
        )
        .unwrap();
        let db = JobDb {
            conn: Mutex::new(conn),
        };

        db.init_schema().unwrap();
        let legacy = db.list_recent_snapshots(1).unwrap().remove(0);
        assert_eq!(legacy.id, "legacy");
        assert!(legacy.root_paths.is_empty());

        let all_roots = vec![PathBuf::from("/Users/demo/Photos"), PathBuf::from("/Volumes/Archive")];
        db.save_snapshot(&ScanSnapshot {
            id: "new".into(),
            created_at: Utc::now(),
            root_paths: all_roots.clone(),
            folder_sizes: vec![(PathBuf::from("/Users/demo/Photos"), 123)],
        })
        .unwrap();

        let saved = db
            .list_recent_snapshots(2)
            .unwrap()
            .into_iter()
            .find(|snapshot| snapshot.id == "new")
            .unwrap();
        assert_eq!(saved.root_paths, all_roots);
    }

    #[test]
    fn hash_cache_persists_and_clears() {
        let db = JobDb::open_in_memory().unwrap();
        let path = PathBuf::from("/tmp/sample.bin");
        let hash = [42u8; 32];
        db.upsert_hash_cache(&[(
            path.clone(),
            CachedFileHash {
                size_bytes: 1234,
                modified_at: None,
                full_blake3: hash,
            },
        )])
        .unwrap();

        let loaded = db.load_hash_cache().unwrap();
        assert_eq!(loaded.get(&path).unwrap().full_blake3, hash);
        assert_eq!(loaded.get(&path).unwrap().size_bytes, 1234);

        db.clear_history().unwrap();
        assert!(db.load_hash_cache().unwrap().is_empty());
    }

    #[test]
    fn prune_hash_cache_removes_small_and_excess_rows() {
        let db = JobDb::open_in_memory().unwrap();
        let entries = vec![
            (
                PathBuf::from("/tmp/tiny.webp"),
                CachedFileHash {
                    size_bytes: 12_000,
                    modified_at: None,
                    full_blake3: [1u8; 32],
                },
            ),
            (
                PathBuf::from("/tmp/mid.bin"),
                CachedFileHash {
                    size_bytes: 100_000,
                    modified_at: None,
                    full_blake3: [2u8; 32],
                },
            ),
            (
                PathBuf::from("/tmp/large.iso"),
                CachedFileHash {
                    size_bytes: 500_000,
                    modified_at: None,
                    full_blake3: [3u8; 32],
                },
            ),
        ];
        db.upsert_hash_cache(&entries).unwrap();
        let deleted = db.prune_hash_cache(64 * 1024, 1).unwrap();
        assert_eq!(deleted, 2);
        let remaining = db.load_hash_cache().unwrap();
        assert_eq!(remaining.len(), 1);
        assert!(remaining.contains_key(&PathBuf::from("/tmp/large.iso")));
    }
}
