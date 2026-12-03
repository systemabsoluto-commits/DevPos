//! Envío de resúmenes al celular del dueño con un bot de Telegram (gratis).
//! Solo se usan dos métodos de la API: sendMessage y getUpdates (para encontrar el chat).

use serde::Serialize;
use serde_json::{json, Value};
use std::time::Duration;

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Chat {
    pub id: String,
    pub name: String,
}

fn call(token: &str, method: &str, body: Value) -> Result<Value, String> {
    let token = token.trim();
    if token.is_empty() || !token.contains(':') {
        return Err("TG_BAD_TOKEN: el código del bot no es válido".into());
    }
    // El token va en la URL: nunca debe aparecer en un mensaje de error.
    let hide = |s: String| s.replace(token, "***");
    let url = format!("https://api.telegram.org/bot{token}/{method}");
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(15)).build();
    match agent.post(&url).send_json(body) {
        Ok(resp) => {
            let v: Value = resp.into_json().map_err(|e| hide(format!("TG_FAILED: {e}")))?;
            if v["ok"].as_bool() == Some(true) {
                Ok(v["result"].clone())
            } else {
                Err(hide(format!("TG_FAILED: {}", v["description"].as_str().unwrap_or(""))))
            }
        }
        Err(ureq::Error::Status(code, resp)) => {
            let v: Value = resp.into_json().unwrap_or(Value::Null);
            let d = v["description"].as_str().unwrap_or("").to_string();
            Err(hide(if code == 401 || code == 404 {
                format!("TG_BAD_TOKEN: {d}")
            } else if d.contains("chat not found") || d.contains("bot was blocked") {
                format!("TG_NO_CHAT: {d}")
            } else {
                format!("TG_FAILED: {code} {d}")
            }))
        }
        Err(e) => Err(hide(format!("TG_OFFLINE: {e}"))),
    }
}

pub fn send(token: &str, chat_id: &str, text: &str) -> Result<(), String> {
    if chat_id.trim().is_empty() {
        return Err("TG_NO_CHAT: falta conectar el chat".into());
    }
    call(
        token,
        "sendMessage",
        json!({ "chat_id": chat_id.trim(), "text": text, "disable_web_page_preview": true }),
    )?;
    Ok(())
}

/// Busca el chat más reciente que le escribió al bot (o el grupo donde lo agregaron).
pub fn find_chat(token: &str) -> Result<Option<Chat>, String> {
    let updates = call(token, "getUpdates", json!({ "limit": 100 }))?;
    Ok(chat_from_updates(&updates))
}

fn chat_from_updates(updates: &Value) -> Option<Chat> {
    let list = updates.as_array()?;
    list.iter().rev().find_map(|u| {
        let chat = ["message", "edited_message", "channel_post", "my_chat_member"]
            .iter()
            .map(|k| &u[*k]["chat"])
            .find(|c| c.is_object())?;
        let id = chat["id"].as_i64()?;
        let name = chat["title"].as_str().map(str::to_string).unwrap_or_else(|| {
            let full = format!(
                "{} {}",
                chat["first_name"].as_str().unwrap_or(""),
                chat["last_name"].as_str().unwrap_or("")
            );
            let full = full.trim().to_string();
            if full.is_empty() {
                chat["username"].as_str().unwrap_or("").to_string()
            } else {
                full
            }
        });
        Some(Chat { id: id.to_string(), name })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_latest_chat() {
        let v = json!([
            { "update_id": 1, "message": { "chat": { "id": 111, "first_name": "Viejo" } } },
            { "update_id": 2, "message": { "chat": { "id": 222, "first_name": "Juan", "last_name": "Pérez" } } }
        ]);
        assert_eq!(chat_from_updates(&v), Some(Chat { id: "222".into(), name: "Juan Pérez".into() }));
        let g = json!([{ "update_id": 3, "my_chat_member": { "chat": { "id": -100, "title": "Dueños" } } }]);
        assert_eq!(chat_from_updates(&g), Some(Chat { id: "-100".into(), name: "Dueños".into() }));
        assert_eq!(chat_from_updates(&json!([])), None);
    }

    #[test]
    fn rejects_bad_token_without_network() {
        assert!(send("sin-dos-puntos", "1", "x").unwrap_err().starts_with("TG_BAD_TOKEN"));
        assert!(send("1:abc", "", "x").unwrap_err().starts_with("TG_NO_CHAT"));
    }
}
