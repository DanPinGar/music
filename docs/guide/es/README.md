# Guía de usuario de Segno

Segno es una aplicación de escritorio para estudiar vídeos de piano estilo Synthesia y piezas de repertorio: importa o descarga vídeos, navega al instante por compases, tiempos o ataques de nota, crea bucles y localizadores, transcribe las notas con IA local, estudia la armonía, la teoría, la historia y el diccionario, y repasa con exámenes interactivos.

Todos tus vídeos, notas, comentarios y análisis se guardan **100 % en local** en tu ordenador, sin cuentas ni telemetría.

---

## 1. Instalación y primeros pasos

Las versiones publicadas de Segno incluyen `SHA256SUMS.txt` para verificar la integridad de cada instalador y no requieren cuentas externas. Los instaladores actuales no llevan certificado de firma de código de pago de Windows/Apple, por lo que el primer arranque pide una confirmación manual del sistema operativo.

### Windows (`Segno_*_x64-setup.exe`)

1. Descarga el instalador `.exe` (NSIS) y, si quieres verificarlo antes de abrirlo, ejecuta en PowerShell:

   ```powershell
   Get-FileHash .\Segno_0.1.0_x64-setup.exe -Algorithm SHA256
   ```

   y compáralo con `SHA256SUMS.txt`.
2. Al ejecutarlo, Windows SmartScreen mostrará _«Windows protegió su PC»_. Pulsa **Más información** y después **Ejecutar de todas formas**.
3. Sigue el asistente de instalación. Segno quedará disponible en el menú Inicio.

### macOS (`Segno_*_aarch64.dmg` para Apple Silicon · `Segno_*_x64.dmg` para Intel)

1. Abre el archivo `.dmg` y arrastra **Segno** a la carpeta **Aplicaciones**.
2. Al abrirlo por primera vez, macOS Gatekeeper avisará de que la app no está notarizada:
   - Haz **clic derecho** (o `Control + clic`) sobre **Segno** en Aplicaciones y elige **Abrir** → **Abrir**.
   - En macOS Sequoia o posterior, si solo ofrece cerrar el aviso, abre **Ajustes del Sistema → Privacidad y seguridad**, baja hasta el aviso de Segno y pulsa **Abrir igualmente**.
3. **FFmpeg en macOS:** Segno descarga automáticamente `yt-dlp`, `Deno` y `uv`, pero en macOS utiliza el `ffmpeg` del sistema (detectando Homebrew automáticamente incluso al abrir desde Finder). Instálalo una vez en Terminal:

   ```bash
   brew install ffmpeg
   ```

### Linux (`.AppImage` y `.deb`)

- **AppImage** (recomendado para actualizaciones automáticas in-place):

  ```bash
  chmod +x Segno_*.AppImage
  ./Segno_*.AppImage
  ```
- **Paquete `.deb`** (Ubuntu / Debian):

  ```bash
  sudo apt install ./Segno_*.deb
  ```
- **Visor de partituras PDF:** si en alguna distribución Linux el visor PDF embebido de WebKitGTK no muestra una partitura, usa el botón **Abrir en visor externo** en el diálogo de partitura para abrirla con el lector PDF del sistema.

### Herramientas externas y motor de análisis

- En el primer arranque, Segno instala automáticamente en su carpeta de datos las herramientas necesarias (`ffmpeg` en Windows y Linux, `yt-dlp` y `Deno`), verificando el SHA-256 oficial de cada descarga. Puedes ver su estado en cualquier momento con `Ctrl+K` → **Ver las herramientas externas**.
- El **motor de análisis en Python** (transcripción y detección de pulsos/compases) es opcional y se instala bajo demanda la primera vez que pulsas **Transcribir** o **Detectar compases** (~250 MB una sola vez; se actualiza solo cuando una nueva versión de Segno lo necesita).

### Dónde se guarda tu biblioteca y cómo hacer copia de seguridad

Toda tu biblioteca (base de datos `library.db`, vídeos, proxies, partituras PDF, transcripciones y análisis armónicos) vive en una única carpeta:

| Sistema operativo | Carpeta de la biblioteca                                          |
| ----------------- | ----------------------------------------------------------------- |
| **Windows**       | `%APPDATA%\io.github.danpingar.segno\library`                     |
| **macOS**         | `~/Library/Application Support/io.github.danpingar.segno/library` |
| **Linux**         | `~/.local/share/io.github.danpingar.segno/library`                |

Puedes consultar la ruta exacta pasando el ratón o haciendo clic en **Segno** en la barra superior (**Acerca de Segno y licencias**). Para hacer una copia de seguridad, cierra Segno y copia esa carpeta entera a otro disco; para restaurarla, vuelve a colocarla en el mismo sitio antes de abrir la app.

