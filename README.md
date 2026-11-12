# POS Los 2 Tapatios

Punto de venta para el food truck Los 2 Tapatios (Ponca City, OK). Prototipo funcional, bilingüe (español / inglés), pensado para la mini PC táctil de 10.1" del truck.

## Qué hace

- **Ordenar:** menú con fotos por categorías, modificadores (carne, sin cebolla, etc.), notas para cocina y edición de la orden antes de cobrar.
- **Cobrar:** tarjeta (se pasa en la terminal aparte y aquí solo se registra) o efectivo con cálculo de cambio. Tax de Ponca City: 9.583%.
- **Tickets:** ticket del cliente y comanda de cocina en formato de 80 mm.
- **Reportes:** cierre del día con efectivo, tarjeta, tax, propinas, descuentos, aperturas de cajón sin venta, productos más vendidos y vista para imprimir.
- **PIN del dueño** (por defecto `1234`, se cambia en Ajustes): menú, ajustes, anular órdenes, abrir cajón y descuentos.
- **Opcionales:** propinas y descuentos, apagados por defecto.

## Cómo probarlo

Abre `index.html` con doble clic en Edge o Chrome. Funciona sin internet. Los datos se guardan en el navegador de esa computadora.

## Tecnología

HTML, CSS y JavaScript sin frameworks, en un solo archivo. Las fotos del menú van incluidas dentro del archivo.

## Siguiente fase: versión de Windows

- Empaquetar con **Tauri** (instalador .exe ligero, usa WebView2 de Windows).
- Impresión directa a la **Rongta RP331** por USB (ESC/POS): corte automático y apertura del cajón conectado a la impresora.
- Base de datos local **SQLite** con respaldo automático.
- Abrir en pantalla completa al encender la PC.

## Equipo del truck

- Mini PC todo en uno, Windows 10, pantalla táctil de 10.1", Celeron J3455, 4 GB RAM, 64 GB.
- Impresora térmica Rongta RP331, papel de 80 mm, cortador automático, USB.
- Cajón de dinero conectado a la impresora.
