# My Xpedal

**My Xpedal**: editor propio para la **Line 6 POD X3 Live** (Windows 11 ahora, Mac después). El firmware del LCD no se toca.

## Estado
- **Fase 1 (hecha): `x3lib`** — leer, editar y escribir bundles `.x3m` offline (sin USB, sin dependencias). Ver [`x3lib/LEEME.md`](x3lib/LEEME.md).
  Verificado con 19 bundles de GearBox: releer y reescribir da bytes idénticos.
- **Fase 1b: `.l6t`** — lectura verificada (8/8 presets) e importación a un tone del `.x3m`, validada abriendo el resultado en GearBox con la pedalera conectada.
- **Fase 2a (hecha): interfaz gráfica** — `gui/my-xpedal.html`, un solo archivo que se abre con doble clic en Chrome/Edge/Safari (Windows y Mac, sin instalar nada). Biblioteca de 128 canales, cadena de señal con antes/después del amp, perillas con unidades, modelos, importar/exportar `.l6t`, biblioteca de tones `.l6t` (varios a la vez, «Aplicar» al tone actual), arrastrar Mod/Delay/Reverb/Vol/FX Loop entre antes y después del amp, deshacer y guardar copia. La lógica (`gui/core.js`) está probada contra `x3lib` (`tests/test_gui.js`).
- **Auxiliar local (nuevo): `bridge/`** — detecta cuando la pedalera está conectada por USB y, al conectarla, My Xpedal carga solo el último respaldo `.x3m` de GearBox (es una copia, no el estado en vivo). Ver [`bridge/LEEME.md`](bridge/LEEME.md). Pruebas: `tests/test_bridge.py`, `tests/test_bridge_ui.js`.
- **Lectura en vivo (nuevo, solo lectura):** con la pedalera en WinUSB (Zadig) el auxiliar v1.2 lee por USB lo que ella manda y My Xpedal muestra una franja «EN VIVO» con las perillas Drive, Bass, Mid, Treb, Pres, Verb y Tone Vol moviéndose, el nombre del tone y el Vol Trim (dB). Medido en la X3 Live real; el Master Volume no se reporta por USB. No cambia el tone abierto ni manda nada a la pedalera. Para probar sin pedalera: `python bridge/xpedal_bridge.py --simular`. Pruebas: `tests/test_bridge.py`, `node tests/test_live_ui.js`.
- **Programa único (nuevo):** `MyXpedal.exe` junta el auxiliar USB y la interfaz en UN solo programa (sin instalar Python): doble clic → se abre la ventana de My Xpedal ya conectada a la pedalera; al cerrar la ventana el programa termina solo (~1 min). El auxiliar también sirve la interfaz en `http://127.0.0.1:47321/`. Se construye en GitHub: pestaña **Actions → Programa (MyXpedal.exe) → Run workflow** y se baja de *Artifacts* (o con una etiqueta `v*` queda en *Releases*). Desde el código: `python bridge/xpedal_bridge.py --abrir`. Windows puede avisar «SmartScreen» la primera vez porque el .exe no está firmado: «Más información → Ejecutar de todas formas». Mac: pendiente.
- **Pendiente:** estado completo del tone al conectar (decodificar el volcado de 540 bytes) y edición por USB con el protocolo ya decodificado (Fase 3).

## Uso rápido
    python x3lib/x3lib.py list  "POD X3.x3m"
    python x3lib/x3lib.py show  "POD X3.x3m" 1 A
    python tests/test_roundtrip.py "POD X3.x3m"

## Interfaz gráfica
    python tools/build_gui.py                      # regenera gui/my-xpedal.html
    node tests/test_gui.js "<carpeta con .x3m/.l6t>"   # JS == Python, byte a byte (incluye exportar .l6t)
    npm i jsdom && node tests/test_ui.js "<bundle.x3m>" "<carpeta con .l6t>"   # botones, biblioteca y arrastrar bloques

## Seguridad
- Todo lo que no se edita se conserva byte a byte; al guardar sobre un archivo existente se deja un `.bak` con fecha.
- Este código **no envía nada a la pedalera**. Los bundles y tones personales están en `.gitignore`.
