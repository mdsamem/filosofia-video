# Filosofía en Video

Crea videos de filosofía de 3 a 12 minutos a partir de un argumento:

1. **Guion con Claude.** Primero un esquema y después cada sección escena por escena. Cada escena tiene su narración, un texto clave en pantalla y un ánimo visual. Todo se puede editar.
2. **Voz (sin claves ni cuentas).** 🔊 **Voces del navegador** — en Chrome la predeterminada es **Google español**; en Edge también Jorge, Dalia… — grabadas compartiendo “Toda la pantalla” con el audio del sistema mientras leen cada escena (solo Windows). Mientras graba, el botón cambia a **■ Detener grabación** y lo ya grabado se conserva. 🎙 **Mi voz**: grabas tu voz por escena con el micrófono, subes un audio (por ejemplo la voz de anciano exportada de CapCut) o dejas la escena como *solo texto* (subtítulos al ritmo de lectura).
3. **Imagen del video.** Fondos animados según el ánimo de cada escena, el texto clave en grande, subtítulos en recuadro, tarjeta de título al inicio y cierre con el nombre del canal. Puedes añadir música de fondo propia.
4. **Exportación a MP4** (1280×720, H.264 + AAC) **en tu navegador**, con WebCodecs y un escritor MP4 propio. No depende de servidores de render.

Los proyectos, con su audio, se guardan en tu navegador (IndexedDB).

## Despliegue en Netlify

1. *Add new project → Import an existing project → GitHub* y elige este repositorio. No hace falta configurar nada del build: lo toma de `netlify.toml`.
2. En *Project configuration → Environment variables* añade estas variables (ver `.env.example`):
   - `APP_PASSWORD`: **obligatoria**. La eliges tú; sin ella la app no funciona.
   - `ANTHROPIC_API_KEY`: para el guion.
3. Ve a *Deploys → Trigger deploy → Deploy project* y abre el sitio. Entra con tu contraseña.

## Imágenes libres por escena

En el paso 2, **🖼 Buscar imágenes**: Claude propone qué buscar para cada escena y la app trae imágenes de **Wikimedia Commons** (solo dominio público, CC0, CC BY y CC BY-SA; sin claves). Cada escena tiene 🔎 buscar, ↻ otra, 📁 subir la tuya y ✕ quitar. En el video la imagen hace un acercamiento lento con fundidos; las verticales se muestran completas sobre un fondo desenfocado. El crédito aparece pequeño en una esquina (se puede apagar) y en el paso 4 está la lista de créditos para pegar en la descripción.

## Shorts, Reels y TikTok (hasta 1 minuto)

- En el paso 1 elige **Short / Reel / TikTok** (vertical 9:16) y la duración (30 s, 45 s o 1 min): Claude escribe un guion corto con gancho inicial, idea central y cierre, más el texto para publicar con hashtags.
- Desde un video largo ya escrito: botón **Crear Short** en el paso 2. Crea un proyecto nuevo con el resumen de la idea más poderosa del video.
- Se exporta en 1080×1920; los subtítulos quedan arriba de la zona de botones de las apps. Si con la voz pasa de 1 minuto, la app avisa.

## Música, intro y despedida

- **Música de fondo** (paso 4): cinco estilos de piano generados en el navegador (Piano en la niebla, Piano nocturno, Piano y lluvia, Vals lento, Piano melancólico). Son originales: no se descargan, no tienen derechos de autor. Se genera un bucle de 1.5 min sin cortes que se repite. También puedes usar tu propio archivo.
- **Intro y despedida**: sube tus videos (MP4/WebM, máx. 2 min). Se guardan en el navegador y se usan en todos los videos; el MP4 final queda intro → video generado → despedida.

## Subir PDF

En el paso 1, **📄 Subir PDF** acepta uno o varios PDF (apuntes, hojas de clase, capítulos). El navegador extrae el texto con pdf.js; si el PDF es escaneado (sin texto, hasta 4 MB) se manda tal cual y Claude lo lee como documento. Claude escribe el argumento usando **solo** lo que dice el material y avisa qué partes estaban incompletas. Lo que ya hubieras escrito se usa como enfoque.

## Saludo, despedida y botón Detener

- En el paso 2, arriba y abajo del guion, hay dos escenas fijas: **👋 Saludo de bienvenida** y **🙏 Despedida**. Llevan voz e imagen como cualquier escena; **⭐ Guardar como predeterminado** deja ese texto para todos los videos nuevos. Vacías, no salen en el video. Los shorts empiezan sin ellas.
- Mientras se genera algo (guion, imágenes, voz, PDF, modo automático o exportación) aparece **■ Detener** abajo a la derecha: corta la petición en curso y conserva lo que ya estaba hecho.

Cuando hay voz generada con IA, el video lleva la marca "Voz IA" y el cierre lo indica.

## Voces Estudio SAM (paso 3)

