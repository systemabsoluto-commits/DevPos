//! Base de datos local (SQLite). Todo lo que tiene que ver con dinero se valida aquí
//! antes de guardarse, y cada venta se guarda en una sola transacción.

use rusqlite::{params, Connection, OptionalExtension, ToSql};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

pub type Res<T> = Result<T, String>;

pub fn db_err(e: rusqlite::Error) -> String {
    format!("DB: {e}")
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

const MIGRATIONS: &[&str] = &[
    // v1
    r#"
    CREATE TABLE kv (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
    );
    CREATE TABLE shifts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        opened_at INTEGER NOT NULL,
        closed_at INTEGER,
        start_cash INTEGER NOT NULL CHECK (start_cash >= 0),
        counted_cash INTEGER,
        expected_cash INTEGER,
        summary TEXT
    );
    -- Solo puede haber un turno abierto a la vez.
    CREATE UNIQUE INDEX shifts_one_open ON shifts ((closed_at IS NULL)) WHERE closed_at IS NULL;
    CREATE TABLE orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        uuid TEXT NOT NULL UNIQUE,
        shift_id INTEGER NOT NULL REFERENCES shifts(id),
        number INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        customer TEXT NOT NULL DEFAULT '',
        method TEXT NOT NULL CHECK (method IN ('cash', 'card')),
        subtotal INTEGER NOT NULL,
        discount INTEGER NOT NULL,
        tax INTEGER NOT NULL,
        tip INTEGER NOT NULL,
        total INTEGER NOT NULL,
        tendered INTEGER NOT NULL,
        change_due INTEGER NOT NULL,
        tax_rate REAL NOT NULL,
        discount_info TEXT,
        voided_at INTEGER,
        void_reason TEXT,
        UNIQUE (shift_id, number)
    );
    CREATE INDEX orders_created_at ON orders (created_at);
    CREATE TABLE order_lines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL REFERENCES orders(id),
        pos INTEGER NOT NULL,
        item_id TEXT NOT NULL,
        name TEXT NOT NULL,
        qty INTEGER NOT NULL CHECK (qty > 0),
        base_price INTEGER NOT NULL CHECK (base_price >= 0),
        mods TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX order_lines_order ON order_lines (order_id);
    CREATE TABLE events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shift_id INTEGER REFERENCES shifts(id),
        ts INTEGER NOT NULL,
        type TEXT NOT NULL,
        data TEXT
    );
    CREATE INDEX events_shift ON events (shift_id);
    "#,
];

pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    let mut conn = Connection::open(path)?;
    // WAL + synchronous=FULL: una venta confirmada sobrevive a un apagón.
    let _mode: String = conn.query_row("PRAGMA journal_mode = WAL", [], |r| r.get(0))?;
    conn.execute_batch(
        "PRAGMA synchronous = FULL;
         PRAGMA foreign_keys = ON;
         PRAGMA busy_timeout = 5000;",
    )?;
    migrate(&mut conn)?;
    Ok(conn)
}

fn migrate(conn: &mut Connection) -> rusqlite::Result<()> {
    let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    for (i, sql) in MIGRATIONS.iter().enumerate() {
        let v = i as i64 + 1;
        if v > version {
            let tx = conn.transaction()?;
            tx.execute_batch(sql)?;
            tx.execute_batch(&format!("PRAGMA user_version = {v}"))?;
            tx.commit()?;
        }
    }
    Ok(())
}

