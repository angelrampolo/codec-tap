# Diccionario de datos — exportación 3.0

Generado desde server/analysis.mjs. null en JSON y celda vacía en CSV son ausencia; 0 es una puntuación válida.

## puntuaciones.csv

Clave: session_id, trial_id, condition_id

| Columna | Tipo | Descripción |
| --- | --- | --- |
| session_id | uuid | Sesión seudónima. No demuestra que cada sesión pertenezca a una persona diferente. |
| study_id | string | Identificador del estudio; desconocido para sesiones anteriores a esta ampliación. |
| study_version | string | Versión del protocolo y de los estímulos. |
| manifest_sha256 | string | Huella de configuración y archivos validada al arrancar el estudio. |
| status | enum | complete = envío confirmado; incomplete = sesión creada sin envío completo. |
| response_id | uuid | Comprobante único del envío. |
| trial_id | string | Identificador estable del fragmento dentro de una versión. |
| trial_order | integer | Posición del fragmento, empezando en 1. |
| category | string | Tipo de audio definido por el investigador. |
| condition_key | sha256 | Clave para enlazar con conditions. |
| condition_id | string | Identificador de condición dentro del fragmento. |
| system_id | string | Identidad estable del sistema, sin depender de la letra visible. |
| condition_label | string | Nombre del sistema o control, solo para el investigador. |
| role | enum | codec, anchor35, anchor70 o hiddenReference. |
| bitrate_kbps | number | Tasa nominal configurada para esta condición; no medida por el navegador. Unidad: kbps |
| display_order | integer | Posición de la versión en la pantalla, desde 1. |
| alias | string | Letra presentada al oyente. |
| score | integer | Calidad indicada por el oyente, sin transformar. Unidad: 0–100 |
| listened_seconds | number | Tiempo de reproducción acumulado de esta versión; puede incluir repeticiones. Autodeclarado por el navegador. Unidad: s |
| play_count | integer | Activaciones de reproducción por el oyente; incluye reanudaciones, no vueltas automáticas del bucle. Ausente en sesiones antiguas. |
| experience | enum | habitual, musica, audio o prefiero-no-decir. |
| hidden_reference_below_90 | boolean | La referencia oculta del fragmento recibió menos de 90. No implica exclusión automática. |
| analysis_included | boolean | Incluida en análisis por la política guardada al crear la sesión. Los datos crudos se conservan. |
| exclusion_reason | string | incomplete, missing_hidden_reference o hidden_reference_policy; vacío si incluida. |
| covered_seconds | number | Unión de tramos reproducidos con volumen positivo según el navegador. No acredita atención. Unidad: s |

## sesiones.csv

Clave: session_id

| Columna | Tipo | Descripción |
| --- | --- | --- |
| session_id | uuid | Sesión seudónima. No demuestra que cada sesión pertenezca a una persona diferente. |
| study_id | string | Identificador del estudio; desconocido para sesiones anteriores a esta ampliación. |
| study_version | string | Versión del protocolo y de los estímulos. |
| manifest_sha256 | string | Huella de configuración y archivos validada al arrancar el estudio. |
| status | enum | complete = envío confirmado; incomplete = sesión creada sin envío completo. |
| response_id | uuid | Comprobante del envío completo. |
| consent_version | string | Versión del consentimiento aceptado. |
| started_at_utc | datetime | Creación de sesión en el servidor. |
| submitted_at_utc | datetime | Primera recepción confirmada por el servidor. |
| wall_seconds | number | Tiempo entre creación y envío; incluye pausas y ausencias, no solo escucha. Unidad: s |
| experience | enum | Experiencia declarada opcional. |
| adult_confirmed | boolean | Confirmación de 18 años o más. |
| headphones_confirmed | boolean | Uso de audífonos autodeclarado; no prueba acústica. |
| quiet_confirmed | boolean | Ambiente tranquilo autodeclarado. |
| viewport_class | enum | compact <=600 px, medium <=1024 px, wide >1024 px, al iniciar. No identifica un dispositivo físico. |
| pointer_type | enum | coarse, fine o none, al iniciar la sesión. |
| trials_assigned | integer | Número de fragmentos experimentales asignados. |
| trials_submitted | integer | Número de fragmentos experimentales en el envío recibido. |
| ratings_submitted | integer | Cantidad de puntuaciones experimentales válidas recibidas. |
| training_submitted | boolean | El envío incluye la práctica. |
| hidden_reference_low_count | integer | Fragmentos enviados con referencia oculta inferior a 90. |
| hidden_reference_low_fraction | number | Proporción de referencias ocultas inferiores a 90 entre las referencias evaluadas. Unidad: 0–1 |
| constant_scores_trial_count | integer | Fragmentos con todas sus versiones puntuadas igual; bandera descriptiva. |
| analysis_included | boolean | Incluida en análisis por la política guardada al crear la sesión. Los datos crudos se conservan. |
| exclusion_reason | string | incomplete, missing_hidden_reference o hidden_reference_policy; vacío si incluida. |
| age_range | string | Intervalo de edad opcional. |
| language | string | Idioma declarado opcional. |
| headphones_model | string | Modelo declarado opcional. |
| browser_user_agent | string | Cadena userAgent declarada al iniciar. |
| platform | string | Plataforma declarada por navegador. |
| browser_language | string | Idioma del navegador. |
| consent_text | string | Copia exacta del texto de consentimiento, contacto y conservación al crear la sesión. |
| randomization_seed | string | Semilla privada para reproducir orden con el mismo algoritmo y manifiesto. |
| assignment_ordinal | integer | Ordinal global de asignación del servidor; base cero. |
| protocol_json | json | Reglas congeladas al iniciar, serializadas como JSON en esta columna. |
| training_completed | boolean | Práctica validada, incluso si se descartaron sus notas. |
| progress_revision | integer | Revisión persistida del avance. |
| delete_after_utc | datetime | Fecha de eliminación configurada; null significa sin borrado automático. |