Un solo paso: eliges la voz (Documental, Filosófica profunda —predeterminada—, Profunda, Cálida, Juvenil, Documental cinematográfico, Reflexiva, Intensa motivacional estilo militar, Sabio sereno o Natural) y das **⏺ Grabar voz**. La app graba **una sola vez** cada escena con Google español (natural) y guarda esa grabación; la voz de estudio se crea a partir de ella en el navegador: tono, velocidad sin cambiar el tono (WSOLA), pausas, respiraciones, ecualización, compresión y sala.

- Cambiar voz, emoción, velocidad, pausas, respiraciones o velocidad variable se aplica **al instante a todas las escenas sin volver a grabar**. Solo la voz base o el énfasis (`*palabra*`) piden grabar de nuevo.
- Los videos anteriores grabados con voz natural se convierten solos, sin grabar otra vez.
- **▶ Probar** graba la frase de prueba una vez; luego cambias de voz y vuelves a probar al instante. Compartir la pantalla una vez sirve para probar y grabar.
- **↓ MP3 / ↓ WAV**: narración completa con la música del paso 4 (lamejs se descarga de jsDelivr la primera vez).
- **⚡ Hacer todo automático**: guion → imágenes → voz → video MP4.
- Son estilos **originales**: no imitan a ninguna persona real. Grabar requiere Windows/Chromebook (“Toda la pantalla” + “Compartir también el audio del sistema”).

## Mi voz (teleprompter)

En **🎙 Mi voz / sin voz**, **🎙 Grabar mi voz** abre un teleprompter: muestra el texto de cada escena en grande, grabas con el micrófono y das **Siguiente** (barra espaciadora); **↺ Repetir esta** y **■ Terminar** (Esc). Funciona en cualquier computadora (también Mac). La grabación original se guarda y **“Después, transformar mi voz en”** aplica cualquier voz de estudio (con la emoción, velocidad y pausas de Voces Estudio SAM) sin volver a grabar.

## Exportación robusta

El MP4 se dibuja en un lienzo de memoria normal (no de la tarjeta de video) y, si el navegador pierde el lienzo (“Failed to construct 'VideoFrame': Invalid source state”), se rehace y continúa. Se guardan pocas imágenes preparadas a la vez y se pide al equipo no suspender la pantalla durante la exportación.

## Director audiovisual (guiones con etiquetas)

En el paso 1, **¿Cómo usar tu texto?**:
- **✍️ Claude escribe el guion** a partir del argumento (y respeta sus etiquetas).
- **🎬 Mi texto ya es el guion**: Claude lo divide en escenas y lo dirige **sin cambiar las palabras** (`/api/direct`, por bloques de ~2 600 caracteres). Se verifica que al menos el 92 % de las palabras sea idéntico; si no, se usa el texto original. Si Claude no responde, se arma igual con el texto y sus etiquetas.

Etiquetas que entiende y **no se leen en voz alta**: `[TÍTULO]`, `[SUBTÍTULO]`, `[TEXTO EN PANTALLA]` (texto elegante en pantalla), `[VOZ INTENSA]`, `[VOZ SUAVE]`, `[VOZ REFLEXIVA]`, `[VOZ DRAMÁTICA]`, `[VOZ INSPIRADORA]`, `[PAUSA]` / `[PAUSA 2s]` (silencio real), `[ÉNFASIS]`, `[IMAGEN: …]`, `[MÚSICA: …]`, `[TRANSICIÓN: …]` y encabezados de storyboard (`ESCENA 03`, `VISUAL:`, `EMOCIÓN:`…).

Cada escena guarda su dirección (editable en el paso 2): título en pantalla, emoción, voz (intensidad, velocidad, pausas antes/después), imagen (metáfora visual + búsqueda para Wikimedia), cámara (zoom lento, fija, paneo, travelling, suave), transición (fundido, disolvencia, corte, zoom) y música. La voz de cada escena se ajusta sin volver a grabar.

## Música

14 estilos generados en el navegador (originales, sin derechos de autor ni reclamos): 5 de piano + Piano minimalista, Ambient filosófico, Cinemático emotivo, Inspirador, Épico cinematográfico, Chill ambient, Documental, Ambient oscuro y Amanecer. **🎬 Automática por escena** usa la música que el director eligió para cada parte (máximo 4 estilos, partes de al menos 25 s, transiciones de 4 s).

## Pruebas

```bash
npm test   # escritor MP4 (con ffmpeg), línea de tiempo y funciones del servidor
```

`tests/browser/` contiene una prueba completa en Chrome con el servidor simulado: entrar, generar el guion, generar la voz, ver la vista previa, exportar y comprobar que el proyecto se conserva al recargar.

## Requisitos para exportar

Chrome o Edge actualizados en una computadora (WebCodecs). Un video de 10 minutos tarda unos 2 a 3 minutos en exportarse.
