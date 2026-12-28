# Protocolo e integración del experimento

## Alcance

La denuncia de tesis incluye una evaluación perceptual bajo distintas condiciones de bitrate y tipo de audio. La plataforma separa la experiencia del participante de las decisiones experimentales. No fija todavía la lista de códecs, bitrates, participantes ni audios.

El diseño se basa en MUSHRA, método para evaluar calidad intermedia de audio. La entrega no equivale a una prueba validada ni certificada. Una convocatoria remota de voluntarios implica menos control del ambiente y del equipo que un laboratorio; deberá describirse así en la tesis.

## Fuentes consultadas

- ITU-R, **BS.1534-3**, *Method for the subjective assessment of intermediate quality level of audio systems*, edición de 2015 con modificaciones editoriales de marzo de 2023. [PDF oficial](https://www.itu.int/dms_pubrec/itu-r/rec/bs/R-REC-BS.1534-3-201510-I!!PDF-E.pdf). Consultar especialmente presentación de estímulos, anclas y entrenamiento.
- Schoeffler et al., **webMUSHRA — A Comprehensive Framework for Web-based Listening Tests**. [Artículo, DOI 10.5334/jors.187](https://doi.org/10.5334/jors.187). Referente para evaluación web; diferencia implementación y validez del protocolo.
- International Audio Laboratories Erlangen, [webMUSHRA](https://github.com/audiolabs/webMUSHRA) y [manual del experimentador](https://github.com/audiolabs/webMUSHRA/blob/master/doc/experimenter.md). Referente funcional de práctica, bucles, presentación ciega y aleatorización.
- Woods et al. (2017), **Headphone screening to facilitate web-based auditory experiments**. [Artículo en el sitio del laboratorio](https://mcdermottlab.mit.edu/papers/Woods_etal_2017_headphone_screening.pdf). Una declaración de uso de audífonos no sustituye una prueba acústica validada.

## Decisiones de la plataforma

El original está identificado. Cada fragmento añade una copia oculta del original y exige dos condiciones de ancla de 3,5 y 7 kHz. El servidor mezcla estas condiciones con los códecs y asigna letras neutrales; conserva el orden para que reanudar no cambie su significado. El rol de ancla es una declaración de configuración: el validador no demuestra que se haya aplicado el filtro correcto.

La escala va de 0 a 100. Cinco bandas orientan la calidad: muy mala, mala, regular, buena y excelente. Ninguna puntuación se envía por defecto: el control se presenta inicialmente sin responder. Se permiten empates y ceros.

Antes del estudio hay un fragmento de práctica que debe escucharse y puntuarse. Con protocol.storeTraining=true se guarda separado para trazabilidad; con false se descartan sus notas, métricas y eventos y solo se confirma su finalización. En ambos casos se excluye del CSV de puntuaciones experimentales. La práctica deberá representar los deterioros del estudio; un solo fragmento puede no bastar para un protocolo formal.

El transporte conserva la posición al cambiar de versión. Las fuentes tienen fundidos de salida y entrada de 5 ms con curva de coseno elevado, sin solaparlas; existe una pausa aproximada de 1 ms entre fundidos. El bucle es común a todas las versiones y su mínimo es 0,5 s. La plataforma limita los estímulos a 12 segundos. La versión actual no incluye una auditoría física de la salida de audio, medición de latencia ni verificación de filtros; hace falta pilotar con los estímulos reales.

La escucha mínima es configurable (`minListenSeconds`, dos segundos por defecto). Por defecto es un mínimo de interacción; listenMode=full exige además cubrir toda la duración, y require100 puede exigir al menos un 100. Ninguna regla acredita atención humana. Las métricas del navegador pueden manipularse. El servidor comprueba además el tiempo total transcurrido. Los requisitos de escucha sirven para evitar respuestas accidentales, no para autenticar a una persona.

## Antes de convocar

- Fijar la pregunta de investigación, lista de sistemas, bitrates, tipos de audio y número de fragmentos por persona. Evitar una prueba excesivamente larga; medir la duración con un piloto.
- Preparar material con permiso de uso, alinear contenido y retardos, igualar formatos, revisar niveles y clipping. No aplicar normalización independiente a cada códec. Validar las anclas según la recomendación.
- Revisar consentimiento, contacto y conservación. No están inventados un correo, una aprobación ética ni una cifra de participantes.
- Definir el criterio de selección de oyentes y, si corresponde, una comprobación acústica de audífonos. La casilla actual es solo autodeclaración.
- Definir por anticipado exclusiones y análisis. protocol.quality permite excluir del análisis según umbral/proporción predefinidos, conservando datos crudos y motivo. La bandera fija hidden_reference_below_90 es descriptiva y no sustituye esa política.
- Hacer un piloto humano en móvil y escritorio; comprobar comprensión, tiempos, escucha con dispositivos reales, fatiga y recepción de datos.

## Datos y análisis

Cada sesión guarda versión de estudio/consentimiento, perfil mínimo, orden aleatorio, fecha de inicio y asignación. Cada envío completo guarda puntuaciones, tiempos por versión y referencia, tiempo por fragmento y un comprobante UUID. La clave de acceso se almacena mediante hash; nunca se exporta.

CSV: una fila por sesión, fragmento y condición, con identidad real y letra presentada. Incluye bitrate cuando se definió, tipo de condición, estado completo/incompleto y bandera de referencia. JSON: conserva la asignación y las respuestas completas, incluida la práctica solo si se configuró su conservación. Las sesiones abandonadas tienen estado incompleto; no se inventan puntuaciones.

No hay gráficos públicos ni clasificaciones que puedan influir sobre oyentes posteriores. El panel privado muestra medias descriptivas y Python genera resúmenes con igual peso por sesión. Tamaño muestral, intervalos de confianza y análisis inferencial no están implementados.

## Revisión de implementación de noviembre de 2026

Se solicitan contextos de audio a la frecuencia del WAV y se registra su frecuencia efectiva; esto no mide el DAC ni garantiza ausencia de remuestreo posterior. Se rechazan WAV con metadatos identificadores y se exige igual precisión/codificación dentro del fragmento. Se verifica SHA-256 antes de servir cada archivo. El original y la referencia oculta siguen siendo identificables por igualdad de bytes: el ocultamiento de nombres no impide una inspección deliberada del contenido. La escucha con volumen de la aplicación cero no suma segundos; no se detecta el silencio del sistema operativo. Se registran activaciones, no vueltas de bucle. Ver RESPUESTAS_TECNICAS_PLATAFORMA.txt.
