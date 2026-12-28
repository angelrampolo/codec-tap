/* Demostración del códec tap en /evaluacion. */
(function () {
  'use strict';

  const vista = document.querySelector('#v-codec');
  if (!vista?.querySelector('#cx-formulario')) return;
  let enPantalla = false;
  const visible = () => enPantalla;
  const $ = id => document.getElementById('cx-' + id);
  const limitar = (x, max = 1) => Math.max(0, Math.min(x, max));
  const fmt = (x, d) => Number.isFinite(x) ? (d == null ? String(x) : x.toFixed(d)).replace('.', ',') : 'Sin dato';
  const entero = x => String(x).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const tasa = x => fmt(x) + ' kbps';
  const hz = x => fmt(x / 1000) + ' kHz';
  const seg = x => fmt(x, x < 1 ? 3 : 2) + ' s';
  const kb = bytes => fmt(bytes / 1000, bytes < 1000 ? 3 : 1) + ' kB';
  const base = nombre => nombre.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_') || 'audio';
  const libros = n => n + (n === 1 ? ' codebook' : ' codebooks');
  const banda = ([lo, hi]) => fmt(lo / 1000) + ' a ' + fmt(hi / 1000);
  let iniciado = false, reducir, info, entrada, resultado, archivoCod;
  let preparando = false, comprimiendo = false, leyendoCod = false, decodificando = false;
  let kbps = 6;

  function mensaje(id, texto = '', error = false) {
    $(id).textContent = texto;
    $(id).classList.toggle('cx-error', error);
  }

  function crear(tipo, texto, clase) {
    const el = document.createElement(tipo);
    if (texto != null) el.textContent = texto;
    if (clase) el.className = clase;
    return el;
  }

  async function solicitar(ruta, cuerpo) {
    let respuesta;
    try {
      respuesta = await fetch('/api/codec/' + ruta, cuerpo ? {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: cuerpo
      } : {});
    } catch {
      throw Error('No se pudo conectar con el servidor. Comprueba tu conexión y vuelve a intentarlo.');
    }
    const datos = await respuesta.json().catch(() => null);
    if (respuesta.ok && datos && datos.disponible !== false) return datos;
    const errores = {
      413: 'El archivo supera el límite permitido. Elige un fragmento más corto.',
      422: datos?.error || 'No se pudo interpretar el archivo. Revisa su formato.',
      429: 'Se recibieron demasiadas solicitudes. Espera un momento y vuelve a intentarlo.',
      503: datos?.error || 'El servidor está ocupado. Inténtalo en unos segundos.',
      504: 'El códec tardó demasiado en responder. Prueba con un fragmento más corto.'
    };
    if (ruta === 'info' && (respuesta.status === 503 || datos?.disponible === false))
      throw Error('El códec no está disponible en este servidor.');
    throw Error(errores[respuesta.status] || 'No se pudo procesar el audio. Vuelve a intentarlo.');
  }

  async function cargarModelo() {
    $('reintentar').hidden = true;
    $('modelo').ariaBusy = 'true';
    mensaje('modelo', 'Cargando el modelo…');
    try {
      info = await solicitar('info');
      $('limite').textContent = fmt(info.max_s) + ' s';
      $('filtro').hidden = !info.post_disponible;
      const a = info.arquitectura;
      $('hz-ab').textContent = $('hz-wav').textContent = hz(a.sr);
      $('params').textContent = fmt(a.parametros / 1e6, 1) + ' millones de parámetros.';
      $('analisis').textContent = 'Audio mono a ' + hz(a.sr) + '. El banco de filtros PQMF separa ' + a.bandas_hz.length + ' subbandas.';
      $('pasos').textContent = 'Red convolucional con pasos de ' + a.strides.join(' · ') + '.';
      $('forma').textContent = a.lat + ' dimensiones por cada ' + a.submuestreo_total + ' muestras de entrada.';
      $('diccionarios').textContent = 'Hasta ' + info.n_q + ' diccionarios de ' + a.codebook_tam + ' entradas. ';
      $('tasa-tecnica').textContent = a.bits + ' bits por índice y ' + a.tramas_s +
        ' tramas por segundo. Cada diccionario añade ' + tasa(info.kbps_por_codebook) + '.';
      cargarEjemplos(info.ejemplos || []);
      for (const valor of info.kbps_opciones) {
        const boton = crear('button', tasa(valor));
        boton.type = 'button';
        boton.append(crear('small', libros(valor / info.kbps_por_codebook)));
        boton.addEventListener('click', () => elegirTasa(valor));
        $('tasas').append(boton);
      }
      elegirTasa(info.kbps_opciones.includes(6) ? 6 : info.kbps_opciones[0]);
      $('formulario').hidden = $('decodificador').hidden = false;
      mensaje('modelo', 'Códec tap listo');
      $('modelo').classList.add('cx-listo');
    } catch (error) {
      mensaje('modelo', error.message, true);
      $('reintentar').hidden = false;
    } finally {
      $('modelo').ariaBusy = 'false';
    }
  }

  function cargarEjemplos(ejemplos) {
    if (ejemplos.length) $('ejemplos').append(crear('p', ejemplos.length === 1 ? 'Audio de ejemplo' : 'Audios de ejemplo', 'cx-subtitulo'));
    for (const ejemplo of ejemplos) {
      const tarjeta = crear('div', null, 'cx-ejemplo');
      const texto = crear('div');
      const titulo = ejemplo.nombre || ejemplo.archivo;
      const descripcion = ejemplo.descripcion || [ejemplo.duracion_s && seg(ejemplo.duracion_s), kb(ejemplo.bytes)].filter(Boolean).join(' · ');
      texto.append(crear('strong', titulo),
        crear('small', descripcion.replace(/(\d) (s|kHz)\b/g, '$1 $2')));
      const usar = crear('button', 'Usar', 'cx-secundario');
      usar.type = 'button';
      usar.setAttribute('aria-label', 'Usar ' + titulo);
      usar.addEventListener('click', () => cargarEntrada(null, ejemplo));
      tarjeta.append(texto, usar);
      $('ejemplos').append(tarjeta);
    }
  }

  function marcar(grupo, indice) {
    Array.from($(grupo).children).forEach((b, i) => {
      b.classList.toggle('activo', i === indice);
      b.setAttribute('aria-pressed', String(i === indice));
    });
  }

  function elegirTasa(valor) {
    kbps = valor;
    marcar('tasas', info.kbps_opciones.indexOf(valor));
    const max = info.post_n_q_max * info.kbps_por_codebook;
    if (valor > max) $('post').checked = false;
    $('explicacion').textContent = valor > max ? 'Disponible hasta ' + tasa(max) + '.' : '';
    actualizarControles();
    estadoSeleccion();
  }

  function actualizarControles() {
    $('comprimir').disabled = preparando || comprimiendo || !entrada;
    $('comprimir').querySelector('span').textContent = comprimiendo ? 'Comprimiendo…' : 'Comprimir';
    $('elegir').disabled = preparando || comprimiendo;
    $('ejemplos').querySelectorAll('button').forEach(b => { b.disabled = $('elegir').disabled; });
    for (const b of $('tasas').children) b.disabled = comprimiendo;
    $('post').disabled = comprimiendo || !info.post_disponible || kbps > info.post_n_q_max * info.kbps_por_codebook;
  }

  function estadoSeleccion() {
    const distinto = resultado && (resultado.kbps_nominal !== kbps || resultado.post !== $('post').checked);
    mensaje('estado', distinto ? 'Pulsa Comprimir para actualizar el resultado con estos ajustes.' : '');
  }

  function zona(sufijo, recibir) {
    const zona = $('zona' + sufijo), selector = $('archivo' + sufijo);
    $('elegir' + sufijo).addEventListener('click', () => selector.click());
    selector.addEventListener('change', () => {
      if (selector.files[0]) recibir(selector.files[0]);
      selector.value = '';
    });
    zona.addEventListener('dragover', e => {
      e.preventDefault();
      zona.classList.add('cx-arrastre');
    });
    zona.addEventListener('dragleave', e => {
      if (!zona.contains(e.relatedTarget)) zona.classList.remove('cx-arrastre');
    });
    zona.addEventListener('drop', e => {
      e.preventDefault();
      zona.classList.remove('cx-arrastre');
      if (e.dataTransfer.files[0]) recibir(e.dataTransfer.files[0]);
    });
  }

  // decodeAudioData entrega la frecuencia del contexto. Se consulta el contenedor
  // antes de que el navegador tome posesión del ArrayBuffer.
  function frecuenciaArchivo(buffer) {
    const v = new DataView(buffer), n = buffer.byteLength;
    if (n < 32) return null;
    const marca = (p, s) => p + s.length <= n && [...s].every((c, i) => v.getUint8(p + i) === c.charCodeAt(0));
    if (marca(8, 'WAVE')) {
      for (let p = 12; p + 16 <= n;) {
        if (marca(p, 'fmt ')) return v.getUint32(p + 12, true);
        const largo = v.getUint32(p + 4, true);
        p += 8 + largo + largo % 2;
      }
      return null;
    }
    if (marca(0, 'fLaC')) return v.getUint32(18) >>> 12;
    if (marca(0, 'OggS')) {
      const p = 27 + v.getUint8(26);
      if (p + 16 > n) return null;
      if (marca(p + 1, 'vorbis')) return v.getUint32(p + 12, true);
      if (marca(p, 'OpusHead')) return v.getUint32(p + 12, true) || null;
      return null;
    }
    if (marca(4, 'ftyp')) {
      // En M4A se omite la carga mdat y se busca la descripción de la pista de audio en moov.
      for (let p = 0; p + 8 <= n;) {
        const largo = v.getUint32(p);
        if (largo < 8) break;
        if (marca(p + 4, 'moov')) {
          for (let i = p + 8; i + 36 <= Math.min(p + largo, n); i++) {
            if (v.getUint8(i) === 109 && marca(i, 'mp4a') && marca(i - 16, 'stsd')) return v.getUint16(i + 28);
          }
        }
        p += largo;
      }
      return null;
    }
    // Cabecera MPEG, con o sin bloque ID3v2.
    let p = 0;
    if (marca(0, 'ID3')) {
      for (let i = 6; i < 10; i++) p = p * 128 + (v.getUint8(i) & 127);
      p += 10;
    }
    for (let i = p; i + 4 <= Math.min(p + 4096, n); i++) {
      const h = v.getUint32(i);
      if (h >>> 21 !== 2047 || ((h >>> 17) & 3) !== 1) continue;
      const version = (h >>> 19) & 3, indice = (h >>> 10) & 3;
      if (version !== 1 && indice !== 3) return [44100, 48000, 32000][indice] / [4, 0, 2, 1][version];
    }
    return null;
  }

  async function preparar(buffer, nombre, ejemplo) {
    const bytes = buffer.byteLength;
    const original = frecuenciaArchivo(buffer);
    const sr = original >= 8000 && original <= 96000 ? original : info.sr;
    let audio;
    try {
      audio = await new OfflineAudioContext(1, 1, sr).decodeAudioData(buffer);
    } catch {
      throw Error('No se pudo leer el audio en este navegador. Prueba con un WAV, MP3, M4A, OGG o FLAC válido.');
    }
    if (audio.duration < 0.1) throw Error('Elige un audio que dure al menos 0,1 s.');
    const recorte = audio.duration > info.max_s;
    const duracion = Math.min(audio.duration, info.max_s);
    const largo = Math.round(duracion * info.sr);
    const ctx = new OfflineAudioContext(1, largo, info.sr);
    const mono = ctx.createBuffer(1, Math.min(audio.length, Math.round(duracion * audio.sampleRate)), audio.sampleRate);
    const canal = mono.getChannelData(0);
    for (let c = 0; c < audio.numberOfChannels; c++) {
      const datos = audio.getChannelData(c);
      for (let i = 0; i < canal.length; i++) canal[i] += datos[i] / audio.numberOfChannels;
    }
    const fuente = ctx.createBufferSource();
    fuente.buffer = mono;
    fuente.connect(ctx.destination);
    fuente.start();
    const senal = (await ctx.startRendering()).getChannelData(0);
    const pcm = new DataView(new ArrayBuffer(largo * 2));
    for (let i = 0; i < largo; i++) {
      const valor = Math.max(-32768, Math.min(32767, Math.round(senal[i] * 32768)));
      pcm.setInt16(i * 2, valor, true);
      senal[i] = valor / 32768; // La escucha A coincide muestra a muestra con lo enviado.
    }
    // El ejemplo de voz se distribuye a 24 kHz pero su ficha documenta la grabación a 16 kHz.
    const grabacion = ejemplo?.descripcion?.match(/(?:grabad[ao]|grabación original) a (\d+(?:[.,]\d+)?)\s*kHz/i);
    const origen = grabacion ? Number(grabacion[1].replace(',', '.')) * 1000 : original;
    return { nombre, bytes, original, origen, canales: audio.numberOfChannels, duracion: audio.duration,
      recorte, senal, pcm: pcm.buffer };
  }

  async function cargarEntrada(archivo, ejemplo) {
    if (preparando || comprimiendo) return;
    preparando = true;
    actualizarControles();
    mensaje('estado-entrada', ejemplo ? 'Cargando el ejemplo…' : 'Leyendo el archivo…');
    try {
      if (ejemplo) {
        const res = await fetch(ejemplo.url).catch(() => null);
        if (!res?.ok) throw Error('No se pudo cargar el ejemplo. Vuelve a intentarlo.');
        archivo = await res.blob();
      }
      mensaje('estado-entrada', 'Preparando el audio en mono a ' + hz(info.sr) + '…');
      const nueva = await preparar(await archivo.arrayBuffer(), ejemplo?.archivo || archivo.name, ejemplo);
      limpiarResultado();
      entrada = nueva;
      $('inicial').hidden = true;
      $('previa').hidden = false;
      $('elegir').textContent = 'Cambiar archivo';
      $('nombre').textContent = entrada.nombre;
      const detalles = [seg(entrada.duracion), entrada.original ? hz(entrada.original) : 'Frecuencia sin identificar',
        entrada.canales + (entrada.canales === 1 ? ' canal' : ' canales'), kb(entrada.bytes)];
      if (entrada.origen && entrada.origen !== entrada.original) detalles.push('Grabación a ' + hz(entrada.origen));
      $('detalles').textContent = detalles.join(' · ');
      const aviso = entrada.recorte ? 'Se usan los primeros ' + fmt(info.max_s) + ' s. ' : '';
      mensaje('estado-entrada', aviso + 'Listo para comprimir en mono a ' + hz(info.sr) + ' y 16 bits.');
      mensaje('estado');
      programarDibujo();
    } catch (error) {
      mensaje('estado-entrada', error.message + (entrada ? ' Se conserva el audio anterior.' : ''), true);
    } finally {
      preparando = false;
      actualizarControles();
    }
  }

  // Archivos binarios, descargas y lectura local de .tap.
  function bytes64(valor) {
    const s = atob(valor);
    const bytes = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
    return bytes;
  }

  function wav(pcm) {
    const cab = new DataView(new ArrayBuffer(44));
    function ascii(pos, str) {
      for (let i = 0; i < str.length; i++) cab.setUint8(pos + i, str.charCodeAt(i));
    }
    ascii(0, 'RIFF');
    cab.setUint32(4, 36 + pcm.byteLength, true);
    ascii(8, 'WAVEfmt ');
    cab.setUint32(16, 16, true);
    cab.setUint16(20, 1, true);
    cab.setUint16(22, 1, true);
    cab.setUint32(24, info.sr, true);
    cab.setUint32(28, info.sr * 2, true);
    cab.setUint16(32, 2, true);
    cab.setUint16(34, 16, true);
    ascii(36, 'data');
    cab.setUint32(40, pcm.byteLength, true);
    return new Blob([cab, pcm], { type: 'audio/wav' });
  }

  function liberar(id) {
    if ($(id).hasAttribute('href')) URL.revokeObjectURL($(id).href);
    $(id).removeAttribute('href');
  }

  function enlace(id, blob, nombre) {
    liberar(id);
    $(id).href = URL.createObjectURL(blob);
    $(id).download = nombre;
  }

  function leerCabecera(datos, bytes) {
    const v = new DataView(datos);
    if (v.byteLength < 24 || v.getUint32(0) !== 0x43334300)
      throw Error('Elige un archivo .tap del códec tap. No se reconoce la cabecera.');
    const version = v.getUint8(4), nq = v.getUint8(5), bits = v.getUint8(6);
    const sr = v.getUint32(8, true), muestras = v.getUint32(12, true);
    const huella = Array.from(new Uint8Array(datos, 16, 8), x => x.toString(16).padStart(2, '0')).join('');
    if (version !== 1 || bits !== info.arquitectura.bits || v.getUint8(7) !== 0 || sr !== info.sr || !muestras || !nq || nq > info.n_q)
      throw Error('La versión o los parámetros del archivo .tap son incompatibles con este modelo.');
    const tramas = Math.ceil(muestras / info.muestras_por_trama);
    if (bytes !== 24 + Math.ceil(tramas * nq * bits / 8))
      throw Error('El tamaño del archivo no coincide con su cabecera. Comprueba que la descarga esté completa.');
    return { version, bits, sr, nq, huella, duracion: muestras / sr, tasa: nq * info.kbps_por_codebook };
  }

  async function seleccionarCod(archivo) {
    if (leyendoCod || decodificando) return;
    leyendoCod = true;
    archivoCod = null;
    $('elegir-cod').disabled = true;
    $('escuchar-cod').hidden = $('decodificar').hidden = true;
    $('audio-cod').pause();
    $('audio-cod').removeAttribute('src');
    $('audio-cod').load();
    liberar('wav-cod');
    $('nombre-cod').textContent = archivo.name;
    $('cabecera').textContent = kb(archivo.size);
    mensaje('estado-cod', 'Leyendo la cabecera…');
    try {
      const c = leerCabecera(await archivo.slice(0, 24).arrayBuffer(), archivo.size);
      $('cabecera').textContent = [tasa(c.tasa), seg(c.duracion), kb(archivo.size), hz(c.sr), libros(c.nq),
        c.bits + ' bits por índice', 'Versión ' + c.version, 'Huella ' + c.huella].join(' · ');
      if (info.huella && c.huella !== info.huella) throw Error('El archivo se creó con otro modelo y no se puede decodificar aquí.');
      if (c.duracion > info.max_s) throw Error('El archivo supera los ' + fmt(info.max_s) + ' s permitidos.');
      archivoCod = archivo;
      $('decodificar').hidden = false;
      mensaje('estado-cod', 'Cabecera válida. Pulsa Decodificar para enviar el archivo al servidor.');
    } catch (error) {
      mensaje('estado-cod', error.message, true);
    } finally {
      leyendoCod = false;
      $('elegir-cod').disabled = false;
    }
  }

  async function decodificar() {
    if (!archivoCod || decodificando) return;
    decodificando = $('elegir-cod').disabled = $('decodificar').disabled = true;
    mensaje('estado-cod', 'Decodificando los índices y reconstruyendo el audio…');
    try {
      const r = await solicitar('descomprimir?post=0', archivoCod);
      const nombre = base(archivoCod.name).replace(/_\d+(?:[.,]\d+)?kbps$/, '');
      enlace('wav-cod', wav(bytes64(r.pcm_b64)), nombre + '_' + r.kbps_nominal + 'kbps_decodificado.wav');
      $('audio-cod').src = $('wav-cod').href;
      $('escuchar-cod').hidden = false;
      $('decodificar').hidden = true;
      mensaje('estado-cod', 'Audio decodificado sin post-filtro · ' + seg(r.duracion_s) + ' · ' +
        kb(r.bytes_cod) + ' · ' + fmt(r.kbps_real, 2) + ' kbps reales · Decodificación en ' + seg(r.t_dec_s) + '.');
    } catch (error) {
      mensaje('estado-cod', error.message, true);
    } finally {
      decodificando = $('elegir-cod').disabled = $('decodificar').disabled = false;
    }
  }

  // Las fichas distinguen los tiempos de cómputo del tiempo de la animación.
  let rafCifras;
  function fichas(r) {
    $('razon').textContent = fmt(r.razon,1);
    $('peso-a').textContent = kb(r.bytes_pcm16);
    $('peso-b').textContent = kb(r.bytes_cod);
    $('pcm').textContent = 'PCM de 16 bits · '+hz(info.sr);
    $('cab').textContent = entero(r.bytes_cod)+' bytes con cabecera';
    const items = [
      [100 * (1 - r.bytes_cod / r.bytes_pcm16), 1, ' % menos', 'Reducción de tamaño', 'Respecto al WAV original'],
      [r.kbps_nominal, null, ' kbps', 'Tasa nominal', libros(r.nq) + ' de ' + info.n_q],
      [r.kbps_real, 2, ' kbps', 'Tasa real', 'Incluye cabecera y relleno'],
      [r.t_cod_s, 3, ' s', 'Codificación', velocidad(r.veces_tiempo_real_cod)],
      [r.t_dec_s, 3, ' s', 'Decodificación', velocidad(r.veces_tiempo_real_dec)]
    ];
    $('fichas').replaceChildren();
    const cifras = items.map(([valor, d, unidad, titulo, detalle]) => {
      const ficha = crear('div', null, 'ficha');
      const b = crear('b');
      const numero = crear('span');
      b.append(numero, crear('small', unidad));
      ficha.append(b, crear('span', titulo), crear('small', detalle));
      $('fichas').append(ficha);
      return k => { numero.textContent = d == null && k < 1 ? fmt(valor * k, 2) : fmt(valor * k, d); };
    });
    const inicio = performance.now();
    function contar(t) {
      const k = reducir.matches || !visible() ? 1 : limitar((t - inicio) / 750);
      cifras.forEach(pintar => pintar(1 - (1 - k) ** 3));
      if (k < 1) rafCifras = requestAnimationFrame(contar);
    }
    contar(inicio);
  }

  function velocidad(x) {
    return x > 1 ? fmt(x, 1) + ' veces más rápido que el tiempo real' : fmt(x, 1) + ' × tiempo real';
  }

  function describir(r) {
    const segundos = r.muestras / info.sr;
    $('resumen').textContent = entrada.nombre + ' · ' + tasa(r.kbps_nominal) + (r.post ? ' con post-filtro' : ' sin post-filtro');
    const bandas = info.arquitectura.bandas_hz.map(banda);
    $('maximo').textContent = info.arquitectura.codebook_tam - 1;
    $('relato').textContent = 'El fragmento de ' + seg(r.duracion_s) + ' ocupaba ' + kb(r.bytes_pcm16) +
      ' como WAV de 16 bits. El códec lo redujo a ' + kb(r.bytes_cod) + ' (' + fmt(r.razon, 1) +
      ' veces menos) a ' + fmt(r.kbps_real, 2) + ' kbps reales. El servidor tardó ' +
      seg(r.t_cod_s) + ' en codificarlo y ' + seg(r.t_dec_s) + ' en reconstruirlo. ' +
      'Por cada segundo de cómputo, el codificador procesó ' + fmt(r.veces_tiempo_real_cod, 1) +
      ' s de audio y el decodificador, ' + fmt(r.veces_tiempo_real_dec, 1) + ' s.';
    $('nota-post').hidden = !r.post;
    $('mp3').textContent = 'MP3 a 128 kbps · ' + fmt(128 * segundos / 8, 1) + ' kB';
    $('opus').textContent = 'Opus a 24 kbps · ' + fmt(24 * segundos / 8, 1) + ' kB';
    $('dimensiones').textContent = 'RVQ · ' + libros(r.nq) + ' × ' + entero(r.tramas) + ' tramas';
    $('rejilla').style.height = Math.max(88, r.nq * 7) + 'px';
    $('sdr').textContent = fmt(r.metricas.si_sdr_db, 2) + ' dB';
    $('lsd').replaceChildren();
    [...r.metricas.lsd_bandas_db, r.metricas.lsd_media_db].forEach((x, i) => {
      const tr = crear('tr');
      tr.append(crear('td', bandas[i] || 'Media'), crear('td', fmt(x, 2), 'num'));
      $('lsd').append(tr);
    });
    const sr = entrada.origen;
    $('aviso').hidden = !sr || sr >= info.sr;
    if (!$('aviso').hidden) {
      const afectadas = bandas.filter((_, i) => info.arquitectura.bandas_hz[i][1] > sr / 2);
      $('aviso').textContent = 'La fuente a ' + hz(sr) + ' no contiene frecuencias por encima de ' + hz(sr / 2) +
        '. Una LSD alta en ' + afectadas.join(', ') + ' kHz puede deberse a ese límite. Interpreta también la media con cautela.';
    }
    fichas(r);
  }

  function limpiarResultado() {
    pausar();
    cancelAnimationFrame(rafCifras);
    pausarRecorrido();
    ocultarCelda();
    ['cod', 'wav-a', 'wav-b'].forEach(liberar);
    $('resultados').hidden = true;
    resultado = null;
    mapas = null;
    flujo = null;
    buffers = null;
    capas.clear();
    posicion = 0;
    mensaje('estado-player');
  }

  async function comprimir() {
    if (!entrada || preparando || comprimiendo) return;
    comprimiendo = true;
    actualizarControles();
    limpiarResultado();
    mensaje('estado', 'El servidor está codificando el audio, reconstruyendo la señal y calculando las métricas…');
    try {
      const r = await solicitar('comprimir?kbps=' + kbps + '&post=' + Number($('post').checked), entrada.pcm);
      const pcm = bytes64(r.pcm_b64);
      const nombre = base(entrada.nombre) + '_' + r.kbps_nominal + 'kbps';
      enlace('cod', new Blob([bytes64(r.cod_b64)], { type: 'application/octet-stream' }), nombre + '.tap');
      enlace('wav-a', wav(entrada.pcm), nombre + '_original.wav');
      enlace('wav-b', wav(pcm), nombre + '_reconstruido' + (r.post ? '_post' : '') + '.wav');
      resultado = {
        ...r, tap: bytes64(r.cod_b64), senal: Float32Array.from(new Int16Array(pcm.buffer), x => x / 32768),
        codigos: new Int16Array(bytes64(r.codigos_b64).buffer),
        bandas: bytes64(r.bandas_b64), bandasY: bytes64(r.bandas_y_b64),
        latente: bytes64(r.latente_b64), latenteQ: bytes64(r.latente_q_b64),
        columnasZ: bytes64(r.latente_norma_b64).length,
        vector: bytes64(r.vector_b64), vectorQ: bytes64(r.vector_q_b64),
        melSinPost: r.post ? bytes64(r.espectro_y_sin_post_b64) : null,
        melA: bytes64(r.espectro_x_b64), melB: bytes64(r.espectro_y_b64)
      };
      for (const clave in resultado) if (clave.endsWith('_b64')) delete resultado[clave];
      $('resultados').hidden = false;
      $('posicion').max = r.muestras / info.sr;
      cambiarSenal(0);
      describir(r);
      crearMapas(resultado);
      iniciarRecorrido();
      mensaje('estado', 'Compresión lista. Ya puedes comparar las señales y descargar los archivos.');
      if (visible()) {
        enfocar('proceso');
      }
    } catch (error) {
      limpiarResultado();
      mensaje('estado', error.message, true);
    } finally {
      comprimiendo = false;
      actualizarControles();
    }
  }

  // Un píxel por dato en los mapas fuente. Las capas a resolución de pantalla
  // solo se regeneran cuando cambian las medidas o los datos.
  const capas = new Map();
  const comparacion = ['espectro-a', 'espectro-b', 'rejilla'];
  let mapas, flujo, rafFlujo, rafDibujo;
  let ritmo = 1;

  function lienzo(ancho, alto) {
    const c = crear('canvas');
    c.width = ancho;
    c.height = alto;
    return c;
  }

  function paleta(colores, n = 256) {
    const rgb = colores.map(x => [x >> 16, (x >> 8) & 255, x & 255]);
    return Array.from({ length: n }, (_, i) => {
      const p = i / (n - 1) * (rgb.length - 1);
      const j = Math.min(Math.floor(p), rgb.length - 2);
      return rgb[j].map((x, k) => Math.round(x + (rgb[j + 1][k] - x) * (p - j)));
    });
  }

  function mapa(datos, filas, colores, invertir = false) {
    const columnas = resultado.tramas;
    // El latente puede omitir la última trama parcial. Mantener su paso de
    // fila real y dejar el extremo sin datos transparente, sin desplazar filas.
    const paso = datos.length / filas;
    if (!Number.isInteger(paso)) throw Error('La matriz recibida está incompleta. Inténtalo de nuevo.');
    const c = lienzo(columnas, filas);
    const ctx = c.getContext('2d');
    const imagen = ctx.createImageData(columnas, filas);
    for (let f = 0; f < filas; f++) {
      const origen = (invertir ? filas - 1 - f : f) * paso;
      let p = f * columnas * 4;
      for (let t = 0; t < Math.min(columnas, paso); t++) {
        const rgb = colores[datos[origen + t]];
        imagen.data[p++] = rgb[0];
        imagen.data[p++] = rgb[1];
        imagen.data[p++] = rgb[2];
        imagen.data[p++] = 255;
      }
    }
    ctx.putImageData(imagen, 0, 0);
    return c;
  }

  // Diferencias absolutas en la escala uint8 recibida. Se compara únicamente
  // donde existen ambas columnas, incluso si la última trama está incompleta.
  function diferencia(a, b, filas, invertir = false) {
    const paso = a.length / filas;
    const delta = a.map((valor, i) => Math.abs(valor - b[Math.floor(i / paso) * resultado.tramas + i % paso]));
    const max = delta.reduce((m, v) => Math.max(m, v), 0);
    const escala = paleta([0xffffff, 0xf4dccd, 0xb9643f, 0xa51008]);
    const colores = Array.from({ length: max + 1 }, (_, i) => escala[Math.round(255 * Math.sqrt(i / (max || 1)))]);
    return mapa(delta, filas, colores, invertir);
  }

  const mel = paleta([0xf5f8fc, 0xa4cce1, 0x3986a6, 0x003d71, 0x122044]);
  function crearMapas(r) {
    const z = paleta([0x002856, 0x4f7fb8, 0xffffff, 0x8e6bbe, 0x002856]);
    const energia = paleta([0xdce8f5, 0x4f7fb8, 0x002856]);
    const n = info.arquitectura.bandas_hz.length, filas = r.latente.length / r.columnasZ;
    mapas = {
      rejilla: mapa(r.codigos, r.nq, paleta([0xdce8f5, 0x4f7fb8, 0x002856], info.arquitectura.codebook_tam)),
      bandas: mapa(r.bandas, n, energia), bandasY: mapa(r.bandasY, n, energia),
      latente: mapa(r.latente, filas, z), latenteQ: mapa(r.latenteQ, filas, z),
      errorZ: diferencia(r.latente, r.latenteQ, filas),
      'espectro-a': mapa(r.melA, r.n_mel, mel, true),
      'espectro-b': mapa(r.melB, r.n_mel, mel, true)
    };
    if (r.post) {
      mapas.sinPost = mapa(r.melSinPost, r.n_mel, mel, true);
      mapas.cambio = diferencia(r.melSinPost, r.melB, r.n_mel, true);
    }
  }

  function forma(ctx, datos, arriba, alto, color) {
    const ancho = ctx.canvas.width, centro = arriba + alto / 2;
    ctx.fillStyle = '#a0b7cd';
    ctx.fillRect(0, centro, ancho, 1);
    ctx.fillStyle = color;
    // Mantener los picos, incluso al reducir varios miles de muestras por columna.
    for (let x = 0; x < ancho; x++) {
      const ini = Math.floor(x * datos.length / ancho), fin = Math.ceil((x + 1) * datos.length / ancho);
      let min = 1, max = -1;
      for (let i = ini; i < fin; i++) {
        min = Math.min(min, datos[i]);
        max = Math.max(max, datos[i]);
      }
      ctx.fillRect(x, centro - max * alto / 2, 1, Math.max(1, (max - min) * alto / 2));
    }
  }

  function prepararCapa(id) {
    const c = $(id), dpr = window.devicePixelRatio || 1;
    const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (!w || !h || (capas.has(id) && c.width === w && c.height === h)) return;
    c.width = w;
    c.height = h;
    const capa = lienzo(w, h);
    const g = capa.getContext('2d');
    if (id === 'previa-onda') {
      forma(g, entrada.senal, 0, h, '#002856');
    } else {
      g.imageSmoothingEnabled = id.startsWith('espectro');
      g.drawImage(mapas[id], 0, 0, w, h);
      if (id === 'rejilla') {
        const filas = mapas[id].height;
        g.fillStyle = '#ffffff66';
        for (let i = 1; i < filas; i++) g.fillRect(0, Math.round(h * i / filas), w, dpr);
        if (w / resultado.tramas >= 4 * dpr) {
          for (let i = 1; i < resultado.tramas; i++) g.fillRect(Math.round(w * i / resultado.tramas), 0, dpr, h);
        }
      }
    }
    capas.set(id, capa);
  }

  function pintar(id, proporcion = 1, cursor = null) {
    const capa = capas.get(id);
    if (!capa) return;
    const g = $(id).getContext('2d'), w = capa.width, h = capa.height;
    const ancho = Math.round(w * proporcion);
    g.clearRect(0, 0, w, h);
    if (ancho) g.drawImage(capa, 0, 0, ancho, h, 0, 0, ancho, h);
    if (cursor != null) {
      const px = window.devicePixelRatio || 1;
      const x = limitar(Math.round(w * cursor), w - 2 * px);
      g.fillStyle = '#fff';
      g.fillRect(x - px, 0, 4 * px, h);
      g.fillStyle = '#a51008';
      g.fillRect(x, 0, 2 * px, h);
    }
  }

  function programarDibujo() {
    cancelAnimationFrame(rafDibujo);
    rafDibujo = requestAnimationFrame(() => {
      if (!visible() || !entrada) return;
      prepararCapa('previa-onda');
      pintar('previa-onda');
      if (!resultado) return;
      comparacion.forEach(prepararCapa);
      if (flujo) dibujarPaso();
      actualizarTiempo();
    });
  }

  // Cada capítulo empieza en la geometría final del anterior. El reloj está
  // en milisegundos a ×1, incluidos los últimos 800 ms de lectura en reposo.
  const tramo = (p, a, b) => limitar((p - a) / (b - a));
  const mezclar = (a, b, p) => a + (b - a) * p;
  function mover(t, inicio, fin) {
    const p = tramo(t, inicio, fin);
    return p < .5 ? 4 * p ** 3 : 1 - 4 * (1 - p) ** 3;
  }
  const porcentaje = v => fmt(100 * v, v === 1 ? 0 : 2) + ' %';
  const reloj = t => fmt(t, 3) + ' s';
  const cambios = (a, b) => fmt(a, 2) + ' → ' + fmt(b, 2) + ' dB';
  const indice = k => resultado.codigos[k * resultado.tramas + resultado.rvq_trama_ejemplo];

  function guion(r, a) {
    const ms = fmt(1000 / a.tramas_s, 1) + ' ms';
    const n = a.bandas_hz.length, frecuencia = entero(a.codificador[0].muestras_s);
    const bits = r.nq * r.bits_codigo;
    const peso = entero(a.submuestreo_total * entrada.pcm.byteLength * 8 / r.muestras);
    const pasos = [
      ['Señal', 'La señal de entrada', 9600, [
        [0, 'La onda reúne ' + entero(a.sr) + ' muestras por segundo.'],
        [2800, 'Agrupamos cada ' + a.submuestreo_total + ' muestras en una trama.'],
        [5800, 'Sigamos los ' + ms + ' de la trama ' + r.rvq_trama_ejemplo + '.']]],
      ['Bandas', 'Del grave al agudo', 10400, [
        [0, 'El filtro PQMF separa la onda en ' + n + ' bandas.'],
        [2900, 'Cada banda conserva ' + frecuencia + ' muestras por segundo.'],
        [5700, 'Escucha cuánta energía aporta cada una de las ' + n + ' bandas.'],
        [8000, n + ' × ' + frecuencia + ' = ' + entero(a.sr) + ' muestras por segundo en total.']]],
      ['Red', 'Comprimir el tiempo', 11600, [
        [0, 'Las ' + n + ' bandas entran juntas al codificador.'],
        [2700, 'La red reduce el ritmo hasta ' + a.tramas_s + ' tramas por segundo.'],
        [5700, 'Cada columna resume ' + ms + ' de audio.'],
        [8700, 'Los ' + a.lat + ' números de cada columna forman un vector.']]],
      ['RVQ', 'Guardar solo los índices', 14000, [
        [0, 'Ampliamos los ' + a.lat + ' números de esta trama.'],
        [2100, 'Cada diccionario busca entre ' + entero(a.codebook_tam) + ' formas parecidas.'],
        [4800, 'Restamos la forma elegida y guardamos su índice de ' + a.bits + ' bits.'],
        [7800, 'Cada diccionario afina el sonido y añade ' + tasa(info.kbps_por_codebook) + '.'],
        [11000, 'Esta trama ocupa ' + bits + ' bits en vez de ' + peso + '.']]],
      ['Índices', 'Dentro del archivo .tap', 10800, [
        [0, 'Cada índice va a la columna de la trama ' + r.rvq_trama_ejemplo + '.'],
        [2700, 'Repetimos el proceso en las ' + entero(r.tramas) + ' tramas.'],
        [5400, 'Sumamos ' + (r.bytes_cod - Math.ceil(bits * r.tramas / 8)) + ' bytes de cabecera.'],
        [7900, 'El archivo .tap ocupa ' + entero(r.bytes_cod) + ' bytes.']]],
      ['Síntesis', 'Recuperar la onda', 14000, [
        [0, 'Abrimos el archivo y leemos las ' + entero(r.tramas) + ' columnas.'],
        [2200, r.nq === 1 ? 'Cada índice recupera 1 entrada del diccionario.' : 'Sumamos ' + r.nq + ' entradas para reconstruir cada vector.'],
        [4100, 'Observa la diferencia en los ' + r.tramas + ' vectores.'],
        [5900, 'La red expande cada segundo hasta ' + frecuencia + ' muestras por banda.'],
        [9700, 'Las ' + n + ' bandas vuelven a formar una onda.'],
        [11700, 'Compara la trama ' + r.rvq_trama_ejemplo + ' con la original.']]]
    ];
    if (r.post) pasos.push(['Filtro', 'Afinar el espectro', 9200, [
      [0, 'Observa las ' + r.n_mel + ' franjas de frecuencia antes del post-filtro.'],
      [2600, 'El post-filtro ajusta las ' + entero(r.tramas) + ' columnas del espectro.'],
      [5100, 'El rojo marca los cambios en las ' + r.n_mel + ' franjas.'],
      [6900, 'La distancia espectral media queda en ' + fmt(r.metricas.lsd_media_db, 2) + ' dB.']
    ]]);
    return pasos.map(([nombre, titulo, ms, frases]) => ({ nombre, titulo, ms, frases }));
  }

  function narrar(paso, t) {
    const [inicio, actual] = paso.frases.findLast(([ms]) => ms <= t);
    const k = flujo.manual;
    const frase = k == null ? actual : k === 0 ? 'Estos son los ' + info.lat + ' valores originales.' :
      'Tras restar #' + indice(k - 1) + ' queda el ' + porcentaje(resultado.rvq_residuo_trama[k]) + ' de energía.';
    const nodo = $('linea');
    if (nodo.textContent !== frase) nodo.textContent = frase;
    const siguiente = paso.frases.find(([ms]) => ms > t)?.[0] ?? Infinity;
    const entrada = inicio || flujo.actual ? mover(t, inicio, inicio + 320) : 1;
    const salida = Number.isFinite(siguiente) ? 1 - mover(t, siguiente - 240, siguiente) : 1;
    nodo.style.opacity = flujo.activo && !reducir.matches ? .35 + .65 * Math.min(entrada, salida) : 1;
  }

  function enfocar(id) {
    $(id === 'balance' ? 'ahorro' : id).focus({ preventScroll: true });
    $(id).scrollIntoView({ behavior: reducir.matches ? 'instant' : 'smooth', block: 'start' });
  }

  function iniciarRecorrido() {
    const pasos = guion(resultado, info.arquitectura);
    flujo = { pasos, actual: 0, tiempo: 0, activo: false };
    $('capitulos').replaceChildren(...pasos.map(({ nombre, titulo }, i) => {
      const boton = crear('button', String(i + 1).padStart(2, '0'));
      boton.type = 'button';
      boton.append(crear('span', nombre));
      boton.title = titulo;
      boton.setAttribute('aria-label', (i + 1) + '. ' + titulo);
      boton.addEventListener('click', () => seleccionarPaso(i));
      return boton;
    }));
    const css = getComputedStyle(vista);
    flujo.color = Object.fromEntries(['azul', 'gris', 'celeste', 'celeste-t', 'rojo', 'papel', 'tinta']
      .map(k => [k, css.getPropertyValue('--' + k).trim()]));
    prepararEscuchas();
    prepararVectores();
    repetir();
    programarDibujo();
  }

  function irPaso(i, final = false) {
    const f = flujo, paso = f.pasos[i];
    f.actual = i;
    f.tiempo = final ? paso.ms : 0;
    if (f.rejilla) {
      ocultarCelda();
      $('escena').style.cursor = '';
      f.rejilla = null;
    }
    f.libro = f.manual = null;
    $('titulo').textContent = paso.titulo;
    if (i === 1) pedirAudios('banda');
    if (i === 3 || i === 5) pedirAudios('parcial');
    f.escucha = null;
    mensaje('aviso-audio');
    Array.from($('capitulos').children).forEach((boton, j) => {
      if (i === j) boton.setAttribute('aria-current', 'step');
      else boton.removeAttribute('aria-current');
      boton.style.setProperty('--avance', j < i ? 1 : 0);
    });
    dibujarPaso();
  }

  function pausarRecorrido() {
    if (!flujo?.activo) return;
    cancelAnimationFrame(rafFlujo);
    flujo.activo = false;
    $('linea').style.opacity = 1;
    $('animar').classList.remove('cx-pausa');
    $('animar').title = 'Reproducir animación';
    $('animar').setAttribute('aria-label', $('animar').title);
  }

  function continuar() {
    pausar();
    $('audio-cod').pause();
    const f = flujo;
    if (f.tiempo >= f.pasos[f.actual].ms) irPaso((f.actual + 1) % f.pasos.length, reducir.matches);
    f.manual = null;
    f.escucha = null;
    if (reducir.matches) f.tiempo = 0;
    f.ultimo = performance.now();
    f.activo = true;
    $('animar').classList.add('cx-pausa');
    $('animar').title = 'Pausar animación';
    $('animar').setAttribute('aria-label', $('animar').title);
    rafFlujo = requestAnimationFrame(animar);
  }

  function repetir() {
    pausarRecorrido();
    pausar();
    irPaso(0, reducir.matches || !visible());
    if (visible() && !reducir.matches) continuar();
  }

  function seleccionarPaso(i) {
    pausarRecorrido();
    pausar();
    if (i >= flujo.pasos.length) return terminar();
    const c = $('escena');
    if (!reducir.matches && i !== flujo.actual) {
      const anterior = lienzo(c.width, c.height);
      anterior.getContext('2d').drawImage(c, 0, 0);
      anterior.setAttribute('aria-hidden', 'true');
      anterior.style.cssText = 'position:absolute;inset:0;height:100%;pointer-events:none;background:white';
      c.after(anterior);
      const salida = anterior.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, easing: 'cubic-bezier(.65,0,.35,1)' });
      salida.onfinish = () => anterior.remove();
    }
    irPaso(Math.max(i, 0), true);
  }

  function terminar() {
    pausarRecorrido();
    pausar();
    irPaso(flujo.pasos.length - 1, true);
    enfocar('balance');
  }

  function animar(t) {
    const f = flujo;
    if (!f?.activo) return;
    f.tiempo += limitar(t - f.ultimo, 100) * ritmo;
    f.ultimo = t;
    if (f.tiempo >= f.pasos[f.actual].ms) {
      if (f.actual === f.pasos.length - 1) return terminar();
      irPaso(f.actual + 1);
    } else if (!reducir.matches) dibujarPaso();
    rafFlujo = requestAnimationFrame(animar);
  }

  function controlesRecorrido() {
    const escena = $('escena');
    function explorar(e) {
      const rejilla = flujo?.rejilla;
      if (!rejilla) return;
      const rect = escena.getBoundingClientRect();
      const t = Math.floor((e.clientX - rect.left) / rect.width * resultado.tramas);
      const fila = Math.floor(((e.clientY - rect.top) * escena.clientHeight / rect.height - rejilla.y) / rejilla.alto * resultado.nq);
      if (t >= 0 && t < rejilla.columnas && fila >= 0 && fila < resultado.nq) {
        escena.style.cursor = 'crosshair';
        inspeccionar(t, fila, e);
      } else {
        escena.style.cursor = '';
        if (celda) ocultarCelda();
      }
    }
    escena.addEventListener('pointermove', explorar);
    escena.addEventListener('click', explorar);
    escena.addEventListener('pointerleave', ocultarCelda);
    $('animar').addEventListener('click', () => flujo.activo ? pausarRecorrido() : continuar());
    $('siguiente').addEventListener('click', () => seleccionarPaso(flujo.actual + 1));
    $('repetir').addEventListener('click', repetir);
    $('saltar').addEventListener('click', terminar);
    Array.from($('velocidad').children).forEach((b, i) => b.addEventListener('click', () => {
      ritmo = [.5, 1, 2][i];
      marcar('velocidad', i);
    }));
    $('proceso').addEventListener('keydown', e => {
      if (e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      seleccionarPaso(flujo.actual + (e.key === 'ArrowRight' ? 1 : -1));
      if (document.activeElement !== $('ahorro')) $('capitulos').children[flujo.actual].focus({ preventScroll: true });
    });
    for (const [id, delta] of [['restar', -1], ['sumar', 1]]) {
      $(id).addEventListener('click', () => {
        pausarRecorrido();
        const k = limitar(flujo.libro + delta, resultado.nq);
        flujo.manual = k;
        flujo.tiempo = instanteLibro(k);
        dibujarPaso();
      });
    }
    reducir.addEventListener('change', () => { if (flujo) seleccionarPaso(flujo.actual); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) pausarRecorrido(); });
    new IntersectionObserver(([e]) => {
      if (!e.isIntersecting && flujo?.activo) pausarRecorrido();
    }).observe($('proceso'));
  }

  function ondas(w, dpr) {
    const ancho = Math.round(w * dpr);
    if (mapas.onda?.width === ancho) return;
    const n = info.arquitectura.submuestreo_total, inicio = resultado.rvq_trama_ejemplo * n;
    const detalle = entrada.senal.slice(inicio, inicio + n), detalleY = resultado.senal.slice(inicio, inicio + n);
    const pico = datos => datos.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    // Ampliación visual solamente, sin normalizar el sonido reproducido.
    const ganancia = Math.max(1, Math.floor(.95 / (Math.max(pico(detalle), pico(detalleY)) || 1)));
    for (const [id, datos] of [['onda', entrada.senal], ['salida', resultado.senal],
      ['detalle', detalle], ['detalleY', detalleY]]) {
      if (id.startsWith('detalle')) {
        mapas[id + 'Escala'] = ganancia;
        for (let j = 0; j < datos.length; j++) datos[j] *= ganancia;
      }
      const c = lienzo(ancho, Math.round(220 * dpr));
      forma(c.getContext('2d'), datos, 0, c.height, flujo.color.azul);
      mapas[id] = c;
    }
  }

  function dibujarPaso() {
    const c = $('escena'), w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(w * dpr)) c.width = Math.round(w * dpr);
    if (c.height !== Math.round(h * dpr)) c.height = Math.round(h * dpr);
    ondas(w, dpr);
    const g = c.getContext('2d'), f = flujo, paso = f.pasos[f.actual], i = f.actual;
    const t = Math.min(paso.ms - 800, reducir.matches && f.manual == null ? paso.ms : f.tiempo);
    narrar(paso, t);
    $('capitulos').children[i].style.setProperty('--avance', limitar(t / (paso.ms - 800)));
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const color = f.color, movil = w < 680, etiquetas = [];
    function texto(str, x, y, tam = movil ? 13 : 16, alinear = 'center', tinta = color.azul, peso = 500, ancho = w) {
      g.font = peso + ' ' + tam + 'px "Fira Sans", sans-serif';
      g.textAlign = alinear;
      g.textBaseline = 'middle';
      g.fillStyle = tinta;
      g.fillText(str, x, y, ancho);
      if (g.globalAlpha > .4) etiquetas.push(str);
    }
    function barra(x, y, ancho, alto, tinta = color.celeste, radio = 0) {
      if (ancho <= 0 || alto <= 0) return;
      g.fillStyle = tinta;
      if (!radio) return g.fillRect(x, y, ancho, alto);
      g.beginPath();
      g.roundRect(x, y, ancho, alto, radio);
      g.fill();
    }
    function imagen(id, x, y, ancho, alto, avance = 1, fila) {
      if (avance <= 0 || ancho <= 0 || alto <= 0) return;
      const m = mapas[id];
      g.imageSmoothingEnabled = m.height > 100 || m.height === resultado.n_mel;
      g.drawImage(m, 0, fila ?? 0, m.width * avance, fila == null ? m.height : 1, x, y, ancho * avance, alto);
    }
    function fundir(alpha, pintar) {
      if (alpha <= 0) return;
      g.save();
      g.globalAlpha *= limitar(alpha);
      pintar();
      g.restore();
    }
    function cursor(x, y, alto, tinta = color.rojo) {
      const px = limitar(x - 1, w - 2);
      barra(px - 1, y, 4, alto, color.papel);
      barra(px, y, 2, alto, tinta);
      barra(px - 3, y - 3, 8, 4, tinta, 2);
    }
    const r = resultado, a = info.arquitectura, j = r.rvq_trama_ejemplo;
    const foco = (j + .5) / r.tramas, ms = fmt(1000 / a.tramas_s, 1) + ' ms';
    const moverDesde = (cap, inicio, fin) => i < cap ? 0 : i > cap ? 1 : mover(t, inicio, fin);
    const abrir = moverDesde(1, 0, 1200), entrar = moverDesde(2, 0, 1100);
    const ampliar = moverDesde(3, 0, 1200), viajar = moverDesde(4, 0, 1200);
    const plegar = moverDesde(4, 7600, 8800) - moverDesde(5, 0, 1200);
    const sumar = moverDesde(5, 2200, 3400), salir = moverDesde(5, 8100, 9300);
    const unir = moverDesde(5, 9600, 10800), filtro = moverDesde(6, 0, 1200);
    const escuchar = i === 3 ? ampliar : i === 4 ? 1 - viajar : i === 5 ? sumar : i === 6 ? 1 - filtro : 0;
    const s = { g, w, h, t, i, f, r, a, movil, texto, barra, imagen, color, fundir, cursor, foco, moverDesde };
    function control(id, p) {
      const nodo = $(id);
      nodo.hidden = p <= 0;
      nodo.style.opacity = p;
      nodo.inert = p < .95;
    }
    control('carriles', tramo(abrir - entrar, .58, 1));
    control('rvq', tramo(ampliar - viajar, .5, 1));
    control('parciales', tramo(escuchar, .48, 1));
    // La regla temporal y la misma marca roja quedan visibles incluso al
    // desplegar una sola columna de la matriz.
    const inicio = movil ? 140 : 210;
    texto('Trama ' + j + ' · ' + ms, 0, 17, movil ? 13 : 17, 'left', color.rojo, 600, inicio - 8);
    imagen('onda', inicio, 1, w - inicio, 32);
    cursor(inicio + foco * (w - inicio), 3, 30);
    barra(0, 37, w, 1);
    if (abrir < 1) senal(s, abrir);
    if (abrir > 0 && entrar < 1) carriles(s, abrir, entrar, false);
    if (i === 2 || (i === 3 && ampliar < 1)) red(s, entrar, ampliar, false);
    if (ampliar && viajar < 1) cuantizar(s, ampliar, viajar);
    if (i === 4 || (i === 5 && sumar < 1)) archivo(s, viajar, plegar, sumar);
    if (i === 5 && sumar && salir < 1) red(s, 1 - salir, 1 - sumar, true);
    if (salir && unir < 1) carriles(s, 1 - unir, 1 - salir, true);
    if (unir) sintesis(s, unir, filtro);
    if (escuchar) fundir(tramo(escuchar, .48, 1), () => escuchaParcial(s));
    const alt = etiquetas.join('. ');
    if (c.getAttribute('aria-label') !== alt) c.setAttribute('aria-label', alt);
  }

  function senal(s, abrir) {
    const { w, h, color, r, a, imagen, texto, barra, cursor, foco, movil, moverDesde, fundir, g } = s;
    const paso = w * a.submuestreo_total / r.muestras;
    const n = Math.floor(r.tramas * tramo(s.i ? 4800 : s.t, 2600, 4800));
    const zoom = moverDesde(0, 5200, 6400), x = r.rvq_trama_ejemplo * paso;
    const y = 85, alto = h * .34, fin = y + alto;
    fundir(1 - tramo(abrir, 0, .42), () => {
      const origen = entrada.origen;
      texto(origen && origen !== a.sr ? 'Remuestreado de ' + hz(origen) + ' a ' + hz(a.sr) : 'Mono · ' + hz(a.sr), 0, 61, movil ? 13 : 17, 'left', color.gris, 500, w * .66);
      texto(n ? entero(n) + ' tramas' : seg(r.duracion_s), w, 61, movil ? 17 : 24, 'right', color.azul, 600, w * .32);
      if (!abrir) imagen('onda', 0, y, w, alto);
      fundir(Math.min(.48, paso / 4), () => {
        for (let k = 0; k < n; k++) barra(k * paso, y, Math.min(.8, paso / 2), alto, color['celeste-t']);
      });
      if (!abrir) cursor(w * foco, y, alto);
      const dy = fin + 48, altura = h - dy - 37;
      const izq = x * (1 - zoom), ancho = mezclar(paso, w, zoom);
      fundir(zoom, () => {
        g.fillStyle = color.celeste;
        g.beginPath();
        g.moveTo(x, fin);
        g.lineTo(x + paso, fin);
        g.lineTo(izq + ancho, dy);
        g.lineTo(izq, dy);
        g.fill();
        texto('Amplitud ×' + entero(mapas.detalleEscala), w / 2, dy - 18, 13);
        imagen('detalle', izq, dy, ancho, altura);
        barra(izq, dy, 2, altura, color.rojo);
        barra(izq + ancho - 2, dy, 2, altura, color.rojo);
        texto(Math.min(a.submuestreo_total, r.muestras - r.rvq_trama_ejemplo * a.submuestreo_total) + ' muestras', w / 2, h - 15);
        texto(reloj(x / paso / a.tramas_s), 0, h - 15, 13, 'left', color.gris);
        texto(reloj(Math.min(duracion(), (r.rvq_trama_ejemplo + 1) / a.tramas_s)), w, h - 15, 13, 'right', color.gris);
      });
    });
  }

  function carriles(s, abrir, entrar, inverso) {
    const { w, h, a, f, movil, imagen, texto, cursor, foco, fundir, color } = s;
    const n = a.bandas_hz.length;
    const margen = inverso ? 0 : (matchMedia('(max-width:820px)').matches ? 128 : 190);
    const x = margen * abrir * (1 - entrar);
    const tope = inverso ? 68 : 85, base = inverso ? h * .23 : h * .34;
    const fila = (h - (inverso ? 170 : 84)) / n;
    const ancho = mezclar(w - x, movil ? w : w * .56, entrar);
    const izq = inverso ? w - ancho : x;
    const y = mezclar(tope, mezclar(inverso ? 62 : 44, inverso && movil ? h * .4 + 42 : 89, entrar), abrir);
    const altoRed = movil ? h * .35 : h - (inverso ? 171 : 112);
    const dy = mezclar(fila, (altoRed - 84) / n, entrar);
    const altoB = mezclar(base, dy - 12, abrir);
    fundir(1 - entrar, () => {
      a.bandas_hz.forEach((hz, k) => {
        const arriba = y + mezclar(0, k * dy + 6, abrir);
        fundir(1 - tramo(abrir, .28, .92), () => imagen(inverso ? 'salida' : 'onda', izq, arriba, ancho, altoB));
        fundir(tramo(abrir, .26, .97), () => {
          imagen(inverso ? 'bandasY' : 'bandas', izq, arriba, ancho, altoB, 1, k);
          if (!inverso && f.escucha === 'banda' + k) cursor(izq + ancho * posicion / duracion(), arriba, altoB, color.azul);
        });
      });
      cursor(izq + ancho * foco, y + 5, altoB + (n - 1) * dy * abrir);
      fundir(tramo(abrir - entrar, .6, 1), () => texto(inverso ? 'Síntesis PQMF · ' + hz(a.sr) :
        n + ' × ' + entero(a.codificador[0].muestras_s) + ' = ' + entero(a.sr) + ' muestras/s', w / 2, h - (inverso ? 92 : 16), movil ? 15 : 19));
    });
  }

  // La anchura de cada escalón corresponde a una etapa. La altura sigue
  // el logaritmo de la frecuencia temporal para poder leer también la salida.
  function red(s, entrar, ampliar, inverso) {
    const { w, h, a, r, i, t, movil, imagen, texto, barra, cursor, foco, fundir, color, moverDesde } = s;
    const capas = inverso ? a.decodificador.slice(0, -2) : a.codificador.slice(1, -1);
    const p = inverso ? mover(t, 5700, 6900) : moverDesde(2, 7500, 8700);
    const lateral = inverso ? p : 1 - p;
    const ancho = movil ? w : w * .56;
    const x = inverso ? w - ancho : 0;
    const y = inverso && movil ? h * .4 : 47;
    const alto = movil ? h * .35 : h - (inverso ? 171 : 112);
    const dx = ancho / capas.length;
    const avance = inverso ? tramo(t, 6100, 8500) : i === 2 ? tramo(t, 900, 5100) : 1;
    const escala = Math.log(a.codificador[0].muestras_s / a.tramas_s);
    fundir(tramo(lateral, .35, 1) * entrar, () => {
      texto('Muestras/s', x, y + 6, 13, 'left', color.gris);
      texto('Canales', x, y + alto - 5, 13, 'left', color.gris);
      capas.forEach((c, k) => {
        const activar = mover(avance * capas.length, k - .65, k + 1);
        const centro = x + dx * (k + .5);
        const altura = (alto - 84) * mezclar(inverso ? .23 : 1, .23 + .77 * Math.log(c.muestras_s / a.tramas_s) / escala, activar);
        const top = y + (alto - altura) / 2;
        texto(entero(c.muestras_s), centro, y + 27, movil ? 14 : 19, 'center', color.azul, 600);
        texto(c.canales, centro, y + alto - 27, movil ? 14 : 19, 'center', color.azul, 600);
        for (let b = 0; b < a.bandas_hz.length; b++) {
          const dy = altura / a.bandas_hz.length;
          const bx = centro - dx / 2 + 1, by = top + dy * b;
          imagen(inverso ? 'bandasY' : 'bandas', bx, by, dx - 2, dy - 1, 1, b);
          fundir(.76 * (inverso ? 1 - activar : activar), () => barra(bx, by, dx - 2, dy - 1, color.azul));
        }
      });
      const px = x + ancho * foco;
      cursor(px, y + 38, alto - 76);
    });

    const desplegar = inverso ? 1 - p : p;
    const avanceZ = inverso ? 1 : i === 2 ? tramo(t, 3050, 6800) : 1;
    const zx = movil || inverso ? 0 : w * .60 * lateral;
    const zw = movil ? w : w - w * .60 * lateral;
    const zy = inverso ? mezclar(84, cajaRejilla(s).y, ampliar) : movil ? mezclar(y + alto + 38, 84, desplegar) : 84;
    const zh = inverso ? mezclar(mezclar(movil ? h * .19 : h - 196, (h - 248) / 3, desplegar), cajaRejilla(s).alto, ampliar) : h - zy - 90;
    const id = inverso ? 'latenteQ' : 'latente';
    const punto = zx + foco * zw;
    fundir(entrar * (1 - ampliar), () => {
      if (!inverso) {
        fundir(moverDesde(2, 2500, 3500) * (1 - tramo(ampliar, 0, .48)), () => {
          texto('Latente · ' + mapas.latente.height + ' de ' + a.lat + ' valores', zx, zy - 18, movil ? 14 : 17, 'left', color.azul, 500, zw);
          texto(a.tramas_s + ' tramas/s', zx, zy + zh + 23, 15, 'left', color.gris);
          texto('Codificación · ' + reloj(r.t_cod_s), w / 2, h - 18, movil ? 14 : 17);
        });
        imagen(id, zx, zy, zw, zh, avanceZ);
        if (avanceZ > 0 && avanceZ < 1) {
          const extremo = movil ? w - 2 : ancho;
          const medio = y + alto / 2;
          const { g } = s;
          g.beginPath();
          g.moveTo(extremo, medio);
          if (movil) {
            g.lineTo(extremo, zy - 5);
            g.lineTo(zw * avanceZ, zy - 5);
            g.lineTo(zw * avanceZ, zy);
          } else {
            g.bezierCurveTo(zx, medio, ancho, zy + zh / 2, zx, zy + zh / 2);
          }
          g.strokeStyle = color['celeste-t'];
          g.lineWidth = 2;
          g.stroke();
        }
      } else {
        [[id, 'Reconstruido'], ['latente', 'Original'], ['errorZ', 'Diferencia absoluta']].forEach(([mapa, nombre], k) => {
          const fila = zy + k * (zh + 38);
          fundir(k ? tramo(desplegar, .55, 1) * mover(t, 3400, 4400) : 1, () => {
            texto(nombre, zx, fila - 16, movil ? 14 : 16, 'left', k === 2 ? color.rojo : color.azul);
            imagen(mapa, zx, fila, zw, zh);
            if (k) cursor(punto, fila, zh);
          });
        });
      }
      if (avanceZ >= foco) cursor(punto, zy, zh);
    });
    if (ampliar && !inverso) {
      // Extraer solo la columna elegida, girarla y desplegarla en barras.
      const { g } = s, avance = ampliar;
      const anchoV = movil ? w : w * .59;
      fundir(1 - ampliar, () => {
        g.translate(mezclar(punto, anchoV / 2, avance), mezclar(zy + zh / 2, centroVector(s), avance));
        g.rotate(-Math.PI / 2 * avance);
        const largo = mezclar(zh, anchoV, avance), ancho = 5 + 22 * avance;
        g.drawImage(mapas.latente, r.rvq_trama_ejemplo, 0, 1, mapas.latente.height, -ancho / 2, -largo / 2, ancho, largo);
        g.strokeStyle = color.rojo;
        g.strokeRect(-ancho / 2, -largo / 2, ancho, largo);
      });
    }
  }
  // Solo conocemos las direcciones inicial y final. Los residuos intermedios
  // son ilustraciones a escala: interpolar la dirección y ajustar la norma
  // a la energía medida en esa trama. No presentarlos como pesos del modelo.
  function prepararVectores() {
    const r = resultado;
    const original = Float32Array.from(r.vector, x => x - 127.5);
    const final = original.map((x, i) => x - (r.vectorQ[i] - 127.5));
    const radio = Math.hypot(...original);
    flujo.restos = r.rvq_residuo_trama.map((energia, k) => {
      if (!k) return original;
      if (k === r.nq) return final;
      const u = Math.sqrt(energia);
      const v = original.map((x, j) => x * u + final[j] * (1 - u));
      const escala = radio * u / (Math.hypot(...v) || 1);
      return v.map(x => x * escala);
    });
  }

  function instanteLibro(k) {
    const n = resultado.nq;
    const primeros = Math.min(3, n), lento = n > 8 ? 1350 : Math.min(2150, 7900 / n * 2);
    return 2950 + (n <= 3 ? 7900 * k / n : lento * Math.min(k, primeros)
      + Math.max(0, k - primeros) * (7900 - primeros * lento) / (n - primeros));
  }

  const centroVector = ({ movil, h }) => movil ? 154 : (h + 8) / 2;
  function cuantizar(s, ampliar, viajar) {
    const { w, h, t, i, r, a, f, movil, texto, barra, color, fundir, g, foco } = s;
    const tiempo = i === 4 ? f.pasos[3].ms : t;
    let k = 0;
    while (k < r.nq && instanteLibro(k + 1) <= tiempo) k++;
    const compara = f.manual == null ? mover(tiempo, 11000, 12100) : 0;
    const paso = k < r.nq ? tramo(tiempo, instanteLibro(k), instanteLibro(k + 1)) : 0;
    const resta = mover(paso, .24, .92);
    const libro = Math.min(r.nq, k + (paso > 0 ? 1 : 0));
    if (libro !== f.libro) {
      f.libro = libro;
      $('libro').textContent = libro ? 'Codebook ' + libro + ' · #' + indice(libro - 1) + ' de ' + entero(a.codebook_tam)
        : 'Trama ' + r.rvq_trama_ejemplo + ' · ' + a.lat + ' valores';
      $('restar').disabled = libro === 0;
      $('sumar').disabled = libro === r.nq;
    }
    const ancho = movil ? w : w * .59;
    const base = centroVector(s), alto = base - 116;
    const dx = ancho / a.lat;
    const azul = '#1262a4';
    const estado = f.restos[k], siguiente = f.restos[Math.min(r.nq, k + 1)];
    const interpolado = r.nq > 1 ? ' estimada' : '';
    // Tras la primera resta la escala absoluta ocultaría los cambios pequeños.
    const aumento = k => Math.max(1, Math.floor(112 / Math.max(1, ...f.restos[k].map(Math.abs))));
    const escala = f.manual && k ? aumento(k - 1) : mezclar(aumento(k), aumento(Math.min(k + 1, r.nq)), mover(paso, .85, 1));
    const inicioX = foco * w;
    const destino = limitar(inicioX - 30, w - 60) + 30;
    fundir(ampliar * (1 - viajar), () => {
      fundir(1 - tramo(compara, 0, .48), () => {
        texto('Por corregir · ×' + fmt(escala, 1), 0, 103, movil ? 13 : 16, 'left', azul, 600);
        texto('Resta' + interpolado, ancho, 103, movil ? 13 : 16, 'right', color.gris);
      });
      fundir(tramo(compara, .52, 1), () => {
        texto('Original', 0, 103, 15, 'left', color['celeste-t'], 600);
        texto('Reconstruido', ancho, 103, 15, 'right', color.azul, 600);
      });
      barra(0, base, ancho, 1);
      function valor(j, v, fraccion, tinta) {
        const x = mezclar(inicioX, dx * (j + .5), ampliar);
        const dy = Math.max(-1, Math.min(1, v / 128)) * alto * ampliar;
        barra(x - dx * fraccion / 2, base - Math.max(0, dy), dx * fraccion, Math.abs(dy), tinta);
      }
      for (let j = 0; j < a.lat; j++) {
        valor(j, mezclar(mezclar(estado[j], siguiente[j], resta) * escala, f.restos[0][j], compara), .92, compara ? color['celeste-t'] : azul);
      }
      const alpha = f.manual != null && k ? .72 : mover(paso, 0, .21) * (1 - resta);
      fundir(alpha, () => {
        for (let j = 0; j < a.lat; j++) {
          const v = f.manual != null && k ? f.restos[k - 1][j] - estado[j] : estado[j] - siguiente[j];
          valor(j, v * escala, .62, '#a0b7cd');
        }
      });
      fundir(compara, () => r.vectorQ.forEach((v, j) => valor(j, v - 127.5, .48, color.azul)));
      const x = movil ? 0 : w * .64, y = movil ? 213 : 103, anchoG = w - x;
      const arriba = y + (movil ? 20 : 40), abajo = h - (movil ? 167 : 131);
      const curvas = [r.rvq_residuo_trama, r.rvq_residuo];
      const max = Math.max(...curvas[0], ...curvas[1]);
      const px = n => x + 4 + (anchoG - 8) * n / r.nq;
      const py = v => abajo - (abajo - arriba) * v / max;
      for (const p of [0, .5, 1]) barra(x, py(max * p), anchoG, 1);
      curvas.forEach((valores, fila) => {
        const tinta = fila ? color.gris : azul;
        const etiqueta = (fila ? 'Media ' : 'Queda ') + porcentaje(valores[k + Number(resta === 1)]);
        texto(etiqueta, fila ? w : x, y, movil ? 14 : 18, fila ? 'right' : 'left', tinta, 600, anchoG * .49);
        const actual = mezclar(valores[k], valores[Math.min(r.nq, k + 1)], resta);
        g.beginPath();
        for (let b = 0; b <= k; b++) g.lineTo(px(b), py(valores[b]));
        g.lineTo(px(k + resta), py(actual));
        g.strokeStyle = tinta;
        g.setLineDash(fila ? [4, 3] : []);
        g.lineWidth = fila ? 1.6 : 2.5;
        g.stroke();
        g.setLineDash([]);
        barra(px(k + resta) - 3, py(actual) - 3, 6, 6, tinta, 3);
      });
      const yBarra = movil ? 199 : h - 137;
      barra(0, yBarra, ancho, 6, color.celeste, 3);
      barra(0, yBarra, ancho * mezclar(curvas[0][k], curvas[0][Math.min(k + 1, r.nq)], resta) / max, 6, azul, 3);
      fundir(1 - tramo(viajar, 0, .18), () => texto('Energía restante · ' + k + ' de ' + libros(r.nq), x + anchoG / 2, abajo + 17, movil ? 13 : 15, 'center', color.gris));
    });
    // La cinta se enrolla en varias filas en las tasas altas.
    const filas = movil ? Math.ceil(r.nq / 8) : Math.ceil(r.nq / 16);
    const columnas = Math.ceil(r.nq / filas);
    const anchoFicha = Math.min(w / columnas, movil ? 56 : 68);
    const altoFicha = Math.min(31, (movil ? 54 : 42) / filas);
    const yFicha = h - (movil ? 134 : 102);
    const total = k + Number(resta > 0);
    const { y, alto: altoR } = cajaRejilla(s);
    for (let b = 0; b < total; b++) {
      const p = b < k ? 1 : resta;
      const x0 = (w - columnas * anchoFicha) / 2 + (b % columnas + .5) * anchoFicha;
      const y0 = yFicha + (Math.floor(b / columnas) + .5) * altoFicha;
      const x = mezclar(mezclar(ancho / 2, x0, p), destino, viajar);
      const yc = mezclar(mezclar(yFicha - 14, y0, p), y + altoR * (b + .5) / r.nq, viajar);
      const dx = mezclar(anchoFicha - 2, 60, viajar);
      const dy = mezclar(altoFicha - 2, altoR / r.nq, viajar);
      fundir(p * (1 - viajar), () => {
        barra(x - dx / 2, yc - dy / 2, dx, dy, color.azul, 5);
        texto('#' + indice(b), x, yc, Math.min(movil ? 12 : 15, dy - 1), 'center', color.papel, 500, dx - 3);
      });
    }
  }

  const cajaRejilla = ({ h }) => ({ y: 106, alto: h - 270 });
  function archivo(s, viajar, plegar, sumar) {
    const { g, w, h, i, t, r, a, foco, barra, texto, cursor, movil, color, fundir, moverDesde } = s;
    const { y, alto } = cajaRejilla(s);
    const j = r.rvq_trama_ejemplo;
    const llenar = moverDesde(4, 2100, 3300);
    const izq = Math.floor(j * (1 - llenar)), fin = Math.ceil(mezclar(j + 1, r.tramas, llenar));
    const bits = (fin - izq) * r.nq * r.bits_codigo, bytes = Math.ceil(bits / 8);
    const cabecera = r.bytes_cod - Math.ceil(r.nq * r.tramas * r.bits_codigo / 8);
    const ancho = mezclar(w, Math.min(174, w * .46), plegar);
    const x = (w - ancho) / 2;
    fundir(viajar * (1 - sumar), () => {
      fundir(i === 5 ? 1 - mover(t, 900, 1500) : tramo(viajar, .55, 1), () => {
        texto(entero(bits) + ' bits', 0, 60, movil ? 22 : 29, 'left', color.azul, 600);
        fundir(moverDesde(4, 5100, 6000), () => texto(entero(bytes) + ' B + ' + cabecera + ' B de cabecera = ' + entero(r.bytes_cod) + ' B',
          movil ? 0 : w, movil ? 86 : 60, movil ? 14 : 19, movil ? 'left' : 'right'));
        const base = y + alto + 28;
        [['WAV · PCM', r.bytes_pcm16], ['Archivo .tap', r.bytes_cod]].forEach(([nombre, n], b) => {
          const yc = base + b * 46;
          texto(nombre, 0, yc, movil ? 14 : 16, 'left');
          texto(entero(n) + ' bytes', w, yc, movil ? 14 : 16, 'right', color.azul, 600);
          barra(0, yc + 13, w, 11);
          barra(0, yc + 13, w * n / r.bytes_pcm16 * moverDesde(4, b ? 5400 : 4400, b ? 6400 : 5400), 11, b ? color.rojo : color.azul);
        });
        texto('Primer diccionario · ' + r.rvq_codigos_usados[0] + ' de ' + entero(a.codebook_tam) + ' entradas usadas', w / 2, h - 19, movil ? 13 : 16);
      });
      if (i === 5) {
        const k = Math.min(r.nq - 1, Math.floor(tramo(t, 1500, 2900) * r.nq));
        fundir(mover(t, 1400, 2000) * (1 - tramo(sumar, 0, .5)), () => texto('Suma la entrada #' + indice(k) + ' del diccionario ' + (k + 1), w / 2, 65));
      }
      // La columna elegida se extiende hacia ambos lados. Los pliegues
      // comprimen las mismas celdas dentro de la silueta del archivo.
      const top = mezclar(y + 20 * plegar, 84, sumar), dy = mezclar(alto - 54 * plegar, (h - 248) / 3, sumar);
      fundir(plegar, () => {
        g.beginPath();
        g.moveTo(x - 8, y);
        g.lineTo(x + ancho - 13, y);
        g.lineTo(x + ancho + 8, y + 21);
        g.lineTo(x + ancho + 8, y + alto);
        g.lineTo(x - 8, y + alto);
        g.closePath();
        g.fillStyle = color.celeste;
        g.fill();
        g.fillStyle = color['celeste-t'];
        g.beginPath();
        g.moveTo(x + ancho - 13, y);
        g.lineTo(x + ancho - 13, y + 21);
        g.lineTo(x + ancho + 8, y + 21);
        g.fill();
        texto('.tap', w / 2, y + alto - 17, 22, 'center', color.azul, 600);
      });
      g.save();
      g.beginPath();
      g.rect(x + izq * ancho / r.tramas, top, (fin - izq) * ancho / r.tramas, dy);
      g.clip();
      // Cuatro paneles de la misma matriz se pliegan como un acordeón.
      const pliegue = 12 * Math.sin(plegar * Math.PI);
      for (let panel = 0; panel < 4; panel++) {
        g.save();
        const izqPanel = x + panel * ancho / 4;
        const signo = panel % 2 ? -1 : 1;
        g.translate(izqPanel, top + (signo < 0 ? pliegue : 0));
        g.transform(1, signo * pliegue * 4 / ancho, 0, 1, 0, 0);
        g.imageSmoothingEnabled = false;
        g.drawImage(mapas.rejilla, panel * r.tramas / 4, 0, r.tramas / 4, r.nq, 0, 0, ancho / 4, dy - pliegue);
        fundir(.5, () => {
          for (let b = 1; b < r.nq; b++) barra(0, b * (dy - pliegue) / r.nq, ancho / 4, 1, color.papel);
        });
        g.restore();
      }
      g.restore();
      const destino = limitar(foco * w - 30, w - 60) + 30;
      const centro = mezclar(destino, x + ancho * foco, llenar);
      fundir(1 - llenar, () => {
        const dx = 60 * (1 - llenar);
        for (let k = 0; k < r.nq; k++) {
          const altura = dy / r.nq, yc = top + altura * k;
          g.drawImage(mapas.rejilla, j, k, 1, 1, centro - dx / 2, yc, dx, altura - 1);
          if (altura >= 13) {
            barra(centro - dx / 2, yc, dx, altura - 1, color.azul);
            texto('#' + indice(k), centro, yc + altura / 2, 13, 'center', color.papel, 500, dx);
          }
        }
      });
      cursor(centro + (1 - llenar) * (foco < .5 ? -30 : 30), top, dy);
      if (i === 4 && llenar === 1 && plegar === 0) flujo.rejilla = { y, alto, columnas: r.tramas };
      else if (flujo.rejilla) {
        flujo.rejilla = null;
        $('escena').style.cursor = '';
        ocultarCelda();
      }
    });
  }

  function escuchaParcial(s) {
    const { w, h, f, r, movil, texto, imagen, color, cursor, barra } = s;
    const x = matchMedia('(max-width:820px)').matches ? 0 : 346;
    const y = h - (x ? 50 : 79), alto = x ? 42 : 24;
    const pista = f.pistas.get(f.escucha);
    const id = pista?.tipo === 'parcial' ? f.escucha : r.post ? 'sinPost' : 'espectro-b';
    const ancho = Math.min(128, (w - x) * .37);
    barra(x, y, w - x, 1);
    texto(pista?.tasa || tasa(r.kbps_nominal), x, y + alto / 2, movil ? 13 : 16, 'left', color.azul, 600, ancho - 5);
    imagen(id, x + ancho, y, w - x - ancho, alto);
    if (pista) cursor(x + ancho + (w - x - ancho) * posicion / duracion(), y, alto);
  }

  function sintesis(s, unir, filtro) {
    const { w, h, r, a, movil, texto, imagen, color, cursor, foco, fundir, moverDesde } = s;
    const comparar = moverDesde(5, 11400, 12500);
    const y = 68, alto = h * .23;
    const top = y + alto + 29;
    fundir(unir * (1 - tramo(filtro, 0, .48)), () => {
      texto('Onda reconstruida · ' + hz(a.sr), 0, 54, movil ? 13 : 15, 'left');
      texto('Decodificación · ' + reloj(r.t_dec_s), w, 54, movil ? 12 : 15, 'right', color.gris, 500, w * .46);
      imagen('salida', 0, y, w, alto);
      cursor(foco * w, y, alto);
      fundir(comparar, () => {
        const ancho = w * .47;
        ['detalle', 'detalleY'].forEach((id, k) => {
          const x = k * (w - ancho);
          texto((k ? 'Reconstruida' : 'Original') + ' · ×' + entero(mapas[id + 'Escala']), x, top - 10, 13, 'left', color.rojo, 500, ancho);
          imagen(id, x, top, ancho, 48);
        });
      });
    });
    const m = top + 56 * comparar;
    const altoM = (h - 152) / 3;
    const melY = mezclar(m, 68, filtro), melH = mezclar(h - m - 90, altoM - 29, filtro);
    const parcial = flujo.escucha;
    imagen(parcial || (r.post ? 'sinPost' : 'espectro-b'), 0, melY, w, melH, moverDesde(5, 10400, 11600));
    if (parcial) cursor(w * posicion / duracion(), melY, melH, color.azul);
    if (filtro) {
      const antes = r.metricas_sin_post, despues = r.metricas;
      fundir(tramo(filtro, .5, 1), () => {
        ['Sin post-filtro', 'Con post-filtro', 'Diferencia absoluta'].forEach((nombre, k) => {
          const top = 68 + k * altoM;
          texto(nombre, 0, top - 14, movil ? 13 : 16, 'left', k === 2 ? color.rojo : color.azul);
          const p = k ? moverDesde(6, k === 1 ? 2400 : 4800, k === 1 ? 3600 : 6000) : 1;
          if (k) imagen(k === 1 ? 'espectro-b' : 'cambio', 0, top, w, altoM - 29, p);
          if (p >= foco) cursor(w * foco, top, altoM - 29);
        });
        const metricas = [['SI-SDR', cambios(antes.si_sdr_db, despues.si_sdr_db)], ['LSD media', cambios(antes.lsd_media_db, despues.lsd_media_db)]];
        metricas.forEach(([nombre, valor], k) => {
          const x = movil ? 0 : w * (.25 + k * .5), y = movil ? h - 67 + k * 39 : h - 65;
          texto(nombre, x, y, movil ? 14 : 16, movil ? 'left' : 'center', color.gris);
          texto(valor, movil ? w : x, movil ? y : y + 34, movil ? 19 : 28, movil ? 'right' : 'center', color.azul, 600);
        });
      });
    }
  }

  // Inspección de la matriz. Las tramas se cuentan desde cero y los codebooks desde uno.
  let celda;
  const ayudaCelda = 'Explora los índices con el puntero o las flechas del teclado.';
  function ocultarCelda() {
    celda = null;
    $('tooltip').hidden = true;
    $('celda').textContent = ayudaCelda;
    if (resultado) actualizarTiempo();
  }

  function inspeccionar(t, fila, evento) {
    if (!resultado) return;
    const r = resultado;
    t = limitar(t, r.tramas - 1);
    fila = limitar(fila, r.nq - 1);
    celda = { t, fila };
    const texto = 'Trama ' + t + ' (' + fmt(t / info.tramas_por_s, 2) + ' s), codebook ' + (fila + 1) +
      ', índice ' + r.codigos[fila * r.tramas + t];
    const tip = $('tooltip');
    if (evento) {
      const [trama, ...datos] = texto.split(', ');
      tip.replaceChildren(crear('strong',trama),datos.join(', '));
      tip.hidden = false;
      const x = evento.clientX;
      const y = evento.clientY;
      tip.style.left = limitar(x + 12, window.innerWidth - tip.offsetWidth - 10) + 'px';
      tip.style.top = (y > tip.offsetHeight + 68 ? y - tip.offsetHeight - 12 : y + 14) + 'px';
    }
    $('celda').textContent = texto;
    actualizarTiempo();
  }

  function prepararInspeccion(id) {
    const c = $(id);
    c.tabIndex = 0;
    c.setAttribute('aria-describedby', 'cx-celda');
    function apuntar(e) {
      if (!resultado) return;
      const rect = c.getBoundingClientRect();
      inspeccionar(Math.floor((e.clientX - rect.left) * resultado.tramas / rect.width),
        Math.floor((e.clientY - rect.top) * resultado.nq / rect.height), e);
    }
    c.addEventListener('pointermove', apuntar);
    c.addEventListener('click', apuntar);
    c.addEventListener('pointerleave', ocultarCelda);
    c.addEventListener('blur', ocultarCelda);
    c.addEventListener('keydown', e => {
      if (e.key === 'Escape') return ocultarCelda();
      const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!delta) return;
      e.preventDefault();
      pausarRecorrido();
      const { t, fila } = celda || { t: Math.floor(posicion * info.tramas_por_s), fila: 0 };
      inspeccionar(t + delta[0], fila + delta[1]);
    });
  }

  // Un único transporte. También se pueden incorporar pistas mientras suena
  // otra, usando el mismo reloj de audio y el desplazamiento correspondiente.
  let contexto, buffers, inicioAudio, posicion = 0, seleccion = 0, rafAudio, turno = 0;
  const fuentes = new Map();
  const duracion = () => resultado.muestras / info.sr;
  const enCurso = () => flujo?.escucha ?? seleccion;

  function prepararEscuchas() {
    const f = flujo;
    f.pistas = new Map();
    f.cola = Promise.resolve();
    function boton(tipo, i, nombre, titulo) {
      const b = crear('button', nombre);
      b.type = 'button';
      b.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-label', titulo);
      const pista = { tipo, i, b, titulo };
      f.pistas.set(tipo + i, pista);
      b.addEventListener('click', () => {
        if (pista.error) return pedirAudios(tipo);
        reproducir(tipo + i);
      });
      return b;
    }
    $('carriles').replaceChildren(...info.arquitectura.bandas_hz.map((hz, i) => {
      const nombre = 'Oír ' + banda(hz) + ' kHz';
      return boton('banda', i, nombre, nombre);
    }));
    const niveles = [...new Set([1, 2, 4, resultado.nq])].filter(k => k <= resultado.nq);
    $('opciones').replaceChildren(...niveles.map(k => boton('parcial', k, String(k), 'Oír con ' + libros(k))));
    $('parciales').lastElementChild.textContent = resultado.nq === 1 ? 'codebook' : 'codebooks';
  }

  function pedirAudios(tipo) {
    const f = flujo, r = resultado;
    const esBanda = tipo === 'banda';
    // En serie para no ocupar la cola completa del trabajador de Python.
    for (const [id, pista] of f.pistas) {
      if (pista.tipo !== tipo || pista.datos || pista.pendiente) continue;
      const { b, i, titulo } = pista;
      pista.pendiente = true;
      pista.error = false;
      b.disabled = true;
      b.setAttribute('aria-busy', 'true');
      f.cola = f.cola.then(async () => {
        if (flujo !== f) return;
        try {
          const datos = await solicitar(esBanda ? 'banda?banda=' + i : 'parcial?nq=' + i, esBanda ? entrada.pcm : r.tap);
          if (flujo !== f) return;
          pista.datos = Float32Array.from(new Int16Array(bytes64(datos.pcm_b64).buffer), x => x / 32768);
          if (esBanda) {
            const energia = porcentaje(datos.fraccion_energia) + ' de energía';
            b.append(crear('span', energia));
            b.setAttribute('aria-label', titulo + ', ' + energia);
          } else {
            pista.tasa = tasa(datos.kbps_nominal);
            mapas[id] = mapa(bytes64(datos.espectro_y_b64), datos.n_mel, mel, true);
            b.title = titulo + ' · ' + pista.tasa;
            b.setAttribute('aria-label', titulo);
          }
          if (fuentes.size && f.escucha && f.pistas.get(f.escucha).tipo === tipo) conectar(id);
          dibujarPaso();
        } catch (error) {
          if (flujo !== f) return;
          pista.error = true;
          b.setAttribute('aria-label', 'Reintentar. ' + titulo);
          mensaje('aviso-audio', error.message + ' Pulsa la opción para reintentar.');
        } finally {
          pista.pendiente = false;
          b.disabled = false;
          b.removeAttribute('aria-busy');
        }
      });
    }
  }

  function actualizarGanancias() {
    for (const [id, { g }] of fuentes) {
      g.gain.setTargetAtTime(id === enCurso() ? 1 : 0, contexto.currentTime, .003);
    }
    for (const [id, { b }] of flujo?.pistas || []) {
      b.setAttribute('aria-pressed', String(fuentes.size > 0 && id === enCurso()));
    }
    const ab = fuentes.size > 0 && !flujo?.escucha;
    $('play').classList.toggle('cx-pausa', ab);
    $('play').setAttribute('aria-label', ab ? 'Pausar' : 'Reproducir');
  }

  function cambiarSenal(i) {
    seleccion = i;
    marcar('ab', i);
    if (flujo?.escucha) {
      const sonar = fuentes.size;
      pausar();
      flujo.escucha = null;
      if (sonar) reproducir();
    } else actualizarGanancias();
  }

  function actualizarTiempo() {
    if (!resultado) return;
    const largo = duracion();
    const tiempo = fmt(posicion, 2) + ' s / ' + fmt(largo, 2) + ' s';
    $('posicion').value = posicion;
    $('posicion').setAttribute('aria-valuetext', tiempo);
    $('reloj').textContent = tiempo;
    const cursor = posicion / largo;
    comparacion.forEach(id => pintar(id, 1, cursor));
    if (celda) {
      const c = $('rejilla'), g = c.getContext('2d');
      const w = c.width / resultado.tramas, h = c.height / resultado.nq;
      const ancho = Math.max(4 * (window.devicePixelRatio || 1), w);
      const x = limitar((celda.t + .5) * w - ancho / 2, c.width - ancho);
      g.lineWidth = window.devicePixelRatio || 1;
      g.strokeStyle = 'white';
      g.strokeRect(x, celda.fila * h, ancho, h);
      g.strokeStyle = '#002856';
      g.strokeRect(x + 1, celda.fila * h + 1, ancho - 2, h - 2);
    }
  }


  function pausar() {
    turno++;
    cancelAnimationFrame(rafAudio);
    if (!fuentes.size) return;
    posicion = limitar(contexto.currentTime - inicioAudio, duracion());
    for (const { fuente, g } of fuentes.values()) {
      fuente.stop();
      fuente.disconnect();
      g.disconnect();
    }
    fuentes.clear();
    actualizarGanancias();
    actualizarTiempo();
    if (flujo?.escucha) dibujarPaso();
  }

  function seguirAudio() {
    if (!fuentes.size) return;
    posicion = limitar(contexto.currentTime - inicioAudio, duracion());
    if (posicion >= duracion()) return pausar();
    if (flujo.escucha) dibujarPaso();
    else actualizarTiempo();
    rafAudio = requestAnimationFrame(seguirAudio);
  }

  function conectar(id, comienzo = contexto.currentTime + .01) {
    if (fuentes.has(id)) return;
    if (!buffers.has(id)) {
      const datos = id === 0 ? entrada.senal : id === 1 ? resultado.senal : flujo.pistas.get(id).datos;
      const b = contexto.createBuffer(1, datos.length, info.sr);
      b.copyToChannel(datos, 0);
      buffers.set(id, b);
    }
    const fuente = contexto.createBufferSource(), g = contexto.createGain();
    fuente.buffer = buffers.get(id);
    g.gain.value = id === enCurso() ? 1 : 0;
    fuente.connect(g).connect(contexto.destination);
    fuente.start(comienzo, Math.max(0, comienzo - inicioAudio));
    fuentes.set(id, { fuente, g });
  }

  async function reproducir(id = null) {
    if (!resultado) return;
    const f = flujo;
    if (fuentes.size && f.escucha === id) return pausar();
    pausarRecorrido();
    $('audio-cod').pause();
    mensaje('estado-player');
    mensaje('aviso-audio');
    if (fuentes.size && id && f.escucha) {
      f.escucha = id;
      actualizarGanancias();
      dibujarPaso();
      return;
    }
    pausar();
    const actual = ++turno;
    f.escucha = id;
    try {
      if (!contexto) contexto = new AudioContext();
      if (contexto.state !== 'running') await contexto.resume();
      if (turno !== actual) return;
      buffers ??= new Map();
      if (posicion >= duracion()) posicion = 0;
      const comienzo = contexto.currentTime + .01;
      inicioAudio = comienzo - posicion;
      if (id) {
        for (const [clave, pista] of f.pistas) {
          if (pista.datos && pista.tipo === f.pistas.get(id).tipo) conectar(clave, comienzo);
        }
      } else {
        conectar(0, comienzo);
        conectar(1, comienzo);
      }
      actualizarGanancias();
      seguirAudio();
    } catch {
      pausar();
      mensaje(id ? 'aviso-audio' : 'estado-player', 'El navegador no pudo iniciar la reproducción.', true);
    }
  }

  function buscar(t) {
    const sonar = fuentes.size > 0;
    pausarRecorrido();
    pausar();
    posicion = limitar(t, duracion());
    actualizarTiempo();
    if (sonar && posicion < duracion()) reproducir();
  }

  function alSalir() {
    pausar();
    $('audio-cod').pause();
    ocultarCelda();
    pausarRecorrido();
  }

  function iniciar() {
    iniciado = true;
    reducir = matchMedia('(prefers-reduced-motion: reduce)');
    zona('', cargarEntrada);
    zona('-cod', seleccionarCod);
    $('reintentar').addEventListener('click', cargarModelo);
    $('post').addEventListener('change', estadoSeleccion);
    $('comprimir').addEventListener('click', comprimir);
    $('decodificar').addEventListener('click', decodificar);
    $('audio-cod').addEventListener('play', pausar);
    controlesRecorrido();
    $('play').addEventListener('click', () => reproducir());
    $('posicion').addEventListener('input', e => buscar(e.target.valueAsNumber));
    Array.from($('ab').children).forEach((b, i) => b.addEventListener('click', () => cambiarSenal(i)));
    document.addEventListener('keydown', e => {
      if (!visible() || !resultado || e.ctrlKey || e.altKey || e.metaKey || e.target.isContentEditable) return;
      if (e.key === 'Escape') ocultarCelda();
      if (['a', 'b'].includes(e.key.toLowerCase())) cambiarSenal(e.key.toLowerCase() === 'a' ? 0 : 1);
    });
    prepararInspeccion('rejilla');
    for (const id of comparacion) {
      $(id).addEventListener('click', e => {
        const rect = $(id).getBoundingClientRect();
        buscar((e.clientX - rect.left) / rect.width * duracion());
      });
    }
    window.addEventListener('scroll', () => { if (!$('tooltip').hidden) ocultarCelda(); }, { passive: true });
    window.addEventListener('pagehide', alSalir);
    window.addEventListener('resize', programarDibujo);
    const medidas = new ResizeObserver(programarDibujo);
    vista.querySelectorAll('canvas').forEach(c => medidas.observe(c));
    cargarModelo();
  }

  // La sección permanece montada. Al salir se detienen el audio y la animación.
  new IntersectionObserver(([entrada]) => {
    enPantalla = entrada.isIntersecting;
    if (enPantalla) {
      if (!iniciado) iniciar();
      else programarDibujo();
    } else if (iniciado) alSalir();
  }).observe(vista);
})();
