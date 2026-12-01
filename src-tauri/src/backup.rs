//! Respaldos de la base de datos: copia completa y consistente con `VACUUM INTO`.
//! Se guardan en la carpeta de datos de la app y, si se configuró, en una segunda
//! carpeta (memoria USB, OneDrive, etc.).

use rusqlite::Connection;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const KEEP: usize = 60;
const PREFIX: &str = "devpos-";

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BackupResult {
    pub path: String,
    pub extra_path: Option<String>,
    pub extra_error: Option<String>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub path: String,
    pub modified_at: i64,
}

pub fn dir(data_dir: &Path) -> PathBuf {
    data_dir.join("backups")
}

pub fn run(conn: &Connection, data_dir: &Path, extra_dir: Option<&str>) -> Result<BackupResult, String> {
    let dir = dir(data_dir);
    fs::create_dir_all(&dir).map_err(|e| format!("BACKUP: {e}"))?;
    let name = format!("{PREFIX}{}.db", chrono::Local::now().format("%Y%m%d-%H%M%S"));
    let path = dir.join(&name);
    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("BACKUP: {e}"))?;
    }
    conn.execute("VACUUM INTO ?1", [path.to_string_lossy().to_string()])
        .map_err(|e| format!("BACKUP: {e}"))?;
    prune(&dir);

    let (mut extra_path, mut extra_error) = (None, None);
    if let Some(extra) = extra_dir.map(str::trim).filter(|s| !s.is_empty()) {
        let target_dir = PathBuf::from(extra);
        let copy = fs::create_dir_all(&target_dir).and_then(|_| fs::copy(&path, target_dir.join(&name)));
        match copy {
            Ok(_) => {
                prune(&target_dir);
                extra_path = Some(target_dir.join(&name).to_string_lossy().to_string());
            }
            Err(e) => extra_error = Some(format!("{extra}: {e}")),
        }
    }
    Ok(BackupResult { path: path.to_string_lossy().to_string(), extra_path, extra_error })
}

fn backups_in(dir: &Path) -> Vec<PathBuf> {
    let mut files: Vec<PathBuf> = fs::read_dir(dir)
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .map(|e| e.path())
                .filter(|p| {
                    p.file_name()
                        .and_then(|n| n.to_str())
                        .map(|n| n.starts_with(PREFIX) && n.ends_with(".db"))
                        .unwrap_or(false)
                })
                .collect()
        })
        .unwrap_or_default();
    // El nombre lleva la fecha (AAAAMMDD-HHMMSS), así que el orden alfabético es cronológico.
    files.sort();
    files
}

fn prune(dir: &Path) {
    let files = backups_in(dir);
    if files.len() > KEEP {
        for f in &files[..files.len() - KEEP] {
            let _ = fs::remove_file(f);
        }
    }
}

pub fn latest(data_dir: &Path) -> Option<BackupInfo> {
    let path = backups_in(&dir(data_dir)).pop()?;
    let modified_at = fs::metadata(&path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    Some(BackupInfo { path: path.to_string_lossy().to_string(), modified_at })
}
