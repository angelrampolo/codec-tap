# codec-tap

Código del trabajo de titulación sobre compresión neuronal de audio (códec tap), Ingeniería en Telecomunicaciones, Universidad de Cuenca. Autores: Ángel Apolo y Fernando Terán.

Acompaña al anexo A de la memoria. Dos partes:

- `codec/`: inferencia del códec tap (24 kHz, PQMF + cuantización vectorial residual, 0,75 a 12 kbps). `codificar.py` y `decodificar.py` son la línea de comandos; `servidor_codec.py` expone el códec por HTTP para la plataforma. Los pesos entrenados no están en el árbol por su tamaño: se publican en la sección Releases y se copian a `codec/modelo/` y `codec/postfiltro/`.
- `plataforma/`: plataforma web de evaluación subjetiva (prueba MUSHRA según ITU-R BS.1534) y tablero de resultados objetivos. Node.js 22 o posterior: `npm ci`, `npm run build`, `npm start`. Variables de entorno en `plataforma/.env.example`. No se incluyen audios de la prueba ni datos de participantes.

Los códecs de referencia (AAC, Opus, DAC, SoundStream) no se redistribuyen aquí; se citan en la memoria.
