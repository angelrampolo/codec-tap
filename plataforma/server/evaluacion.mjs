// Página pública /evaluacion: la aplicación interactiva del objetivo específico 3 (procedimiento de evaluación
// objetiva y subjetiva del códec propio frente a las referencias, por tasa de bits y tipo de audio).
// /resultados abre la misma página en la vista de la prueba de escucha. No toca ninguna ruta de la prueba.
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { summarize } from './resultados.mjs';
import { codecVista } from './codec-vista.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const chartPath = path.join(here, '..', 'node_modules', 'chart.js', 'dist', 'chart.umd.js');
export const datosPath = path.join(here, 'datos', 'evaluacion.json');
let gz = null; // el JSON pesa 1,1 MB; comprimido una sola vez al primer pedido (365 KB)
export const datosGzip = () => gz || (gz = zlib.gzipSync(fs.readFileSync(datosPath), { level: 9 }));
export const appJs = fs.readFileSync(path.join(here, 'evaluacion-app.js'), 'utf8');
export const codecJsPath = path.join(here, 'codec-app.js');
export const codecJs = fs.readFileSync(codecJsPath, 'utf8');
export const estadisticaJs = fs.readFileSync(path.join(here, 'evaluacion-estadistica.cjs'), 'utf8');
const recursos = path.join(here, 'recursos');
const RECURSOS_MIME = { '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.css': 'text/css', '.png': 'image/png' };

export const VISTAS = [
  ['procedimiento', 'Método'], ['codec', 'Comprime tu audio'], ['objetiva', 'Calidad'], ['contraste', 'Contraste'],
  ['costo', 'Costo'], ['escucha', 'Escucha'], ['cruce', 'Métricas y oyentes']];