---

## 2. Biblioteca (`Ctrl+1`)

- **Importar vídeos locales:** pulsa **Importar vídeo** (`Ctrl+O`) o arrastra uno o varios archivos (`.mp4`, `.mkv`, `.webm`, `.mov`, `.avi`) directamente sobre la ventana.
- **Descargar de YouTube:** pulsa **Descargar de YouTube** (`Ctrl+D`) o pega un enlace para bajarlo hasta 1080p, importando sus capítulos como secciones automáticamente.
- **Metadatos, colecciones y progreso:** en el menú de cada canción (**Editar…**) puedes anotar canción, autor, año de publicación, movimiento/período, estilo, etiquetas, tonalidad principal y modulaciones. Agrupa tu repertorio en **colecciones** desde la barra superior o el menú de cada vídeo; cada miniatura muestra una barra sutil con tu progreso de estudio.
- **Partituras PDF y notas MIDI / MusicXML:** desde el menú de cada canción puedes adjuntar una partitura PDF o importar directamente un archivo `.mid` / `.musicxml` como revisión editable de notas sin necesidad de transcribir.

---

## 3. Estudio en el reproductor (`Ctrl+2`)

Segno prepara en segundo plano un proxy optimizado de navegación instantánea (con fotograma clave cada ≤ 15 fotogramas), forma de onda y detección de ataques de nota.

### Navegación rápida y precisa

- **Reproducir / pausar:** `Espacio` (con opción de volver al punto de inicio al pausar).
- **Velocidad:** `-` / `+` en pasos del 5 % y `0` para volver al 100 %. La velocidad se recuerda en cada canción.
- **Pasos finos y cambios de acorde:** flechas `←` / `→` por segundos, tiempo o compás; `,` / `.` por fotograma exacto; `Shift+←` / `Shift+→` por ataque de nota; `Alt+Shift+←` / `Alt+Shift+→` por cambio de acorde cuando la canción tiene análisis armónico y rejilla de compases. El acorde actual aparece en la cabecera del reproductor y enlaza con su compás en **Análisis**.
- **Arrastre con sonido (_scrubbing_):** al arrastrar el cursor en la línea de tiempo suenan breves fragmentos de audio para localizar ataques al oído (activable/desactivable desde `Ctrl+K`).
- **Ir a (`Ctrl+G`):** escribe un tiempo (`1:23.5`), un compás (`c32` o `c32.3`), un fotograma (`f740`), el nombre de un localizador o texto de un comentario.
- **Historial de saltos:** `Alt+←` y `Alt+→` deshacen o rehacen el último salto.
- **Recorte (_trim_):** elimina una introducción o cierre sin tocar el archivo original; el reloj pasa a empezar en `0:00` al inicio del recorte.

### Compases, localizadores, bucles y comentarios

- **Rejilla de compases:** pulsa `T` siguiendo el pulso (_tap tempo_) o ejecuta **Detectar los pulsos, compases y secciones** con el motor de análisis.
- **Localizadores estilo Ableton:** pulsa `M` (incluso mientras suena) o clic derecho en la línea de tiempo para crear localizadores y secciones. Las teclas `1–9` saltan a ellos (respetando la **entrada previa** si está activa); con la **cuantización** activada, los saltos esperan al siguiente tiempo, compás o frase para entrar siempre a pulso.
- **Bucles A-B y entrenador de velocidad:** marca el inicio con `A` y el final con `B` (y ajusta sus bordes con `Alt+A`/`Shift+A` y `Alt+B`/`Shift+B`), activa **entrada previa** (_pre-roll_) o **cuenta de entrada**, y usa el **entrenador de velocidad** para subir el tempo gradualmente en cada repetición.
- **Comentarios con marcas de tiempo y compás:** pulsa `C` para escribir notas en Markdown ligadas a un instante o a un bucle; cuando existe rejilla de compases muestran su compás (`c12.1`) y se pueden filtrar por compás, y los tiempos como `1:23.5` se convierten en enlaces directos.
- **Modo enfoque, atajos personalizables y manos libres:** pulsa `F` para ocultar todas las barras y dejar solo el vídeo. Pulsa `?` para ver y **personalizar cualquier atajo de teclado** o configurar **Aprendizaje MIDI** (asigna teclas o pedales de tu piano MIDI a cualquier comando). En macOS los atajos `Ctrl` se muestran y funcionan con `⌘`.

---

## 4. Transcripción, editor de notas y piano

