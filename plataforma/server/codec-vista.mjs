// Marcado estático de la demostración. Los nombres y datos de archivos se insertan como texto en el cliente.
const icono = (trazos, tam = 20) => `<svg aria-hidden="true" width="${tam}" height="${tam}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${trazos}"/></svg>`;
const subir = icono('M12 16V3m-6 6 6-6 6 6M3 15v5h18v-5', 26);
const bajar = icono('M12 3v13m-6-6 6 6 6-6M3 16v5h18v-5');
const flecha = icono('M3 12h18m-6-6 6 6-6 6');
const grafico = (id, etiqueta) => `<canvas id="cx-${id}" role="img" aria-label="${etiqueta}"></canvas>`;

const descarga = (id, nombre) => `<a id="cx-${id}" class="cx-secundario" download>${bajar}${nombre}</a>`;

const html = `
<header class="apertura">
  <p class="tema">Demostración · Códec tap</p>
  <h2 id="t-codec">Comprime tu audio.</h2>
  <p class="lead">Elige un fragmento y una tasa de bits. Sigue la señal desde la onda hasta los códigos, escucha la reconstrucción y descarga los archivos. El servidor de la Universidad de Cuenca procesa tu audio sin guardarlo.</p>
</header>
<div class="hoja">
  <div class="titulo-fila">
    <h3>Audio de entrada</h3>
    <div class="cx-fila">
      <span id="cx-modelo" aria-busy="true" role="status" aria-live="polite">Cargando el modelo…</span>
      <button type="button" class="cx-secundario" id="cx-reintentar" hidden>Reintentar</button>
    </div>
  </div>
  <div id="cx-formulario" hidden>
    <div class="cx-entrada">
      <div class="cx-zona" id="cx-zona">
        <input type="file" id="cx-archivo" accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac" hidden>
        <div id="cx-inicial" class="cx-fila">${subir}<div><strong>Arrastra y suelta tu audio aquí</strong>
          <small>WAV, MP3, M4A, OGG o FLAC · Hasta <span id="cx-limite"></span></small></div></div>
        <div id="cx-previa" hidden><strong id="cx-nombre"></strong><small id="cx-detalles"></small>
          ${grafico('previa-onda','Forma de onda del fragmento que se va a comprimir')}</div>
        <button class="cx-secundario" type="button" id="cx-elegir">Elegir archivo</button>
      </div>
      <div id="cx-ejemplos"></div>
    </div>
    <p class="cx-mensaje" id="cx-estado-entrada" role="status" aria-live="polite"></p>
    <div class="cx-ajustes">
      <div class="titulo-fila"><h3 id="cx-titulo-tasa">Tasa de bits</h3>
        <div id="cx-filtro" class="cx-fila" hidden>
          <small id="cx-explicacion"></small>
          <label class="cx-interruptor"><input id="cx-post" type="checkbox" role="switch" aria-describedby="cx-explicacion">Con post-filtro</label>
        </div>
      </div>
      <div class="cx-acciones">
        <div class="segmentos" id="cx-tasas" role="group" aria-labelledby="cx-titulo-tasa"></div>
        <button class="boton" id="cx-comprimir" type="button" disabled><span>Comprimir</span>${flecha}</button>
      </div>
      <p class="cx-mensaje" id="cx-estado" role="status" aria-live="polite"></p>
    </div>
  </div>
</div>
<div id="cx-resultados" hidden>
  <section id="cx-proceso" tabindex="-1" aria-labelledby="cx-titulo" aria-keyshortcuts="ArrowLeft ArrowRight">
    <div class="cx-cabecera">
      <span id="cx-resumen"></span>
      <button type="button" id="cx-saltar">Ver resultado ${flecha}</button>
    </div>
    <div class="cx-guion" aria-live="polite" aria-atomic="true">
      <h3 id="cx-titulo"></h3>
      <p id="cx-linea"></p>
    </div>
    <div class="cx-escena">
      ${grafico('escena','Recorrido de la señal')}
      <div id="cx-carriles" role="group" aria-label="Escuchar bandas" hidden></div>
      <div id="cx-parciales" role="group" aria-label="Escuchar reconstrucciones sin post-filtro" hidden>
        <span>Oír con</span><div id="cx-opciones"></div><span>codebooks</span>
      </div>
      <div id="cx-rvq" hidden>
        <button type="button" id="cx-restar" aria-label="Codebook anterior">${icono('M15 5l-7 7 7 7',16)}</button>
        <span id="cx-libro"></span>
        <button type="button" id="cx-sumar" aria-label="Codebook siguiente">${icono('M9 5l7 7-7 7',16)}</button>
      </div>
    </div>
    <div id="cx-aviso-audio" role="status"></div>
    <div class="cx-mandos">
      <div class="cx-botones">
        <button type="button" id="cx-animar" aria-label="Reproducir animación">
          ${icono('M7 5v14l11-7z')}${icono('M8 5v14M16 5v14')}
        </button>
        <button type="button" id="cx-repetir" aria-label="Repetir animación" title="Repetir animación">${icono('M4 10a8 8 0 1 1 1 7M4 4v6h6')}</button>
      </div>
      <button type="button" id="cx-siguiente">Siguiente ${flecha}</button>
      <div id="cx-capitulos" role="group" aria-label="Capítulos de la compresión"></div>
      <div id="cx-velocidad" role="group" aria-label="Velocidad de la animación">
        <button type="button" aria-pressed="false">×0,5</button>
        <button type="button" aria-pressed="true">×1</button>
        <button type="button" aria-pressed="false">×2</button>
      </div>
    </div>
  </section>
  <div class="hoja" id="cx-balance">
    <h3 tabindex="-1" id="cx-ahorro"><span id="cx-razon"></span> veces menos</h3>
    <div class="cx-pesos">
      <div>WAV original<b id="cx-peso-a"></b><small id="cx-pcm"></small></div>
      <svg aria-hidden="true" viewBox="0 0 240 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
        <path d="M2 32h234m-14-14 14 14-14 14"/>
      </svg>
      <div>Archivo .tap<b id="cx-peso-b"></b><small id="cx-cab"></small></div>
    </div>
    <div id="cx-fichas"></div>
  </div>
  <div class="hoja lectura">
    <h3>Qué pasó</h3><p id="cx-relato"></p>
    <div class="cx-referencias"><strong>Tamaño estimado por tasa</strong><span id="cx-mp3"></span><span id="cx-opus"></span>
      <small>Para la misma duración, sin cabecera.</small></div>
  </div>
  <div class="hoja" id="cx-comparar">
    <div class="titulo-fila">
      <div><h3>Comparar y escuchar</h3><small>Alterna con las teclas A y B sin perder la posición. Ambas señales están a <span id="cx-hz-ab"></span> en mono.</small></div>
      <div class="segmentos" role="group" aria-label="Señal que se escucha" id="cx-ab">
        <button type="button" aria-keyshortcuts="A" class="activo" aria-pressed="true"><kbd>A</kbd> Original</button>
        <button type="button" aria-keyshortcuts="B" aria-pressed="false"><kbd>B</kbd> Reconstruido</button>
      </div>
    </div>
    <div class="cx-comparacion">
      <div>
        <div class="cx-transporte">
          <button type="button" id="cx-play" class="boton" aria-label="Reproducir">
            ${icono('M6 4v16l13-8z')}${icono('M8 5v14M16 5v14')}
          </button>
          <input id="cx-posicion" type="range" aria-label="Posición de reproducción en segundos" min="0" max="1" step="0.001" value="0">
          <span id="cx-reloj"></span>
        </div>
        <p class="cx-mensaje" role="status" aria-live="polite" id="cx-estado-player"></p>
        <div class="cx-leyenda"><b>A · Original</b><span>−80 dB <i></i> 0 dB</span></div>
        ${grafico('espectro-a','Espectrograma log-mel del original')}
        <div class="cx-leyenda"><b>B · Reconstruido</b></div>
        ${grafico('espectro-b','Espectrograma log-mel del audio reconstruido')}
        <p class="nota">Escala log-mel de graves a agudos, de abajo hacia arriba. El nivel de 0 dB corresponde al máximo de cada señal.</p>
        <div class="cx-leyenda"><b id="cx-dimensiones"></b><span>0 <i class="cx-indice"></i> <span id="cx-maximo"></span></span></div>
        ${grafico('rejilla','Códigos RVQ. Usa las flechas para explorar las tramas y los codebooks.')}
        <small id="cx-celda" role="status" aria-live="polite">Explora los índices con el puntero o las flechas del teclado.</small>
      </div>
      <div class="cx-metricas">
        <h3>Calidad de la reconstrucción</h3>
        <p><b>SI-SDR</b> <strong id="cx-sdr"></strong></p>
        <p class="nota">Relación señal a distorsión invariante a la escala. Cuanto mayor sea, mejor se conserva la forma de onda.</p>
        <div class="tabla-env"><table class="tabla" aria-label="Distancia espectral logarítmica por banda">
          <thead><tr><th scope="col">Banda (kHz)</th><th scope="col" class="num">LSD (dB)</th></tr></thead>
          <tbody id="cx-lsd"></tbody>
        </table></div>
        <p class="nota">La LSD mide la distancia entre los espectros en escala logarítmica. Una distancia menor es mejor.</p>
        <p id="cx-aviso" hidden></p>
      </div>
    </div>
  </div>
  <div class="hoja">
    <h3>Descargas</h3>
    <div class="cx-descargas">
      ${descarga('cod','Comprimido .tap')}${descarga('wav-b','WAV reconstruido')}${descarga('wav-a','WAV original remuestreado')}
    </div>
    <p class="nota">Solo este códec puede abrir el archivo .tap. Súbelo abajo para decodificarlo. Los dos WAV están en mono a <span id="cx-hz-wav"></span> y 16 bits para que puedas compararlos.</p>
    <p class="nota" id="cx-nota-post" hidden>El post-filtro se aplica al reconstruir la señal y no se guarda en el .tap. Descarga el WAV reconstruido para conservar la versión filtrada.</p>
  </div>
</div>
<div class="hoja" id="cx-decodificador" hidden>
  <h3>Decodificar un .tap</h3>
  <div class="cx-zona" id="cx-zona-cod">
    <input id="cx-archivo-cod" type="file" accept=".tap,.cod" hidden>
    <div class="cx-fila">${subir}<div><strong id="cx-nombre-cod">Suelta aquí un archivo .tap</strong>
      <small id="cx-cabecera">Revisa la cabecera en tu navegador antes de enviarlo. Aquí se decodifica sin post-filtro.</small></div></div>
    <div class="cx-fila">
      <button class="cx-secundario" id="cx-elegir-cod" type="button">Elegir .tap</button>
      <button type="button" class="boton" id="cx-decodificar" hidden>Decodificar</button>
    </div>
  </div>
  <p class="cx-mensaje" id="cx-estado-cod" role="status" aria-live="polite"></p>
  <div id="cx-escuchar-cod" class="cx-fila" hidden>
    <audio id="cx-audio-cod" controls aria-label="Audio decodificado del archivo .tap"></audio>
    ${descarga('wav-cod','Descargar WAV')}
  </div>
</div>
<div class="hoja cx-tecnica">
  <h3>Cómo funciona</h3>
  <table class="especificaciones" aria-label="Especificaciones del códec tap">
    <thead><tr><th scope="col">Característica</th><th scope="col">Valor</th></tr></thead>
    <tbody>
      <tr><th scope="row">Códec tap</th><td id="cx-params">Códec neuronal de audio. El archivo .tap son <i>Tokenized Audio Packets</i>; las letras coinciden con las iniciales de Terán y Apolo.</td></tr>
      <tr><th scope="row">Entrada</th><td id="cx-analisis">El banco de filtros PQMF separa el audio en subbandas.</td></tr>
      <tr><th scope="row">Codificador</th><td id="cx-pasos">Una red convolucional reduce la resolución temporal.</td></tr>
      <tr><th scope="row">Trama latente</th><td id="cx-forma">Un vector describe cada tramo de la señal.</td></tr>
      <tr><th scope="row">Cuantización residual (RVQ)</th><td><span id="cx-diccionarios"></span>Cada diccionario aproxima el error que deja el anterior.</td></tr>
      <tr><th scope="row">Tasa nominal</th><td id="cx-tasa-tecnica">Cada diccionario añade un índice por trama.</td></tr>
      <tr><th scope="row">Decodificador</th><td>Invierte las etapas de codificación y reúne las subbandas mediante síntesis PQMF.</td></tr>
      <tr><th scope="row">Post-filtro opcional</th><td>Tras la síntesis PQMF corrige la magnitud del espectro y conserva la fase.</td></tr>
    </tbody>
  </table>
</div>
<div id="cx-tooltip" role="tooltip" hidden></div>`;

