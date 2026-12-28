# Evaluación de audio · Plataforma académica

Proyecto de la tesis de Ángel Ramiro Apolo Aguilar y Fernando José Terán Suárez, Ingeniería en Telecomunicaciones, Universidad de Cuenca. Tutor: Kenneth Palacio Baus, PhD.

La entrega está en **modo preparación**, sin audios reales y sin convocatoria abierta. Permite recorrer la interfaz, practicar con los controles, puntuar una maqueta y reanudarla. La demostración no crea sesiones ni envía puntuaciones al servidor. No hay resultados inventados.

## Ejecutar

Requiere Node.js 22.12 o posterior y npm.

```sh
npm ci
npm run build
npm start
```

Abrir `http://localhost:3000`. En modo preparación no hace falta una base de datos. Para desarrollo con recarga automática, mantener `npm start` en una terminal y ejecutar `npm run dev` en otra; Vite reenvía `/api` al servidor del puerto 3000.

## Entrega para Railway

El siguiente agente debe empezar por [CLAUDE_REVISAR_Y_DESPLEGAR.md](CLAUDE_REVISAR_Y_DESPLEGAR.md) y [docs/RAILWAY.md](docs/RAILWAY.md). Incluye Dockerfile verificado, hoja de ajustes para el panel, variables de ejemplo y endpoint de salud. **No se ha desplegado ni creado un proyecto externo.**

La descripción completa está en [RESPUESTAS_TECNICAS_PLATAFORMA.txt](RESPUESTAS_TECNICAS_PLATAFORMA.txt). El paquete transportable está en `release/PlataformaEscucha_Railway.zip`. Se descomprime antes de subir el proyecto desde repositorio o CLI.

## Qué está implementado

- Presentación del estudio, institución, responsables y procedimiento con lenguaje académico. Diseño visual minimalista en tonos cálidos, títulos serif y detalles del procedimiento desplegables.
- Preparación con consentimiento, práctica separada, comparación, revisión y confirmación real de recepción.
- Diseño adaptable, tipografías locales, navegación con teclado, etiquetas accesibles, foco visible y reducción de movimiento.
- En móvil: textos legibles, controles táctiles, puntuación numérica directa, acceso a la siguiente versión sin puntuar, reproductor que permanece visible al desplazarse y acciones accesibles al pie del panel. La disposición se adapta también al teclado y a pantallas horizontales.
- Motor Web Audio con una línea de tiempo común: precarga, cambio de versión sin reiniciar la posición, pausa, búsqueda, volumen compartido que se conserva entre fragmentos y al retomar la sesión, y repetición de un tramo de al menos 0,5 s.
- Asignación reproducible mediante semilla o rotación cíclica en servidor de fragmentos y versiones; original explícito, referencia oculta y dos anclas. Las identidades reales no se incluyen en el manifiesto enviado al participante.
- Puntuaciones inicialmente sin responder, escala 0–100, comprobación configurable de escucha mínima/completa y nota de 100, recuperación local y en otro dispositivo mediante código privado.
- Servidor Node/Express, persistencia PostgreSQL, validación de respuestas, autenticación de sesiones, envío idempotente y exportación administrativa CSV/JSON.
- Paquete para análisis: cinco tablas de puntuaciones, sesiones, fragmentos, condiciones y eventos; diccionario de variables, huellas SHA-256 de estímulos y filtro opcional por referencia oculta, gráfico administrativo y resumen descriptivo en Python sin dependencias.
- Validación previa de WAV: ruta segura, formato, duración, frecuencia, canales y número de muestras iguales dentro de un fragmento. Una configuración activa incompleta impide arrancar.

- Panel `/admin` para cargar WAV, editar/validar/aplicar el estudio, emitir códigos de un uso, consultar resultados y exportar.
- Práctica descartable, datos opcionales del oyente, copia del consentimiento, registro de eventos/cobertura y protección frente a guardados simultáneos.
- Conservación automática opcional por sesión y herramienta de respaldo/restauración a una base vacía. Instrucciones operativas en docs/RAILWAY.md.

## Pruebas

```sh
npm test
npm run build
npm run test:e2e
npm run study:check
npm run deploy:check
```

Las pruebas de API usan PostgreSQL embebido PGlite con el mismo esquema SQL. Las de navegador levantan dos servidores efímeros: preparación y estudio de prueba; generan tonos sintéticos únicamente en una carpeta temporal. Esos tonos no son estímulos científicos ni se incluyen en la aplicación de producción.

