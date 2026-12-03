# POS Los 2 Tapatios (DevPos)

Punto de venta para el food truck Los 2 Tapatios (Ponca City, OK). Es una app de escritorio para Windows (Tauri) que funciona sin internet, es bilingüe (español / inglés) y está pensada para la mini PC táctil de 10.1" del truck.

## Qué hace

- **Turnos de caja:** se abre el turno con el fondo de caja. Todas las ventas quedan en ese turno, aunque pase de medianoche, y al cerrarlo se cuenta el efectivo, se calcula si sobra o falta y se imprime el reporte Z.
- **Ordenar:** menú con fotos por categorías, modificadores, notas para cocina y edición antes de cobrar. Si se cierra el programa o se va la luz, la orden en curso se recupera.
- **Cobrar:** con tarjeta (se pasa en la terminal aparte y aquí solo se registra) o en efectivo con cálculo de cambio. El tax de Ponca City es 9.583%. La venta se guarda antes de imprimir y no se duplica aunque se toque "Confirmar" dos veces.
- **Imprimir:** ticket del cliente y comanda de cocina en ESC/POS de 80 mm, directo a la Rongta RP331. Abre el cajón en pagos en efectivo. Si la impresora falla, la venta queda guardada y se puede reimprimir.
- **Reportes:** ventas por turno, efectivo esperado en caja, anulaciones con motivo, productos más vendidos, corte parcial (X) y exportación a CSV para el contador.
- **PIN del dueño** (`1234` de fábrica; cámbialo en Ajustes): protege menú, ajustes, anulaciones, abrir el cajón, descuentos, cierre de turno y salir del programa. Después de 5 intentos fallidos se bloquea 30 segundos.
- **Respaldos automáticos** al abrir el programa (una vez al día) y al cerrar cada turno, con copia opcional a una memoria USB u OneDrive.
- **Resumen por Telegram** (gratis): el dueño recibe en su celular las ventas cada hora mientras hay turno abierto, y el cierre de cada turno con el efectivo contado. Si no hay internet, el cierre se manda cuando vuelve. Se configura en *Ajustes → Resumen por Telegram* con un bot creado en @BotFather.
- **Modo kiosko:** pantalla completa, arranque con Windows, y la ventana no se puede cerrar sin el PIN.

## Tecnología

| Parte | Qué usa |
|---|---|
| Interfaz | HTML, CSS y JavaScript sin frameworks (módulos con Vite). Fuentes e imágenes incluidas, sin internet |
| App de escritorio | [Tauri 2](https://tauri.app) (usa el WebView2 de Windows, instalador `.exe` ligero) |
| Datos | SQLite local (`rusqlite`), modo WAL con `synchronous=FULL`, una transacción por venta |
| Impresión | Bytes ESC/POS crudos a la cola de impresión de Windows (`winspool`, tipo RAW) o por red (puerto 9100) |
| Pruebas | `vitest` (dinero, tickets, ESC/POS, reportes, CSV) y `cargo test` (base de datos y validaciones) |

```
src/
  main.js            arranque
  app.js             estado, ventanas, guardado
  printing.js        qué se imprime y cuándo
  i18n.js            textos ES / EN
  lib/               lógica pura con pruebas: money, receipt, escpos, report, csv
  store/             datos: tauri.js (SQLite vía Rust) y web.js (navegador, para desarrollo)
  views/             pantallas: order, pay, reports, menu, settings, pin, top
  data/seed.js       menú inicial y ajustes de fábrica
  assets/menu/       fotos del menú
src-tauri/src/
  db.rs              SQLite: esquema, turnos, órdenes, validaciones (con pruebas)
  printer.rs         impresión RAW en Windows / red
  backup.rs          respaldos con VACUUM INTO
  telegram.rs        envío de resúmenes al bot de Telegram
  lib.rs             comandos que llama la interfaz, modo kiosko
prototype/index.html prototipo original de un solo archivo (referencia)
```

## Desarrollo

Requisitos: Node 20+ y, para la app de escritorio, [Rust](https://rustup.rs).

```bash
npm install
npm test          # pruebas de JS
npm run dev       # abre la versión de navegador en http://localhost:5173 (datos en localStorage, sin impresión)
npm run tauri dev # app de escritorio con SQLite (necesita Rust)
cargo test --manifest-path src-tauri/Cargo.toml   # pruebas de Rust (antes: npm run build)
```

## Instalador de Windows

El instalador lo compila GitHub Actions (`.github/workflows/windows.yml`) en cada push. El workflow corre todas las pruebas y sube `DevPos_1.0.0_x64-setup.exe` como artefacto: en GitHub, entra a **Actions → Windows build → la última ejecución → Artifacts**. El instalador incluye WebView2, así que no necesita internet para instalarse.

## Instalación en el truck

1. Instala el driver de Windows de la **Rongta RP331** y conéctala por USB. Comprueba que aparezca en *Configuración → Impresoras*. Si el driver de Rongta da problemas, agrégala con el driver **Generic / Text Only**: así también recibe los comandos ESC/POS.
2. Ejecuta `DevPos_x.y.z_x64-setup.exe`.
3. Abre DevPos y entra a **Ajustes** (PIN `1234`):
   - Cambia el PIN.
   - En **Impresora**, elige *Impresora de Windows (USB)* y selecciona la Rongta.
   - Pulsa **Prueba de impresión**. Si los acentos salen como símbolos raros, deja *Sin acentos*. Pulsa **Probar cajón**.
   - En **Respaldos**, pon la letra de una memoria USB (por ejemplo `E:\DevPos-respaldos`) si quieres una segunda copia.
   - En **Resumen por Telegram**, sigue los 4 pasos con el celular del dueño y toca *Enviar prueba*.
   - En **Sistema**, activa *Pantalla completa* y *Abrir el POS al encender*.
4. En **Menú → Precios**, captura los precios.
5. En **Ordenar**, abre el turno con el fondo de caja.

## Dónde están los datos y cómo restaurar un respaldo

- Base de datos: `%APPDATA%\com.los2tapatios.devpos\devpos.db`. La ruta exacta aparece en *Ajustes → Respaldos*.
- Respaldos: `%APPDATA%\com.los2tapatios.devpos\backups\devpos-AAAAMMDD-HHMMSS.db` (se guardan los últimos 60).
- Exportaciones CSV: `Documentos\DevPos\`.

Para restaurar un respaldo:
1. Sal del POS (*Ajustes → Salir del POS*).
2. Renombra `devpos.db` a `devpos-danada.db` y borra `devpos.db-wal` y `devpos.db-shm` si existen.
3. Copia el respaldo elegido a esa carpeta con el nombre `devpos.db`.
4. Abre el POS.

## Pendiente de probar con el equipo real

Esta versión no se ha probado con la mini PC ni con la Rongta. Antes de usarla en una venta real:
- La impresión RAW a la Rongta y la apertura del cajón (pulso `ESC p 0 25 250` en el pin 2).
- El corte de papel (`GS V 66`) y que el ancho de 48 columnas no se corte.
- Los acentos con la tabla PC850.
- La fluidez en el Celeron J3455 con 4 GB.

Mientras no haya impresora configurada, el POS funciona igual y muestra los tickets como vista previa.

## Camino a TabDash

Los nombres del modelo de datos siguen a TabDash: `shifts` ↔ `CashSession`, `orders` / `order_lines` ↔ `Order` / `OrderLine`, y grupos de modificadores. Así, pasar los datos del truck a TabDash será una exportación directa. El código de ESC/POS (`src/lib/escpos.js`, `src-tauri/src/printer.rs`) es la base para el `PrinterService` de TabDash.
