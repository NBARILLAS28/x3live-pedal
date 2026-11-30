# x3live-pedal

Editor propio para la **Line 6 POD X3 Live** (Windows 11 ahora, Mac después). El firmware del LCD no se toca.

## Estado
- **Fase 1 (hecha): `x3lib`** — leer, editar y escribir bundles `.x3m` offline (sin USB, sin dependencias). Ver [`x3lib/LEEME.md`](x3lib/LEEME.md).
  Verificado con 19 bundles de GearBox: releer y reescribir da bytes idénticos.
- **Fase 1b: `.l6t`** — lectura verificada (8/8 presets) e importación a un tone del `.x3m`, validada abriendo el resultado en GearBox con la pedalera conectada.
- **Pendiente:** interfaz gráfica (cadena de señal, biblioteca), y la Fase 2 (edición en vivo por USB con el protocolo ya decodificado).

## Uso rápido
    python x3lib/x3lib.py list  "POD X3.x3m"
    python x3lib/x3lib.py show  "POD X3.x3m" 1 A
    python tests/test_roundtrip.py "POD X3.x3m"

## Seguridad
- Todo lo que no se edita se conserva byte a byte; al guardar sobre un archivo existente se deja un `.bak` con fecha.
- Este código **no envía nada a la pedalera**. Los bundles y tones personales están en `.gitignore`.
