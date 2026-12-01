# x3lib — editor offline de bundles .x3m (POD X3 Live)

Requiere Python 3.9+. Sin dependencias. No usa USB: solo lee/escribe archivos.

## Línea de comandos
    python x3lib.py list  "POD X3-2026-Nov-29(16).x3m"          # los 128 canales y sus nombres
    python x3lib.py show  "archivo.x3m" 1 A                      # detalle de 01A (Tone 1 y 2)
    python x3lib.py diff  a.x3m b.x3m                            # tones que cambian y bytes distintos
    python x3lib.py rename archivo.x3m 1 A 1 "MI TONE" -o nuevo.x3m

    python x3lib.py l6t "Plush.l6t"                              # ver un .l6t (modelos, ON/OFF)
    python x3lib.py import-l6t bundle.x3m "Plush.l6t" 2 D 1 -o nuevo.x3m   # copiar a 02D Tone 1
    python x3lib.py export-l6t bundle.x3m 1 A 1 -o NERY.l6t               # guardar 01A Tone 1 como .l6t (ver límites)

## Desde Python
    import x3lib as X
    b = X.Bundle.load("archivo.x3m")
    t = b.get(1, "A", 1)                  # banco 1, canal A, Tone 1
    t.name = "NERY"; t.footswitch = 1     # 1 = Amp
    t.block("amp").set("Drive", 0.75)     # por nombre de perilla (guitarra) o 't3'
    t.block("delay").on = False
    b.swap_channels((1,"A"), (1,"B")); b.copy_channel((2,"A"), (32,"D"))
    b.save("nuevo.x3m")                   # si el destino existe, deja .bak con fecha

## Garantías verificadas (2026-11-30)
- Leer y volver a escribir los 19 .x3m de GearBox da bytes idénticos.
- Una edición (nombre, perilla, ON/OFF, footswitch, mix) cambió solo 12 bytes del registro editado.
- Todo lo que no se edita se conserva tal cual.

## Límites conocidos
- Tags de Compresor (Threshold/Gain) y Send del FX Loop sin confirmar (marcados con "?").
- Perillas de amps de bajo (Bass, Lo Mid, Hi Mid, Drive, Treble, Volume) y pre-amps (Drive, Volume, 4 bandas Freq+Gain, 2 interruptores de forma) mapeadas y validadas en GearBox el 2026-11-30.
- Pre-amps 2/3 (Vintage UK, Lo-Fi): tags 3 Drive, 5 Volume, 6 HPF, 7 Lo Freq, 8 Lo Gain, 9 Hi-Mid Freq, 10 Hi-Mid Gain, 11 Hi Shelf. Pre-amps 5/6 (Modern, Console): 0 High Pass Freq, 1 Bass Freq, 2 Bass, 3 Low Mid, 4 Low Mid Freq, 5 Output, 6 botón Low Mid x10, 7 High Mid, 8 High Mid Freq, 9 botón High Mid x5, 10 Treble Freq, 11 Treble. Medidos en GearBox con código binario (min/max) y análisis de píxeles, 2026-11-30.
- Importar .l6t: VALIDADO en GearBox con la pedalera conectada (2026-11-30): Plush, British Metal y Treadplate se ven idénticos al .l6t (modelos, ON/OFF, perillas, valores de chorus/delay/reverb y posición PRE/POST). Sigue sin tener bloque equivalente el módulo 0x20b id 2 (grupo 3, slot 3) y los parámetros enteros (flag 0).
- NO envía nada a la pedalera. Enviar un bundle (PUT) sigue sin probarse a propósito.

- Exportar .x3m → .l6t (`export-l6t`): copia modelos, ON/OFF, posición, perillas y tempo; rellena con valores neutros lo que el .x3m no guarda (enteros, tags 3f20xxxx, asignación footswitch/pedal del tone, módulo 0x20b id 2). `tests/test_export_l6t.py` comprueba que los 256 tones exportados releen idénticos. Apertura en GearBox: pendiente de validar.

- Exportación .l6t (2026-11-30): el nivel del tone ahora usa el formato que escribe GearBox actual (comparado con tones guardados por GearBox: `Tones\GearBox\User\nery_gb.l6t`, `ct_gb.l6t`). Del .x3m salen: float@56 tempo, @60, @96, @100, byte 54 (pedal control), 85, 86, 87 (footswitch), float@68 (módulo 0x20b id 2), byte 82 (entero de la cabina), byte 81 (entero del delay), bytes 40-48 (módulos 0x20b ids 12/13/14). Volume Pedal se escribe con id 3 (el .x3m usa 0; el importador acepta ambos).

- Subdivisión del delay (2026-12-01, medida en GearBox 3.72): byte 81 del registro del tone = índice 0-13 (0 Off, 1 Whole, 2 Half (dot), 3 Half, 4 Half (3), 5 Quarter (dot), 6 Quarter, 7 Quarter (3), 8 8th (dot), 9 8th, 10 8th (3), 11 16th (dot), 12 16th, 13 16th (3)); en el .l6t es el entero 3f200000 del módulo del delay. Con una nota, GearBox fija Time = 60000/BPM x pulsos (20-2000 ms; p. ej. 149.9 BPM: Quarter 0.192, 8th 0.091). `Tone.delay_note` y `Tone.sync_delay_time()`; el importador .l6t ya copia la nota. El Mod también tiene nota (FX TEMPO) pero su byte en el .x3m aún no está mapeado.