Las pruebas de navegador requieren Chrome. Aquí se utiliza `/opt/google/chrome/chrome`. En otra máquina configurar `CHROME_PATH` con la ruta de Chrome/Chromium. Ejemplo Linux: `CHROME_PATH=/usr/bin/chromium npm run test:e2e`. `--no-sandbox` se usa solamente en la configuración de QA de este entorno.

Capturas: [inicio](docs/preview-desktop.png), [comparación](docs/preview-comparison.png), [inicio móvil](docs/preview-mobile-home.png), [comparación móvil](docs/preview-mobile.png). El informe de pruebas está en [docs/VERIFICACION.md](docs/VERIFICACION.md).

## Preparar el estudio real

1. Revisar el protocolo, consentimiento, contacto, política de conservación (`retentionPolicy` y `protocol.retentionDays` del JSON) y muestra de participantes con el tutor. Decidir códecs, bitrates y fragmentos; el orden de las letras no tiene significado fijo.
2. Preparar los WAV alineados, sin etiquetas de metadatos, y las dos anclas fuera de la plataforma. Máximo 16 MiB y 12 s por archivo. El formato sugerido es PCM16 o float32; la codificación PCM/float, profundidad, canales, frecuencia y longitud deben coincidir en cada comparación. Mantener un nivel consistente, sin normalizar cada condición por separado.
3. Usar el panel `/admin` con ADMIN_TOKEN o copiar y adaptar `study/example.active.json`. Es una **plantilla**, sus rutas no existen y no debe activarse sin completarla. Identidades, bitrates y rutas son privados del servidor.
4. Configurar PostgreSQL, el dominio público, una clave administrativa aleatoria y las variables de `.env.example`.
5. Ejecutar `npm run study:check`, pilotar con audios reales y confirmar el funcionamiento en los navegadores de la convocatoria.
6. Cambiar `status` a `active` y asignar una nueva `version` cada vez que se cambien estímulos o condiciones. Un cambio de versión invalida los envíos nuevos de sesiones anteriores.

No se afirma conformidad formal con ITU-R BS.1534-3: esta entrega es una plataforma basada en MUSHRA que todavía necesita estímulos, revisión y piloto. Ver [docs/METODOLOGIA.md](docs/METODOLOGIA.md).

## Datos listos para analizar

Con `PUBLIC_URL` y `ADMIN_TOKEN` configurados:

```sh
npm run export:analysis -- --out exports/corte-01
python3 scripts/analizar.py exports/corte-01 --out exports/resumen-01
```

La descarga se realiza desde un único corte del servidor. No se sobrescriben exportaciones ni se transforman faltantes en ceros. La práctica está separada y los controles ocultos están identificados. Ver [guía de análisis](docs/ANALISIS_DATOS.md) y [diccionario de columnas](docs/DICCIONARIO_DATOS.md).

## Organización

```text
src/                 Interfaz React/TypeScript y motor de audio
server/              API, asignación ciega, PostgreSQL y exportación
study/               Configuración privada del experimento
audio/               WAV privados; vacío y excluido de Git por defecto
scripts/             Validación, exportación y resumen descriptivo
tests/               API, protocolo y navegador
docs/                Metodología, despliegue, capturas y comprobaciones
```

El proyecto no solicita micrófono ni utiliza analítica, anuncios o servicios externos de tipografías. No se importa código de webMUSHRA: se consultó su metodología y diseño de interacción; la implementación es propia.

## Vista "Comprime tu audio" (27-dic-2026)
Demostración en vivo del códec propio dentro de `/evaluacion`: el usuario sube un audio y el servidor lo comprime y reconstruye con el modelo 3c (trabajador Python en `codec/`, rutas `/api/codec/*` en `server/codec.mjs`, vista en `server/codec-vista.mjs` y `server/codec-app.js`). Requiere Python con torch en la imagen (ver Dockerfile) o `CODEC_PYTHON` en local; con `CODEC_DISABLED=1` la vista avisa que el códec no está disponible. Detalle en `entregas/comprime_tu_audio_20261227.md`.

## Rediseño de /evaluacion (27-dic-2026)

Página única de estilo editorial (barra local, portada blanca, capítulos numerados con una figura por pregunta, demo del códec con animación continua y audible). Detalles y banco de pruebas en `entregas/rediseno_evaluacion_20261227.md`. Banco: `node scripts/banco-pruebas-evaluacion.mjs https://escucha-ucuenca.up.railway.app salida/`.

En local el estudio es borrador y la escucha sale vacía; con `RESULTADOS_ESPEJO=https://escucha-ucuenca.up.railway.app` el servidor local muestra los agregados públicos de producción.
