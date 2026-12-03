mod backup;
mod db;
mod printer;
mod telegram;

use db::Res;
use rusqlite::Connection;
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_autostart::ManagerExt;

struct AppState {
    db: Mutex<Connection>,
    data_dir: PathBuf,
    /// Solo se cierra la ventana cuando el dueño lo autoriza con su PIN.
    allow_exit: AtomicBool,
}

impl AppState {
    fn conn(&self) -> MutexGuard<'_, Connection> {
        // Si un comando anterior falló a medias, la conexión sigue siendo válida.
        self.db.lock().unwrap_or_else(|p| p.into_inner())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Bootstrap {
    kv: HashMap<String, Value>,
    open_shift: Option<db::Shift>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ClosedShift {
    shift: db::Shift,
    backup: Option<backup::BackupResult>,
    backup_error: Option<String>,
}

#[tauri::command]
fn bootstrap(state: State<AppState>) -> Res<Bootstrap> {
    let conn = state.conn();
    Ok(Bootstrap { kv: db::kv_all(&conn)?, open_shift: db::open_shift_row(&conn)? })
}

#[tauri::command]
fn kv_set(state: State<AppState>, key: String, value: String) -> Res<()> {
    db::kv_set(&state.conn(), &key, &value)
}

#[tauri::command]
fn open_shift(state: State<AppState>, start_cash: i64) -> Res<db::Shift> {
    db::open_shift(&mut state.conn(), start_cash)
}

#[tauri::command]
fn close_shift(
    state: State<AppState>,
    shift_id: i64,
    counted_cash: i64,
    expected_cash: i64,
    summary: Value,
    extra_backup_dir: Option<String>,
) -> Res<ClosedShift> {
    let mut conn = state.conn();
    let shift = db::close_shift(&mut conn, shift_id, counted_cash, expected_cash, &summary)?;
    // El turno ya quedó cerrado; si el respaldo falla se avisa pero no se deshace el cierre.
    let (backup, backup_error) = match backup::run(&conn, &state.data_dir, extra_backup_dir.as_deref()) {
        Ok(b) => (Some(b), None),
        Err(e) => (None, Some(e)),
    };
    Ok(ClosedShift { shift, backup, backup_error })
}

#[tauri::command]
fn create_order(state: State<AppState>, order: db::NewOrder) -> Res<db::Order> {
    db::create_order(&mut state.conn(), &order)
}

#[tauri::command]
fn void_order(state: State<AppState>, uuid: String, reason: String) -> Res<db::Order> {
    db::void_order(&mut state.conn(), &uuid, &reason)
}

#[tauri::command]
fn add_event(state: State<AppState>, kind: String, data: Option<Value>) -> Res<()> {
    db::add_event(&state.conn(), &kind, data.as_ref())
}

#[tauri::command]
fn shift_data(state: State<AppState>, shift_id: i64) -> Res<db::ShiftData> {
    db::shift_data(&state.conn(), shift_id)
}

#[tauri::command]
fn list_shifts(state: State<AppState>, limit: i64) -> Res<Vec<db::Shift>> {
    db::list_shifts(&state.conn(), limit)
}

#[tauri::command]
fn orders_between(state: State<AppState>, from: i64, to: i64) -> Res<Vec<db::Order>> {
    db::orders_between(&state.conn(), from, to)
}

#[tauri::command]
fn backup_now(state: State<AppState>, extra_backup_dir: Option<String>) -> Res<backup::BackupResult> {
    let conn = state.conn();
    backup::run(&conn, &state.data_dir, extra_backup_dir.as_deref())
}

#[tauri::command]
fn last_backup(state: State<AppState>) -> Option<backup::BackupInfo> {
    backup::latest(&state.data_dir)
}

#[tauri::command]
fn data_dir(state: State<AppState>) -> String {
    state.data_dir.to_string_lossy().to_string()
}

#[tauri::command]
async fn list_printers() -> Res<Vec<printer::PrinterInfo>> {
    tauri::async_runtime::spawn_blocking(printer::list)
        .await
        .map_err(|e| format!("PRINTER_LIST: {e}"))?
}

#[tauri::command]
async fn print_raw(target: printer::Target, bytes: Vec<u8>) -> Res<()> {
    tauri::async_runtime::spawn_blocking(move || printer::print(&target, &bytes))
        .await
        .map_err(|e| format!("PRINT_FAILED: {e}"))?
}

#[tauri::command]
async fn telegram_send(token: String, chat_id: String, text: String) -> Res<()> {
    tauri::async_runtime::spawn_blocking(move || telegram::send(&token, &chat_id, &text))
        .await
        .map_err(|e| format!("TG_FAILED: {e}"))?
}

#[tauri::command]
async fn telegram_find_chat(token: String) -> Res<Option<telegram::Chat>> {
    tauri::async_runtime::spawn_blocking(move || telegram::find_chat(&token))
        .await
        .map_err(|e| format!("TG_FAILED: {e}"))?
}

#[tauri::command]
fn save_export(app: AppHandle, name: String, content: String) -> Res<String> {
    let safe: String = name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || "-_.".contains(c) { c } else { '_' })
        .collect();
    let dir = app
        .path()
        .document_dir()
        .map_err(|e| format!("EXPORT: {e}"))?
        .join("DevPos");
    std::fs::create_dir_all(&dir).map_err(|e| format!("EXPORT: {e}"))?;
    let path = dir.join(safe);
    std::fs::write(&path, content).map_err(|e| format!("EXPORT: {e}"))?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn get_autostart(app: AppHandle) -> Res<bool> {
    app.autolaunch().is_enabled().map_err(|e| format!("AUTOSTART: {e}"))
}

#[tauri::command]
fn set_autostart(app: AppHandle, on: bool) -> Res<()> {
    let al = app.autolaunch();
    let result = if on { al.enable() } else { al.disable() };
    result.map_err(|e| format!("AUTOSTART: {e}"))
}

#[tauri::command]
fn set_fullscreen(window: WebviewWindow, on: bool) -> Res<()> {
    window.set_fullscreen(on).map_err(|e| format!("WINDOW: {e}"))
}

#[tauri::command]
fn quit_app(app: AppHandle, state: State<AppState>) {
    state.allow_exit.store(true, Ordering::SeqCst);
    {
        let conn = state.conn();
        let _ = conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()));
    }
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Debe ir primero: si el POS ya está abierto, solo se enfoca esa ventana.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let conn = db::open(&data_dir.join("devpos.db"))
                .map_err(|e| format!("No se pudo abrir la base de datos: {e}"))?;
            // Respaldo automático al arrancar si el último tiene más de 20 horas.
            let stale = backup::latest(&data_dir)
                .map(|b| db::now_ms() - b.modified_at > 20 * 3600 * 1000)
                .unwrap_or(true);
            if stale {
                let _ = backup::run(&conn, &data_dir, None);
            }
            app.manage(AppState {
                db: Mutex::new(conn),
                data_dir,
                allow_exit: AtomicBool::new(false),
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let allowed = window
                    .try_state::<AppState>()
                    .map(|s| s.allow_exit.load(Ordering::SeqCst))
                    .unwrap_or(true);
                if !allowed {
                    api.prevent_close();
                    let _ = window.emit("close-requested", ());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            bootstrap,
            kv_set,
            open_shift,
            close_shift,
            create_order,
            void_order,
            add_event,
            shift_data,
            list_shifts,
            orders_between,
            backup_now,
            last_backup,
            data_dir,
            list_printers,
            print_raw,
            telegram_send,
            telegram_find_chat,
            save_export,
            get_autostart,
            set_autostart,
            set_fullscreen,
            quit_app
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar DevPos");
}
