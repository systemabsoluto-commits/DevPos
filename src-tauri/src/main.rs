// Evita que se abra una consola extra en Windows en la versión release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    devpos_lib::run()
}