export function page({ vista = 'procedimiento', title = 'Códec tap · Evaluación comparativa', home = '/', refreshSeconds = 60, local = false, origen = '' } = {}) {
  const orden = ['procedimiento', 'objetiva', 'contraste', 'costo', 'escucha', 'cruce', 'codec'];
  const etiquetas = new Map(VISTAS);
  const enlaces = orden.map(id => `<a href="#${id}" data-vista="${id}">${etiquetas.get(id)}</a>`).join('');
  const flecha = `<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg>`;
  const galeria = (id, titulo) => `<div class="titulo-fila"><h3>${titulo}</h3><div class="avance">
    <button type="button" aria-controls="${id}" aria-label="Anterior">${flecha}</button>
    <button type="button" aria-controls="${id}" aria-label="Siguiente">${flecha}</button></div></div>
    <div class="galeria" tabindex="0" id="${id}" role="group" aria-label="${titulo}"></div>`;
  const control = (id, label, segmentos = false) => `<div class="campo"><span id="l-${id}">${label}</span>${segmentos
    ? `<div class="segmentos" id="${id}" role="group" aria-labelledby="l-${id}"></div>`
    : `<select id="${id}" aria-labelledby="l-${id}">${id === 'ver' ? '<option value="">Todas las convocatorias</option>' : ''}</select>`}</div>`;
  const tabla = (id, titulo) => `<div class="tabla-env" role="region" aria-label="${titulo}" tabindex="0"><table class="tabla" id="${id}" aria-label="${titulo}"></table></div>`;
  const grafico = (id, titulo) => `<div class="grafico"><canvas id="${id}" role="img" aria-label="${titulo}"></canvas></div>`;
  const inicio = (id, titulo) => `<section class="capitulo" id="v-${id}" data-vista="${id}" aria-labelledby="t-${id}"><div class="ancho">
    <div class="rejilla"><header class="lateral"><div class="indice"><span>0${orden.indexOf(id)+1}</span> ${etiquetas.get(id)}</div><h2 id="t-${id}">${titulo}</h2>`;
  const fin = '</div></section>';
  const terminos = {
    'tap':'Tokenized Audio Packets. El nombre también juega con las iniciales de los apellidos de los autores, Terán y Apolo.',
    'códec':'Programa que comprime el audio y lo reconstruye para escucharlo.',
    'kbps':'Kilobits por segundo. A menos kbps, el archivo ocupa menos espacio para la misma duración.',
    'PESQ':'Medida que estima la calidad de la voz al compararla con el original. Una cifra mayor indica más calidad.',
    'MUSHRA':'Prueba en la que se escucha el mismo fragmento en varias versiones y se puntúa cada una de 0 a 100.',
    'post-filtro':'Ajuste del espectro que se aplica después de reconstruir el sonido.'
  };
  const glosario = Object.entries(terminos).map(([t,d],i) => `<button type="button" popovertarget="def-${i}"><abbr>${t}</abbr></button>
    <div id="def-${i}" popover><b>${t}</b> · ${d}</div>`).join('');
  // Esquema de la codificación. Las ondas son ilustrativas.
  const onda = (x, paso) => Array.from({length:Math.floor(213/paso)},(_,i) => {
    const t = i*paso, a = [34,85,136,182].reduce((s,k,j) => s+[29,63,18,42][j]*Math.exp(-(((t-k)/[17,20,20,14][j])**2)),0);
    const h = Math.round(2+a*(.7+.23*Math.sin(t*.43)+.12*Math.sin(t*.9)));
    return `M${x+t} ${80-h}v${2*h}`;
  }).join('');
  const bloques = Array.from({length: 78},(_,i)=>`<rect x="${337+i%13*14}" y="${39+Math.floor(i/13)*14}" width="11" height="11" opacity="${[.12,.26,.5,.8,1][(i*i+Math.floor(i/7))%5]}"/>`).join('');
  return `<!doctype html><html lang="es-EC"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Universidad de Cuenca</title>
<meta name="description" content="Resultados de la evaluación del códec neuronal de audio tap de la Universidad de Cuenca: calidad objetiva, prueba de escucha MUSHRA, costo computacional y una demostración para comprimir tu propio audio.">
<meta property="og:type" content="website"><meta property="og:site_name" content="Universidad de Cuenca"><meta property="og:locale" content="es_EC">
<meta property="og:title" content="¿Cómo suenan menos bits? · Códec tap"><meta property="og:description" content="Explora la calidad del códec neuronal tap, los resultados de escucha y comprime tu propio audio.">
<meta property="og:url" content="${origen}/evaluacion"><meta property="og:image" content="${origen}/evaluacion/recursos/portada_social.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="preload" as="font" href="/evaluacion/recursos/FiraSansCondensed-600.woff2" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/evaluacion/fuentes.css"><link rel="stylesheet" href="/evaluacion/estilo.css">
<meta name="evaluacion-refresh" content="${refreshSeconds}"><meta name="evaluacion-vista" content="${vista}"><meta name="evaluacion-local" content="${local ? '1' : '0'}"></head>
<body id="inicio" class="cargando">
<header class="universidad"><div class="ancho"><img src="/evaluacion/recursos/ucuenca_logo_azul.svg" alt="UCuenca" height="19">
<span>Universidad de Cuenca · Ingeniería en Telecomunicaciones · Trabajo de titulación 2026</span>
<div id="estado-convocatoria"><i></i><b>Cargando…</b><span></span></div></div></header>
<nav class="local" aria-label="Capítulos"><div class="ancho">
<a class="marca" href="#inicio">Códec tap</a><button id="menu" type="button" aria-label="Capítulos" aria-controls="enlaces" aria-expanded="false">Capítulos ${flecha}</button>
<div id="enlaces">${enlaces}</div><a class="boton" href="${home}"><span>Ir a la prueba de escucha</span><span>Prueba de escucha</span></a></div></nav>
<main class="cuerpo">
<header class="portada ancho rejilla">
  <div><p class="tema">Trabajo de titulación · Objetivo específico 3</p>
  <h1>¿Cómo suenan<br><span>menos bits?</span></h1></div>
  <div class="mensaje"><p>Comparamos la calidad de la voz y la música al comprimirlas con tap.</p>
    <a href="#objetiva">Explorar resultados ${flecha}</a><a href="#codec">Comprime tu audio ${flecha}</a>
  </div>
</header>
<section class="ancho rejilla" id="fichas-resumen" aria-labelledby="t-resumen">
  <div><h2 id="t-resumen">En 30 segundos</h2>
    <p>El códec neuronal tap guarda el sonido en códigos y lo reconstruye al reproducirlo.</p>
    <div class="glosario" role="group" aria-label="Glosario">${glosario}</div>
  </div>
  <div>
    <svg class="esquema" viewBox="0 0 852 160" role="img" aria-label="Del sonido original a los códigos y de los códigos al sonido reconstruido" fill="currentColor">
      <path d="${onda(0,3)}${onda(640,4)}" stroke="currentColor" stroke-width="1.7"/>
      <path d="M230 80h82l-10-10m10 10-10 10M540 80h82l-10-10m10 10-10 10" stroke="currentColor" stroke-width="1.6" fill="none"/>
      ${bloques}
    </svg>
    <div class="pies"><span>Sonido original</span><span>Códigos</span><span>Sonido reconstruido</span></div>
    <div id="sumario"><a href="#objetiva"></a><a href="#escucha"></a><a href="#costo"></a></div>
  </div>
</section>
${inicio('procedimiento','¿Cómo se puso a prueba tap?')}
  <p class="nota" id="alcance"></p>
  <details><summary>Objetivo específico 3</summary><p>Proponer un procedimiento de evaluación para la comparación objetiva y subjetiva del códec desarrollado con los códecs convencionales y neuronales de referencia, considerando distintas condiciones de tasa de bits y tipos de audio, mediante una aplicación interactiva.</p></details>
  </header>
  <div><h3 id="met-titulo"></h3><p class="nota">Tasas en kbps. Los puntos llenos señalan las de la escucha.</p>
  <div id="tasas" aria-label="Tasas por códec" role="img"></div>
  <small>Fuente · Evaluación objetiva y protocolo de escucha</small></div></div>
  <details><summary>Cómo se midió</summary>
  <p id="met-datos"></p>
  ${galeria('flujo','Etapas de la evaluación')}
  <div id="detalle-paso" aria-live="polite"></div>
  <p>Cada sesión incluye <span id="fragmentos"></span> fragmentos.</p></details>
  <details><summary>Códecs y condiciones de la prueba</summary>
  ${galeria('comparados','Sistemas comparados')}${tabla('tabla-condiciones','Tasas por códec')}</details>
${fin}
${inicio('objetiva','¿Cuántos bits dan la misma calidad?')}
  <div class="controles columna">${control('ob-conjunto','Audio')}${control('ob-metrica','Métrica',true)}${control('eq-kbps','Tasa de tap')}</div>
  </header>
  <div><h3 id="equivalencia" aria-live="polite"></h3><p class="nota" id="eq-resumen"></p>
  <p id="eq-titulo"></p>
  <ol id="eq-barras" aria-labelledby="eq-titulo"></ol>
  <small id="eq-fuente"></small></div></div>
  <div class="rejilla bloque"><div><h3 id="ob-titulo"></h3><p class="nota" id="ob-sub"></p>
    <details><summary>Mostrar u ocultar curvas</summary><div class="chips" id="ob-codecs" role="group" aria-label="Códecs visibles"></div></details></div>
  <div>${grafico('g-curvas','Calidad frente a tasa de bits')}
  <small id="ob-fuente"></small></div></div>
  <details><summary>Cómo se midió</summary>
    <p>Para cada códec buscamos en su curva la tasa a la que alcanza la calidad media de tap. Estimamos ese cruce entre dos tasas medidas consecutivas, en escala logarítmica. Una barra clara indica que el cruce queda fuera de las tasas medidas.</p><p id="ob-origen"></p></details>
  <details><summary>Tasa equivalente en tabla</summary>
    ${tabla('tabla-equivalente','Equivalencias para la selección actual')}</details>
  <details><summary>Tablas de la tesis</summary>
    <h3>Equivalencias a 6 kbps</h3>${tabla('tabla-equivalente-tesis','Tasa equivalente a 6 kbps')}
    <p class="nota">Tasa en kbps e intervalo de confianza del 95 % por bootstrap de la etapa 4e.</p>
    <h3>Referencias a 24 kbps</h3>${tabla('tabla-24','Calidad a 24 kbps')}
    <p class="nota">El resultado sin cuantizar muestra el límite del decodificador de tap.</p></details>
${fin}
${inicio('contraste','¿Cuándo supera tap a la referencia?')}
  <div class="controles">${control('mv-ref','Referencia')}${control('mv-tasa','Tasa común')}</div>
  <div class="claves"><span><b>+</b> Gana tap</span><span><b>=</b> Equivalentes</span><span><b>−</b> Gana la referencia</span></div>
  <p class="nota">El punto indica un resultado no concluyente. Las celdas vacías no tienen datos.</p>
  </header>
  <div><h3 id="mv-titulo" aria-live="polite"></h3><p class="nota">Elige una celda para comparar los audios en el gráfico inferior.</p>
  <div id="matriz-veredictos" class="matriz" role="group" aria-labelledby="mv-titulo"></div><small id="mv-detalle" aria-live="polite"></small></div></div>
  <div class="rejilla bloque"><div><h3>Audio por audio</h3>
    <div class="controles">${control('ex-conjunto','Audio')}${control('ex-metrica','Métrica')}${control('ex-ref','Referencia')}${control('ex-kbps','Tasa de tap')}${control('ex-kbps-ref','Tasa de la referencia')}</div>
  </div><div><h3 id="ex-titulo" aria-live="polite"></h3><div id="histograma">
    <p class="nota" id="ex-sub"></p>${grafico('g-diferencias','Histograma de diferencias por audio con media e intervalo de confianza')}
    <small id="ex-pie"></small></div></div></div>
  <details><summary>Cómo se midió</summary><p>Comparamos cada audio consigo mismo. Para estimar la incertidumbre remuestreamos hablantes o clips 10 000 veces. La etapa 4e corrige los valores p por métrica con el método de Holm.</p></details>
  <details><summary>Permutación, ajuste de Holm y equivalencia TOST</summary><div id="ex-resultado"></div></details>
${fin}
${inicio('costo','¿Puede tap seguir el ritmo del audio?')}
  </header><div class="controles ajuste">${control('co-op','Operación',true)}${control('co-hilos','Procesador',true)}</div></div>
  <div class="principal"><h3 id="co-titulo-vel" aria-live="polite"></h3>
  <div class="costos">${['velocidad','energia','memoria'].map((id,i)=>`<div><h4>${['Velocidad','Energía','Memoria'][i]}</h4><span class="nota">${['Segundos de audio por segundo','J/s de audio, ida y vuelta','Pico en MB'][i]}</span>${grafico('g-'+id,id)}</div>`).join('')}</div>
  <small id="co-nota"></small></div>
  <details><summary>Cómo se midió</summary><p>Mediana de cinco repeticiones en un Intel Core i3-1005G1 sin GPU. La energía neta se mide con RAPL y se resta el consumo en reposo. Los códecs convencionales siempre usan un hilo.</p><div id="co-fichas"></div></details>
  <details><summary>Latencia y tamaño del archivo .tap</summary><h3 id="bloques-titulo"></h3>
    <p class="nota">Velocidad de ida y vuelta de tap según la duración del bloque.</p>
    ${grafico('g-bloques','Velocidad por tamaño de bloque')}<div id="hilos-visibles" class="chips"></div>
    ${tabla('tabla-bloques','Latencia y velocidad de tap')}<h3>Tamaño real del archivo</h3>${tabla('tabla-archivo','Tasa nominal, real y compresión')}
    <p class="nota">Compresión respecto al audio PCM de 16 bits a 24 kHz.</p></details>
  <details><summary>Elige un escenario de uso</summary>
    <div class="rejilla escenario"><div class="controles columna">${control('esc-kbps','Tasa disponible',true)}${control('esc-latencia','Latencia admisible',true)}${control('esc-energia','Energía del receptor',true)}${control('esc-contenido','Contenido',true)}</div>
    <ol class="ranking" id="esc-ranking" aria-live="polite"></ol></div></details>
${fin}
${inicio('escucha','¿Qué prefieren los oyentes?')}
  </header><div class="controles ajuste">${control('ver','Convocatoria')}${control('cat','Contenido',true)}${control('nivel','Nivel de tasa',true)}</div></div>
  <div class="principal" id="escucha-graficas">
    <h3 id="hallazgo" aria-live="polite"></h3><p class="nota">Media MUSHRA de 0 a 100. El trazo indica el intervalo de confianza del 95 %.</p>
    <div id="niveles" class="dos">${['bajo','alto'].map(nivel=>`<div class="nivel"><h4 id="titulo-${nivel}">Nivel ${nivel}</h4><span class="nota" id="tasas-${nivel}"></span>
    ${grafico(nivel,'Media MUSHRA por sistema, nivel '+nivel)}</div>`).join('')}</div>
    <small>Resultados de la prueba de escucha · La referencia oculta es el original. Las anclas son versiones filtradas.</small>
    <div class="rejilla bloque"><div><h3 id="voz-titulo"></h3><p class="nota" id="voz-sub"></p></div>
    <div>${grafico('contenido','Voz y música por códec')}</div></div>
    <details><summary>Cómo se midió</summary><p>Cada persona escucha varias versiones del mismo fragmento sin conocer los códecs. Calculamos la media entre oyentes y, a partir de tres personas, su intervalo con la t de Student.</p></details>
    <details><summary>Medias, intervalos y efecto del post-filtro</summary><div id="lectura"></div>${tabla('tabla','Puntuaciones MUSHRA')}</details>
  </div>
  <div class="participacion"><div><h3 id="participacion-titulo">Participación</h3><small id="estado" role="status">Cargando…</small></div>
    <div id="participacion">${grafico('dias','Sesiones por fecha')}</div></div>
  <details><summary>Sesiones y fechas de participación</summary><div id="tiles"></div><p id="participacion-resumen" class="nota"></p>${tabla('ses','Sesiones de la prueba')}</details>
${fin}
${inicio('cruce','¿Coinciden las métricas y el oído?')}
  <div class="controles columna">${control('cr-contenido','Contenido',true)}${control('cr-metrica','Métrica',true)}${control('cr-nivel','Nivel de tasa',true)}</div>
  <div id="cr-fichas"></div></header>
  <div><h3 id="cr-lectura" aria-live="polite"></h3>
  <div id="cr-detalle">
    <div class="claves orden"><span>Igual puesto</span><span>Sube en la escucha</span><span>Baja en la escucha</span></div>
    <div class="pendiente" id="cr-pendiente"></div><small id="cr-pie"></small>
  </div></div></div>
  <details><summary>Cómo se midió</summary><p>Ordenamos los sistemas por su puntuación en el conjunto completo y por las medias MUSHRA de los fragmentos. Spearman vale 1 si el orden coincide y −1 si se invierte.</p>
    <p>Usamos «alto» desde 0,8 y «moderado» desde 0,6 como guía de lectura.</p></details>
  <details id="cr-extra"><summary>Dispersión y detalle por sistema</summary>
    <div class="dos"><div><h3 id="cr-dispersion"></h3>${grafico('g-cruce','Métrica y puntuación por sistema')}
    <small>El número indica el puesto en la escucha. Círculos para el nivel bajo y rombos para el alto.</small></div>
    <div id="cr-tarjetas"></div></div></details>
${fin}
<section class="capitulo" id="v-codec" data-vista="codec" aria-labelledby="t-codec"><div class="ancho">${process.env.CODEC_DISABLED
  ? '<header class="apertura"><p class="tema">07 · Demostración</p><h2 id="t-codec">Comprime tu audio</h2><p class="lead">La compresión de audio está desactivada en este servidor.</p></header>'
  : codecVista.html}</div></section>
<aside class="ancho notas"><h3>Notas y fuentes</h3><div class="cols">
<div><b>Métricas.</b> PESQ estima la calidad perceptual del habla y STOI, su inteligibilidad. ViSQOL estima la calidad percibida. SI-SDR mide la fidelidad de la forma de onda. En distancia mel y distancia espectral logarítmica (LSD), un valor más bajo indica mayor similitud.</div>
<div><b>Alcance.</b> PESQ y STOI trabajan a 16 kHz y no captan frecuencias superiores a 8 kHz. La distancia mel favorece a tap porque se usó para entrenarlo. La escucha usa fragmentos y las métricas objetivas usan conjuntos completos.</div>
<div><b>Procedencia.</b> Los resultados de escucha provienen de las sesiones de la plataforma. <span id="pie-fuentes"></span></div></div></aside>
</main>
<footer><div class="ancho"><img src="/evaluacion/recursos/ucuenca_logo_blanco.svg" alt="Universidad de Cuenca" height="24"><p>Evaluación comparativa de códecs tradicionales y neuronales para compresión de audio mediante el desarrollo de un códec propio basado en autoencoder · Universidad de Cuenca · 2026</p><a href="#inicio">Volver arriba ${flecha}</a></div></footer>
<script src="/evaluacion/chart.js"></script><script src="/evaluacion/estadistica.js"></script><script src="/evaluacion/app.js"></script><script src="/evaluacion/codec.js"></script>
</body></html>`;
}

