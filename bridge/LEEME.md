# Auxiliar local de My Xpedal

Programa pequeño (Python 3.8+, sin instalar nada más) que corre **en tu computadora** y le da a My Xpedal dos cosas que una página web sola no puede:

1. **Detectar si la pedalera está conectada** por USB (busca el fabricante Line 6, VID 0x0E41). My Xpedal muestra «Pedalera: EN LÍNEA / desconectada / sin auxiliar».
2. **Cargar sola el último respaldo** `.x3m` que GearBox guardó (`Documentos\Line 6\Tones\GearBox\POD X3-*.x3m`) cuando la pedalera se conecta.

**Límite importante:** el `.x3m` es una *copia guardada*, no lo que tiene la pedalera en este momento. Leer la memoria viva por USB todavía no está hecho (falta mapear el canal de lectura). Para que el respaldo esté al día, haz BUNDLE SAVE en GearBox antes de editar.

## Uso
- Windows: doble clic en `iniciar-auxiliar.bat` (o `python xpedal_bridge.py`). Para que arranque con Windows: Win+R → `shell:startup` → pon ahí un acceso directo a `iniciar-auxiliar.bat`.
- Luego abre My Xpedal (el archivo `my-xpedal.html` o la página publicada). Chrome puede preguntar la primera vez si permite acceder a dispositivos de la red local: elige **Permitir**.
- Opciones: `--carpeta RUTA`, `--patron "POD X3-*.x3m"`, `--puerto 47321`, `--filtro TEXTO` (para distinguir otro aparato Line 6), `--simular` (pruebas).

## Seguridad
- Escucha **solo en 127.0.0.1**; no se ve desde la red ni desde internet.
- Solo responde a My Xpedal (la página publicada, el archivo abierto con doble clic y `localhost`) y rechaza otros sitios y otros nombres de host.
- Es de solo lectura: entrega `/status` y el último `.x3m`; no escribe archivos ni manda nada a la pedalera.
- Si tienes otro aparato Line 6 conectado, también contará como «en línea»; usa `--filtro` para afinarlo.
- No pude probar la detección con el USB real (se probó con salidas de ejemplo de Windows/Mac/Linux y con `--simular`). Si no detecta tu pedalera, mira el nombre del dispositivo y avísame.