const css = `
#v-codec{--gris:#505f70;--cx-borde:#b5c5d6;--cx-papel:#f5f8fc;--cx-mel:linear-gradient(to right,#f5f8fc,#a4cce1,#3986a6,#003d71,#122044);font-variant-numeric:tabular-nums;background:radial-gradient(ellipse at 50% 0,#074d88 0,transparent 55%),#001a3a;--papel:#fff}
#v-codec .apertura{color:white}
#v-codec .lead{color:#d9eaff}
#v-codec .hoja{margin-top:24px;background:white}
#v-codec .hoja h3{color:var(--tinta)}
#v-codec canvas{border-radius:9px}
#cx-relato{font-size:21px;line-height:1.48;letter-spacing:-.01em}
#v-codec .cx-tecnica thead th{font-size:13px;font-weight:500;text-transform:uppercase;letter-spacing:.06em;border-bottom:1px solid var(--linea)}
.cx-tecnica th:first-child{width:34%}
.cx-tecnica td{font-weight:400;color:var(--tinta)}
#cx-balance{text-align:center;color:var(--azul)}
#v-codec #cx-balance h3{font-size:clamp(64px,7vw,96px);letter-spacing:-.055em;line-height:1.05;padding-block:8px;margin:0;color:var(--azul)}
#cx-razon{color:#1262a4}
.cx-pesos{display:grid;grid-template-columns:1fr 24% 1fr;align-items:center;margin:40px 0;font-size:18px;font-weight:500}
.cx-pesos b{display:block;font:600 clamp(48px,5vw,72px)/1.2 "Fira Sans Condensed",sans-serif;letter-spacing:-.025em;font-variant-numeric:tabular-nums}
.cx-pesos svg{width:100%;color:var(--celeste-t)}
.cx-pesos small{font-weight:400}
#cx-fichas{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}
#cx-fichas .ficha{padding:24px 12px;background:var(--cx-papel);border-radius:20px;box-shadow:none}
#cx-fichas b{font-size:clamp(28px,2.65vw,40px)}
#cx-fichas b span,#cx-fichas b small{display:inline;font:inherit;color:inherit}
#cx-fichas b small{font-size:.52em;letter-spacing:-.02em;margin-left:.12em}
#cx-fichas .ficha>span{font-size:16px;margin-top:8px}
@media(max-width:970px){
  #cx-fichas{grid-template-columns:repeat(2,minmax(0,1fr))}
  #cx-fichas .ficha:first-child{grid-column:1/-1}
  .cx-pesos{grid-template-columns:1fr 16% 1fr}
}
@media(max-width:650px){
  #v-codec #cx-balance h3{font-size:40px}
  #cx-razon{display:block;font-size:88px;line-height:1}
  .cx-pesos{font-size:14px;margin:32px 0;grid-template-columns:1fr 12% 1fr;align-items:start}
  .cx-pesos b{font-size:clamp(24px,8vw,40px);margin-block:4px}
  .cx-pesos svg{align-self:start;margin-top:37px;stroke-width:6}
  .cx-pesos small{display:block}
  #cx-fichas .ficha{padding:16px 8px}
  #cx-fichas .ficha>span{font-size:15px}
  #v-codec .cx-tecnica thead th{font-size:11px;letter-spacing:.025em}
  .cx-tecnica th:first-child{width:39%}
  .cx-tecnica th{hyphens:auto}
  .cx-tecnica :is(td,th){font-size:14px}
}
#v-codec [hidden]{display:none!important}
#v-codec :is(button,a,input,canvas,audio,h3){scroll-margin-top:68px}
#v-codec :focus-visible{outline:3px solid #1266ae;outline-offset:3px;z-index:1}
#v-codec h3{font-size:clamp(23px,2vw,30px)}
#v-codec .titulo-fila{align-items:center;flex-wrap:wrap;margin-bottom:20px}
#v-codec :is(.titulo-fila,.cx-ajustes) h3,#v-codec p:last-child{margin-bottom:0}
#v-codec small,#v-codec .nota{font-size:13px;color:var(--gris);line-height:1.4}
#v-codec canvas{display:block;width:100%;background:var(--cx-papel)}
#v-codec button,#v-codec .cx-secundario{min-height:44px;cursor:pointer}
#v-codec .boton,.cx-secundario{display:inline-flex;gap:9px;align-items:center;justify-content:center;border:1px solid transparent;font:500 15px "Fira Sans",sans-serif;padding:10px 17px}
.cx-secundario{background:var(--celeste);color:var(--azul);font-size:14px;text-decoration:none}
.cx-secundario:hover{background:#eaf2fa;}
#v-codec button:disabled{cursor:not-allowed;transform:none}
#v-codec .boton:disabled{background:#556b83}
#v-codec .cx-secundario:disabled{color:var(--gris);border-color:var(--linea)}
#v-codec .segmentos button{font-size:14px}
#v-codec .segmentos button:hover:not(.activo):enabled{background:var(--cx-papel)}
.cx-fila,.cx-acciones,.cx-descargas,.cx-referencias,.cx-zona,.cx-ejemplo{display:flex;align-items:center;flex-wrap:wrap;gap:12px}
.cx-fila>*{min-width:0}
#v-codec svg{flex-shrink:0}
#v-codec .hoja:has(#cx-modelo[aria-busy=true]):after{content:'';display:block;min-height:232px;margin-top:24px}
#cx-modelo{font-size:13px;color:var(--gris)}
#cx-modelo::before{content:"";display:inline-block;width:8px;height:8px;background:var(--arena-t);margin-right:7px;border-radius:50%}
#cx-modelo.cx-listo::before{background:var(--menta-t)}
#cx-modelo.cx-error::before{background:var(--rojo)}
.cx-entrada{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:20px}
.cx-entrada:has(#cx-ejemplos:empty){grid-template-columns:1fr}
.cx-zona,.cx-ejemplo{justify-content:space-between;color:var(--azul);padding:16px 20px;overflow-wrap:anywhere}
.cx-zona{border-radius:22px;background:var(--cx-papel);transition:background .2s}
.cx-zona.cx-arrastre{background:var(--celeste);box-shadow:inset 0 0 0 2px var(--azul)}
.cx-zona strong,.cx-ejemplo strong{font-weight:600;display:block}
.cx-zona small,.cx-ejemplo small{display:block;margin-top:3px}
.cx-zona>.cx-fila:first-of-type,.cx-zona>#cx-previa,.cx-ejemplo>div{flex:1;min-width:0}
#cx-ejemplos{display:grid;gap:10px;grid-template-rows:auto}
.cx-subtitulo{color:var(--gris);font-size:16px;font-weight:500;margin-bottom:6px}
.cx-ejemplo{background:var(--cx-papel);border-radius:20px;padding:16px 22px;flex-wrap:nowrap}

#cx-zona{flex-direction:column;justify-content:center;text-align:center;gap:18px;flex-wrap:nowrap}
#cx-inicial{flex-direction:column;flex-wrap:nowrap;flex:none;font-size:17px}
#cx-inicial svg{width:34px;height:34px;stroke-width:1.5}
#cx-zona>#cx-previa{flex:none;width:100%}
#cx-previa-onda{height:78px;margin-top:10px}
.cx-mensaje{font-size:14px;color:var(--azul);margin:10px 0 0}
.cx-mensaje:empty{margin:0}
#v-codec .cx-error{color:var(--rojo)}
.cx-ajustes{border-top:1px solid var(--linea);margin-top:24px;padding-top:24px}
.cx-ajustes .titulo-fila{gap:0 8px;margin-bottom:16px}
.cx-interruptor{display:inline-flex;align-items:center;gap:9px;color:var(--azul);font-size:14px;font-weight:500;min-height:44px;cursor:pointer}
.cx-interruptor input{appearance:none;border-radius:14px;width:38px;height:22px;padding:3px;margin:0;background:#69798b;cursor:pointer}
.cx-interruptor input::before{display:block;content:"";width:16px;height:16px;border-radius:50%;background:white;transition:transform .2s}
.cx-interruptor input:checked{background:var(--azul)}
.cx-interruptor input:checked::before{transform:translateX(16px)}
.cx-interruptor:has(:disabled){color:var(--gris)}
.cx-interruptor input:disabled{background:#98a4ae;cursor:not-allowed}
.cx-acciones{gap:20px;align-items:stretch}
#cx-tasas{flex:1;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));border-color:var(--cx-borde)}
#cx-tasas button{color:var(--azul);font-size:16px;padding:9px 3px}
#cx-tasas small{display:block;color:var(--gris);font-weight:400;font-size:12px;margin-top:2px}
#cx-tasas{border-radius:28px}
#cx-tasas button.activo{border-radius:24px;background:var(--azul);color:var(--papel)}
#cx-tasas .activo small{color:inherit}
#cx-comprimir{min-width:190px;font-size:16px;gap:22px}
#cx-proceso,#cx-comparar,#cx-balance{scroll-margin-top:calc(var(--nav) + 16px)}
#cx-proceso{margin-top:24px;padding:16px var(--pad) 20px;border-radius:var(--radio);color:var(--azul);background:var(--papel)}
#cx-proceso:focus,#cx-ahorro:focus{outline:none}
.cx-cabecera,.cx-mandos,#cx-capitulos,#cx-velocidad,.cx-botones,#cx-rvq,#cx-saltar{display:flex;align-items:center}
.cx-cabecera,.cx-mandos{justify-content:space-between;gap:20px}
.cx-cabecera{font-size:14px;color:var(--gris)}
#cx-resumen{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#cx-saltar{gap:8px;flex:none;color:var(--azul);font-weight:500}
#cx-saltar svg{width:16px;transform:rotate(90deg)}
#cx-saltar:hover{text-decoration:underline}
.cx-guion{text-align:center;margin:18px 0 12px}
#v-codec #cx-titulo{font-size:clamp(32px,3.5vw,48px);line-height:1.08;letter-spacing:-.04em;margin:0;color:var(--azul);text-wrap:balance}
#cx-linea{font-size:clamp(17px,1.5vw,21px);line-height:1.32;color:var(--gris);max-width:none;margin:10px auto 0;text-wrap:balance}
.cx-escena{position:relative}
#v-codec #cx-escena{height:clamp(388px,47vh,464px);background:transparent;border-radius:0}
#cx-rvq{position:absolute;top:42px;left:50%;transform:translateX(-50%);border-radius:24px;background:var(--celeste);max-width:100%;white-space:nowrap;font-size:15px;font-weight:500}
#cx-rvq button,.cx-botones button,#cx-velocidad button{display:grid;place-items:center;width:44px;border-radius:50%;flex:none}
#cx-rvq button:disabled{opacity:.35}
.cx-mandos{padding-top:16px;margin-top:16px;border-top:1px solid var(--celeste);background:var(--papel)}
.cx-botones{gap:4px}
#cx-animar,#cx-velocidad [aria-pressed=true]{background:var(--azul);color:var(--papel)}
#cx-animar:not(.cx-pausa) svg:last-child,#cx-animar.cx-pausa svg:first-child{display:none}
#cx-animar svg:first-child{fill:currentColor}
#cx-animar svg:last-child{stroke-width:3.5}
#cx-velocidad{background:var(--fondo);border-radius:25px;font-size:14px;font-weight:500}
#cx-capitulos{flex:1;gap:6px}
#cx-capitulos button{flex:1;position:relative;text-align:left;padding:0 0 9px;font-size:13px;color:var(--gris);font-weight:500}
#cx-capitulos button:before,#cx-capitulos button:after{content:"";position:absolute;bottom:3px;left:0;right:0;height:4px;border-radius:4px;background:var(--celeste)}
#cx-capitulos button:after{background:var(--celeste-t);transform-origin:left;transform:scaleX(var(--avance,0))}
#cx-capitulos [aria-current=step]:after{background:var(--azul)}
#cx-capitulos [aria-current=step],#cx-capitulos button:hover{color:var(--azul);font-weight:700}
#cx-capitulos button:focus-visible:before,#cx-velocidad button[aria-pressed=false]:hover,#cx-repetir:hover,#cx-rvq button:enabled:hover{background:var(--celeste)}
#cx-capitulos span{margin-left:.35em}
@media(max-width:1100px){
  #cx-capitulos span{display:none}
  #cx-capitulos button{text-align:center;font-size:15px}
}
@media(max-width:820px){
  #v-codec #cx-escena{height:clamp(428px,53svh,480px)}
  #cx-proceso{padding:8px 16px 12px}
  .cx-cabecera{font-size:12px;gap:12px}
  #cx-saltar{gap:4px}
  .cx-guion{margin:6px 0;height:92px;display:flex;flex-direction:column;justify-content:center}
  #v-codec #cx-titulo{font-size:clamp(25px,7.3vw,32px)}
  #cx-linea{font-size:16px;margin-top:6px}
  .cx-mandos{position:sticky;bottom:0;z-index:2;flex-wrap:wrap;gap:4px;margin:6px -4px 0;padding:6px 4px max(4px,env(safe-area-inset-bottom))}
  #cx-capitulos{order:-1;flex-basis:100%;gap:3px}
  #cx-rvq{font-size:clamp(12px,3.5vw,14px);width:100%;justify-content:space-between}
  #cx-rvq button{width:32px}
  #cx-libro{white-space:normal;text-align:center;line-height:1.15}
}
#cx-siguiente,#cx-carriles button,#cx-opciones button{background:var(--celeste);border-radius:24px;font-weight:500;color:var(--azul)}
#cx-siguiente{display:flex;align-items:center;gap:7px;padding:0 15px;font-size:14px}
#cx-siguiente svg{width:15px}
#cx-proceso button:is(#cx-siguiente,:is(#cx-opciones,#cx-carriles) button):hover{background:var(--azul);color:white}
#cx-carriles{position:absolute;inset:44px auto 40px 0;display:grid;grid-auto-rows:1fr;align-items:center}
#cx-carriles button{width:174px;padding:7px 0;font-size:15px;line-height:1.35}
#cx-carriles span{display:block;font-size:.9em;font-weight:400}
#cx-parciales,#cx-opciones{display:flex;align-items:center;gap:6px}
#cx-parciales{position:absolute;left:0;bottom:6px;font-size:15px}
#cx-opciones button{width:44px;font-size:16px}
#cx-proceso :is(#cx-opciones,#cx-carriles) [aria-pressed=true]{background:var(--azul);color:white}
#cx-proceso [aria-busy=true]{opacity:.65}
#cx-aviso-audio{color:var(--rojo);font-size:14px;text-align:center}
@media(max-width:1220px){#cx-capitulos span{display:none}#cx-capitulos button{text-align:center}}
@media(max-width:820px){
  #cx-siguiente{padding:0 10px;font-size:13px;gap:4px}
  #cx-parciales{width:100%;justify-content:center;font-size:14px}
  #cx-opciones{gap:3px}
  #cx-opciones button,#cx-velocidad button{width:38px}
  #cx-carriles button{width:118px;font-size:13px}
  #cx-proceso .cx-botones{gap:0}
  #cx-linea{line-height:1.2}
}
@media(max-width:375px){
  #cx-siguiente svg{display:none}
  #cx-velocidad button,.cx-botones button,#cx-opciones button{width:32px;font-size:12px}
  #cx-parciales{gap:3px;font-size:12px}
}
.cx-referencias{border-top:1px solid var(--linea);padding-top:10px;margin-top:12px;gap:5px 24px;font-size:13.5px}
.cx-comparacion{display:grid;grid-template-columns:minmax(0,2fr) minmax(280px,1fr);gap:28px;align-items:start}
#cx-ab{align-self:center;flex-wrap:nowrap}
#cx-ab kbd{font:600 13px "Fira Sans",sans-serif;border:1px solid currentColor;padding:1px 5px;margin-right:4px}
.cx-transporte{display:flex;align-items:center;gap:14px;font-size:14px;color:var(--azul)}
#cx-play{padding:0;min-width:44px}
#cx-play:not(.cx-pausa) svg:last-child,#cx-play.cx-pausa svg:first-child{display:none}
#cx-posicion{min-width:0;flex:1;accent-color:var(--azul);height:44px;margin:0;cursor:pointer}
.cx-leyenda{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:13px;color:var(--azul);margin:10px 0 4px;flex-wrap:wrap}
.cx-leyenda span{display:flex;align-items:center;gap:6px;font-size:12px}
.cx-leyenda i{width:86px;height:8px;background:var(--cx-mel)}
.cx-leyenda .cx-indice{background:linear-gradient(to right,#dce8f5,var(--celeste-t),var(--azul))}
#cx-espectro-a,#cx-espectro-b,#cx-rejilla{height:116px;cursor:crosshair}
#cx-celda,.cx-comparacion .nota,.cx-descargas+.nota{display:block;margin:7px 0 0}
#cx-tooltip strong{display:block;font-weight:600;color:var(--azul)}
#cx-tooltip{position:fixed;background:white;color:var(--tinta);box-shadow:0 4px 16px #00285626;font-size:13px;z-index:7;max-width:calc(100vw - 20px);padding:12px 16px;border-radius:12px;pointer-events:none}
.cx-metricas{padding:24px;background:var(--cx-papel);border-radius:20px}
.cx-metricas p:nth-child(2){display:flex;justify-content:space-between;align-items:baseline;color:var(--azul)}
#cx-sdr{font:600 36px "Fira Sans Condensed",sans-serif}
.cx-metricas .tabla{margin-top:16px;background:white}
.cx-metricas .tabla td,.cx-metricas .tabla th{padding:8px 12px}
#cx-lsd tr:last-child{font-weight:600;color:var(--azul)}
#cx-aviso{font-size:13px;padding:10px 12px;background:var(--arena);margin-top:14px;border-left:3px solid var(--arena-t)}
#cx-escuchar-cod{margin-top:12px}
#cx-audio-cod{max-width:100%}
@media(max-width:1100px){
  #cx-comprimir{min-width:150px}.cx-acciones{gap:12px}
}
@media(max-width:920px){
  .cx-entrada,.cx-comparacion{grid-template-columns:minmax(0,1fr)}
  .cx-comparacion{gap:18px}
  #cx-tasas{flex-basis:100%}#cx-comprimir{width:100%}
}
@media(max-width:640px){
  #v-codec .hoja{padding:24px 18px}
  #v-codec .titulo-fila{gap:7px}
  .cx-zona,.cx-ejemplo{padding:14px 12px}
  .cx-zona{align-items:stretch;flex-direction:column}
  .cx-zona>.cx-fila{flex-wrap:nowrap;gap:9px}
  #cx-elegir-cod,#cx-decodificar{flex:1;padding:9px}
  .cx-entrada{gap:10px}.cx-ejemplo{min-height:0}
  #cx-tasas{grid-template-columns:repeat(3,minmax(0,1fr))}
  #cx-tasas button{font-size:14px}#cx-tasas small{font-size:11.5px}
  #cx-filtro{gap:0 8px;flex-direction:row-reverse;justify-content:flex-end}
  
  .cx-descargas,.cx-referencias{align-items:stretch;flex-direction:column}
  #cx-ab{display:flex;width:100%}#cx-ab button{flex:auto;padding:6px}
  .cx-transporte{gap:9px;font-size:13px}.cx-metricas{padding:12px}
  .cx-leyenda i{width:56px}
}
@media(max-width:370px){
  .cx-pesos b{font-size:7.3vw}
  #cx-tasas{grid-template-columns:repeat(2,minmax(0,1fr))}
  .cx-ejemplo button{padding:9px}
}
`;
export const codecVista = { html, css };