export const fuentesCss = `
@font-face{font-family:'Fira Sans';font-weight:400;font-style:normal;font-display:swap;src:url('/evaluacion/recursos/FiraSans-400.woff2') format('woff2')}
@font-face{font-family:'Fira Sans';font-weight:500;font-style:normal;font-display:swap;src:url('/evaluacion/recursos/FiraSans-500.woff2') format('woff2')}
@font-face{font-family:'Fira Sans';font-weight:600;font-style:normal;font-display:swap;src:url('/evaluacion/recursos/FiraSans-600.woff2') format('woff2')}
@font-face{font-family:'Fira Sans';font-weight:700;font-style:normal;font-display:swap;src:url('/evaluacion/recursos/FiraSans-700.woff2') format('woff2')}
@font-face{font-family:'Fira Sans Condensed';font-weight:500;font-style:normal;font-display:swap;src:url('/evaluacion/recursos/FiraSansCondensed-500.woff2') format('woff2')}
@font-face{font-family:'Fira Sans Condensed';font-weight:600;font-style:normal;font-display:swap;src:url('/evaluacion/recursos/FiraSansCondensed-600.woff2') format('woff2')}
@font-face{font-family:'Fira Sans Condensed';font-weight:700;font-style:normal;font-display:swap;src:url('/evaluacion/recursos/FiraSansCondensed-700.woff2') format('woff2')}
`;

