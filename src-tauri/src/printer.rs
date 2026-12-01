//! Envío de bytes ESC/POS crudos a la impresora térmica.
//! - "system": impresora instalada en Windows (la Rongta RP331 por USB con su driver,
//!   o con el driver "Generic / Text Only"). Se manda como trabajo RAW a la cola de impresión.
//! - "network": impresora con red (puerto 9100), por si en el futuro se usa una de Ethernet.

use serde::{Deserialize, Serialize};
use std::io::Write;
use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;

#[derive(Deserialize, Debug)]
#[serde(tag = "mode", rename_all = "camelCase")]
pub enum Target {
    System { name: String },
    Network { host: String, port: Option<u16> },
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PrinterInfo {
    pub name: String,
    pub is_default: bool,
}

pub fn print(target: &Target, bytes: &[u8]) -> Result<(), String> {
    if bytes.is_empty() {
        return Ok(());
    }
    match target {
        Target::System { name } => {
            if name.trim().is_empty() {
                return Err("NO_PRINTER: no hay impresora configurada".into());
            }
            system::print(name, bytes)
        }
        Target::Network { host, port } => network_print(host, port.unwrap_or(9100), bytes),
    }
}

pub fn list() -> Result<Vec<PrinterInfo>, String> {
    system::list()
}

fn network_print(host: &str, port: u16, bytes: &[u8]) -> Result<(), String> {
    let addr = (host.trim(), port)
        .to_socket_addrs()
        .map_err(|e| format!("PRINTER_NOT_FOUND: {host}: {e}"))?
        .next()
        .ok_or_else(|| format!("PRINTER_NOT_FOUND: {host}"))?;
    let mut s = TcpStream::connect_timeout(&addr, Duration::from_secs(3))
        .map_err(|e| format!("PRINTER_OFFLINE: {addr}: {e}"))?;
    s.set_write_timeout(Some(Duration::from_secs(5))).ok();
    s.write_all(bytes).map_err(|e| format!("PRINT_FAILED: {e}"))?;
    s.flush().map_err(|e| format!("PRINT_FAILED: {e}"))?;
    Ok(())
}

#[cfg(windows)]
mod system {
    //! API de la cola de impresión de Windows (winspool). Se declara a mano para no
    //! depender de la versión de las crates de Windows.
    use super::PrinterInfo;
    use std::ffi::c_void;
    use std::ptr;

    #[repr(C)]
    struct DocInfo1W {
        doc_name: *const u16,
        output_file: *const u16,
        datatype: *const u16,
    }

    #[repr(C)]
    struct PrinterInfo4W {
        printer_name: *mut u16,
        server_name: *mut u16,
        attributes: u32,
    }

    const PRINTER_ENUM_LOCAL: u32 = 0x2;
    const PRINTER_ENUM_CONNECTIONS: u32 = 0x4;

