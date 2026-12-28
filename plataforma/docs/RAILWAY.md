# Despliegue en Railway

Revisión: 4 de noviembre de 2026. La entrega conserva status=draft, sin estímulos científicos, contacto ni política de conservación inventados. Preparar el despliegue no significa haberlo publicado.

## Qué subir

Descomprimir `release/PlataformaEscucha_Railway.zip`. La carpeta `PlataformaEscucha/`, con Dockerfile y package.json, es la raíz para un repositorio privado o CLI. El ZIP es un medio de entrega; no presupone un cargador de ZIP en Railway.

Incluir código, lockfile, Dockerfile, configuraciones, public/, src/, server/, study/, scripts/, audio/ y documentación/pruebas. Excluir .env, claves, node_modules, dist, resultados reales, exports/, cachés, release/ y carpetas de agentes/credenciales. Los ejemplos de docs/ están rotulados como simulados. Docker no publica audio/ ni los documentos: solo sirve dist/ y rutas autenticadas.

## Servicio persistente con panel administrativo

Copiar al panel los valores de `deploy/railway.settings.json`. Este archivo es una hoja de ajustes, no se ejecuta automáticamente. La referencia oficial consultada señala la deprecación de los antiguos railway.json/toml para servicios nuevos: [configuración Railway](https://docs.railway.com/infrastructure-as-code). Construcción mediante [Dockerfile](https://docs.railway.com/builds/dockerfiles).

- Builder Dockerfile, raíz de este proyecto; inicio `node server/index.mjs` (CMD de imagen).
- Healthcheck HTTP `/api/health`, timeout 120 s; reinicio ON_FAILURE, máximo 3; una réplica.
- Volumen persistente del servicio montado en `/data`. No montar sobre /app.
- `NODE_ENV=production`, `TRUST_PROXY=1`, `STUDY_FILE=/data/study.json`, `AUDIO_ROOT=/data/audio`.
- La imagen usa USER node por defecto. Railway monta volúmenes como root y documenta `RAILWAY_RUN_UID=0` para poder escribirlos: se incluye ese ajuste en la hoja. Alternativamente, preparar permisos UID 1000 con el operador y conservar node. [Permisos oficiales de volúmenes](https://docs.railway.com/volumes). Con RUN_UID=0 el proceso del contenedor se ejecuta como root; no afirmar lo contrario.
- `ADMIN_TOKEN`: secreto aleatorio de al menos 32 caracteres (preferible 32 bytes aleatorios en hexadecimal). Necesario para /admin. Nunca incluirlo en frontend, repositorio, URL o informe.
- PostgreSQL real y `DATABASE_URL` mediante referencia privada del servicio. El arranque crea/migra tres tablas y una secuencia sin truncar datos. PGlite solo se usa en pruebas.
- Dominio HTTPS: `PUBLIC_URL=https://dominio-real` sin rutas; si se omite se detecta RAILWAY_PUBLIC_DOMAIN. Dejar PORT a Railway. El servidor escucha 0.0.0.0.

Al primer inicio, si falta STUDY_FILE, se copia el borrador incluido; no se sobrescribe un manifiesto existente. El panel sube WAV a AUDIO_ROOT y actualiza STUDY_FILE mediante reemplazo atómico. Ambos deben estar en el volumen para sobrevivir a un redespliegue. Los archivos incluidos en la imagen no se copian automáticamente a un volumen montado: cargar los WAV por /admin o copiarlos explícitamente. El script de preflight debe ejecutarse una vez que estén disponibles los archivos; el volumen no está disponible en el build.

Una demo de solo lectura puede funcionar sin base ni clave con las rutas locales originales. El modo con administración/persistencia requiere las variables anteriores. Configurar el almacenamiento de PostgreSQL y sus respaldos por separado.

## Activar una convocatoria

1. Abrir /admin con la clave; conservar el JSON inicialmente en draft.
2. Paquete de estímulos (CONTRATO_PAQUETE_ESTIMULOS): descomprimir el zip en el equipo del operador y ejecutar `ADMIN_TOKEN=<clave> PUBLIC_URL=<https://dominio> npm run paquete:subir -- <carpeta>`. Sube cada WAV de audio/ con su ruta relativa (POST /api/admin/audio/file?path=f03/c02.wav; nunca sobrescribe, un archivo idéntico se informa como ya presente y uno distinto se rechaza), comprueba HUELLAS.sha256 en el servidor (POST /api/admin/audio/verify, equivalente a sha256sum -c dentro de AUDIO_ROOT) y valida study.json revisando los WAV, con avisos cuando un archivo no es PCM16 mono 48 kHz, no dura 8–10 s o lleva bloques JUNK/PAD. No guarda ni activa el manifiesto. La comprobación de huellas también está en /admin. La alternativa manual del panel, descrita a continuación, renombra a upload-UUID.wav y no sirve para un paquete con rutas.
   Carga manual: cargar WAV y copiar las rutas devueltas en reference/conditions[].file. Un archivo por condición, dos anclas por fragmento; original y copia oculta se asignan automáticamente. Solo WAV RIFF PCM16/24/32 o float32 mono/estéreo, 16–96 kHz. Mismo formato y muestras dentro de cada comparación, sin metadatos. Máximo 12 s y 16 MiB por archivo; 512 MiB por conjunto de archivos referenciados.
3. Completar contacto, consentimiento, conservación, práctica, fragmentos, sistemas, bitrate y versión. Ver study/example.active.json. Fijar las reglas protocol; no activar un filtro estadístico sin acordarlo con el investigador.
4. Revisar el protocolo y establecer protocolReviewed=true. Validar revisa siempre los WAV y su congruencia, también en draft; en draft no se exigen contacto, conservación ni revisión. Cambiar a active exige además esos campos.
5. Guardar y aplicar. Cambiar una convocatoria activa requiere una versión nueva; las sesiones antiguas no pueden continuar si cambia su versión/huella. Cerrar detiene escucha y nuevos envíos; exportación y recuperación de comprobantes siguen disponibles hasta su caducidad.
6. Si accessMode=invitation, generar códigos para la versión guardada y repartir uno por persona. Se descargan una sola vez; el servidor conserva huellas y consume el código al crear sesión. Una persona con dos códigos todavía podría repetir.
7. Pilotar en el dominio real, con personas y dispositivos reales. Verificar carga, cambios, bucles, mínimos/cobertura/100 según reglas, recuperación privada, envío, exportación y persistencia después de reiniciar.

La API entrega bytes verificados por SHA-256, sin ETag, Last-Modified o nombres reales, con private/no-store/no-transform. No se configura un CDN que recodifique. Comprobar proxy/CDN y TLS en la cuenta real; el código local no permite asegurar cómo está configurada una cuenta externa.

## Conservación, respaldos y análisis

protocol.retentionDays=null no elimina automáticamente. Un entero programa delete_after desde la creación de cada sesión, incluyendo sesiones completadas; el servidor elimina sus respuestas y sesión al arrancar y cada seis horas. Cambiar el protocolo no cambia la fecha de sesiones ya creadas. retentionPolicy es texto y debe coincidir con esa regla. La limpieza no elimina exportaciones, copias del navegador, respaldos ni WAV; el operador gestiona sus plazos.

En el equipo autorizado, con herramientas cliente PostgreSQL y variables del origen:

```sh
node --env-file=.env scripts/backup.mjs --backup backups/corte-01
```

Genera database.dump, study.json, audio/ y backup.json. La carpeta debe ser nueva. No modificar manifiesto o WAV durante la copia. El volcado de PostgreSQL es consistente; la copia posterior de archivos no comparte una transacción con él. El respaldo contiene datos privados: conservarlo cifrado fuera del volumen original.

Restauración: apuntar DATABASE_URL a una base NUEVA VACÍA y ejecutar `node --env-file=.env scripts/backup.mjs --restore-new backups/corte-01`. Rechaza bases con tablas y usa una transacción. Copiar study.json y audio/ del respaldo a un volumen nuevo antes de arrancar; esa copia es manual. La programación/cifrado de respaldos no se automatiza en la app; configurar backups del proveedor y probar restauración. La imagen de aplicación no incluye pg_dump, pg_restore o Python: estos comandos se ejecutan desde el equipo del operador.

`npm run export:analysis -- --out exports/corte-01` produce exportación 3.0 con cinco CSV, originales y diccionario. `python3 scripts/analizar.py exports/corte-01 --out exports/resumen-01` produce descriptivos. Ambos preservan los archivos originales.

## Verificación de destino pendiente

No se ha publicado ni accedido a una cuenta Railway. Comprobar dominio/TLS/origen, pg y migraciones, permisos reales de volumen, persistencia tras redeploy, tráfico y almacenamiento, respaldos externos, audios definitivos y salida acústica. Una réplica: limitador y cambios de configuración usan estado local; volúmenes Railway no soportan réplicas. [Restricciones de volumen](https://docs.railway.com/volumes/reference).