## fragmentos.csv

Clave: session_id, phase, trial_id

| Columna | Tipo | Descripción |
| --- | --- | --- |
| session_id | uuid | Sesión seudónima. No demuestra que cada sesión pertenezca a una persona diferente. |
| study_id | string | Identificador del estudio; desconocido para sesiones anteriores a esta ampliación. |
| study_version | string | Versión del protocolo y de los estímulos. |
| manifest_sha256 | string | Huella de configuración y archivos validada al arrancar el estudio. |
| phase | enum | training = práctica; evaluation = evaluación experimental. |
| trial_id | string | Identificador estable del fragmento dentro de una versión. |
| trial_title | string | Título neutral del fragmento. |
| category | string | Tipo de audio. |
| trial_order | integer | Posición dentro de la fase, desde 1. |
| condition_count | integer | Número de versiones, incluidos los controles ocultos. |
| submitted | boolean | Hay respuesta recibida para este fragmento. |
| duration_seconds | number | Duración del original. Unidad: s |
| sample_rate_hz | integer | Frecuencia del WAV de referencia antes de cualquier remuestreo del navegador. Unidad: Hz |
| channels | integer | Número de canales del original. |
| reference_sha256 | sha256 | Huella del WAV original. |
| elapsed_seconds | number | Tiempo de permanencia acumulado en la pantalla; incluye pausas. Unidad: s |
| reference_listened_seconds | number | Reproducción acumulada del original explícito. Unidad: s |
| versions_listened_seconds | number | Suma de reproducción acumulada de las versiones. Unidad: s |
| minimum_listen_seconds | number | Umbral de interacción configurado, no prueba de atención. Unidad: s |
| reference_play_count | integer | Activaciones del original; incluye reanudaciones, no vueltas del bucle. |
| audio_context_sample_rate_hz | integer | Frecuencia real del AudioContext declarada por el navegador; no mide el DAC. Unidad: Hz |
| browser_resampled | boolean | Frecuencia del AudioContext distinta de la del WAV; null si falta información. |
| hidden_reference_score | integer | Puntuación de la copia oculta del original. Unidad: 0–100 |
| hidden_reference_below_90 | boolean | Referencia oculta inferior a 90. |
| anchor35_score | integer | Puntuación del ancla de 3,5 kHz. Unidad: 0–100 |
| anchor70_score | integer | Puntuación del ancla de 7 kHz. Unidad: 0–100 |
| constant_scores | boolean | Todas las versiones puntuadas igual. No se descartan automáticamente. |
| reference_covered_seconds | number | Cobertura del original, sin sumar repeticiones. Unidad: s |
| event_count | integer | Eventos guardados, máximo 500 por pantalla. |
| events_dropped | integer | Eventos adicionales omitidos tras alcanzar el límite. |

## condiciones.csv

Clave: condition_key

| Columna | Tipo | Descripción |
| --- | --- | --- |
| condition_key | sha256 | Identidad reproducible de condición y fragmento, independiente de la aleatorización. |
| study_id | string | Identificador del estudio; desconocido para sesiones anteriores a esta ampliación. |
| study_version | string | Versión del protocolo y de los estímulos. |
| manifest_sha256 | string | Huella de configuración y archivos validada al arrancar el estudio. |
| phase | enum | training = práctica; evaluation = evaluación experimental. |
| trial_id | string | Identificador estable del fragmento dentro de una versión. |
| condition_id | string | ID local de condición. |
| system_id | string | Sistema estable entre fragmentos; por defecto, condition_id. |
| condition_label | string | Nombre privado de la condición. |
| role | enum | codec, anchor35, anchor70 o hiddenReference. |
| bitrate_kbps | number | Tasa nominal declarada. Unidad: kbps |
| source_sha256 | sha256 | Huella de los bytes WAV presentados para esta condición. |
| sample_rate_hz | integer | Frecuencia del archivo WAV. Unidad: Hz |
| channels | integer | Canales del WAV. |
| frames | integer | Muestras por canal. |
| duration_seconds | number | Duración del WAV. Unidad: s |

## eventos.csv

Clave: session_id, phase, trial_id, sequence

| Columna | Tipo | Descripción |
| --- | --- | --- |
| session_id | uuid | Sesión seudónima. No demuestra que cada sesión pertenezca a una persona diferente. |
| study_id | string | Identificador del estudio; desconocido para sesiones anteriores a esta ampliación. |
| study_version | string | Versión del protocolo y de los estímulos. |
| manifest_sha256 | string | Huella de configuración y archivos validada al arrancar el estudio. |
| phase | enum | training = práctica; evaluation = evaluación experimental. |
| trial_id | string | Identificador estable del fragmento dentro de una versión. |
| sequence | integer | Secuencia de evento en la pantalla; base cero. |
| elapsed_seconds | number | Instante relativo a permanencia acumulada en pantalla. Unidad: s |
| event_type | enum | play, pause, seek, volume, region, loop, score o visibility. |
| alias | string | Letra visible o Original; null para eventos globales. |
| condition_id | string | Condición privada o null para original/eventos globales. |
| value | number | Nota 0–100, volumen 0–100, segundo de seek/inicio de región, o booleano 0/1 de loop/visibility según evento. |
| end | number | Fin de región cuando corresponde. Unidad: s |