export const css = `
:root{--azul:#002856;--tinta:#1d1d1f;--gris:#575d65;--linea:#d1d5da;--fondo:#f3f5f7;--rojo:#a51008;--celeste:#e4ebf2;--celeste-t:#4f7fb8;--menta:#dcefe4;--menta-t:#236644;--rosa:#fae2e0;--arena:#f6ecd4;--arena-t:#855e17;--violeta:#e6ddf3;--teja:#f4dccd;--suave:cubic-bezier(.2,.7,.2,1);--nav:64px;--gap:24px;--pad:36px;--radio:8px;--papel:white}
*{box-sizing:border-box}
body,h1,h2,h3,h4,p,ul,ol,dl,dd{margin:0}
body{font:17px/1.5 'Fira Sans',sans-serif;color:var(--tinta);background:#fff;-webkit-font-smoothing:antialiased}
#inicio,#inicio *{font-variant-numeric:tabular-nums}
p{max-width:68ch;text-wrap:pretty}
a{color:inherit;text-decoration:none}
button,select{font:inherit;color:inherit;background:none;border:0;cursor:pointer;padding:0}
[hidden]{display:none!important}
:focus-visible{outline:3px solid var(--azul);outline-offset:3px}
:is(a,button,select,input,summary,[tabindex]){scroll-margin-top:86px}
.ancho{width:min(1200px,91%);margin-inline:auto}
.universidad .ancho,.local .ancho,footer .ancho,.titulo-fila,.avance,#enlaces,#estado-convocatoria{display:flex;align-items:center;gap:20px}
.universidad,.local{border-bottom:1px solid var(--linea);background:white}
.universidad{font-size:13px;color:var(--gris)}
.universidad .ancho{height:48px}
#estado-convocatoria{margin-left:auto;gap:6px}
#estado-convocatoria b{font-weight:500}
#estado-convocatoria span:not(:empty):before{content:'· '}
.local{position:sticky;top:0;z-index:10}
.local .ancho{height:calc(var(--nav) - 1px);gap:28px}
.marca{font-size:22px;font-weight:600;letter-spacing:-.035em;margin-right:auto}
#menu,.local .boton span:last-child{display:none}
#enlaces{font-size:14px;gap:clamp(16px,1.8vw,28px)}
#enlaces a{display:flex;align-items:center;height:var(--nav);position:relative}
#enlaces a:is([aria-current],:hover,:focus-visible){color:var(--azul);box-sizing:border-box;border-bottom:2px solid currentColor;padding-top:2px}
.boton,.cx-secundario{display:inline-flex;align-items:center;justify-content:center;gap:6px;color:white;background:var(--azul);font-weight:500;padding:12px 20px;border-radius:8px}
.local .boton{font-size:14px;background:var(--rojo);padding:9px 16px;border-radius:12px}
.local .boton:hover,footer a:hover{text-decoration:underline;text-underline-offset:4px}
.rejilla{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:var(--gap)}
.rejilla>*{min-width:0;grid-column:span 8}
.rejilla>:first-child{grid-column:span 4;padding-right:clamp(16px,3vw,48px)}
h1,h2,h3,h4,.marca{font-family:'Fira Sans Condensed',sans-serif;font-weight:600;letter-spacing:-.028em;line-height:1.06;text-wrap:balance}
h1{font-size:clamp(80px,9.8vw,136px);line-height:.94;letter-spacing:-.046em;white-space:nowrap}
h1 span,.mensaje a,.tema,.indice,.ok,.d-ok{color:var(--azul)}
h2{font-size:clamp(40px,4.1vw,58px)}
h3{font-size:clamp(26px,2.25vw,34px);line-height:1.13;letter-spacing:-.023em}
h4{font-size:23px;letter-spacing:-.015em}
h3+p,.nota+p,details p+p,.nota#alcance{margin-top:12px}
small,.nota,details p,.ranking small,.galeria small{font-size:15px;line-height:1.45;color:var(--gris)}
small{display:block;font-size:13px}
.portada{padding-block:clamp(64px,7vw,104px);align-items:end}
.portada>:first-child{grid-column:span 8;padding:0}
.tema,.indice{font-size:15px;font-weight:500;margin-bottom:28px}
.mensaje{grid-column:span 4;font-size:clamp(18px,1.55vw,22px);padding-bottom:6px}
.mensaje a{display:flex;align-items:center;justify-content:space-between;min-height:48px;font-weight:500;font-size:17px;border-top:1px solid var(--linea)}
.mensaje a:hover{text-decoration:underline;text-underline-offset:4px}
.mensaje a:last-child{border-bottom:1px solid var(--linea)}
.mensaje p{margin-bottom:32px}
#fichas-resumen,.capitulo{scroll-margin-top:var(--nav)}
#fichas-resumen,.capitulo>.ancho,.notas{border-top:1px solid var(--tinta);padding-block:clamp(64px,6vw,96px)}
#fichas-resumen{padding-top:48px}
#t-resumen{font-size:clamp(32px,3.1vw,46px);margin-bottom:18px}
.glosario,.chips,.claves,.controles,.segmentos,.participacion{display:flex;align-items:center;flex-wrap:wrap}
.glosario{gap:4px 14px;margin-top:20px}
.glosario button{color:var(--azul);font-size:15px;text-decoration:underline dotted;text-underline-offset:4px;min-height:30px}
[popover]{position:fixed;margin:0;inset:auto;width:min(280px,90vw);font-size:15px;padding:14px;border:1px solid var(--azul);background:white;color:var(--tinta)}
.esquema{display:block;width:100%;color:var(--azul)}
.pies,#sumario{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.pies{color:var(--gris);font-size:14px}
.pies span:nth-child(2){text-align:center}.pies span:last-child{text-align:right}
#sumario{border-top:1px solid var(--linea);margin-top:24px;padding-top:18px}
#sumario a{font-size:14px;color:var(--gris)}
#sumario b{display:block;color:var(--azul);font:600 clamp(22px,2.2vw,32px)/1.2 'Fira Sans Condensed',sans-serif;letter-spacing:-.02em}
#sumario a:hover b{text-decoration:underline}
.indice{display:flex;align-items:center;gap:14px;margin-bottom:24px}
.indice span{border-right:1px solid var(--linea);padding-right:14px}
.bloque,.principal,.participacion{margin-top:52px}
.bloque,.participacion{border-top:1px solid var(--linea);padding-top:40px}
details{border-top:1px solid var(--linea);margin-top:32px}
details+details{margin-top:0}
summary{cursor:pointer;font-weight:500;list-style:none;color:var(--azul);padding:16px 0;display:flex;gap:12px;justify-content:space-between}
summary:after{content:'+';font-size:22px;line-height:1}
details[open]>summary:after{content:'−'}
details[open]{padding-bottom:28px}
details h3{margin:18px 0 12px}
details p{max-width:84ch}
details p+div,details div+p{margin-top:18px}
.controles{gap:16px;align-items:end;margin-top:32px}
.ajuste{margin:0;align-content:end;justify-content:flex-end;gap:16px 22px}
.columna{flex-direction:column;align-items:start;gap:20px}
.campo{min-width:0;max-width:100%}
.campo>span{display:block;font-size:14px;margin-bottom:5px;color:var(--gris);font-weight:500}
.segmentos,select{border:1px solid #9ea4aa;padding:3px;border-radius:8px;max-width:100%;min-height:44px;font-size:15px}
.segmentos button,.chip{border-radius:5px;font-size:14px;font-weight:500;padding:8px 12px;min-height:36px;flex:auto}
.segmentos button.activo,button.chip[aria-pressed=true]{color:white;background:var(--azul)}
.segmentos button:not(.activo):hover,.chip.off:hover,select:hover,summary:hover{background:var(--fondo)}
select{padding:0 30px 0 12px;appearance:none;background:white url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='8'%3E%3Cpath d='M1 1l6 6 6-6' fill='none' stroke='%23002856' stroke-width='1.7'/%3E%3C/svg%3E") right 10px center no-repeat}
.chips{gap:6px}.chip{border:1px solid var(--azul)}
.chip.off{text-decoration:line-through}
#tasas{margin:24px 0 16px;font-size:15px}
.tasa-fila{display:grid;grid-template-columns:130px 1fr;align-items:center;min-height:41px;padding-right:18px}
.tasa-fila>div{position:relative;height:1px;background:var(--linea)}
.tasa-fila:first-child>div{background:none}
.tasa-fila b{position:absolute;transform:translate(-50%,-50%);font-size:13px;font-weight:500}
.tasa-fila i{display:block;color:#737b85;width:11px;height:11px;border:1.5px solid currentColor;border-radius:50%;background:white}
.tasa-fila .lleno{background:currentColor}
.tasa-fila:nth-child(2){font-weight:600;color:var(--azul)}
.tasa-fila:nth-child(2) i{color:var(--azul);width:14px;height:14px;border-width:2px}
.titulo-fila,.participacion{justify-content:space-between}
.avance{gap:8px}
.avance button{width:44px;height:44px;color:var(--azul);border:1px solid var(--linea);border-radius:6px}
.avance button:disabled{opacity:.45}.avance button:first-child{transform:rotate(180deg)}
.galeria{display:flex;gap:24px;overflow:auto;scroll-snap-type:x mandatory;padding-block:10px}
.galeria>*{flex:0 0 min(245px,80%);scroll-snap-align:start;text-align:left;border-top:1px solid var(--linea);padding:16px 4px;display:flex;flex-direction:column;gap:8px}
.galeria .activo{border-color:var(--azul);color:var(--azul);background:var(--fondo)}
.galeria button:focus-visible{outline-offset:-3px}
.galeria strong{margin-top:auto}.galeria strong small{display:inline;margin-left:5px}
#detalle-paso{margin-top:20px}
.grafico{position:relative;height:340px;margin:20px 0;min-width:0}
.grafico:has(#g-curvas){height:clamp(400px,33vw,470px);margin-top:0}
#eq-titulo{max-width:none;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:2px 20px;margin-top:30px;padding-bottom:9px;border-bottom:1px solid var(--tinta);font-size:15px;line-height:1.35}
#eq-titulo b{font-weight:600}
#eq-titulo span{color:var(--azul);font-weight:500}
#eq-barras{list-style:none;padding:0;margin:0 0 14px;overflow:hidden}
#eq-barras li{display:grid;grid-template-columns:150px minmax(0,1fr) 128px;align-items:center;column-gap:16px;padding:10px 0;border-bottom:1px solid var(--linea);font-size:16px;line-height:1.25}
#eq-barras .pista{position:relative;display:block;height:18px}
#eq-barras .pista i{display:block;height:100%;width:var(--w);min-width:2px;background:#aeb5bc}
#eq-barras .pista:after{content:'';position:absolute;top:-11px;bottom:-11px;left:var(--ref);border-left:1px dashed var(--azul)}
#eq-barras b{font-weight:600;text-align:right;font-variant-numeric:tabular-nums}
#eq-barras .propio{color:var(--azul);font-weight:600}
#eq-barras .propio .pista i{background:var(--azul)}
#eq-barras .fuera .pista i{background:#dfe3e7}
#eq-barras .fuera b{font-weight:400;font-size:14px;color:var(--gris)}
.grafico canvas{max-width:100%}
.cargando :is(.grafico,#sumario,#tasas){background:var(--fondo);min-height:72px}
.dos,.costos{display:grid;gap:calc(var(--gap)*2);grid-template-columns:repeat(2,minmax(0,1fr));margin-top:28px}
.dos>*,.costos>*{min-width:0}
.costos{grid-template-columns:2fr 1fr 1fr;gap:var(--gap)}
.costos h4{font-size:clamp(19px,1.7vw,23px)}
.costos>div+div{border-left:1px solid var(--linea);padding-left:18px}
.costos .grafico{margin:0 0 12px;height:365px}
.costos .nota,.nivel .nota{display:block;margin-top:6px;font-size:14px}
#co-fichas{font-size:15px;color:var(--gris)}
#co-fichas p,#lectura p{margin-top:8px}
.claves{gap:8px 16px;font-size:14px;margin:24px 0 14px}
.claves span{display:flex;align-items:center;gap:8px}
.claves b{display:grid;place-items:center;width:25px;height:25px;font-size:18px}
.matriz{display:grid;grid-template-columns:1.7fr repeat(4,1fr);align-items:center;gap:3px;margin:20px 0 14px;font-size:15px}
.matriz>.cab-col{text-align:center;color:var(--gris);font-size:14px}
.celda{height:34px;font-size:20px;line-height:1;font-weight:500}
.celda.elegida,.celda:hover,.celda:focus-visible{outline:2px solid var(--tinta);outline-offset:-2px;border:3px solid white}
.celda.propio,.claves span:first-child b{background:#c9daeb;color:var(--azul)}
.celda.equivalentes,.claves span:nth-child(2) b{background:#e5e7ea}
.celda.referencia,.claves span:last-child b{background:#f5dad7;color:var(--rojo)}
.celda.nc{background:#f5f5f5}
#mv-detalle{min-height:3em}
#niveles:has([hidden]){grid-template-columns:1fr}
.nivel .grafico{height:456px}
#niveles+small{margin-bottom:36px}
.participacion{gap:16px;padding-top:22px}
.participacion h3{font-size:21px;margin-bottom:6px}
#participacion{flex:0 1 300px;min-width:0}
#participacion .grafico{height:84px;margin:0}
#cr-fichas{margin-top:32px;max-width:280px;font-size:15px}
.medidor{height:3px;background:var(--linea);position:relative;margin:18px 6px 10px}
.medidor:before,.medidor i{content:'';position:absolute;background:var(--azul);height:13px;width:1px;top:-5px;left:50%}
.medidor i{width:6px;left:var(--pos)}
.medidor+small{display:flex;justify-content:space-between}
.orden span:before{content:'';width:22px;height:2px;background:#888e95}
.orden span:nth-child(2):before{background:var(--azul)}
.orden span:last-child:before{background:var(--rojo)}
.pendiente svg{width:100%;display:block;margin:16px 0}
.pendiente [data-clave]{cursor:pointer}
.pendiente .linea{stroke-width:1.5;fill:none}
.pendiente .linea.activo{stroke-width:3}
.foco [data-clave]:not(.activo){opacity:.42}
.tarjeta{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;font-size:14px;padding:12px 0;border-bottom:1px solid var(--linea)}
.tarjeta .num{order:1;text-align:right}
.tarjeta .barra{display:flex;gap:6px;align-items:center;order:2}
.barra i{flex:1;background:var(--fondo)}
.barra i:after{content:'';display:block;height:4px;width:var(--w);background:var(--base)}.tarjeta.activo .barra i:after{background:var(--c)}
.puestos{grid-column:1/-1;order:3;color:var(--gris)}
.puestos em{font-style:normal}
.ranking{list-style:decimal;padding-left:24px}
.ranking li{padding:12px 0;border-bottom:1px solid var(--linea)}
.ranking b{color:var(--azul)}
#esc-latencia{flex-direction:column;align-items:stretch}
.tabla-env{overflow:auto;margin-top:24px}
.tabla{width:100%;border-collapse:collapse;font-size:15px;font-variant-numeric:tabular-nums}
.tabla :is(th,td){padding:15px 12px;text-align:left;white-space:nowrap;border-bottom:1px solid var(--linea)}
.tabla .num,.tabla td:not(:first-child):not(#ses td),.tabla th:not(:first-child):not(#ses th){text-align:right}
.tabla th{font:500 12px/1.3 'Fira Sans',sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--gris)}
.tabla th small,.tabla td small{display:inline;letter-spacing:0;text-transform:none;font-size:12px}
.tabla td small{font-size:13px;color:var(--gris)}
.tabla tr:has(.propio){background:#e5f0fc;color:var(--azul);font-weight:500}
.tabla tbody tr:hover{background:#dce8f5}
.tabla .sep td{border-top:2px solid var(--linea)}
.tabla-env:has(#ses){max-height:450px}
#ses th{position:sticky;top:0;background:var(--fondo)}
.especificaciones{border-collapse:collapse;width:100%;font-size:16px}
.especificaciones :is(th,td){padding:16px 0;text-align:left;vertical-align:top;font-weight:400}
.especificaciones th{padding-right:24px;color:var(--gris)}
.especificaciones td{font-weight:500;color:var(--azul)}
.especificaciones small{display:block;font-size:13px;color:var(--gris);font-weight:400}
.especificaciones tr+tr{border-top:1px solid var(--linea)}
.mal,.d-mal{color:var(--rojo)}
#v-codec.capitulo{background:var(--azul)}
#v-codec .tema{color:white}
#v-codec .hoja{padding:var(--pad)}
#v-codec .ficha>span{display:block}
#v-codec .lead{margin-top:18px}
#v-codec .nota{margin-top:14px}
.notas{font-size:14px;color:var(--gris);border-color:var(--linea)}
.notas .cols{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin-top:20px}
footer{background:var(--azul);color:white;font-size:14px}
footer .ancho{justify-content:space-between;padding-block:42px;flex-wrap:wrap}
footer a{display:flex;align-items:center;gap:8px}
footer a:focus-visible{outline-color:white}
footer svg{transform:rotate(-90deg)}
@media(prefers-reduced-motion:no-preference){
 .revelar{opacity:0;transition:opacity .2s}
 .revelar.visible,.revelar:focus-within{opacity:1}
}
@media(max-width:1160px){
 :root{--gap:18px;--pad:24px}
 #estado-convocatoria span{display:none}
 .local .ancho,#enlaces{gap:14px}#enlaces{font-size:13px}
 .segmentos button{padding-inline:9px}
 #v-escucha .ajuste{justify-content:flex-start;gap:12px}
 #v-escucha .segmentos button{font-size:13px;padding-inline:7px}
 .costos>div+div{padding-left:10px}
 .costos .nota,.nivel .nota{font-size:13px}
 .tarjeta .barra{grid-column:span 2}
}
@media(max-width:970px){
 .universidad .ancho>span{display:none}
 .marca{margin-right:0}
 #menu{display:flex;align-items:center;min-height:44px;font-size:14px;margin-right:auto}
 #menu svg{transform:rotate(90deg)}#menu[aria-expanded=true] svg{transform:rotate(-90deg)}
 #enlaces{display:none;position:absolute;top:100%;left:0;width:100%;padding:12px 5%;background:white;border-bottom:1px solid var(--linea);max-height:calc(100svh - var(--nav));overflow:auto}
 #menu[aria-expanded=true]+#enlaces{display:block}
 #enlaces a{font-size:16px;height:46px;width:fit-content}
 .rejilla{display:flex;flex-direction:column;gap:32px}
 .rejilla>:first-child{padding:0}
 .portada{align-items:start}.mensaje{width:min(100%,520px)}
 .controles,.columna{flex-direction:row;align-items:end;gap:14px;margin-top:22px}
 .ajuste{justify-content:start;margin:0}
 .principal{margin-top:32px}
 .dos,.notas .cols{grid-template-columns:1fr}
 .costos{grid-template-columns:1fr 1fr}
 .costos>div:first-child{grid-column:span 2}
 .costos>div+div{padding:0;border:0}
 .tabla :is(td,th):first-child:not(.num){position:sticky;left:0;background:var(--papel);max-width:122px;white-space:normal}
 #ses :is(td,th):first-child{min-width:120px}
 .tabla tr:has(.propio) td:first-child{background:#e5f0fc}
}
@media(max-width:650px){
 :root{--nav:56px;--gap:14px;--pad:16px}
 .universidad .ancho{height:38px}
 .universidad img{height:15px}
 .local .ancho{gap:10px}
 .marca{font-size:19px;white-space:nowrap}
 .local .boton{font-size:12px;padding:9px 10px}
 .local .boton span:first-child{display:none}
 .local .boton span:last-child{display:inline}
 #menu{font-size:13px}#menu svg{width:16px}
 .portada{padding-block:52px 40px}
 h1{font-size:15.6vw}
 h2{font-size:38px}
 .tema,.indice{font-size:14px;margin-bottom:16px}
 .mensaje p{margin-bottom:22px}
 #fichas-resumen,.capitulo>.ancho,.notas{padding-block:44px}
 .pies{font-size:12px}
 #sumario{grid-template-columns:1fr;gap:12px;margin-top:16px}
 #sumario a{display:flex;align-items:baseline;gap:12px}
 #sumario b{font-size:21px;min-width:136px}
 .grafico:has(#g-curvas){height:430px}
 #eq-titulo{font-size:14px;margin-top:24px}
 #eq-barras li{grid-template-columns:minmax(0,1fr) auto;gap:6px 12px;font-size:15px;padding:9px 0 11px}
 #eq-barras .pista{grid-column:1/-1;grid-row:2;height:14px}
 #eq-barras .pista:after{top:-3px;bottom:-3px}
 .matriz{font-size:12px;grid-template-columns:2.4fr repeat(4,1fr)}
 .matriz>.cab-col{font-size:12px}#ob-metrica{display:grid;grid-template-columns:1fr 1fr 1fr}#ob-metrica button{padding-inline:3px}.campo:has(#ob-metrica){width:100%}
 .cab-fila{line-height:1.2}
 .tasa-fila{grid-template-columns:106px 1fr;font-size:13px}
 .tasa-fila b{font-size:11px}
 .tasa-fila i{width:8px;height:8px}
 .tasa-fila:nth-child(2) i{width:10px;height:10px}
 .segmentos button{font-size:13px}
 .costos{row-gap:24px}.costos h4{font-size:19px;min-height:42px}.costos>div:first-child h4{min-height:0}.costos .nota{min-height:38px}
 .costos>div:first-child .nota{min-height:0}
 .claves{font-size:13px;gap:8px 12px}
 .nivel .grafico{height:440px}
 .tabla :is(td,th){font-size:14px;padding:12px 8px}
 .especificaciones{font-size:14px}
 footer .ancho{flex-direction:column;align-items:start}
}
@media(max-width:365px){
 .local .ancho{gap:5px}.local .boton{padding-inline:6px}
 .costos{display:block}
}
@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
`;

