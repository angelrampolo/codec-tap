# Verificación de la entrega — 4 de noviembre de 2026

Esta revisión corresponde a la ampliación con administración, protocolo configurable, recuperación servidor, eventos y exportación 3.0. Se usan tonos/respuestas sintéticos, nunca datos científicos reales.

| Comprobación | Resultado observado |
| --- | --- |
| npm run build | TypeScript y Vite correctos |
| npm test | 12 pruebas aprobadas; ninguna omitida en este equipo |
| Navegador: interfaz, móvil, audio, recuperación y administración | 11 pruebas aprobadas |
| Navegador: cobertura completa, 100 obligatorio y práctica descartable | 1 prueba aprobada en ejecución dirigida posterior |
| npm run study:check | Borrador válido, sin WAV referenciados |
| npm run deploy:check | Entorno draft y dist válidos |
| Docker build -t escucha-railway:revision3 . | Imagen construida correctamente con npm ci |
| Smoke de la imagen, PORT=8080 y UID 1000 | /, /admin y /api/study HTTP 200; health correcto; crea /data/study.json y /data/audio |
| npm start en localhost:3000 | API responde con protocolo ampliado, status=draft y available=false |

Las 12 comprobaciones de navegador se verificaron en dos ejecuciones (11 + 1); no se afirma que las 12 pasaron juntas. La prueba adicional intentaba puntuar antes de que se montaran los controles: se corrigió la espera de visibilidad y pasó. No se relajaron las condiciones de escucha ni puntuación de la aplicación. Hubo intentos iniciales en los que el entorno restringido impidió abrir puertos; los comandos independientes permitidos ejecutaron las pruebas correctamente.

## Cobertura

- study.test.mjs: WAV, metadatos, tamaño, precisión, anclas, asignación pública, alineación estructural, notas/tokens/tiempos y CSV.
- api.test.mjs: autenticación, bytes íntegros, cambios de WAV rechazados, cabeceras, envío único, exportación y origen.
- protocol.test.mjs: cobertura sin sumar duplicados, mínimo/100, práctica descartable, semilla/rotación, filtros que preservan datos crudos, administración HTTP, subidas, códigos consumidos, revisión de progreso, conflictos, recuperación, borrado por plazo.
- analysis.test.mjs: cero frente a ausencia, práctica separada, huellas, todas las columnas, compatibilidad con sesiones antiguas y resumen Python con igual peso por sesión.
- audio.test.mjs: posición al alternar, búsqueda fuera del bucle desactivado, cancelación de reproducción pendiente, cobertura con repeticiones/saltos/volumen cero.
- runtime.test.mjs: puerto, origen, secreto mínimo y HTTPS activo en producción.
- backup.test.mjs: levanta PostgreSQL 18 real aislado en /tmp, respalda, restaura, verifica una fila y rechaza destino con tablas; limpia la base al terminar. En otros equipos omite esta prueba si no existe /usr/lib/postgresql/18/bin/initdb, y debe reportarse ese salto.
- tests/browser/: seis tamaños de pantalla, demo y regreso, accesibilidad automatizada, audio real sintetizado, reintento tras error de envío, métricas, volumen cero, recuperación en contexto nuevo, conflicto con otra pestaña, panel administrativo, reglas full/100 y descarte de práctica local/servidor.

La API habitual se prueba con PGlite y el mismo esquema SQL; el respaldo/restauración sí se verificó con PostgreSQL 18 real local. No equivale a verificar el servicio PostgreSQL de Railway.

## Límites de esta verificación

No se ha desplegado Railway ni probado un volumen externo real, TLS/proxy/CDN del destino, cargas concurrentes masivas, restauración de backups de producción, Safari/Firefox, dispositivos físicos o salida acústica. El smoke de Docker crea rutas dentro de un contenedor desechable: no demuestra persistencia de un volumen después de redesplegar. El usuario debe aportar WAV definitivos, contacto, consentimiento/política de conservación y protocolo revisados. El estado entregado continúa en draft.

Ver RESPUESTAS_TECNICAS_PLATAFORMA.txt y docs/RAILWAY.md para comportamiento exacto y pasos pendientes del destino.