// ---------- tipos ----------

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Mod {
    #[serde(default)]
    pub g: String,
    pub name: String,
    pub price: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Line {
    pub item_id: String,
    pub name: String,
    pub qty: i64,
    pub base: i64,
    #[serde(default)]
    pub mods: Vec<Mod>,
    #[serde(default)]
    pub note: String,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NewOrder {
    pub uuid: String,
    pub shift_id: i64,
    #[serde(default)]
    pub customer: String,
    pub method: String,
    pub lines: Vec<Line>,
    pub subtotal: i64,
    pub discount: i64,
    pub tax: i64,
    pub tip: i64,
    pub total: i64,
    pub tendered: i64,
    pub change: i64,
    pub tax_rate: f64,
    #[serde(default)]
    pub discount_info: Option<Value>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Order {
    pub uuid: String,
    pub shift_id: i64,
    pub number: i64,
    pub created_at: i64,
    pub customer: String,
    pub method: String,
    pub lines: Vec<Line>,
    pub subtotal: i64,
    pub discount: i64,
    pub tax: i64,
    pub tip: i64,
    pub total: i64,
    pub tendered: i64,
    pub change: i64,
    pub tax_rate: f64,
    pub discount_info: Option<Value>,
    pub voided_at: Option<i64>,
    pub void_reason: Option<String>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Shift {
    pub id: i64,
    pub opened_at: i64,
    pub closed_at: Option<i64>,
    pub start_cash: i64,
    pub counted_cash: Option<i64>,
    pub expected_cash: Option<i64>,
    pub summary: Option<Value>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    pub id: i64,
    pub shift_id: Option<i64>,
    pub ts: i64,
    #[serde(rename = "type")]
    pub kind: String,
    pub data: Option<Value>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ShiftData {
    pub shift: Option<Shift>,
    pub orders: Vec<Order>,
    pub events: Vec<Event>,
}

fn json_opt(s: Option<String>) -> Option<Value> {
    s.and_then(|s| serde_json::from_str(&s).ok())
}

// ---------- kv (ajustes, menú, orden en curso) ----------

pub fn kv_all(conn: &Connection) -> Res<HashMap<String, Value>> {
    let mut stmt = conn.prepare("SELECT key, value FROM kv").map_err(db_err)?;
    let rows = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(db_err)?;
    let mut out = HashMap::new();
    for row in rows {
        let (k, v) = row.map_err(db_err)?;
        out.insert(k, serde_json::from_str(&v).unwrap_or(Value::Null));
    }
    Ok(out)
}

pub fn kv_set(conn: &Connection, key: &str, value: &str) -> Res<()> {
    serde_json::from_str::<Value>(value).map_err(|e| format!("BAD_JSON: {e}"))?;
    conn.execute(
        "INSERT INTO kv (key, value, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        params![key, value, now_ms()],
    )
    .map_err(db_err)?;
    Ok(())
}

// ---------- turnos ----------

const SHIFT_COLS: &str = "id, opened_at, closed_at, start_cash, counted_cash, expected_cash, summary";

fn row_shift(r: &rusqlite::Row) -> rusqlite::Result<Shift> {
    Ok(Shift {
        id: r.get(0)?,
        opened_at: r.get(1)?,
        closed_at: r.get(2)?,
        start_cash: r.get(3)?,
        counted_cash: r.get(4)?,
        expected_cash: r.get(5)?,
        summary: json_opt(r.get(6)?),
    })
}

pub fn shift_by_id(conn: &Connection, id: i64) -> Res<Option<Shift>> {
    conn.query_row(&format!("SELECT {SHIFT_COLS} FROM shifts WHERE id = ?1"), [id], row_shift)
        .optional()
        .map_err(db_err)
}

pub fn open_shift_row(conn: &Connection) -> Res<Option<Shift>> {
    conn.query_row(
        &format!("SELECT {SHIFT_COLS} FROM shifts WHERE closed_at IS NULL ORDER BY id DESC LIMIT 1"),
        [],
        row_shift,
    )
    .optional()
    .map_err(db_err)
}

pub fn list_shifts(conn: &Connection, limit: i64) -> Res<Vec<Shift>> {
    let mut stmt = conn
        .prepare(&format!("SELECT {SHIFT_COLS} FROM shifts ORDER BY id DESC LIMIT ?1"))
        .map_err(db_err)?;
    let rows = stmt.query_map([limit.clamp(1, 1000)], row_shift).map_err(db_err)?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(db_err)
}

pub fn open_shift(conn: &mut Connection, start_cash: i64) -> Res<Shift> {
    if start_cash < 0 {
        return Err("INVALID: start cash".into());
    }
    let tx = conn.transaction().map_err(db_err)?;
    if open_shift_row(&tx)?.is_some() {
        return Err("SHIFT_ALREADY_OPEN: ya hay un turno abierto".into());
    }
    tx.execute(
        "INSERT INTO shifts (opened_at, start_cash) VALUES (?1, ?2)",
        params![now_ms(), start_cash],
    )
    .map_err(db_err)?;
    let id = tx.last_insert_rowid();
    tx.commit().map_err(db_err)?;
    shift_by_id(conn, id)?.ok_or_else(|| "DB: turno no encontrado".into())
}

pub fn close_shift(
    conn: &mut Connection,
    shift_id: i64,
    counted_cash: i64,
    expected_cash: i64,
    summary: &Value,
) -> Res<Shift> {
    if counted_cash < 0 {
        return Err("INVALID: counted cash".into());
    }
    let changed = conn
        .execute(
            "UPDATE shifts SET closed_at = ?1, counted_cash = ?2, expected_cash = ?3, summary = ?4
             WHERE id = ?5 AND closed_at IS NULL",
            params![now_ms(), counted_cash, expected_cash, summary.to_string(), shift_id],
        )
        .map_err(db_err)?;
    if changed != 1 {
        return Err("SHIFT_CLOSED: el turno ya estaba cerrado".into());
    }
    shift_by_id(conn, shift_id)?.ok_or_else(|| "DB: turno no encontrado".into())
}

// ---------- órdenes ----------

pub fn validate(o: &NewOrder) -> Res<()> {
    let bad = |m: &str| Err(format!("INVALID_ORDER: {m}"));
    if o.uuid.trim().is_empty() {
        return bad("uuid");
    }
    if o.method != "cash" && o.method != "card" {
        return bad("method");
    }
    if o.lines.is_empty() {
        return bad("sin productos");
    }
    let mut sub: i64 = 0;
    for l in &o.lines {
        if l.qty < 1 || l.base < 0 || l.mods.iter().any(|m| m.price < 0) {
            return bad("renglón");
        }
        let unit = l.base + l.mods.iter().map(|m| m.price).sum::<i64>();
        sub += unit * l.qty;
    }
    if sub != o.subtotal {
        return bad("subtotal no cuadra");
    }
    if o.discount < 0 || o.discount > o.subtotal || o.tax < 0 || o.tip < 0 {
        return bad("montos");
    }
    if o.total != o.subtotal - o.discount + o.tax {
        return bad("total no cuadra");
    }
    let due = o.total + o.tip;
    if o.method == "cash" {
        if o.tendered < due || o.change != o.tendered - due {
            return bad("efectivo");
        }
    } else if o.tendered != due || o.change != 0 {
        return bad("tarjeta");
    }
    if !(0.0..=100.0).contains(&o.tax_rate) {
        return bad("tax");
    }
    Ok(())
}

const ORDER_COLS: &str = "id, uuid, shift_id, number, created_at, customer, method, subtotal, discount, tax, tip, total, tendered, change_due, tax_rate, discount_info, voided_at, void_reason";

fn read_orders(conn: &Connection, where_sql: &str, args: &[&dyn ToSql]) -> Res<Vec<Order>> {
    let mut stmt = conn
        .prepare(&format!("SELECT {ORDER_COLS} FROM orders WHERE {where_sql} ORDER BY created_at, id"))
        .map_err(db_err)?;
    let rows = stmt
        .query_map(args, |r| {
            Ok((
                r.get::<_, i64>(0)?,
                Order {
                    uuid: r.get(1)?,
                    shift_id: r.get(2)?,
                    number: r.get(3)?,
                    created_at: r.get(4)?,
                    customer: r.get(5)?,
                    method: r.get(6)?,
                    lines: Vec::new(),
                    subtotal: r.get(7)?,
                    discount: r.get(8)?,
                    tax: r.get(9)?,
                    tip: r.get(10)?,
                    total: r.get(11)?,
                    tendered: r.get(12)?,
                    change: r.get(13)?,
                    tax_rate: r.get(14)?,
                    discount_info: json_opt(r.get(15)?),
                    voided_at: r.get(16)?,
                    void_reason: r.get(17)?,
                },
            ))
        })
        .map_err(db_err)?;
    let mut orders = rows.collect::<rusqlite::Result<Vec<_>>>().map_err(db_err)?;

    let mut lstmt = conn
        .prepare("SELECT item_id, name, qty, base_price, mods, note FROM order_lines WHERE order_id = ?1 ORDER BY pos")
        .map_err(db_err)?;
    for (id, order) in orders.iter_mut() {
        let lines = lstmt
            .query_map([*id], |r| {
                let mods: String = r.get(4)?;
                Ok(Line {
                    item_id: r.get(0)?,
                    name: r.get(1)?,
                    qty: r.get(2)?,
                    base: r.get(3)?,
                    mods: serde_json::from_str(&mods).unwrap_or_default(),
                    note: r.get(5)?,
                })
            })
            .map_err(db_err)?;
        order.lines = lines.collect::<rusqlite::Result<Vec<_>>>().map_err(db_err)?;
    }
    Ok(orders.into_iter().map(|(_, o)| o).collect())
}

fn order_by_uuid(conn: &Connection, uuid: &str) -> Res<Option<Order>> {
    Ok(read_orders(conn, "uuid = ?1", &[&uuid as &dyn ToSql])?.into_iter().next())
}

pub fn create_order(conn: &mut Connection, o: &NewOrder) -> Res<Order> {
    validate(o)?;
    let tx = conn.transaction().map_err(db_err)?;
    // Idempotente: si la misma orden llega dos veces (doble toque, reintento) no se duplica.
    if let Some(existing) = order_by_uuid(&tx, &o.uuid)? {
        return Ok(existing);
    }
    let open: Option<Option<i64>> = tx
        .query_row("SELECT closed_at FROM shifts WHERE id = ?1", [o.shift_id], |r| r.get(0))
        .optional()
        .map_err(db_err)?;
    match open {
        Some(None) => {}
        _ => return Err("SHIFT_CLOSED: no hay turno abierto".into()),
    }
    let number: i64 = tx
        .query_row(
            "SELECT COALESCE(MAX(number), 0) + 1 FROM orders WHERE shift_id = ?1",
            [o.shift_id],
            |r| r.get(0),
        )
        .map_err(db_err)?;
    tx.execute(
        "INSERT INTO orders (uuid, shift_id, number, created_at, customer, method, subtotal, discount, tax, tip, total, tendered, change_due, tax_rate, discount_info)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
        params![
            o.uuid,
            o.shift_id,
            number,
            now_ms(),
            o.customer.trim(),
            o.method,
            o.subtotal,
            o.discount,
            o.tax,
            o.tip,
            o.total,
            o.tendered,
            o.change,
            o.tax_rate,
            o.discount_info.as_ref().map(|v| v.to_string()),
        ],
    )
    .map_err(db_err)?;
    let order_id = tx.last_insert_rowid();
    for (pos, l) in o.lines.iter().enumerate() {
        let mods = serde_json::to_string(&l.mods).map_err(|e| format!("BAD_JSON: {e}"))?;
        tx.execute(
            "INSERT INTO order_lines (order_id, pos, item_id, name, qty, base_price, mods, note) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![order_id, pos as i64, l.item_id, l.name, l.qty, l.base, mods, l.note.trim()],
        )
        .map_err(db_err)?;
    }
    tx.commit().map_err(db_err)?;
    order_by_uuid(conn, &o.uuid)?.ok_or_else(|| "DB: orden no encontrada".into())
}

pub fn void_order(conn: &mut Connection, uuid: &str, reason: &str) -> Res<Order> {
    let tx = conn.transaction().map_err(db_err)?;
    let order = order_by_uuid(&tx, uuid)?.ok_or_else(|| "NOT_FOUND: orden".to_string())?;
    let closed: Option<i64> = tx
        .query_row("SELECT closed_at FROM shifts WHERE id = ?1", [order.shift_id], |r| r.get(0))
        .map_err(db_err)?;
    if closed.is_some() {
        return Err("SHIFT_CLOSED: el turno de esta orden ya se cerró".into());
    }
    if order.voided_at.is_none() {
        let ts = now_ms();
        tx.execute(
            "UPDATE orders SET voided_at = ?1, void_reason = ?2 WHERE uuid = ?3",
            params![ts, reason.trim(), uuid],
        )
        .map_err(db_err)?;
        let data = serde_json::json!({ "uuid": uuid, "number": order.number, "reason": reason.trim() });
        tx.execute(
            "INSERT INTO events (shift_id, ts, type, data) VALUES (?1, ?2, 'void', ?3)",
            params![order.shift_id, ts, data.to_string()],
        )
        .map_err(db_err)?;
    }
    tx.commit().map_err(db_err)?;
    order_by_uuid(conn, uuid)?.ok_or_else(|| "DB: orden no encontrada".into())
}

pub fn add_event(conn: &Connection, kind: &str, data: Option<&Value>) -> Res<()> {
    let shift_id = open_shift_row(conn)?.map(|s| s.id);
    conn.execute(
        "INSERT INTO events (shift_id, ts, type, data) VALUES (?1, ?2, ?3, ?4)",
        params![shift_id, now_ms(), kind, data.map(|v| v.to_string())],
    )
    .map_err(db_err)?;
    Ok(())
}

pub fn shift_data(conn: &Connection, shift_id: i64) -> Res<ShiftData> {
    let shift = shift_by_id(conn, shift_id)?;
    let orders = read_orders(conn, "shift_id = ?1", &[&shift_id as &dyn ToSql])?;
    let mut stmt = conn
        .prepare("SELECT id, shift_id, ts, type, data FROM events WHERE shift_id = ?1 ORDER BY id")
        .map_err(db_err)?;
    let events = stmt
        .query_map([shift_id], |r| {
            Ok(Event {
                id: r.get(0)?,
                shift_id: r.get(1)?,
                ts: r.get(2)?,
                kind: r.get(3)?,
                data: json_opt(r.get(4)?),
            })
        })
        .map_err(db_err)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(db_err)?;
    Ok(ShiftData { shift, orders, events })
}

pub fn orders_between(conn: &Connection, from: i64, to: i64) -> Res<Vec<Order>> {
    read_orders(conn, "created_at >= ?1 AND created_at < ?2", &[&from as &dyn ToSql, &to as &dyn ToSql])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mem() -> Connection {
        let mut c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        migrate(&mut c).unwrap();
        c
    }

    fn new_order(uuid: &str, shift_id: i64) -> NewOrder {
        NewOrder {
            uuid: uuid.into(),
            shift_id,
            customer: " Ana ".into(),
            method: "cash".into(),
            lines: vec![Line {
                item_id: "a".into(),
                name: "Burrito".into(),
                qty: 2,
                base: 1200,
                mods: vec![Mod { g: "Extra".into(), name: "Queso".into(), price: 150 }],
                note: String::new(),
            }],
            subtotal: 2700,
            discount: 0,
            tax: 259,
            tip: 0,
            total: 2959,
            tendered: 3000,
            change: 41,
            tax_rate: 9.583,
            discount_info: None,
        }
    }

    #[test]
    fn full_shift_cycle() {
        let mut c = mem();
        let s = open_shift(&mut c, 10000).unwrap();
        assert!(open_shift(&mut c, 0).is_err(), "solo un turno abierto");

        let o1 = create_order(&mut c, &new_order("u1", s.id)).unwrap();
        let o2 = create_order(&mut c, &new_order("u2", s.id)).unwrap();
        assert_eq!((o1.number, o2.number), (1, 2));
        assert_eq!(o1.customer, "Ana");
        assert_eq!(o1.lines[0].mods[0].name, "Queso");

        let again = create_order(&mut c, &new_order("u1", s.id)).unwrap();
        assert_eq!(again.number, 1, "idempotente por uuid");
        assert_eq!(shift_data(&c, s.id).unwrap().orders.len(), 2);

        let v = void_order(&mut c, "u2", "error").unwrap();
        assert!(v.voided_at.is_some());
        assert_eq!(shift_data(&c, s.id).unwrap().events.len(), 1);

        close_shift(&mut c, s.id, 12900, 12959, &serde_json::json!({"n": 1})).unwrap();
        assert!(close_shift(&mut c, s.id, 0, 0, &Value::Null).is_err());
        assert!(create_order(&mut c, &new_order("u3", s.id)).is_err(), "turno cerrado");
        assert!(void_order(&mut c, "u1", "x").is_err(), "no se anula en turno cerrado");

        let s2 = open_shift(&mut c, 5000).unwrap();
        assert_eq!(create_order(&mut c, &new_order("u4", s2.id)).unwrap().number, 1);
        assert_eq!(list_shifts(&c, 10).unwrap()[0].id, s2.id);
    }

    #[test]
    fn rejects_orders_that_do_not_add_up() {
        let mut o = new_order("x", 1);
        o.total += 1;
        assert!(validate(&o).is_err());
        let mut o = new_order("x", 1);
        o.subtotal = 1;
        assert!(validate(&o).is_err());
        let mut o = new_order("x", 1);
        o.tendered = 100;
        assert!(validate(&o).is_err());
        let mut o = new_order("x", 1);
        o.method = "card".into();
        o.tendered = o.total;
        o.change = 0;
        assert!(validate(&o).is_ok());
    }

    /// Generador pseudoaleatorio fijo (LCG) para que la prueba sea reproducible.
    struct Rng(u64);
    impl Rng {
        fn next(&mut self) -> u64 {
            self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            self.0 >> 33
        }
        fn range(&mut self, lo: i64, hi: i64) -> i64 {
            lo + (self.next() % (hi - lo + 1) as u64) as i64
        }
    }

    fn random_order(rng: &mut Rng, uuid: String, shift_id: i64) -> NewOrder {
        let n_lines = rng.range(1, 6);
        let lines: Vec<Line> = (0..n_lines)
            .map(|i| Line {
                item_id: format!("item{}", rng.range(1, 30)),
                name: format!("Producto {}", rng.range(1, 30)),
                qty: rng.range(1, 4),
                base: rng.range(1, 40) * 25,
                mods: (0..rng.range(0, 2))
                    .map(|_| Mod { g: "Extra".into(), name: format!("Mod {i}"), price: rng.range(0, 3) * 50 })
                    .collect(),
                note: if rng.range(0, 5) == 0 { "sin cebolla".into() } else { String::new() },
            })
            .collect();
        let subtotal: i64 = lines.iter().map(|l| l.qty * (l.base + l.mods.iter().map(|m| m.price).sum::<i64>())).sum();
        let discount = if rng.range(0, 9) == 0 { subtotal / 10 } else { 0 };
        let tax = (((subtotal - discount) as f64) * 9.583 / 100.0).round() as i64;
        let total = subtotal - discount + tax;
        let tip = if rng.range(0, 4) == 0 { rng.range(1, 5) * 100 } else { 0 };
        let cash = rng.range(0, 2) > 0;
        let due = total + tip;
        let tendered = if cash { ((due + 499) / 500) * 500 } else { due };
        NewOrder {
            uuid,
            shift_id,
            customer: String::new(),
            method: if cash { "cash".into() } else { "card".into() },
            lines,
            subtotal,
            discount,
            tax,
            tip,
            total,
            tendered,
            change: tendered - due,
            tax_rate: 9.583,
            discount_info: None,
        }
    }

    /// Prueba de carga con la base en disco y las mismas opciones que en el truck
    /// (WAL + synchronous=FULL). Verifica que nada se pierda ni se duplique y que los
    /// totales leídos de la base cuadren al centavo con lo que se vendió.
    #[test]
    fn load_test_many_orders() {
        let path = std::env::temp_dir().join(format!("devpos-load-{}.db", now_ms()));
        let mut c = open(&path).unwrap();
        let mut rng = Rng(42);
        const SHIFTS: usize = 3;
        const PER_SHIFT: usize = 2000;

        let started = std::time::Instant::now();
        let mut slowest = std::time::Duration::ZERO;
        let (mut exp_total, mut exp_cash, mut exp_card, mut exp_tax, mut exp_tips, mut exp_lines) = (0i64, 0i64, 0i64, 0i64, 0i64, 0usize);
        let mut voided = 0usize;
        for s in 0..SHIFTS {
            let shift = open_shift(&mut c, 10000).unwrap();
            for i in 0..PER_SHIFT {
                let o = random_order(&mut rng, format!("s{s}-o{i}"), shift.id);
                let t0 = std::time::Instant::now();
                let saved = create_order(&mut c, &o).unwrap();
                slowest = slowest.max(t0.elapsed());
                assert_eq!(saved.number, i as i64 + 1, "números consecutivos por turno");
                // Reintento del mismo pedido (doble toque): no debe duplicarse.
                if i % 97 == 0 {
                    assert_eq!(create_order(&mut c, &o).unwrap().number, saved.number);
                }
                if i % 31 == 0 {
                    void_order(&mut c, &o.uuid, "prueba").unwrap();
                    voided += 1;
                    continue;
                }
                exp_total += o.total;
                exp_tax += o.tax;
                exp_tips += o.tip;
                exp_lines += o.lines.len();
                if o.method == "cash" { exp_cash += o.total } else { exp_card += o.total }
            }
            if s < SHIFTS - 1 {
                close_shift(&mut c, shift.id, 0, 0, &Value::Null).unwrap();
            }
        }
        let elapsed = started.elapsed();
        let n = SHIFTS * PER_SHIFT;

        let t_read = std::time::Instant::now();
        let all = orders_between(&c, 0, i64::MAX).unwrap();
        let read_time = t_read.elapsed();
        assert_eq!(all.len(), n, "ninguna orden perdida ni duplicada");
        let live: Vec<&Order> = all.iter().filter(|o| o.voided_at.is_none()).collect();
        assert_eq!(all.len() - live.len(), voided);
        assert_eq!(live.iter().map(|o| o.total).sum::<i64>(), exp_total);
        assert_eq!(live.iter().map(|o| o.tax).sum::<i64>(), exp_tax);
        assert_eq!(live.iter().map(|o| o.tip).sum::<i64>(), exp_tips);
        assert_eq!(live.iter().filter(|o| o.method == "cash").map(|o| o.total).sum::<i64>(), exp_cash);
        assert_eq!(live.iter().filter(|o| o.method == "card").map(|o| o.total).sum::<i64>(), exp_card);
        assert_eq!(live.iter().map(|o| o.lines.len()).sum::<usize>(), exp_lines);
        for o in &all {
            let sub: i64 = o.lines.iter().map(|l| l.qty * (l.base + l.mods.iter().map(|m| m.price).sum::<i64>())).sum();
            assert_eq!(sub, o.subtotal, "los renglones guardados suman el subtotal");
        }
        for s in list_shifts(&c, 10).unwrap() {
            let d = shift_data(&c, s.id).unwrap();
            assert_eq!(d.orders.len(), PER_SHIFT);
            let mut nums: Vec<i64> = d.orders.iter().map(|o| o.number).collect();
            nums.sort();
            assert_eq!(nums, (1..=PER_SHIFT as i64).collect::<Vec<_>>());
        }

        let per_order = elapsed / n as u32;
        println!(
            "CARGA: {n} ventas en {elapsed:?} ({per_order:?} por venta, la más lenta {slowest:?}); leer {n} órdenes: {read_time:?}"
        );
        // Un cajero no cobra más de una orden cada pocos segundos; 250 ms por venta sería inaceptable.
        assert!(per_order < std::time::Duration::from_millis(250));

        drop(c);
        for ext in ["", "-wal", "-shm"] {
            let _ = std::fs::remove_file(format!("{}{ext}", path.to_string_lossy()));
        }
    }

    #[test]
    fn kv_roundtrip() {
        let c = mem();
        kv_set(&c, "settings", r#"{"lang":"es"}"#).unwrap();
        kv_set(&c, "settings", r#"{"lang":"en"}"#).unwrap();
        assert!(kv_set(&c, "bad", "{nope").is_err());
        assert_eq!(kv_all(&c).unwrap()["settings"]["lang"], "en");
    }
}
