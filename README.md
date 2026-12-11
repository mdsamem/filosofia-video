# Filosofía en Video

Crea videos de filosofía de 3 a 12 minutos a partir de un argumento:

1. **Guion con Claude.** Primero un esquema y después cada sección escena por escena. Cada escena tiene su narración, un texto clave en pantalla y un ánimo visual. Todo se puede editar.
2. **🎤 Voces de Microsoft (recomendado, gratis):** con `AZURE_SPEECH_KEY` y `AZURE_SPEECH_REGION` (nivel gratuito F0 de Azure Speech: 0.5 millones de caracteres al mes, unos 50 videos de 10 min) aparecen todas las voces neuronales en español (México, España, Argentina, Colombia…). La app va a una petición cada 3.2 s y espera sola si Microsoft pide pausa.
3. **Voz (sin clave extra).** 🗣 **Voz gratis en el navegador** con Piper (código abierto; voces en español como `es_MX-claude-high`): el modelo se descarga una sola vez de Hugging Face y la voz se genera en tu computadora, con control de tono para una voz más grave y pausada. ⭐ **Voces naturales del navegador** (Microsoft Edge: Jorge, Dalia… neuronales y gratuitas), grabadas compartiendo el audio del sistema mientras leen cada escena. Además: grabas tu voz por escena con el micrófono, subes un audio (por ejemplo la voz de anciano exportada de CapCut) o dejas la escena como *solo texto* (subtítulos al ritmo de lectura). **Opcional — voz IA:** Se genera con ElevenLabs (recomendado; tiene prioridad) o con OpenAI (`gpt-4o-mini-tts`, se retira el 6 de enero de 2027).
3. **Imagen del video.** Fondos animados según el ánimo de cada escena, el texto clave en grande, subtítulos en recuadro, tarjeta de título al inicio y cierre con el nombre del canal. Puedes añadir música de fondo propia.
4. **Exportación a MP4** (1280×720, H.264 + AAC) **en tu navegador**, con WebCodecs y un escritor MP4 propio. No depende de servidores de render.

Los proyectos, con su audio, se guardan en tu navegador (IndexedDB).

## Despliegue en Netlify

1. *Add new project → Import an existing project → GitHub* y elige este repositorio. No hace falta configurar nada del build: lo toma de `netlify.toml`.
2. En *Project configuration → Environment variables* añade estas variables (ver `.env.example`):
   - `APP_PASSWORD`: **obligatoria**. La eliges tú; sin ella la app no funciona.
   - `ANTHROPIC_API_KEY`: para el guion.
   - `OPENAI_API_KEY`: para la voz. Debe ser una clave de API real, que empieza con `sk-`.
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

## Aviso sobre la voz de OpenAI

OpenAI anunció que `gpt-4o-mini-tts`, `tts-1` y `tts-1-hd` **dejarán de funcionar el 6 de enero de 2027**. Para seguir usando la app después de esa fecha:

1. Crea una cuenta en ElevenLabs.
2. En su biblioteca de voces elige una voz de anciano y copia su *Voice ID*.
3. Configura `ELEVENLABS_API_KEY` y `ELEVENLABS_VOICE_ID`. Si ambas existen, ElevenLabs tiene prioridad sobre OpenAI. `ELEVENLABS_SPEED` (0.7–1.2, por omisión 0.9) ajusta el ritmo.

No hay que cambiar código.

Las políticas de OpenAI exigen avisar que la voz es generada por IA. Por eso el video lleva una marca "Voz IA" y el cierre lo indica.

## Pruebas

```bash
npm test   # escritor MP4 (con ffmpeg), línea de tiempo y funciones del servidor
```

`tests/browser/` contiene una prueba completa en Chrome con el servidor simulado: entrar, generar el guion, generar la voz, ver la vista previa, exportar y comprobar que el proyecto se conserva al recargar.

## Requisitos para exportar

Chrome o Edge actualizados en una computadora (WebCodecs). Un video de 10 minutos tarda unos 2 a 3 minutos en exportarse.