export function evaluacionRoutes(app, { study, db, rateLimit, buildAnalysisBundle, conservadas = new Set(), equipo = new Set() }) {
  let cache = { at: 0, bundle: null };
  async function currentBundle() {
    if (!db) return { tables: { sessions: [], ratings: [] }, exported_at_utc: new Date().toISOString() };
    if (Date.now() - cache.at < 20000 && cache.bundle) return cache.bundle;
    const rows = (await db.query('SELECT s.id AS session_id, s.study_version, s.consent_version, s.profile, s.assignment, s.training_completed, s.progress_revision, s.delete_after, s.created_at AS started_at, r.id AS response_id, r.payload, r.created_at AS submitted_at FROM listening_sessions s LEFT JOIN listening_responses r ON r.session_id=s.id ORDER BY s.created_at')).rows;
    cache = { at: Date.now(), bundle: buildAnalysisBundle(rows) };
    return cache.bundle;
  }
  const html = vista => (req, res) => { res.set('Cache-Control', 'no-store'); res.type('html').send(page({ vista, origen: `${req.protocol}://${req.get('host')}` })); };
  app.get('/evaluacion', html('procedimiento'));
  for (const [id] of VISTAS) app.get('/evaluacion/' + id, html(id));
  app.get('/resultados', html('escucha'));
  const estatico = (ruta, tipo, cuerpo, edad = 300) => app.get(ruta, (_req, res) => { res.set('Cache-Control', `public, max-age=${edad}`); res.type(tipo).send(cuerpo); });
  estatico('/evaluacion/estilo.css', 'css', css + '\n' + codecVista.css); estatico('/evaluacion/fuentes.css', 'css', fuentesCss);
  estatico('/evaluacion/app.js', 'application/javascript', appJs);
  app.get('/evaluacion/codec.js', (_req, res) => { res.set('Cache-Control', 'public, max-age=300'); res.type('application/javascript').send(process.env.NODE_ENV === 'production' ? codecJs : fs.readFileSync(codecJsPath, 'utf8')); }); estatico('/evaluacion/estadistica.js', 'application/javascript', estadisticaJs);
  app.get('/evaluacion/chart.js', (_req, res) => { res.set('Cache-Control', 'public, max-age=86400'); res.type('application/javascript').sendFile(chartPath); });
  app.get('/evaluacion/datos.json', (req, res) => {
    res.set('Cache-Control', 'public, max-age=600'); res.set('Vary', 'Accept-Encoding'); res.type('application/json');
    if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) { res.set('Content-Encoding', 'gzip'); return res.send(datosGzip()); }
    res.sendFile(datosPath);
  });
  app.get('/evaluacion/recursos/:archivo', (req, res) => {
    const nombre = path.basename(String(req.params.archivo)), tipo = RECURSOS_MIME[path.extname(nombre)];
    if (!tipo || !fs.existsSync(path.join(recursos, nombre))) return res.status(404).type('text').send('No existe.');
    res.set('Cache-Control', 'public, max-age=604800'); res.type(tipo).sendFile(path.join(recursos, nombre));
  });
  // Rutas antiguas de /resultados: siguen respondiendo con los recursos nuevos.
  app.get('/resultados/estilo.css', (_req, res) => res.redirect(302, '/evaluacion/estilo.css'));
  app.get('/resultados/app.js', (_req, res) => res.redirect(302, '/evaluacion/app.js'));
  app.get('/resultados/chart.js', (_req, res) => res.redirect(302, '/evaluacion/chart.js'));
  // En desarrollo, RESULTADOS_ESPEJO=https://<produccion> hace que, si el estudio local no tiene sesiones completas,
  // /api/resultados devuelva el resumen público de producción (solo agregados anónimos). Así la página local nunca sale vacía.
  const espejo = (process.env.RESULTADOS_ESPEJO || '').replace(/\/$/, '');
  const cacheEspejo = new Map();
  async function resumenEspejo(query) {
    const clave = query || '', ahora = Date.now(), c = cacheEspejo.get(clave);
    if (c && ahora - c.t < 20_000) return c.datos;
    const r = await fetch(`${espejo}/api/resultados${clave ? '?' + clave : ''}`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('espejo ' + r.status);
    const datos = await r.json(); datos.espejo = espejo; cacheEspejo.set(clave, { t: ahora, datos }); return datos;
  }
  app.get('/api/resultados', rateLimit, async (req, res) => {
    try {
      const bundle = await currentBundle();
      const versions = String(req.query.versions || '').split(',').filter(Boolean);
      const summary = summarize(bundle, { versions, soloFiltro: req.query.sesiones === 'filtro', conservadas, equipo });
      if (espejo && !summary.totals?.complete) {
        try { return res.json(await resumenEspejo(new URL(req.url, 'http://x').searchParams.toString())); }
        catch (err) { console.error('resultados: no se pudo leer el espejo:', err.message); }
      }
      res.json({ ...summary, study: { version: study.version, status: study.status, count: study.protocol?.trialsPerSession || study.trials.length } });
    } catch (error) { res.status(500).json({ error: 'No se pudo calcular el resumen.' }); }
  });
}