- **Transcribir:** combina la lectura visual del teclado en pantalla (barras que caen y separación automática de mano izquierda/derecha) con el modelo de audio **Transkun** (ONNX local) para dinámicas, pedal y vídeos sin teclado visible.
- **Piano roll y editor de notas:** despliega el piano roll bajo la línea de tiempo para revisar notas, corregir alturas, duración o mano (`L`/`R`), dividir o unir notas, saltar a notas dudosas y guardar revisiones con deshacer/rehacer.
- **Mezclador con piano muestreado:** reproduce tus notas transcritas con el **Salamander Grand Piano** en perfecta sincronía con el vídeo (ideal a velocidades lentas, sin artefactos de estiramiento de audio). Puedes silenciar o escuchar en solo la mano izquierda o derecha y activar el metrónomo.
- **Exportar MIDI:** exporta cualquier revisión de las notas como archivo `.mid` estándar.

---

## 5. Estudio musical (Análisis, Teoría, Historia, Diccionario y Exámenes)

- **Análisis (`Ctrl+3`):** muestra el análisis armónico de cada canción por secciones y compases, con capas activables, acordes reproducibles al pulsar sobre ellos, salto directo desde cualquier compás al reproductor, la partitura PDF al lado y las **escalas de sus tonalidades con la digitación de Hanon n.º 39**.
- **Teoría (`Ctrl+4`):** explicaciones estructuradas de los conceptos que aparecen en los análisis, con ejemplos reproducibles y enlaces a los lugares exactos de tus canciones donde ocurren.
- **Exámenes (`Ctrl+5`):** genera exámenes dinámicos por áreas (teoría, oído, tus canciones, historia y **tus propias preguntas**), registra un calendario local de **repaso espaciado (SM-2)** para repasar los fallos y preguntas pendientes, y guarda tu historial de aciertos por tema.
- **Diccionario (`Ctrl+6`):** glosario interactivo de términos musicales (_vamp_, _stride_, _stretto_, _morendo_…) con ejemplos sonoros y apariciones en tu repertorio.
- **Historia (`Ctrl+7`):** índice con línea temporal interactiva ampliable (períodos, vidas de autores con retratos en dominio público y tus canciones situadas por año) y fichas de cada época, estilo y músico.
- **Barras laterales plegables:** todas las pestañas de estudio permiten plegar y desplegar su barra lateral para aprovechar el ancho de pantalla.

---

## 6. Actualizaciones, diagnóstico y solución de problemas

### Actualizaciones

- Cuando una compilación tiene configurado un canal de actualizaciones, Segno comprueba una vez al día de forma silenciosa si hay una versión nueva y verifica cada descarga con firma criptográfica **minisign**.
- También puedes comprobar manualmente desde `Ctrl+K` → **Buscar actualizaciones** o desde **Acerca de Segno y licencias**.
- En Windows (NSIS) y Linux (AppImage), la actualización se instala en el sitio y pide reiniciar. En macOS sin notarización, Segno te avisa y abre la página de descargas para instalar el nuevo `.dmg`.

### Diagnóstico local (sin telemetría) e informes de errores

Si algo falla:

1. Pulsa `Ctrl+K` → **Exportar paquete de diagnóstico (ZIP)** (o el botón equivalente en **Acerca de Segno y licencias** o en la pantalla de recuperación).
2. Segno genera un archivo ZIP en la carpeta que elijas con los últimos registros rotados (máximo 7 días) y un resumen técnico (`system-info.json`: versión, SO, arquitectura, versión de esquema SQLite y estado de herramientas/motor).
3. **Privacidad garantizada:** el paquete elimina automáticamente tu nombre de usuario y rutas locales (`<USER>`), tokens de sesión (`<REDACTED>`) y URLs de YouTube (`<URL_REDACTED>`). **Nunca incluye** `library.db`, títulos de canciones, partituras, comentarios ni análisis.
4. Usa `Ctrl+K` → **Informar de un error** para abrir un borrador de incidencia en GitHub pre-rellenado que puedes revisar y al que puedes adjuntar el ZIP si lo deseas.

### Problemas frecuentes

- **«Windows protegió su PC» o «macOS no puede verificar el desarrollador»:** es el aviso estándar de instaladores sin certificado de pago; sigue los pasos de la sección 1 y verifica el hash en `SHA256SUMS.txt`.
- **No se pueden importar vídeos en macOS:** comprueba que `ffmpeg` esté instalado con `brew install ffmpeg` y reinicia Segno.
- **Error al descargar de YouTube:** YouTube cambia su formato con frecuencia. Abre `Ctrl+K` → **Ver las herramientas externas** y pulsa **Buscar actualizaciones** para actualizar `yt-dlp`.
- **La transcripción falla al arrancar el motor:** consulta **Acerca de Segno** / exporta un diagnóstico ZIP y comprueba tu conexión durante la primera instalación del motor Python.
