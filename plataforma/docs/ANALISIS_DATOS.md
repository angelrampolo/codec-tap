# Datos para análisis

Exportación 3.0, implementada en `server/analysis.mjs`. El investigador entra en `/admin` con ADMIN_TOKEN o ejecuta `npm run export:analysis -- --out exports/corte-01` con PUBLIC_URL y ADMIN_TOKEN en su entorno. La clave no va en la URL. El script descarga un único conjunto coherente y escribe una carpeta nueva; nunca sobrescribe resultados anteriores.

Se entregan cinco CSV: puntuaciones (solo evaluación), sesiones, fragmentos (incluye práctica si se conserva), condiciones (identidad privada y huellas), eventos. Además: diccionario JSON, datos originales en raw-sessions.json y metadatos de exportación. CSV UTF-8 con BOM, coma, decimal punto, comillas escapadas, fechas UTC. Ausencia es null/celda vacía; cero no es ausencia. Las celdas que podrían convertirse en fórmulas se prefijan con apóstrofo; JSON conserva el valor original. Las notas no se transforman.

`docs/DICCIONARIO_DATOS.md` detalla todas las columnas. `docs/ejemplo-exportacion-simulada/` contiene datos artificiales rotulados. No son resultados de investigación.

Cada sesión congela el manifiesto, protocolo, semilla, ordinal, texto de consentimiento y asignación. Se incluyen edad por intervalo/idioma/audífonos opcionales, entorno declarado, orden, fechas, tiempos, activaciones, cobertura, eventos y frecuencia efectiva de AudioContext. El navegador declara las métricas: no prueban atención, identidad, audífonos ni salida acústica. Activación no significa reproducción completa; vueltas automáticas del bucle no incrementan play_count. El registro conserva hasta 500 eventos por pantalla y contabiliza el resto en events_dropped.

La regla opcional `protocol.quality` marca `analysis_included` y `exclusion_reason` con el umbral y proporción guardados en la sesión. Se excluye del resumen si la fracción de referencias ocultas por debajo del umbral es estrictamente mayor a maximumLowFraction. Las sesiones incompletas quedan fuera. No se borran notas ni datos originales por este filtro. La bandera fija hidden_reference_below_90 es descriptiva y distinta de la política configurable.

El panel muestra medias descriptivas de sistemas codec, agrupadas por estudio/versión/huella/sistema/bitrate/categoría. Primero promedia dentro de cada sesión, después entre sesiones, con igual peso por sesión. Puede desactivar el filtro en el gráfico; esto no cambia reglas ni datos guardados. Sesiones no equivale a personas únicas.

```sh
python3 scripts/analizar.py exports/corte-01 --out exports/resumen-01
```

Python usa biblioteca estándar y aplica las marcas de calidad exportadas. Produce medias_por_sesion.csv, descriptivos.csv, sesiones_excluidas.csv y lectura.json. No modifica los archivos de entrada, no mezcla controles con sistemas ni cuenta una sesión con más fragmentos como más personas. Produce media, mediana, desviación y extremos; pruebas inferenciales, intervalos de confianza y potencia estadística: no implementado. El equipo debe definir esas decisiones antes del análisis.

Si storeTraining=false, no se conservan notas, tiempos ni eventos de práctica en servidor o borrador local; solo training_completed. Las tablas todavía describen el fragmento de práctica asignado, con submitted=false y métricas ausentes. Los avances parciales se sincronizan pero no se incorporan como puntuaciones finales: las sesiones sin envío se exportan incompletas, sin imputar sus borradores.