    #[link(name = "winspool")]
    extern "system" {
        fn OpenPrinterW(name: *const u16, handle: *mut *mut c_void, defaults: *const c_void) -> i32;
        fn ClosePrinter(handle: *mut c_void) -> i32;
        fn StartDocPrinterW(handle: *mut c_void, level: u32, doc: *const DocInfo1W) -> u32;
        fn EndDocPrinter(handle: *mut c_void) -> i32;
        fn StartPagePrinter(handle: *mut c_void) -> i32;
        fn EndPagePrinter(handle: *mut c_void) -> i32;
        fn WritePrinter(handle: *mut c_void, buf: *const c_void, len: u32, written: *mut u32) -> i32;
        fn EnumPrintersW(
            flags: u32,
            name: *const u16,
            level: u32,
            buf: *mut u8,
            buf_len: u32,
            needed: *mut u32,
            returned: *mut u32,
        ) -> i32;
        fn GetDefaultPrinterW(buf: *mut u16, len: *mut u32) -> i32;
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    unsafe fn from_wide(p: *const u16) -> String {
        if p.is_null() {
            return String::new();
        }
        let mut len = 0;
        while *p.add(len) != 0 {
            len += 1;
        }
        String::from_utf16_lossy(std::slice::from_raw_parts(p, len))
    }

    fn last_error() -> String {
        std::io::Error::last_os_error().to_string()
    }

    pub fn print(name: &str, bytes: &[u8]) -> Result<(), String> {
        let wname = wide(name);
        let doc_name = wide("DevPos");
        let datatype = wide("RAW");
        let doc = DocInfo1W {
            doc_name: doc_name.as_ptr(),
            output_file: ptr::null(),
            datatype: datatype.as_ptr(),
        };
        unsafe {
            let mut h: *mut c_void = ptr::null_mut();
            if OpenPrinterW(wname.as_ptr(), &mut h, ptr::null()) == 0 {
                return Err(format!("PRINTER_NOT_FOUND: {name}: {}", last_error()));
            }
            if StartDocPrinterW(h, 1, &doc) == 0 {
                let e = last_error();
                ClosePrinter(h);
                return Err(format!("PRINT_FAILED: {e}"));
            }
            let mut result = Ok(());
            if StartPagePrinter(h) == 0 {
                result = Err(format!("PRINT_FAILED: {}", last_error()));
            } else {
                let mut written: u32 = 0;
                let ok = WritePrinter(h, bytes.as_ptr() as *const c_void, bytes.len() as u32, &mut written);
                if ok == 0 || written as usize != bytes.len() {
                    result = Err(format!("PRINT_FAILED: {}", last_error()));
                }
                EndPagePrinter(h);
            }
            EndDocPrinter(h);
            ClosePrinter(h);
            result
        }
    }

    fn default_printer() -> Option<String> {
        unsafe {
            let mut len: u32 = 0;
            GetDefaultPrinterW(ptr::null_mut(), &mut len);
            if len == 0 {
                return None;
            }
            let mut buf = vec![0u16; len as usize];
            if GetDefaultPrinterW(buf.as_mut_ptr(), &mut len) == 0 {
                return None;
            }
            Some(from_wide(buf.as_ptr()))
        }
    }

    pub fn list() -> Result<Vec<PrinterInfo>, String> {
        let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
        let default = default_printer();
        unsafe {
            let mut needed: u32 = 0;
            let mut count: u32 = 0;
            EnumPrintersW(flags, ptr::null(), 4, ptr::null_mut(), 0, &mut needed, &mut count);
            if needed == 0 {
                return Ok(Vec::new());
            }
            // Búfer de u64 para que las estructuras queden alineadas.
            let mut buf = vec![0u64; (needed as usize + 7) / 8];
            if EnumPrintersW(flags, ptr::null(), 4, buf.as_mut_ptr() as *mut u8, needed, &mut needed, &mut count) == 0 {
                return Err(format!("PRINTER_LIST: {}", last_error()));
            }
            let infos = std::slice::from_raw_parts(buf.as_ptr() as *const PrinterInfo4W, count as usize);
            Ok(infos
                .iter()
                .map(|i| {
                    let name = from_wide(i.printer_name);
                    let is_default = default.as_deref() == Some(name.as_str());
                    PrinterInfo { name, is_default }
                })
                .collect())
        }
    }
}

#[cfg(not(windows))]
mod system {
    //! En Mac/Linux (solo desarrollo) se usa CUPS: `lp -o raw`.
    use super::PrinterInfo;
    use std::io::Write;
    use std::process::{Command, Stdio};

    pub fn print(name: &str, bytes: &[u8]) -> Result<(), String> {
        let mut child = Command::new("lp")
            .args(["-d", name, "-o", "raw"])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("PRINT_FAILED: {e}"))?;
        child
            .stdin
            .take()
            .ok_or("PRINT_FAILED: stdin")?
            .write_all(bytes)
            .map_err(|e| format!("PRINT_FAILED: {e}"))?;
        let out = child.wait_with_output().map_err(|e| format!("PRINT_FAILED: {e}"))?;
        if out.status.success() {
            Ok(())
        } else {
            Err(format!("PRINT_FAILED: {}", String::from_utf8_lossy(&out.stderr).trim()))
        }
    }

    pub fn list() -> Result<Vec<PrinterInfo>, String> {
        let out = match Command::new("lpstat").arg("-e").output() {
            Ok(o) => o,
            Err(_) => return Ok(Vec::new()),
        };
        Ok(String::from_utf8_lossy(&out.stdout)
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .map(|name| PrinterInfo { name: name.to_string(), is_default: false })
            .collect())
    }
}
