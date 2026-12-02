# Auxiliar local de My Xpedal

Programa pequeño (Python 3.8+, sin instalar nada más) que corre **en tu computadora** y le da a My Xpedal dos cosas que una página web sola no puede:

1. **Detectar si la pedalera está conectada** por USB (busca el fabricante Line 6, VID 0x0E41). My Xpedal muestra «Pedalera: EN LÍNEA / desconectada / sin auxiliar».
2. **Cargar sola el último respaldo** `.x3m` que GearBox guardó (`Documentos\Line 6\Tones\GearBox\POD X3-*.x3m`) cuando la pedalera se conecta.

3. **Lectura en vivo (v1.2, solo si la pedalera usa el driver WinUSB instalado con Zadig):** lee por USB los avisos que manda la pedalera cuando mueves una perilla o cambias de tone, y los entrega en `/live` (ver abajo). Con el driver original de Line 6 esta parte queda desactivada (`live.connected = false`).

**Límite importante:** el `.x3m` es una *copia guardada*, no lo que tiene la pedalera en este momento. Lo en vivo son los cambios que ocurren mientras el auxiliar está abierto; el estado completo del tone al conectar todavía no se lee. Para que el respaldo esté al día, haz BUNDLE SAVE en GearBox antes de editar.

## Uso
- Windows: doble clic en `iniciar-auxiliar.bat`. Queda una ventana minimizada: no la cierres mientras uses My Xpedal. Si no encuentra Python te lo dice (instálalo marcando «Add Python to PATH»). Si ya estaba corriendo, el segundo intento solo avisa.
- Para que arranque solo con Windows: doble clic en `instalar-inicio-automatico.bat` (crea un acceso directo en la carpeta de inicio). Para quitarlo: `quitar-inicio-automatico.bat`.
- Luego abre My Xpedal (`my-xpedal.html` o la página publicada). Si Chrome pregunta si permite acceder a dispositivos de la red local, elige **Permitir**.
- Opciones (línea de comandos): `--carpeta RUTA`, `--patron "POD X3-*.x3m"`, `--puerto 47321`, `--filtro TEXTO` (para distinguir otro aparato Line 6), `--simular` (pruebas).

## Seguridad
- Escucha **solo en 127.0.0.1**; no se ve desde la red ni desde internet.
- Solo responde a My Xpedal (la página publicada, el archivo abierto con doble clic y `localhost`) y rechaza otros sitios y otros nombres de host.
- Es de solo lectura: entrega `/status`, `/live` y el último `.x3m`; no escribe archivos ni manda nada a la pedalera (solo escucha el endpoint de entrada 0x81).
- `/live?desde=N` devuelve los eventos nuevos (perillas, ajustes, tones) con número de secuencia, más el último valor de cada perilla.
- Opción `--sin-vivo`: no leer la pedalera por USB.
- Con WinUSB solo un programa puede usar el pedal a la vez: cierra la sonda (`sonda_usb.py`) mientras corre el auxiliar.
- Si tienes otro aparato Line 6 conectado, también contará como «en línea»; usa `--filtro` para afinarlo.
- Probado con la X3 Live real en Windows (aparece como «Line 6 POD X3 Live», VID_0E41 PID_414B). En Mac y Linux solo se probó con salidas de ejemplo.

## Programa único (v1.4)
- `python xpedal_bridge.py --abrir` (o `MyXpedal.exe`, que lo hace solo): abre My Xpedal en su propia ventana (Chrome o Edge en modo aplicación) servida por el mismo auxiliar en `http://127.0.0.1:47321/`, y se cierra solo ~1 minuto después de cerrar la ventana. `--sin-abrir` lo deja corriendo sin ventana.
- Si ya estaba corriendo, abrirlo otra vez solo abre otra ventana.
