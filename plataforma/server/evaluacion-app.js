/* Aplicación de la página /evaluacion. Archivo propio porque la política de seguridad no permite scripts en línea.
   Depende de Chart.js (global Chart) y de evaluacion-estadistica (global Estadistica). */
(function () {
  'use strict';
  var E = window.Estadistica;
  const COL = {'3c':'#002856','3c-post':'#506480',encodec:'#925539',dac:'#73578b',opus:'#286855',mp3:'#806321','aac-lc':'#894b69','he-aac':'#41676d',reference:'#626970','anchor-70':'#878e94','anchor-35':'#93999f'};
  COL['encodec-24k'] = COL.encodec; COL['dac-24k'] = COL.dac; COL['mp3-lame'] = COL.mp3;
  var SIS = { encodec: 'encodec-24k', dac: 'dac-24k', mp3: 'mp3-lame' }; // ids de los sistemas en la prueba de escucha
  function sis(c) { return SIS[c] || c; }
  var ORDEN = ['3c', '3c-post', 'encodec', 'dac', 'opus', 'mp3', 'aac-lc', 'he-aac'];
  var TICKS = [0.75, 1.5, 3, 6, 12, 24, 48];
  var FUENTE = '"Fira Sans", sans-serif';
  var D = null, R = null, charts = {}, hecho = {}, apagados = {};
  Chart.defaults.font.family = FUENTE; Chart.defaults.font.size = 12;
  const reducir = matchMedia('(prefers-reduced-motion: reduce)');
  Chart.defaults.locale = 'es-EC';
  Chart.defaults.color = '#515159';
  Chart.defaults.scale.border.display = false;
  Chart.defaults.scale.grid.color = '#00285610';
  Chart.defaults.datasets.bar.borderRadius = 0;
  Chart.defaults.datasets.bar.borderSkipped = false;
  Object.assign(Chart.defaults.plugins.tooltip, {
    backgroundColor:'#fff',titleColor:'#002856',bodyColor:'#1d1d1f',padding:12,cornerRadius:8,displayColors:false,
    borderColor:'#dce8f5',borderWidth:1,boxPadding:4,bodyFont:{size:12},titleFont:{size:13,weight:600}
  });
  Chart.defaults.transitions.active.animation.duration = reducir.matches ? 0 : 300;
  Chart.defaults.animation.duration = reducir.matches ? 0 : 300; Chart.defaults.animation.easing = 'easeOutQuart';

  function $(id) { return document.getElementById(id); }
  function fmt(v, d) { if (v == null || !isFinite(v)) return '–'; var s = Number(v).toFixed(d == null ? 2 : d); return s.replace('.', ','); }
  function fmtK(v) { return v == null ? '–' : (Math.round(v * 100) / 100).toString().replace('.', ','); }
  function rgba(hex, a) { var n = parseInt(hex.slice(1), 16); return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; }
  function corto(conjunto) { return { voz_es: 'Voz es.', voz_en: 'Voz en.', librispeech: 'LibriSpeech', musica_fma: 'FMA', musdb_mezcla: 'MUSDB' }[conjunto] || D.conjuntos_nombres[conjunto] || conjunto; }
  function nombre(c) { return (D && D.codecs[c] && D.codecs[c].nombre) || (R && R.systems && R.systems[c] && R.systems[c].name) || c; }
  function dateEs(iso) { return iso ? new Date(iso).toLocaleString('es-EC', { dateStyle: 'medium', timeStyle: 'short' }) : '–'; }
  function opciones(sel, lista, actual) {
    var v = actual != null ? actual : sel.value, hay = lista.some(function (o) { return String(o[0]) === String(v); });
    if (!hay) v = lista.length ? lista[0][0] : '';
    if (sel.classList.contains('segmentos')) {
      if (!sel.__seg) { sel.__seg = true; Object.defineProperty(sel, 'value', { get: function () { return sel.dataset.valor; }, set: function (x) { sel.dataset.valor = String(x); Array.prototype.forEach.call(sel.children, function (b) { b.classList.toggle('activo', b.dataset.v === String(x)); b.setAttribute('aria-pressed',String(b.dataset.v === String(x))); }); } }); sel.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b || b.dataset.v === sel.value) return; sel.value = b.dataset.v; sel.dispatchEvent(new Event('change')); }); }
      sel.innerHTML = lista.map(function (o) { return '<button type="button" data-v="' + o[0] + '">' + o[1] + '</button>'; }).join(''); sel.value = v; return;
    }
    sel.innerHTML = lista.map(function (o) { return '<option value="' + o[0] + '">' + o[1] + '</option>'; }).join(''); sel.value = v;
  }
  const enEspera = new Map();
  const alVerGrafica = new IntersectionObserver(entradas => {
    for (const e of entradas) {
      const id = e.target.id;
      if (!e.isIntersecting || !enEspera.has(id)) continue;
      alVerGrafica.unobserve(e.target);
      charts[id] = new Chart(e.target,enEspera.get(id));
      enEspera.delete(id);
    }
  });
  function grafico(id, cfg) {
    const o = cfg.options;
    if (reducir.matches) o.animation = false;
    o.responsive = true;
    o.maintainAspectRatio = false;
    o.plugins ||= {};
    o.plugins.legend = {display:false};
    if (o.indexAxis === 'y') {
      const mushra = ['alto','bajo'].includes(id);
      o.layout ||= {padding:{right:mushra ? 40 : 54,top:mushra ? 49 : 24}};
      o.scales.y.grid = {display:false};
      o.scales.y.ticks = {autoSkip:false,font:{size:12},color:i=>i.tick && cfg.data.datasets[0].ids?.[i.index]==='3c' ? COL['3c'] : '#383e44',
        callback(i){return abreviar(this.getLabelForValue(i));}};
    }
    for (const [k,s] of Object.entries(o.scales)) {
      s.grid = {display:false};
      s.border = {display:k==='x' && s.display!==false,color:'#a8adb2'};
      s.ticks = {maxRotation:0,...s.ticks};
    }
    if (cfg.type === 'line') for (const s of cfg.data.datasets) {
      if (s.banda) { s.pointHoverRadius = 0; s.order = 2; s.pointHitRadius = 0; continue; }
      const propio = s.codec==='3c', color = propio ? COL['3c'] : GRIS;
      Object.assign(s,{order:propio ? -1 : 0,borderWidth:propio ? 3.5 : 1.65,
        borderColor:color,pointBackgroundColor:'#fff',pointBorderColor:color,pointBorderWidth:1.6,
        pointRadius:ctx=>ctx.raw?.estimado?0:propio ? 3.6 : 2.5,pointHoverRadius:ctx=>ctx.raw?.estimado?0:5,pointHitRadius:ctx=>ctx.raw?.estimado?0:6});
    }
    const titulo = $(id).closest('.grafico').parentElement.querySelector('h3,h4') ||
      $({'contenido':'voz-titulo','dias':'participacion-titulo','g-diferencias':'ex-titulo','g-curvas':'ob-titulo'}[id]);
    if (titulo?.textContent) $(id).setAttribute('aria-description',titulo.textContent);
    if(id==='dias') Object.assign(cfg.data.datasets[0],{borderWidth:1.6,pointRadius:1.6,pointBorderWidth:1});
    if (charts[id]) {
      const ch = charts[id];
      ch.enfasis=undefined; ch.setActiveElements([]);
      ch.tooltip?.setActiveElements([], {x:0,y:0});
      // Chart.js interpola entre mediciones si conserva el objeto de cada serie.
      const anteriores = ch.data.datasets;
      cfg.data.datasets = cfg.data.datasets.map((serie,i) => {
        const previa = serie.clave ? anteriores.find(s => s.clave === serie.clave) : anteriores[i];
        return previa ? Object.assign(previa,serie) : serie;
      });
      ch.data = cfg.data;
      ch.options = o;
      ch.update(reducir.matches ? 'none' : undefined);
    } else {
      enEspera.set(id,cfg);
      alVerGrafica.observe($(id));
    }
  }
  const GRIS = '#858e98', TENUE = '#b4bac1', AZUL = COL['3c'];
  const abreviar = s => s.replace('Referencia oculta','Ref. oculta');
  const simple = c => abreviar(nombre(c));
  const tasa = k => fmtK(k)+' kbps';
  const limites = (v,a,b) => Math.min(b,Math.max(a,v));
  const enumerar = l => l.length<2 ? l.join('') : l.slice(0,-1).join(', ')+' y '+l.at(-1);
  function logaritmico(marcas,min,max,formato=fmtK) {
    return {type:'logarithmic',min,max,afterBuildTicks(ax){ax.ticks=marcas.map(value=>({value}));},
      ticks:{autoSkip:false,callback:formato,font:{size:11}}};
  }
  function trazo(ctx,x,y,X,Y,color='#acb2b9',grosor=1,patron=[]) {
    ctx.save();ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(X,Y);
    ctx.strokeStyle=color;ctx.lineWidth=grosor;ctx.setLineDash(patron);ctx.stroke();ctx.restore();
  }
  function rotulo(ctx,texto,x,y,alinear='center',color='#454c54',tam=12,peso=400,fondo=false) {
    ctx.save();ctx.font=peso+' '+tam+'px '+FUENTE;ctx.textAlign=alinear;ctx.textBaseline='middle';
    if (fondo) {ctx.lineWidth=5;ctx.strokeStyle='white';ctx.lineJoin='round';ctx.strokeText(texto,x,y);}
    ctx.fillStyle=color;ctx.fillText(texto,x,y);ctx.restore();
  }
  // Desplazar solamente los rótulos. Los puntos quedan en las coordenadas medidas.
  function separar(lista,min,max,paso) {
    lista.sort((a,b)=>a.y-b.y);
    let ultimo=min-paso;
    for (const p of lista) {p.cy=Math.max(p.y,ultimo+paso);ultimo=p.cy;}
    ultimo=max+paso;
    for (const p of lista.slice().reverse()) {p.cy=Math.min(p.cy,ultimo-paso);ultimo=p.cy;}
  }
  function extremos(c,izquierda) {
    const {ctx,chartArea:a}=c, lista=[], pendiente=c.canvas.id==='contenido';
    c.data.datasets.forEach((s,i)=>{
      if(s.banda || !c.isDatasetVisible(i)) return;
      const pts=c.getDatasetMeta(i).data.filter(p=>!p.skip);
      const p=izquierda ? pts[0] : pts.at(-1);
      if(!p) return;
      const valor=s.data[izquierda?0:s.data.length-1];
      if(pendiente && valor==null) return;
      const etiqueta=abreviar(s.label);
      lista.push({x:p.x,y:p.y,i,etiqueta:pendiente ? (izquierda ? etiqueta+'  '+fmt(valor,1) : fmt(valor,1)+'  '+etiqueta) : etiqueta});
    });
    separar(lista,a.top+6,a.bottom-6,pendiente ? 28 : 23);
    const x=izquierda ? a.left-15 : a.right+15;
    for(const p of lista) {
      const s=c.data.datasets[p.i], foco=c.enfasis===p.i, propio=s.codec==='3c';
      const color=propio ? AZUL : foco ? COL[s.codec] || AZUL : '#454c54';
      trazo(ctx,p.x,p.y,x+(izquierda?5:-5),p.cy,propio||foco?color:'#a4abb3',1,Math.abs(x-p.x)>60?[2,2]:[]);
      rotulo(ctx,p.etiqueta,x,p.cy,izquierda?'right':'left',color,s.codec==='3c-post'?11:c.width<500?12:13,propio||foco?600:400,true);
      c.zonas.push({i:p.i,y:p.cy,x1:izquierda?0:a.right+4,x2:izquierda?a.left-4:c.width});
    }
  }
  function anotar(c,o) {
    const {ctx,scales:{x,y},chartArea:a}=c;
    if(o.niveles) {
      for(const [nivel,k] of Object.entries(o.niveles)) {
        const X=x.getPixelForValue(k['3c']), bajo=nivel==='bajo';
        trazo(ctx,X,a.top-8,X,a.bottom,'#b5bdc5',1,[3,4]);
        rotulo(ctx,'nivel '+nivel,X+(bajo?-2:2),a.top-18,bajo?'right':'left');
      }
    }
    if(o.bandas) {
      const h=a.width/5;
      ['Muy mala','Mala','Regular','Buena','Excelente'].forEach((s,i)=>{
        ctx.fillStyle=i%2 ? '#edf1f4':'#f7f8f9';ctx.fillRect(a.left+i*h,a.top,h,a.height);
        const dos=h<56 && i===0;
        rotulo(ctx,dos?'Muy':s,a.left+(i+.5)*h,a.top-(dos?26:17),'center','#464e55',h<60?10:12);
        if(dos) rotulo(ctx,'mala',a.left+h/2,a.top-13,'center','#464e55',10);
      });
      trazo(ctx,a.right,a.top-35,a.right,a.bottom,AZUL);
      rotulo(ctx,'Referencia ideal · 100',a.right-5,a.top-40,'right',AZUL,12,500);
    }
    if(o.linea!=null && !o.velocidad) {
      const X=x.getPixelForValue(o.linea);
      trazo(ctx,X,a.top-5,X,a.bottom,AZUL,1.2,[4,3]);
    }
    if(o.bloques){
      const Y=y.getPixelForValue(1);
      trazo(ctx,a.left,Y,a.right,Y,AZUL,1,[3,3]);
      rotulo(ctx,'Tiempo real',a.left+5,Y+12,'left');
    }
    if(o.hist){
      const X=x.getPixelForValue(0),P=x.getPixelForValue(o.hist.media),Y=a.top-16;
      trazo(ctx,X,a.top,X,a.bottom,AZUL,1.6);
      const [lo,hi]=o.hist.ic95.map(n=>x.getPixelForValue(n));
      trazo(ctx,lo,Y,hi,Y,AZUL,3);
      for(const p of [lo,hi]) trazo(ctx,p,Y-5,p,Y+5,AZUL,1.5);
      trazo(ctx,P,Y,P,a.bottom,AZUL,1,[3,2]);
      ctx.fillStyle=AZUL;ctx.beginPath();ctx.arc(P,Y,5,0,2*Math.PI);ctx.fill();
      rotulo(ctx,'Media '+fmt(o.hist.media,3)+' · IC 95 %',limites(P,a.left+75,a.right-75),Y-20,'center',AZUL,12,500);
      rotulo(ctx,'0',X,a.top+8,'center',AZUL,12,600,true);
    }
  }
  // Buscar también entre las muestras. El tooltip siempre se refiere a un punto medido.
  function curvaCercana(c,x,y) {
    let min=6, indice;
    c.data.datasets.forEach((s,i)=>{
      if(s.banda || !c.isDatasetVisible(i)) return;
      const pts=c.getDatasetMeta(i).data;
      for(let j=1;j<pts.length;j++){
        const a=pts[j-1],b=pts[j];
        if(a.skip||b.skip) continue;
        const dx=b.x-a.x,dy=b.y-a.y;
        const t=limites(((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy),0,1);
        const d=Math.hypot(x-a.x-t*dx,y-a.y-t*dy);
        if(d<min){min=d;indice=i;}
      }
    });
    return indice;
  }
  const editorial={id:'editorial',
    beforeDatasetsDraw(c){
      const o=c.config.options.plugins.editorial;
      if(o) anotar(c,o);
      if(!o?.directas) return;
      c.data.datasets.forEach((s,i)=>{
        if(s.banda) return;
        const meta=c.getDatasetMeta(i), activo=i===c.enfasis;
        const color=s.codec==='3c' ? AZUL : activo ? COL[s.codec]||AZUL : o.atenuar ? TENUE : GRIS;
        meta.dataset.options.borderColor=color;
        meta.dataset.options.borderWidth=s.codec==='3c'?3.5:activo?2.8:o.atenuar?1.3:1.65;
        for(const pt of meta.data) pt.options.borderColor=color;
      });
    },
    afterDatasetsDraw(c){
      const o=c.config.options.plugins.editorial;
      if(!o) return;
      c.zonas=[];
      if(o.velocidad){
        const {ctx,chartArea:a,scales:{x}}=c,X=x.getPixelForValue(1);
        trazo(ctx,X,a.top-5,X,a.bottom,'#fff',3);
        trazo(ctx,X,a.top-5,X,a.bottom,AZUL,1.3,[4,3]);
        rotulo(ctx,'Más lento que el audio',Math.max(115,X-6),a.top-19,'right',AZUL,11,500);
        rotulo(ctx,'Más rápido →',Math.max(128,X+6),a.top-19,'left',AZUL,12,500);
        const medio=x.getPixelForValue(.5);
        rotulo(ctx,'×0,5',medio-3,a.bottom+17,'right','#515159',11);
        rotulo(ctx,'×1',X,a.bottom+17,'center','#515159',11);
      }
      if(o.directas) {extremos(c,false);if(o.pendiente) extremos(c,true);}
      if(o.hist) trazo(c.ctx,c.scales.x.getPixelForValue(0),c.chartArea.top+16,c.scales.x.getPixelForValue(0),c.chartArea.bottom,AZUL,1.4);
    },
    afterEvent(c,args){
      const o=c.config.options.plugins.editorial;
      if(!o?.directas) return;
      const {x,y,type}=args.event;
      const zona=type!=='mouseout' && c.zonas?.find(z=>x>=z.x1 && x<=z.x2 && Math.abs(y-z.y)<12);
      const foco=type==='mouseout'?undefined:zona?.i ?? curvaCercana(c,x,y) ?? c.getActiveElements()[0]?.datasetIndex;
      c.canvas.style.cursor=zona?'pointer':'default';
      if(c.enfasis!==foco){c.enfasis=foco;args.changed=true;}
    }
  };
  const barrasError = { id:'barrasError', afterDatasetsDraw(c) {
    const {ctx,scales} = c;
    c.data.datasets.forEach((ds,i) => {
      if (!ds.ci || !c.isDatasetVisible(i)) return;
      c.getDatasetMeta(i).data.forEach((bar,j) => {
        const ci = ds.ci[j], v = ds.data[j];
        if (ci == null || v == null) return;
        const a = scales.x.getPixelForValue(Math.max(0,v-ci)), b = scales.x.getPixelForValue(Math.min(100,v+ci));
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(a,bar.y); ctx.lineTo(b,bar.y);
        for (const x of [a,b]) { ctx.moveTo(x,bar.y-5); ctx.lineTo(x,bar.y+5); }
        ctx.strokeStyle = '#ffffffcf'; ctx.lineWidth = 4; ctx.stroke();
        ctx.strokeStyle = '#101a27'; ctx.lineWidth = 1.7; ctx.stroke();
        ctx.restore();
      });
    });
  }};
  const valores = { id:'valores', afterDatasetsDraw(c) {
    const {ctx,chartArea:a} = c;
    c.data.datasets.forEach((ds,i) => {
      if (!ds.mostrarValores || !c.isDatasetVisible(i)) return;
      ctx.save();
      ctx.fillStyle = '#1d1d1f'; ctx.font = (ds.ci ? '600 14px ' : '600 12px ') + FUENTE;
      ctx.textAlign = 'right';
      c.getDatasetMeta(i).data.forEach((bar,j) => {
        const v = ds.data[j];
        if (v != null) ctx.fillText(ds.formato ? ds.formato(v) : fmt(v,1), c.width-1, bar.y+4);
      });
      ctx.restore();
    });
  }};
  // Las coordenadas y los intervalos son los de la medición. Solo se apartan
  // los números que se taparían entre sí, con una guía hasta el punto real.
  const numeros = {id:'numeros', afterDatasetsDraw(c) {
    const serie = c.data.datasets[0];
    if (!serie?.numeros) return;
    const {ctx,chartArea:a} = c, puntos = c.getDatasetMeta(0).data, rotulos = [];
    const distancia = (p,q) => Math.hypot(p.x-q.x,p.y-q.y);
    ctx.save();
    puntos.forEach((pt,i) => {
      const d = serie.data[i];
      let lugar = pt;
      if (puntos.some(q => q !== pt && distancia(pt,q)<24)) {
        buscar: for (let radio = 24; radio < 110; radio+=12) {
          for (let k=0;k<16;k++) {
            const angulo = k*Math.PI/8;
            const candidato = {x:pt.x+radio*Math.sin(angulo),y:pt.y-radio*Math.cos(angulo)};
            if (candidato.x<a.left+12 || candidato.x>a.right-12 || candidato.y<a.top+12 || candidato.y>a.bottom-12) continue;
            if (rotulos.some(r=>distancia(candidato,r)<25) || puntos.some(q=>distancia(candidato,q)<18)) continue;
            lugar = candidato;
            break buscar;
          }
        }
      }
      rotulos.push(lugar);
      ctx.strokeStyle = d.sistema==='3c'||c.getActiveElements()[0]?.index===i?d.color:GRIS;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (d.ci) {
        const y0 = c.scales.y.getPixelForValue(Math.max(0,d.y-d.ci));
        const y1 = c.scales.y.getPixelForValue(Math.min(100,d.y+d.ci));
        ctx.moveTo(pt.x,y0); ctx.lineTo(pt.x,y1);
        for (const y of [y0,y1]) {ctx.moveTo(pt.x-4,y);ctx.lineTo(pt.x+4,y);}
      }
      if (lugar !== pt) {
        ctx.moveTo(pt.x,pt.y); ctx.lineTo(lugar.x,lugar.y);
        ctx.fillStyle = d.sistema==='3c'||c.getActiveElements()[0]?.index===i?d.color:'#606972';
        ctx.fillRect(pt.x-2.5,pt.y-2.5,5,5);
      }
      ctx.stroke();
    });
    const activo = c.getActiveElements()[0]?.index;
    rotulos.forEach(({x,y},i) => {
      const d = serie.data[i], r = activo === i ? 12 : 10;
      ctx.fillStyle = d.sistema==='3c'||c.getActiveElements()[0]?.index===i?d.color:'#606972';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (d.nivel === 'alto') {
        ctx.moveTo(x,y-r-2); ctx.lineTo(x+r+2,y); ctx.lineTo(x,y+r+2); ctx.lineTo(x-r-2,y); ctx.closePath();
      } else ctx.arc(x,y,r,0,Math.PI*2);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = '700 11px "Fira Sans Condensed", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(d.n),x,y+.5);
    });
    ctx.restore();
    c.rotulos = rotulos;
  }};
  Chart.Interaction.modes.puesto = (c,e) => {
    let menor = 14, indice = -1;
    const puntos = c.getDatasetMeta(0).data;
    puntos.forEach((pt,i) => {
      for (const p of [pt,c.rotulos?.[i]]) {
        if (!p) continue;
        const d = Math.hypot(e.x-p.x,e.y-p.y);
        if (d < menor) { menor = d; indice = i; }
      }
    });
    return indice === -1 ? [] : [{element:puntos[indice],datasetIndex:0,index:indice}];
  };
  Chart.register(editorial,barrasError,valores,numeros);
  document.querySelectorAll('[popovertarget]').forEach(b=>{
    const p=$(b.getAttribute('popovertarget'));
    p.addEventListener('toggle',()=>{
      if(!p.matches(':popover-open')) return;
      const r=b.getBoundingClientRect();
      p.style.left=limites(r.left,12,innerWidth-p.offsetWidth-12)+'px';
      p.style.top=(r.bottom+p.offsetHeight+12<innerHeight?r.bottom+6:r.top-p.offsetHeight-6)+'px';
    });
  });
  const capitulos = [...document.querySelectorAll('.capitulo')];
  const enlaces = [...$('enlaces').children];
  const menu = $('menu');
  const comportamiento = () => reducir.matches ? 'instant' : 'smooth';
  function desplegar(abierto) { menu.setAttribute('aria-expanded', String(abierto)); }
  menu.addEventListener('click', () => desplegar(menu.getAttribute('aria-expanded') !== 'true'));
  document.addEventListener('click', e => { if (!menu.contains(e.target)) desplegar(false); });
  document.addEventListener('focusin', e => { if (!e.target.closest('.local')) desplegar(false); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') { desplegar(false); menu.focus(); }
  });
  let actual;
  function marcarCapitulo() {

    const cap = capitulos.findLast(s => s.getBoundingClientRect().top <= innerHeight*.32);
    if (actual === cap) return;
    actual = cap;
    for (const a of enlaces) {
      if (a.dataset.vista === cap?.dataset.vista) a.setAttribute('aria-current','location');
      else a.removeAttribute('aria-current');
    }
  }
  let pendienteScroll = false;
  window.addEventListener('scroll', () => {
    if (!pendienteScroll) requestAnimationFrame(() => { pendienteScroll = false; marcarCapitulo(); });
    pendienteScroll = true;
  }, { passive:true });

  const revelar = new IntersectionObserver(entradas => {
    entradas.forEach(e => {
      if (!e.isIntersecting) return;
      e.target.classList.add('visible');
      revelar.unobserve(e.target);
    });
  });
  function presentar(nodo) {
    if (reducir.matches) return;
    nodo.querySelectorAll('.rejilla,.principal').forEach(el => {
      if (el.closest('[hidden]') || el.classList.contains('revelar')) return;
      el.classList.add('revelar');
      revelar.observe(el);
    });
  }
  function preparar(seccion) {
    const id = seccion.dataset.vista;
    if (!D || hecho[id]) return;
    hecho[id] = true;
    render[id]?.();
    presentar(seccion);
  }
  let navegacion = 0;
  async function ir(id) {
    const turno = ++navegacion;
    const destino = $('v-'+id);
    if (destino && capitulos.includes(destino)) {
      // Estabilizar la altura previa al salto. Cada lienzo espera su propia intersección.
      capitulos.slice(0,capitulos.indexOf(destino)+1).forEach(preparar);
      // Las galerías y cifras recién montadas pueden activar otras variantes de Fira Sans.
      await document.fonts.ready;
      if (turno === navegacion) destino.scrollIntoView({behavior:comportamiento()});
    } else if (id === 'fichas-resumen') $(id).scrollIntoView({behavior:comportamiento()});
    else if (id === 'inicio') window.scrollTo({top:0, behavior:comportamiento()});
  }
  function recorrido() {
    const observador = new IntersectionObserver(entradas => {
      for (const e of entradas) if (e.isIntersecting) { preparar(e.target); observador.unobserve(e.target); }
    }, {rootMargin:'280px 0px'});
    capitulos.forEach(s => observador.observe(s));
    const ruta = location.pathname.split('/').filter(Boolean).pop();
    const porRuta = (ruta === 'evaluacion' || !ruta ? 'inicio' :
      (enlaces.some(a => a.dataset.vista === ruta) ? ruta : document.querySelector('meta[name="evaluacion-vista"]').content));
    const inicial = location.hash.slice(1) || porRuta;
    document.querySelectorAll('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      if (a.hash !== location.hash) history.pushState(null, '', a.hash);
      ir(a.hash.slice(1));
    }));
    window.addEventListener('hashchange', () => ir(location.hash.slice(1) || porRuta));
    if (inicial !== 'inicio') ir(inicial);
    marcarCapitulo();
  }


  /* ------------------------------------------------------------------ datos de las curvas */
  function serieCurva(conjunto, metrica, codec) {
    var t = D.curvas_tesis.filter(function (c) { return c.conjunto === conjunto && c.metrica === metrica; })[0];
    if (t && t.series[codec]) return { puntos: t.series[codec], fuente: 'etapa 4e (' + t.n + ' audios; IC 95 % por bootstrap por grupos)', etapa: '4e' };
    var pa = D.por_audio[conjunto]; if (!pa) return null;
    var pts = pa.medidas.filter(function (m) { return m.codec === codec && m[metrica]; }).map(function (m) { var r = E.resumen(m[metrica]); return { kbps: m.kbps, media: r.media, ic_bajo: r.ic_bajo, ic_alto: r.ic_alto, n: r.n, etapa: m.etapa }; }).filter(function (p) { return p.n > 0; });
    if (!pts.length) return null;
    return { puntos: pts, fuente: 'por audio (etapa ' + pts[0].etapa + ', ' + pts[0].n + ' audios)', etapa: pts[0].etapa };
  }
  function conjuntosDisponibles() { var l = Object.keys(D.conjuntos_nombres).filter(function (c) { return D.por_audio[c] || D.curvas_tesis.some(function (t) { return t.conjunto === c; }); }); return l; }
  function metricasDe(conjunto) {
    var voz = /voz|librispeech/.test(conjunto);
    return Object.keys(D.metricas).filter(function (m) { if (D.metricas[m].solo_voz && !voz) return false; return ORDEN.some(function (c) { return serieCurva(conjunto, m, c); }); });
  }

  var render = {};
  /* ------------------------------------------------------------------ 1. procedimiento */
  function detalleMetodo() {
    const v=D.por_audio, hablantes=c=>new Set(v[c].grupos).size;
    return {
      audios: `Voz en español (${v.voz_es.ids.length} audios de ${hablantes('voz_es')} hablantes de seis países), VCTK (${v.voz_en.ids.length} de ${hablantes('voz_en')} hablantes), LibriSpeech (${v.librispeech.ids.length} originales a 16 kHz), FMA (${v.musica_fma.ids.length} clips de 30 s) y MUSDB18-HQ (${v.musdb_mezcla.ids.length} mezclas y sus pistas). Alineamos las señales por correlación cruzada y las recortamos al mismo largo.`,
      codecs: `tap tiene ${fmtK(D.tablas.costo.filas['3c'].parametrosM)} millones de parámetros y procesa 75 tramas por segundo. Evaluamos el archivo .tap con y sin post-filtro, junto con EnCodec, DAC, Opus, MP3, AAC-LC y HE-AAC.`,
      metricas: 'Para voz usamos PESQ y STOI a 16 kHz. Medimos ViSQOL a 48 kHz en todos los conjuntos. También calculamos distancia mel, SI-SDR y LSD por bandas de frecuencia.',
      contraste: 'Comparamos cada audio con su versión de referencia. Remuestreamos por hablante o canción. La permutación de signos es exacta hasta 16 grupos. El margen de equivalencia depende de la métrica.',
      costo: 'Medimos el tiempo de cada operación con uno y cuatro hilos, la energía neta del procesador y el pico de memoria. Variamos el tamaño del bloque para medir la latencia.',
      escucha: 'En la prueba MUSHRA (ITU-R BS.1534-3), los participantes escuchan fragmentos de hasta 12 s. Puntúan de 0 a 100 tras oír todas las versiones, identificadas con letras al azar.'
    };
  }
  function tasasDe(codec) { var s = {}; D.curvas_tesis.forEach(function (t) { (t.series[codec] || []).forEach(function (p) { s[p.kbps] = 1; }); }); Object.keys(D.por_audio).forEach(function (c) { D.por_audio[c].medidas.forEach(function (m) { if (m.codec === codec) s[m.kbps] = 1; }); }); return Object.keys(s).map(Number).sort(function (a, b) { return a - b; }); }
  function galeria(id) {
    const lista = $(id);
    const [anterior,siguiente] = document.querySelectorAll('[aria-controls="'+id+'"]');
    function estado() {
      anterior.disabled = lista.scrollLeft < 2;
      siguiente.disabled = lista.scrollLeft + lista.clientWidth >= lista.scrollWidth-2;
    }
    [anterior,siguiente].forEach((btn,i) => btn.addEventListener('click', () => {
      const paso = lista.children[1].offsetLeft-lista.children[0].offsetLeft;
      lista.scrollBy({left:paso*(i ? 1 : -1),behavior:comportamiento()});
    }));
    lista.addEventListener('scroll',estado,{passive:true});
    new ResizeObserver(estado).observe(lista);
    estado();
  }

  function clasificacion(d, nivel, categoria) {
    return d.order.filter(k => d.systems[k].group !== 'control')
      .map(k => cell(d,k,nivel,categoria)).filter(c => c?.mean != null)
      .sort((a,b) => b.mean-a.mean);
  }
  function resumen() {
    const tasas=tasasDe('3c'), n=R?.totals.inAnalysis;
    const textos=[
      [fmtK(tasas[0])+' a '+tasa(tasas.at(-1)),'Tasas de tap'],
      [n ? n+(n===1?' oyente':' oyentes') : 'Sin resultados',n?'Voz y música':R?'Prueba en curso':'Sin conexión'],
      [fmt(D.tablas.costo.filas['3c'].ida,2)+'× tiempo real','Ida y vuelta con un hilo']
    ];
    [...$('sumario').children].forEach((a,i)=>{a.innerHTML='<b>'+textos[i][0]+'</b>'+textos[i][1];});
  }
  function mapaTasas() {
    const todas=[...new Set(ORDEN.flatMap(tasasDe))].sort((a,b)=>a-b);
    const x=k=>100*Math.log(k/todas[0])/Math.log(todas.at(-1)/todas[0]);
    const fila=(label,marcas)=>'<div class="tasa-fila"><span>'+label+'</span><div>'+marcas+'</div></div>';
    $('met-titulo').textContent='Probamos '+ORDEN.length+' sistemas entre '+fmtK(todas[0])+' y '+tasa(todas.at(-1));
    const eje=fila('kbps',todas.filter(k=>TICKS.includes(k)).map(k=>'<b style="left:'+x(k)+'%">'+fmtK(k)+'</b>').join(''));
    $('tasas').innerHTML=eje+ORDEN.map(c=>fila(simple(c),tasasDe(c).map(k=>{
      const nivel=Object.keys(D.niveles_escucha).find(n=>D.niveles_escucha[n][c]===k);
      return '<b title="'+simple(c)+' · '+tasa(k)+(nivel?' · Nivel '+nivel:'')+'" style="left:'+x(k)+'%"><i class="'+(nivel?'lleno':'')+'"></i></b>';
    }).join(''))).join('');
  }
  render.procedimiento = function () {
    const audios = Object.values(D.por_audio).reduce((s,c) => s+c.ids.length,0);
    const configs = ORDEN.reduce((s,c) => s + tasasDe(c).length,0);
    const comparaciones = D.tablas.veredictos_4e.filas.reduce((s,f) => s + f.celdas.filter(Boolean).length,0);
    $('alcance').textContent = `Comparamos ${audios} audios de ${Object.keys(D.por_audio).length} conjuntos con ${Object.keys(D.metricas).length} métricas.`;
    $('met-datos').textContent=`${configs} combinaciones de sistema y tasa · ${comparaciones} contrastes pareados`;
    mapaTasas();
    const pasos = [
      ['audios','Audios de prueba','Voz y música en mono a 24 kHz'],
      ['codecs','Códecs y tasas','tap frente a los códecs neuronales y convencionales'],
      ['metricas','Calidad objetiva','PESQ, STOI, ViSQOL, distancia mel, SI-SDR y LSD'],
      ['contraste','Contraste pareado','Bootstrap, permutación, Holm y TOST'],
      ['costo','Costo computacional','Velocidad, energía, memoria y latencia'],
      ['escucha','Prueba de escucha','MUSHRA en línea']
    ];
    $('flujo').innerHTML = pasos.map(([id,titulo,nota],i) => {
      return `<button type="button" class="paso" data-paso="${id}" aria-controls="detalle-paso">
        <span class="num">0${i+1}</span><b>${titulo}</b><small>${nota}</small></button>`;
    }).join('');
    const detalle=detalleMetodo();
    const etapa = p => {
      for (const q of $('flujo').children) {
        q.classList.toggle('activo', q === p);
        q.setAttribute('aria-pressed',String(q === p));
      }
      $('detalle-paso').innerHTML = '<p>'+detalle[p.dataset.paso]+'</p>';
    };
    for (const p of $('flujo').children) p.addEventListener('click', () => etapa(p));
    etapa($('flujo').firstElementChild);
    const notas = ['Autoencoder con cuantización vectorial residual y salida .tap.',
      'Una variante de tap que corrige la magnitud del espectro.',
      'Referencia neuronal para audio a 24 kHz.',
      'Referencia neuronal de 24 kHz con cuantización residual.',
      'Compresión convencional de tasa variable con libopus.',
      'Codificación a tasa constante con LAME.',
      'Perfil de baja complejidad con fdk-aac a tasa constante.',
      'Perfil de alta eficiencia con fdk-aac, incluido en la escucha.'];
    $('comparados').innerHTML = ORDEN.map((c,i) => {
      const tasas = tasasDe(c);
      return `<article style="--c:${COL[c]}"><b>${nombre(c)}</b><small>${notas[i]}</small><strong>${fmtK(tasas[0])}–${fmtK(tasas.at(-1))}<small>kbps</small></strong></article>`;
    }).join('');
    galeria('flujo');
    galeria('comparados');
    var niv = D.niveles_escucha;
    $('tabla-condiciones').innerHTML = '<thead><tr><th>Códec</th><th>Tipo</th><th>Tasas evaluadas (kbps)</th><th>En la prueba de escucha</th></tr></thead><tbody>' + ORDEN.map(function (c) { var t = tasasDe(c); return '<tr><td class="' + (D.codecs[c].grupo === 'propio' ? 'propio' : '') + '">' + nombre(c) + '</td><td>' + D.codecs[c].grupo + '</td><td>' + t.map(fmtK).join(' · ') + '</td><td>' + (niv.bajo[c] != null ? fmtK(niv.bajo[c]) + ' y ' + fmtK(niv.alto[c]) + ' kbps' : (c === 'aac-lc' ? 'no (se usa HE-AAC)' : '–')) + '</td></tr>'; }).join('') + '</tbody>';
    $('pie-fuentes').textContent = D.fuentes.join(' · ');
  };

  /* ------------------------------------------------------------------ 2. calidad objetiva */
  function dibujarCurvas() {
    const conjunto=$('ob-conjunto').value, metrica=$('ob-metrica').value, M=D.metricas[metrica];
    const series=ORDEN.map(codec=>({codec,...serieCurva(conjunto,metrica,codec)})).filter(s=>s.puntos);
    const propio=series.find(s=>s.codec==='3c');
    const lista=propio.puntos.map(p=>p.kbps).sort((a,b)=>a-b);
    opciones($('eq-kbps'),lista.map(k=>[k,tasa(k)]),$('eq-kbps').value||D.niveles_escucha.bajo['3c']);
    const k=Number($('eq-kbps').value),objetivo=propio.puntos.find(p=>p.kbps===k).media;
    const filas=series.filter(s=>s!==propio).map(s=>({
      codec:s.codec,r:E.tasaEquivalente(s.puntos,objetivo,M.mejor),
      minK:Math.min(...s.puntos.map(p=>p.kbps)),maxK:Math.max(...s.puntos.map(p=>p.kbps))
    }));
    $('ob-codecs').querySelectorAll('button').forEach(b=>{b.hidden=!series.some(s=>s.codec===b.dataset.codec);});
    /* Vista principal: tasa que necesita cada códec para la calidad de tap a k kbps. */
    const nombres=l=>enumerar(l.map(f=>simple(f.codec)));
    const porTasa=filas.slice().sort((a,b)=>a.r.kbps-b.r.kbps);
    const menos=porTasa.filter(f=>f.r.fuera?f.r.fuera==='menor'&&f.r.kbps<=k:f.r.kbps<k);
    const mas=porTasa.filter(f=>!f.r.fuera&&f.r.kbps>=k);
    const sin=porTasa.filter(f=>f.r.fuera==='mayor');
    const antes=porTasa.filter(f=>f.r.fuera==='menor'&&f.r.kbps>k);
    const n=mas.length+sin.filter(f=>f.maxK>=k).length;
    $('equivalencia').textContent=(n===0?'Ninguna referencia necesita':n===1?'1 de '+filas.length+' referencias necesita':n+' de '+filas.length+' referencias necesitan')+
      ' más tasa para igualar a tap a '+tasa(k)+' en '+M.nombre;
    const partes=[];
    if(menos.length) partes.push(nombres(menos)+(menos.length>1?' llegan':' llega')+' a esa calidad con menos tasa que tap');
    if(mas.length) partes.push(nombres(mas)+(mas.length>1?' necesitan':' necesita')+(menos.length?' más':' más tasa que tap'));
    if(sin.length) partes.push(nombres(sin)+(sin.length>1?' no llegan':' no llega')+' a esa calidad en las tasas medidas');
    if(antes.length) partes.push(nombres(antes)+' ya la '+(antes.length>1?'tienen':'tiene')+' en su tasa más baja');
    $('eq-resumen').textContent=partes.join('; ')+(partes.length?'.':'');
    $('eq-titulo').innerHTML='<b>Tasa necesaria para el valor de '+M.nombre+' de tap a '+tasa(k)+' ('+fmt(objetivo,metrica==='stoi'?3:2)+') · '+D.conjuntos_nombres[conjunto]+'</b><span>Menos es mejor</span>';
    const barras=[{codec:'3c',r:{kbps:k}},...filas].sort((a,b)=>(a.r.fuera==='mayor')-(b.r.fuera==='mayor')||a.r.kbps-b.r.kbps||(b.codec==='3c')-(a.codec==='3c'));
    const tope=Math.max(...barras.map(f=>f.r.kbps));
    const valor=f=>f.codec==='3c'?tasa(k):f.r.fuera==='mayor'?'no llega ni a '+tasa(f.maxK):f.r.fuera==='menor'?'menos de '+tasa(f.minK):fmt(f.r.kbps,2)+' kbps';
    $('eq-barras').innerHTML=barras.map(f=>'<li'+(f.codec==='3c'?' class="propio"':f.r.fuera?' class="fuera"':'')+'><span>'+simple(f.codec)+'</span><span class="pista"><i></i></span><b>'+valor(f)+'</b></li>').join('');
    [...$('eq-barras').children].forEach((li,i)=>{
      const pista=li.querySelector('.pista');
      pista.style.setProperty('--w',(100*barras[i].r.kbps/tope).toFixed(2)+'%');
      pista.style.setProperty('--ref',(100*k/tope).toFixed(2)+'%');
    });
    $('eq-fuente').textContent='Fuente · Capítulo 4, tasa de bits equivalente. La línea discontinua marca la tasa de tap.';
    /* Vista secundaria: las curvas completas, sin anotaciones encima. */
    const ds=[],fuentes=new Map();
    let banda=false;
    for(const {codec,puntos,fuente} of series) {
      if(apagados[codec]) continue;
      fuentes.set(fuente,[...fuentes.get(fuente)||[],simple(codec)]);
      const pts=puntos.slice().sort((a,b)=>a.kbps-b.kbps);
      if(codec==='3c' && pts.some(p=>Number.isFinite(p.ic_alto))){
        banda=true;
        for(const lado of ['alto','bajo']) ds.push({clave:'ic-'+lado,banda:true,
          data:pts.map(p=>({x:p.kbps,y:p['ic_'+lado]})),borderWidth:0,pointRadius:0,
          fill:lado==='alto'?'+1':false,backgroundColor:rgba(AZUL,.15)});
      }
      ds.push({clave:codec,label:simple(codec),codec,data:pts.map(p=>({x:p.kbps,y:p.media,ic:[p.ic_bajo,p.ic_alto]})),
        borderDash:codec==='3c-post'?[5,3]:[],tension:0});
    }
    $('ob-titulo').textContent=ds.length?'Curvas de '+M.nombre+' frente a la tasa':'Activa un sistema para ver su curva';
    $('ob-sub').textContent=D.conjuntos_nombres[conjunto]+(apagados['3c']?'.':'. tap en azul'+(banda?', con su banda de confianza del 95 %':'')+'; las referencias, en gris.');
    $('ob-origen').textContent=Array.from(fuentes,([fuente,nombres])=>nombres.join(', ')+' · '+fuente).join('. ')+(metrica==='mel'?'. La distancia mel favorece a tap porque se usó para entrenarlo.':'');
    $('ob-fuente').textContent='Fuente · Capítulo 4. Tasas en escala logarítmica. Toca un nombre para resaltar su curva.';
    const ejeLog=logaritmico(TICKS,.65,54);
    grafico('g-curvas',{type:'line',data:{datasets:ds},options:{
      layout:{padding:{right:99,top:12,left:0}},interaction:{mode:'nearest',intersect:true},
      plugins:{editorial:{directas:true,atenuar:true},
        tooltip:{filter:i=>!i.dataset.banda,callbacks:{
          title:it=>it.length?it[0].dataset.label+' a '+tasa(it[0].raw.x):'',
          label:i=>[M.nombre+' · '+fmt(i.raw.y,3),'IC 95 % de '+fmt(i.raw.ic[0],3)+' a '+fmt(i.raw.ic[1],3)]
        }}},
      scales:{x:{...ejeLog,title:{display:true,text:'Tasa (kbps)'}},
        y:{type:M.log?'logarithmic':'linear',title:{display:true,text:M.nombre+(M.mejor==='alto'?' · mejor →':' · ← mejor')},
        ticks:{maxTicksLimit:6,callback:v=>fmtK(v)}}}
    }});
    $('tabla-equivalente').innerHTML = '<thead><tr><th>Referencia</th><th class="num">Tasa necesaria</th><th class="num">Veces la de tap</th></tr></thead><tbody>' + filas.map(function (f) { var r = f.r; return '<tr><td>' + nombre(f.codec) + '</td><td class="num">' + (r.fuera === 'mayor' ? '<span class="mal">no la alcanza (hasta ' + fmtK(f.maxK) + ')</span>' : r.fuera === 'menor' ? '<span class="ok">menos de ' + fmtK(f.minK) + '</span>' : fmt(r.kbps, 2) + ' kbps') + '</td><td class="num">' + (r.fuera ? '–' : fmt(r.kbps / k, 1) + '×') + '</td></tr>'; }).join('') + '</tbody>';
  }
  render.objetiva = function () {
    var conj = conjuntosDisponibles();
    opciones($('ob-conjunto'), conj.map(function (c) { return [c, D.conjuntos_nombres[c]]; }), 'voz_es');
    function metricas() { var ms = metricasDe($('ob-conjunto').value); opciones($('ob-metrica'), ms.map(function (m) { return [m, D.metricas[m].nombre]; }), ms.indexOf($('ob-metrica').value) >= 0 ? $('ob-metrica').value : ms[0]); }
    metricas();
    $('ob-codecs').innerHTML = ORDEN.map(function (c) { return '<button type="button" aria-pressed="true" class="chip" data-codec="' + c + '">' + simple(c) + '</button>'; }).join('');
    $('ob-codecs').querySelectorAll('.chip').forEach(function (ch) { ch.addEventListener('click', function () { apagados[ch.dataset.codec] = !apagados[ch.dataset.codec]; ch.classList.toggle('off', !!apagados[ch.dataset.codec]); ch.setAttribute('aria-pressed',String(!apagados[ch.dataset.codec])); dibujarCurvas(); }); });
    $('ob-conjunto').addEventListener('change', function () { metricas(); dibujarCurvas(); });
    $('ob-metrica').addEventListener('change', function () { dibujarCurvas(); });
    $('eq-kbps').addEventListener('change', dibujarCurvas);
    dibujarCurvas();
    var T = D.tablas.tasa_equivalente_6k;
    $('tabla-equivalente-tesis').innerHTML = '<thead><tr><th>Referencia</th>' + T.columnas.map(function (c) { return '<th class="num">' + corto(c[0]) + '<br><small>' + D.metricas[c[1]].nombre + '</small>' + '</th>'; }).join('') + '</tr></thead><tbody>' + Object.keys(T.filas).map(function (c) { return '<tr><td>' + nombre(c) + '</td>' + T.filas[c].map(function (v) { return '<td class="num">' + (v ? fmt(v[0], 2) + ' <small>[' + fmt(v[1], 2) + '–' + fmt(v[2], 2) + ']</small>' : '<span class="mal">no alcanza</span>') + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody>';
    var T24 = D.tablas.a_24_kbps;
    $('tabla-24').innerHTML = '<thead><tr><th></th>' + T24.columnas.map(function (c) { var p = c.split(' '); return '<th class="num">' + corto(p[0]) + '<br><small>' + D.metricas[p[1]].nombre + '</small>' + '</th>'; }).join('') + '</tr></thead><tbody>' + T24.filas.map(function (f, i) { return '<tr' + (i === 3 ? ' class="sep"' : '') + '><td class="' + (i < 3 ? 'propio' : '') + '">' + f[0] + '</td>' + f.slice(1).map(function (v, j) { return '<td class="num">' + fmt(v, j === 1 ? 3 : j === 3 ? 3 : 2) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody>';
  };

  /* ------------------------------------------------------------------ 3. contraste */
  function dibujarExplorador() {
    var conjunto = $('ex-conjunto').value, metrica = $('ex-metrica').value, ref = $('ex-ref').value, k = Number($('ex-kbps').value), kr = Number($('ex-kbps-ref').value), M = D.metricas[metrica], pa = D.por_audio[conjunto];
    var mp = pa.medidas.filter(function (m) { return m.codec === '3c' && m.kbps === k; })[0], mr = pa.medidas.filter(function (m) { return m.codec === ref && m.kbps === kr; })[0];
    $('histograma').hidden = !mp || !mr || !mp[metrica] || !mr[metrica];
    if ($('histograma').hidden) { $('ex-titulo').textContent='Sin datos para esta combinación'; $('ex-resultado').innerHTML = '<p>No hay valores de esta métrica para esa combinación.</p>'; return; }
    var c = E.comparar(mp[metrica], mr[metrica], pa.grupos, M.mejor, M.margen, 10000);
    if (!c) {
      $('histograma').hidden = true;
      $('ex-titulo').textContent = $('ex-resultado').textContent = 'No hay suficientes pares para realizar el contraste.';
      return;
    }
    var T = D.tablas.veredictos_4e, fila = k === kr ? T.filas.filter(function (f) { return f.conjunto === conjunto && f.metrica === metrica && f.referencia === ref; })[0] : null;
    var celda = fila && T.tasas.indexOf(k) >= 0 ? fila.celdas[T.tasas.indexOf(k)] : null, nFam = T.filas.reduce(function (s, f) { return s + f.celdas.filter(Boolean).length; }, 0);
    const pHolm=celda?celda[4]:c.p, v=E.veredicto(c,pHolm);
    // El cero es un borde de intervalo incluso si todos los pares tienen el mismo signo.
    const d = c.diferencias, lo = Math.min(0,...d), hi = Math.max(0,...d);
    const nb = Math.min(18, Math.max(8, Math.round(Math.sqrt(d.length)*1.5)));
    const ancho = (hi-lo)/nb || 1, inicio = Math.floor(lo/ancho);
    const conteos = new Map();
    for (const x of d) {
      const i = Math.floor(x/ancho);
      conteos.set(i,(conteos.get(i) || 0)+1);
    }
    const fin = Math.floor(hi/ancho);
    const bins = Array.from({length:fin-inicio+1},(_,j) => ({
      x:(inicio+j+.5)*ancho, y:conteos.get(inicio+j) || 0
    }));
    const unidad = M.nombre + (M.mejor === 'bajo' ? ' (referencia − tap)' : ' (tap − referencia)');
    const dec = metrica === 'stoi' ? 3 : 2;
    grafico('g-diferencias', {
      type:'bar',data:{datasets:[{data:bins,
        backgroundColor:bins.map(b => b.x > 0 ? AZUL : '#A51008'),
        barPercentage:.92,categoryPercentage:1,borderRadius:0}]},
      options:{responsive:true,maintainAspectRatio:false,
        layout:{padding:{top:54}},plugins:{editorial:{hist:c},
          tooltip:{callbacks:{
            title:([i]) => M.nombre+' · '+fmt(i.raw.x-ancho/2,dec)+' a '+fmt(i.raw.x+ancho/2,dec),
            label:i => i.raw.y+(i.raw.y === 1 ? ' audio' : ' audios')
          }}},
        scales:{
          x:{type:'linear',offset:false,min:(inicio-.5)*ancho,max:(fin+1.5)*ancho,
            grid:{display:false},title:{display:true,text:unidad},
            ticks:{maxRotation:0,maxTicksLimit:6,includeBounds:false,callback:v => fmt(v,dec)}},
          y:{beginAtZero:true,ticks:{precision:0,maxTicksLimit:5},title:{display:true,text:'Audios'}}
        }
      }
    });
    var rel = metrica === 'mel' ? ' (' + fmt(c.media / E.mean(mp[metrica].filter(function (x) { return x != null; })) * 100, 1) + ' % de la media de tap)' : '';
    const p = x => x < .001 ? '&lt; 0,001' : fmt(x,3);
    const intervalo = ic => fmt(ic[0],3)+' a '+fmt(ic[1],3);
    const veredicto = celda && ({propio:'gana tap',referencia:'gana la referencia'}[celda[0]] || celda[0]);
    const filas = [
      ['Audios pareados',c.n],
      ['Grupos',c.grupos+(/voz|librispeech/.test(conjunto) ? ' hablantes' : ' clips')],
      ['Audios donde gana tap',fmt(c.gana*100,0)+' %'],
      ['p de permutación',p(c.p),c.sorteos.toLocaleString('fr-FR')+(c.exacta ? ' combinaciones · prueba exacta' : ' sorteos')],
      ['p con corrección de Holm',celda ? p(pHolm) : 'Sin corregir',
        celda ? `Etapa 4e · ${nFam} comparaciones · ${veredicto}` : 'Fuera de la familia de la etapa 4e'],
      ['Margen de equivalencia δ','±'+fmt(c.delta,3),M.origen_margen === 'aplicación' ? 'Fijado en esta aplicación' : ''],
      ['Equivalencia TOST',c.equivalente ? 'Sí' : 'No','IC del 90 % de '+intervalo(c.ic90)]
    ];
    const ver={propio:'tap supera a '+simple(ref),referencia:simple(ref)+' supera a tap',equivalentes:'tap y '+simple(ref)+' son equivalentes','no concluyente':'La diferencia entre tap y '+simple(ref)+' no es concluyente'};
    $('ex-titulo').textContent=ver[v]+' en '+M.nombre+(k===kr?' a '+tasa(k):' ('+tasa(k)+' frente a '+tasa(kr)+')');
    $('ex-sub').textContent='Cada barra cuenta audios. A la derecha de cero gana tap.';
    $('ex-pie').textContent='Diferencia media '+(c.media>0?'+':'')+fmt(c.media,3)+rel+' · IC del 95 % de '+intervalo(c.ic95)+' · '+c.n+' audios'+(celda?' · Etapa 4e':' · Sin corrección de Holm');
    $('ex-resultado').innerHTML=`<table class="especificaciones" aria-label="Detalle del contraste pareado"><tbody>
      ${filas.map(([titulo,valor,nota])=>`<tr><th scope="row">${titulo}${nota?'<small>'+nota+'</small>':''}</th><td>${valor}</td></tr>`).join('')}
    </tbody></table>`;
  }
  render.contraste = function () {
    const T=D.tablas.veredictos_4e, mapa=$('matriz-veredictos');
    const conjuntos=[...new Set(T.filas.map(f=>f.conjunto))], ms=[...new Set(T.filas.map(f=>f.metrica))];
    const nombres={propio:'Gana tap',referencia:'Gana la referencia',equivalentes:'Equivalentes','no concluyente':'No concluyente'};
    const simbolos={propio:'+',referencia:'−',equivalentes:'=','no concluyente':'·'};
    opciones($('mv-ref'),[...new Set(T.filas.map(f=>f.referencia))].map(r=>[r,simple(r)]),'encodec');
    function matriz() {
      const ref=$('mv-ref').value, filas=T.filas.filter(f=>f.referencia===ref);
      const tasas=T.tasas.filter((k,i)=>filas.some(f=>f.celdas[i]));
      opciones($('mv-tasa'),tasas.map(k=>[k,tasa(k)]),$('mv-tasa').value||D.niveles_escucha.bajo['3c']);
      const k=Number($('mv-tasa').value), i=T.tasas.indexOf(k);
      const datos=filas.map(f=>f.celdas[i]).filter(Boolean), gana=datos.filter(c=>c[0]==='propio').length;
      $('mv-titulo').textContent='A '+tasa(k)+', tap gana '+gana+' de '+datos.length+' comparaciones frente a '+simple(ref);
      mapa.innerHTML='<span></span>'+ms.map(m=>'<span class="cab-col">'+(m==='mel'?'Mel':D.metricas[m].nombre)+'</span>').join('')+
        conjuntos.map(a=>'<span class="cab-fila">'+D.conjuntos_nombres[a]+'</span>'+ms.map(m=>{
          const c=filas.find(f=>f.conjunto===a && f.metrica===m)?.celdas[i];
          if(!c) return '<span></span>';
          const texto=D.conjuntos_nombres[a]+' · '+D.metricas[m].nombre+' · '+nombres[c[0]];
          const detalle=texto+' · '+(m==='mel'?'Mejora '+fmt(c[1],1)+' %':'Diferencia '+fmt(c[1],3))+' · IC 95 % de '+fmt(c[2],3)+' a '+fmt(c[3],3)+' · p Holm '+(c[4]<.001?'&lt; 0,001':fmt(c[4],3))+' · '+c[5]+' audios en '+c[6]+' grupos · tap gana en el '+fmt(c[7],0)+' %';
          return `<button type="button" class="celda ${c[0]==='no concluyente'?'nc':c[0]}" data-a="${a}" data-m="${m}" aria-label="${texto}" aria-description="${detalle}">${simbolos[c[0]]}</button>`;
        }).join('')).join('');
      const seleccion=mapa.querySelector('[data-a="'+$('ex-conjunto').value+'"][data-m="'+$('ex-metrica').value+'"]')||mapa.querySelector('button');
      if(seleccion) seleccionar(seleccion);
      else $('mv-detalle').textContent='Sin comparaciones a esta tasa.';
    }
    function seleccionar(b) {
      mapa.querySelector('.elegida')?.classList.remove('elegida');
      b.classList.add('elegida');
      $('mv-detalle').textContent=b.getAttribute('aria-description');
      $('ex-conjunto').value=b.dataset.a;
      refrescarSelectores();
      $('ex-metrica').value=b.dataset.m;
      $('ex-ref').value=$('mv-ref').value;
      $('ex-kbps').value=$('mv-tasa').value;
      refrescarRef();dibujarExplorador();
    }
    for(const evento of ['focusin','mouseover','click']) mapa.addEventListener(evento,e=>{
      const b=e.target.closest('button');
      if(!b) return;
      if(evento==='click') seleccionar(b);
      else $('mv-detalle').textContent=b.getAttribute('aria-description');
    });
    mapa.addEventListener('mouseleave',()=>{$('mv-detalle').textContent=mapa.querySelector('.elegida')?.getAttribute('aria-description')||'';});
    $('mv-ref').addEventListener('change',matriz);
    $('mv-tasa').addEventListener('change',matriz);
    var conj = Object.keys(D.por_audio);
    opciones($('ex-conjunto'), conj.map(function (c) { return [c, D.conjuntos_nombres[c]]; }), 'voz_es');
    function refrescarSelectores() {
      var conjunto = $('ex-conjunto').value, pa = D.por_audio[conjunto], voz = /voz|librispeech/.test(conjunto);
      var ms = Object.keys(D.metricas).filter(function (k) { return !(D.metricas[k].solo_voz && !voz) && pa.medidas.some(function (x) { return x.codec === '3c' && x[k]; }); });
      opciones($('ex-metrica'), ms.map(function (k) { return [k, D.metricas[k].nombre]; }));
      var refs = []; pa.medidas.forEach(function (x) { if (x.codec !== '3c' && refs.indexOf(x.codec) < 0) refs.push(x.codec); });
      refs.sort(function (a, b) { return ORDEN.indexOf(a) - ORDEN.indexOf(b); });
      opciones($('ex-ref'), refs.map(function (r) { return [r, nombre(r)]; }), refs.indexOf($('ex-ref').value) >= 0 ? $('ex-ref').value : (refs.indexOf('encodec') >= 0 ? 'encodec' : refs[0]));
      var kp = pa.medidas.filter(function (x) { return x.codec === '3c'; }).map(function (x) { return x.kbps; });
      opciones($('ex-kbps'), kp.map(function (k) { return [k, fmtK(k) + ' kbps']; }), $('ex-kbps').value || 6);
      refrescarRef();
    }
    function refrescarRef() {
      var pa = D.por_audio[$('ex-conjunto').value], ref = $('ex-ref').value, k = Number($('ex-kbps').value);
      var kr = pa.medidas.filter(function (x) { return x.codec === ref; }).map(function (x) { return x.kbps; });
      var mejor = kr.indexOf(k) >= 0 ? k : kr.reduce(function (a, b) { return Math.abs(Math.log(b / k)) < Math.abs(Math.log(a / k)) ? b : a; }, kr[0]);
      opciones($('ex-kbps-ref'), kr.map(function (x) { return [x, fmtK(x) + ' kbps' + (x === k ? ' (misma tasa)' : '')]; }), mejor);
    }
    for(const id of ['ex-conjunto','ex-metrica','ex-ref','ex-kbps','ex-kbps-ref']){
      $(id).addEventListener('change',()=>mapa.querySelector('.elegida')?.classList.remove('elegida'));
    }
    $('ex-conjunto').addEventListener('change', function () { refrescarSelectores(); dibujarExplorador(); });
    $('ex-metrica').addEventListener('change', dibujarExplorador);
    $('ex-ref').addEventListener('change', function () { refrescarRef(); dibujarExplorador(); });
    $('ex-kbps').addEventListener('change', function () { refrescarRef(); dibujarExplorador(); });
    $('ex-kbps-ref').addEventListener('change', dibujarExplorador);
    matriz();
  };

  /* ------------------------------------------------------------------ 4. costo */
  function barrasH(id,codecs,valores,eje,formato) {
    const velocidad=id==='g-velocidad';
    const titulo={ 'g-velocidad':'Velocidad','g-energia':'Energía','g-memoria':'Memoria'}[id];
    $(id).closest('.grafico').parentElement.querySelector('h4').textContent=titulo+' · tap '+formato(valores[0]);
    grafico(id,{type:'bar',data:{labels:codecs.map(simple),datasets:[{
      data:valores,ids:codecs,backgroundColor:codecs.map(c=>c==='3c'?AZUL:GRIS),hoverBackgroundColor:codecs.map(c=>COL[c]),
      mostrarValores:true,formato:v=>formato(v).split(' ')[0],maxBarThickness:17
    }]},options:{indexAxis:'y',layout:{padding:{right:velocidad?51:40,top:36}},
      plugins:{editorial:velocidad?{linea:1,velocidad:true}:{},tooltip:{callbacks:{label:i=>formato(i.raw)}}},
      scales:{x:eje,y:{display:velocidad || innerWidth<=365 || (id==='g-energia' && innerWidth<=970)}}}});
  }
  render.costo = function () {
    const C = D.tablas.costo.filas, codecs = ['3c', 'encodec', 'dac', 'opus', 'mp3', 'aac-lc', 'he-aac'];
    opciones($('co-op'), [['ida', 'Ida y vuelta'], ['cod', 'Codificar'], ['dec', 'Decodificar']], 'ida');
    opciones($('co-hilos'), [['1', '1 hilo'], ['4', '4 hilos']], '1');
    function vel(c, op, h) { var r = C[c]; var v = h === '4' ? r[op + '4'] : r[op]; return v == null ? r[op] : v; }
    function energia(c, h) { return h === '4' && C[c].J4 != null ? C[c].J4 : C[c].J; }
    function fx(v) { return v >= 100 ? fmt(v, 0) + '×' : fmt(v, v >= 10 ? 1 : 2) + '×'; }
    function dibujarCosto() {
      var op = $('co-op').value, h = $('co-hilos').value, nombreOp = { ida: 'en ida y vuelta', cod: 'al codificar', dec: 'al decodificar' }[op];
      const vs=codecs.map(c=>vel(c,op,h)),vp=vs[0],ep=energia('3c',h),p=C['3c'],o=C.opus;
      $('co-titulo-vel').textContent='tap procesa '+fmt(vp,2)+' s de audio por segundo '+nombreOp+' con '+h+(h==='1'?' hilo':' hilos');
      barrasH('g-velocidad',codecs,vs,logaritmico([.5,1,10,100,1000],.08,5000,v=>v<=1?'':'×'+fmtK(v)),fx);
      barrasH('g-energia',codecs,codecs.map(c=>energia(c,h)),logaritmico([.1,1,10],.01,50),v=>fmt(v,v<1?2:1)+' J/s');
      barrasH('g-memoria',codecs,codecs.map(c=>C[c].memMB),logaritmico([100,1000],30,3000),v=>fmt(v,0)+' MB');
      const lentos=codecs.filter((c,i)=>vs[i]<1);
      $('co-nota').textContent='Fuente · Etapa 4f, escalas logarítmicas. '+(lentos.length?'Por debajo del tiempo real, '+lentos.map(c=>simple(c)+' ('+fx(vel(c,op,h))+')').join(', ')+'.':'Todos los sistemas superan el tiempo real.');
      $('co-fichas').innerHTML=`<p>Opus procesa ${fmt(o[op]/vp,1)} veces más audio que tap en el mismo tiempo. En ida y vuelta, tap consume ${fmt(ep/o.J,1)} veces la energía de Opus y DAC consume ${fmt(energia('dac',h)/ep,1)} veces la de tap.</p>
        <p>tap usa ${fmt(p.memMB/o.memMB,1)} veces la memoria de Opus. Neuronales y Opus a ${tasa(p.kbps)}, MP3 y AAC a ${tasa(C.mp3.kbps)}.</p>`;
    }
    for(const ancho of [365,970]) matchMedia('(max-width:'+ancho+'px)').addEventListener('change',dibujarCosto);
    $('co-op').addEventListener('change',dibujarCosto);
    $('co-hilos').addEventListener('change',dibujarCosto);
    dibujarCosto();
    const B=D.tablas.bloques.filas, hilos=[1,4];
    function bloques(){
      const series=hilos.map((n,i)=>({clave:'h'+n,label:n+(i?' hilos':' hilo'),codec:'3c',data:B.map(b=>b[i+3]),
        borderDash:i?[5,3]:[],hidden:$('hilos-visibles').children[i].getAttribute('aria-pressed')==='false'}));
      const visible=series.find(s=>!s.hidden);
      $('bloques-titulo').textContent=visible?'Con '+visible.label+', tap pasa de '+fx(visible.data[0])+' a '+fx(visible.data.at(-1))+' al ampliar el bloque':'Selecciona una curva para comparar bloques';
      grafico('g-bloques',{type:'line',data:{labels:B.map(b=>fmtK(b[0])+' s'),datasets:series},options:{
        layout:{padding:{right:66,top:10}},interaction:{mode:'index',intersect:false},
        plugins:{editorial:{directas:true,bloques:true},tooltip:{callbacks:{title:it=>{
          const b=B[it[0].dataIndex];return ['Bloque de '+fmtK(b[0])+' s · Latencia '+fmt(b[1],2)+' s','Cómputo adicional +'+b[2]+' %'];
        },label:i=>i.dataset.label+' · '+fmt(i.raw,2)+'×'}}},
        scales:{x:{title:{display:true,text:'Bloque (s)'}},y:{min:0,suggestedMax:7,title:{display:true,text:'Velocidad · mejor →'},ticks:{callback:v=>fmtK(v)+'×'}}}
      }});
    }
    for(const n of hilos){
      const b=document.createElement('button');
      b.textContent=n+(n===1?' hilo':' hilos');b.className='chip';b.setAttribute('aria-pressed','true');
      b.addEventListener('click',()=>{b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'));bloques();});
      $('hilos-visibles').append(b);
    }
    bloques();
    $('tabla-bloques').innerHTML = '<thead><tr><th>Bloque</th><th class="num">Latencia</th><th class="num">Cómputo adicional</th><th class="num">1 hilo</th><th class="num">4 hilos</th></tr></thead><tbody>' + B.map(function (b) { return '<tr><td>' + fmtK(b[0]) + ' s</td><td class="num">' + fmt(b[1], 2) + ' s</td><td class="num">+' + b[2] + ' %</td><td class="num">' + fmtK(b[3]) + '×</td><td class="num">' + fmtK(b[4]) + '×</td></tr>'; }).join('') + '</tbody>';
    $('tabla-archivo').innerHTML = '<thead><tr><th class="num">Nominal</th><th class="num">Codebooks</th><th class="num">Real</th><th class="num">Cabecera</th><th class="num">Compresión</th></tr></thead><tbody>' + D.tablas.archivo_real.filas.map(function (f) { return '<tr><td class="num">' + fmtK(f[0]) + ' kbps</td><td class="num">' + f[1] + '</td><td class="num">' + fmt(f[2], 3) + ' kbps</td><td class="num">+' + fmt(f[3], 1) + ' %</td><td class="num">' + fmt(384 / f[2], 0) + ':1</td></tr>'; }).join('') + '</tbody>';
    opciones($('esc-kbps'), [['6', '6 kbps'], ['12', '12 kbps'], ['24', '24 kbps']], '6');
    opciones($('esc-latencia'), [['interactiva', 'Interactiva (< 100 ms)'], ['directo', 'En directo (hasta 1 s)'], ['archivo', 'Archivo o distribución']], 'archivo');
    opciones($('esc-energia'), [['limitada', 'Muy limitada'], ['portatil', 'Portátil o teléfono']], 'portatil');
    opciones($('esc-contenido'), [['voz', 'Voz'], ['musica', 'Música']], 'voz');
    function escenario() {
      var k = Number($('esc-kbps').value), lat = $('esc-latencia').value, en = $('esc-energia').value, cont = $('esc-contenido').value;
      var conjunto = cont === 'voz' ? 'voz_es' : 'musica_fma', metrica = cont === 'voz' ? 'pesq' : 'visqol';
      var lista = codecs.map(function (c) {
        var s = serieCurva(conjunto, metrica, c), p = s && s.puntos.filter(function (q) { return q.kbps === k; })[0];
        var motivo = null;
        if (!p) motivo = 'no se evaluó a ' + fmtK(k) + ' kbps';
        else if (lat === 'interactiva' && D.codecs[c].grupo !== 'convencional') motivo = c === '3c' ? 'latencia de '+fmtK(B[0][1])+' s con el menor bloque medido' : c === 'dac' ? 'no alcanza el tiempo real en CPU' : 'latencia de red neuronal no evaluada para uso interactivo';
        else if (lat === 'directo' && c === 'dac') motivo = 'ida y vuelta a '+fmtK(C.dac.ida)+' veces el tiempo real';
        else if (en === 'limitada' && D.codecs[c].grupo !== 'convencional') motivo = 'consume '+fmt(C[c].J/C.opus.J,1)+' veces la energía de Opus';
        return { codec: c, calidad: p ? p.media : null, motivo: motivo };
      });
      var mejor = D.metricas[metrica].mejor;
      lista.sort(function (a, b) { if (!!a.motivo !== !!b.motivo) return a.motivo ? 1 : -1; if (a.calidad == null || b.calidad == null) return 0; return mejor === 'alto' ? b.calidad - a.calidad : a.calidad - b.calidad; });
      $('esc-ranking').innerHTML = lista.map(function (x, i) { var c = C[x.codec]; return '<li><div><b>' + nombre(x.codec) + '</b> ' + (x.calidad != null ? D.metricas[metrica].nombre + ' ' + fmt(x.calidad, 2) + ' a ' + fmtK(k) + ' kbps' : '') + '<small>' + (x.motivo ? 'descartado: ' + x.motivo : 'ida y vuelta ' + fmtK(c.ida) + '× el tiempo real · ' + fmt(c.J, c.J < 1 ? 2 : 1) + ' J por segundo de audio · ' + fmt(c.memMB, 0) + ' MB') + '</small></div></li>'; }).join('');
    }
    ['esc-kbps', 'esc-latencia', 'esc-energia', 'esc-contenido'].forEach(function (id) { $(id).addEventListener('change', escenario); });
    escenario();
  };

  /* ------------------------------------------------------------------ 5. prueba de escucha (en curso) */
  function cell(d, system, level, cat) { return d.cells.filter(function (c) { return c.system === system && c.level === level && c.category === cat; })[0]; }
  function barChart(id, cells) {
    cells.sort((a,b) => (b.mean ?? -1)-(a.mean ?? -1));
    grafico(id, {
      type:'bar', data:{ labels:cells.map(c => simple(c.system)),datasets:[{
        data:cells.map(c => c.mean), ci:cells.map(c => c.ci), mostrarValores:true,
        ids:cells.map(c=>c.system),backgroundColor:cells.map(c=>c.system==='3c'?AZUL:c.system==='reference'?'#59616b':GRIS),hoverBackgroundColor:cells.map(c=>COL[c.system]), maxBarThickness:18
      }] },
      options:{indexAxis:'y',responsive:true,maintainAspectRatio:false,
        plugins:{legend:{display:false},editorial:{bandas:true},tooltip:{callbacks:{label(t) {
          const c = cells[t.dataIndex];
          return ['MUSHRA · '+fmt(c.mean,1)+(c.ci != null ? ' ± '+fmt(c.ci,1) : '')+' puntos',c.listeners+
            (c.listeners === 1 ? ' oyente' : ' oyentes')+(c.ci == null ? ' (IC a partir de 3)' : ' · IC del 95 %')];
        }}}},
        scales:{x:{min:0,max:100,ticks:{stepSize:20},title:{display:true,text:'MUSHRA · mejor →'}},y:{grid:{display:false}}}
      }
    });
  }
  function puntuaciones(d,cat,nivel) {
    const niveles=nivel==='ambos'?['bajo','alto']:[nivel], partes=[], lectura=[];
    const n=d.totals.inAnalysis;
    for(const level of ['bajo','alto']){
      const datos=clasificacion(d,level,cat), i=datos.findIndex(c=>c.system==='3c'), propio=datos[i];
      const post=datos.find(c=>c.system==='3c-post'), ref=cell(d,'reference',level,cat);
      $(level).closest('.nivel').hidden=!niveles.includes(level);
      const tasas=D.niveles_escucha[level];
      $('tasas-'+level).textContent='Neuronales y Opus a '+tasa(tasas['3c'])+' · MP3 y HE-AAC a '+tasa(tasas.mp3);
      $('titulo-'+level).textContent='Nivel '+level+(datos.length?' · '+simple(datos[0].system)+' encabeza la escucha':' · Sin datos');
      if(!propio) continue;
      if(niveles.includes(level)) partes.push((i+1)+'.º en el nivel '+level);
      const dif=post?post.mean-propio.mean:null;
      lectura.push(`<p><b>Nivel ${level}</b> · tap ocupa el puesto ${i+1} de ${datos.length} con ${fmt(propio.mean,1)}${propio.ci==null?'':' ± '+fmt(propio.ci,1)} puntos. ${post?'Con post-filtro queda en el puesto '+(datos.indexOf(post)+1)+' ('+(dif>0?'+':'')+fmt(dif,1)+' puntos).':''} ${post?.ci!=null && propio.ci!=null && Math.abs(dif)<post.ci+propio.ci?'Los intervalos de ambas versiones se solapan.':''}</p>`);
      lectura.push(`<p>${simple(datos[0].system)} obtiene la mayor media (${fmt(datos[0].mean,1)}) y ${simple(datos.at(-1).system)} la menor (${fmt(datos.at(-1).mean,1)}). La referencia oculta promedia ${fmt(ref?.mean,1)}.</p>`);
    }
    $('hallazgo').textContent=partes.length?'Con '+n+(n===1?' oyente':' oyentes')+', tap queda '+partes.join(' y ')+' por puntuación media':'Aún no hay puntuaciones de tap en esta selección';
    $('lectura').innerHTML=lectura.join('');
  }
  function pendientes(d,nivel) {
    const lista=d.order.filter(k=>d.systems[k].group!=='control');
    const series=lista.map(codec=>{
      const c=['voz','musica'].map(cat=>cell(d,codec,nivel,cat));
      return {clave:codec,codec,label:simple(codec),data:c.map(p=>p?.mean??null),intervalos:c.map(p=>p?.ci)};
    });
    const [voz,musica]=series.find(s=>s.codec==='3c').data;
    const dif=musica-voz;
    $('voz-titulo').textContent=voz==null||musica==null?'Faltan medias de voz o música para tap':Math.abs(dif)<.05?'Voz y música reciben la misma media redondeada en tap':'Con tap, la '+(dif>0?'música':'voz')+' recibe '+fmt(Math.abs(dif),1)+' puntos más que la '+(dif>0?'voz':'música');
    $('voz-sub').textContent='Media MUSHRA de 0 a 100 · '+(nivel==='ambos'?'Ambos niveles':'Nivel '+nivel);
    grafico('contenido',{type:'line',data:{labels:['Voz','Música'],datasets:series},options:{
      layout:{padding:{left:129,right:129,top:20,bottom:8}},
      plugins:{editorial:{directas:true,pendiente:true},tooltip:{callbacks:{label:i=>{
        const ci=i.dataset.intervalos[i.dataIndex];
        return i.dataset.label+' · '+fmt(i.raw,1)+(ci==null?'':' ± '+fmt(ci,1))+' puntos MUSHRA';
      }}}},scales:{x:{position:'top',ticks:{autoSkip:false,font:{size:14,weight:600}}},y:{display:false,min:0,max:100}}
    }});
  }
  function participacion(d){
    const dias=d.days;
    if(!dias.length) {$('participacion-titulo').textContent='Participación';return;}
    const pico=dias.reduce((a,b)=>a.n>b.n?a:b);
    const fecha=dia=>new Date(dia+'T12:00:00').toLocaleDateString('es-EC',{day:'numeric',month:'short'});
    $('participacion-titulo').textContent='El '+fecha(pico.day)+' se completaron '+pico.n+(pico.n===1?' sesión':' sesiones')+', el máximo diario';
    const porFecha=new Map(dias.map(d=>[d.day,d.n])), fechas=[];
    for(let t=Date.parse(dias[0].day);t<=Date.parse(dias.at(-1).day);t+=86400000) fechas.push(new Date(t).toISOString().slice(0,10));
    grafico('dias',{type:'line',data:{labels:fechas.map(fecha),datasets:[{codec:'3c',label:'Sesiones',data:fechas.map(f=>porFecha.get(f)||0)}]},
      options:{interaction:{mode:'index',intersect:false},layout:{padding:5},plugins:{tooltip:{callbacks:{label:i=>fmtK(i.raw)+(i.raw===1?' sesión':' sesiones')}}},
        scales:{x:{ticks:{autoSkip:false,callback(i){return !i||i===fechas.length-1?this.getLabelForValue(i):'';}}},y:{display:false,beginAtZero:true}}}});
  }
  render.escucha = function () {
    if (!R) {
      $('estado').textContent = 'Sin conexión con los resultados de la prueba.';
      $('escucha-graficas').hidden = $('participacion').hidden = true;
      return;
    }
    const n = R.totals.inAnalysis;
    $('escucha-graficas').hidden = !R.cells.length;
    $('participacion').hidden = !R.days.length;
    var d = R, cat = $('cat').value, refresh = Number((document.querySelector('meta[name="evaluacion-refresh"]') || {}).content || 60);
    $('estado').textContent = 'Convocatoria ' + (d.study ? d.study.version + ' (' + (d.study.status === 'active' ? 'abierta' : d.study.status === 'closed' ? 'cerrada' : d.study.status === 'draft' ? 'en preparación' : d.study.status) + ')' : '') + ' · datos al ' + dateEs(d.exported) + ' · se actualiza cada ' + refresh + ' s';
    if (!n) $('estado').textContent += ' · Aún no hay sesiones completas en esta selección.';
    const nivel=$('nivel').value;
    const firma = JSON.stringify([cat,nivel,d.cells,d.days,d.sessions,d.versions,d.totals]);
    if (render.escucha.firma === firma) return;
    render.escucha.firma = firma;
    var selEl = $('ver'), have = {}; Array.prototype.forEach.call(selEl.options, function (o) { have[o.value] = true; });
    d.versions.forEach(function (v) { if (!have[v.version]) { var o = document.createElement('option'); o.value = v.version; o.textContent = v.version; selEl.appendChild(o); } });
    const t = d.totals;
    $('tiles').hidden = !t.complete && !t.incomplete;
    $('tiles').textContent=t.complete+' sesiones completas · '+t.inAnalysis+' oyentes · Mediana de '+fmtK(t.medianMinutes)+' min · Última respuesta '+dateEs(t.lastSubmitted);
    $('participacion-resumen').textContent = $('tiles').hidden ? '' : [
      t.incomplete+' sin terminar', d.versions.length+(d.versions.length === 1 ? ' versión' : ' versiones')+' con datos',
      d.days.length+(d.days.length === 1 ? ' día' : ' días')+' con respuestas',
      t.complete ? fmt(t.inAnalysis*100/t.complete,0)+' % de las completas en las gráficas' : ''
    ].filter(Boolean).join(' · ');
    ['bajo', 'alto'].forEach(function (level) { barChart(level, d.order.map(function (k) { return cell(d, k, level, cat) || { system: k, name: d.systems[k].name, group: d.systems[k].group, mean: null, ci: null, listeners: 0, scores: 0 }; })); });
    puntuaciones(d,cat,nivel);
    if(n) pendientes(d,nivel);
    participacion(d);
    var rows = ['bajo', 'alto'].map(function (level) { return d.order.map(function (k) { return cell(d, k, level, cat); }).filter(Boolean).map(function (c, i) { return '<tr' + (i === 0 && level === 'alto' ? ' class="sep"' : '') + '><td class="' + (c.group === 'propio' ? 'propio' : '') + '">' + nombre(c.system) + '</td><td>' + level + '</td><td class="num">' + fmt(c.mean, 1) + '</td><td class="num">' + (c.ci == null ? '–' : '± ' + fmt(c.ci, 1)) + '</td><td class="num">' + c.listeners + '</td></tr>'; }).join(''); }).join('');
    $('tabla').innerHTML = '<thead><tr><th>Sistema</th><th>Nivel</th><th class="num">Media</th><th class="num">IC 95 %</th><th class="num">Oyentes</th></tr></thead><tbody>' + (rows || '<tr><td colspan="5">Sin datos todavía.</td></tr>') + '</tbody>';
    $('ses').innerHTML = '<thead><tr><th>Enviada</th><th>Versión</th><th>Dispositivo</th><th class="num">Min</th><th>Experiencia</th><th>Estado</th></tr></thead><tbody>' + (d.sessions.length ? d.sessions.map(function (s) { var label = s.status !== 'complete' ? 'en curso (' + (s.trials || 0) + '/' + (s.assigned || '?') + ')' : 'completa' + (s.team ? ' · equipo' : ''); return '<tr><td>' + dateEs(s.submitted || s.started) + '</td><td>' + s.version + '</td><td>' + s.device + '</td><td class="num">' + (s.minutes == null ? '–' : s.minutes) + '</td><td>' + s.experience + '</td><td class="' + (s.status === 'complete' ? 'ok' : '') + '">' + label + '</td></tr>'; }).join('') : '<tr><td colspan="6">Ninguna sesión todavía.</td></tr>') + '</tbody>';
  };

  /* ------------------------------------------------------------------ 6. objetiva frente a subjetiva */
  render.cruce = function () {
    opciones($('cr-contenido'), [['voz', 'Voz'], ['musica', 'Música']], 'voz');
    opciones($('cr-nivel'), [['bajo', 'Bajo'], ['alto', 'Alto'], ['ambos', 'Ambos']], 'bajo');
    function metricas() { var voz = $('cr-contenido').value === 'voz'; opciones($('cr-metrica'), (voz ? ['pesq', 'visqol', 'stoi'] : ['visqol', 'mel']).map(function (m) { return [m, D.metricas[m].nombre]; })); }
    var puntos = [], foco = null;
    function clave(p) { return p.sistema + '|' + p.nivel; }
    function resaltar(k) {
      foco = k;
      ['cr-pendiente', 'cr-tarjetas'].forEach(function (id) { var el = $(id); el.classList.toggle('foco', !!k); el.querySelectorAll('[data-clave]').forEach(function (x) { x.classList.toggle('activo', x.dataset.clave === k); }); });
      var ch = charts['g-cruce']; if (!ch) return;
      var i = puntos.map(clave).indexOf(k);
      if (i >= 0) { ch.setActiveElements([{ datasetIndex: 0, index: i }]); ch.tooltip.setActiveElements([{ datasetIndex: 0, index: i }], { x: 0, y: 0 }); } else { ch.setActiveElements([]); ch.tooltip.setActiveElements([], { x: 0, y: 0 }); }
      ch.update('none');
    }
    ['cr-pendiente', 'cr-tarjetas'].forEach(function (id) { $(id).addEventListener('mouseover', function (e) { var t = e.target.closest('[data-clave]'); if (t && t.dataset.clave !== foco) resaltar(t.dataset.clave); }); $(id).addEventListener('mouseleave', function () { resaltar(null); }); });
    $('cr-pendiente').addEventListener('click', e => {
      const k = e.target.closest('[data-clave]')?.dataset.clave;
      if (k) resaltar(k);
    });
    $('cr-tarjetas').addEventListener('focusin', e => resaltar(e.target.dataset.clave));
    $('cr-tarjetas').addEventListener('focusout', () => resaltar(null));
    $('g-cruce').addEventListener('mouseleave', () => resaltar(null));
    function pendiente(M) {
      const n=puntos.length,W=Math.max(310,$('cr-pendiente').clientWidth),m=W<500,h=m?48:54,H=48+n*h;
      const nivelDoble=$('cr-nivel').value==='ambos';
      const x=m?116:Math.min(188,W*.33),X=W-x;
      const color=p=>p.d===0?'#737b85':p.d>0?AZUL:'#a51008';
      const y=i=>57+h*i;
      const texto=(t,x,y,fin=false,size=15,peso=400,fill='#1d1d1f')=>`<text x="${x}" y="${y}" text-anchor="${fin?'end':'start'}" font-size="${size}" font-weight="${peso}" fill="${fill}">${t}</text>`;
      const cab=texto(M.nombre,x-12,17,true,15,600)+texto('Oyentes',X+12,17,false,15,600);
      const lineas=puntos.map(p=>`<path class="linea" data-clave="${clave(p)}" d="M${x} ${y(p.rM)} C${W*.46} ${y(p.rM)},${W*.54} ${y(p.rO)},${X} ${y(p.rO)}" stroke="${color(p)}"/>`).join('');
      const filas=puntos.map(p=>{
        const label=simple(p.sistema)+(nivelDoble?' · '+fmtK(p.kbps):'');
        return [true,false].map(izq=>{
          const Y=y(izq?p.rM:p.rO),xx=izq?x:X,tx=izq?x-12:X+12;
          const valor=izq?fmt(p.x,metrica()==='stoi'?3:2):fmt(p.y,1)+(p.ci==null?'':' ± '+fmt(p.ci,1));
          return `<g class="fila" data-clave="${clave(p)}"><circle cx="${xx}" cy="${Y}" r="3" fill="${color(p)}"/>
           ${texto(label,tx,Y-2,izq,m&&nivelDoble&&p.sistema==='3c-post'?12:m?14:18,p.sistema==='3c'?600:500,p.sistema==='3c'?AZUL:'#1d1d1f')}
           ${texto(valor,tx,Y+15,izq,m?12:14,400,'#555e68')}</g>`;
        }).join('');
      }).join('');
      $('cr-pendiente').innerHTML=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Orden por ${M.nombre} y por media MUSHRA">${cab+lineas+filas}</svg>`;
    }
    new ResizeObserver(()=>{if(puntos.length>=3) pendiente(D.metricas[metrica()]);}).observe($('cr-pendiente'));
    function metrica() { return $('cr-metrica').value; }
    function dibujar() {
      var voz = $('cr-contenido').value === 'voz', conjunto = voz ? 'voz_es' : 'musica_fma', cat = voz ? 'voz' : 'musica', m = metrica(), M = D.metricas[m], nivel = $('cr-nivel').value;
      if (!R) { $('cr-extra').hidden=true; $('cr-detalle').hidden = true; $('cr-lectura').innerHTML = '<p>Sin conexión con los resultados de la prueba.</p>'; return; }
      puntos = [];
      D.cruce.forEach(function (f) { if (nivel !== 'ambos' && f.nivel !== nivel) return; var x = f[conjunto + '|' + m], c = cell(R, sis(f.sistema), f.nivel, cat); if (x == null || !c || c.mean == null) return; puntos.push({ x: x, y: c.mean, ci: c.ci, etiqueta: nombre(f.sistema) + ' ' + fmtK(f.kbps) + ' kbps', sistema: f.sistema, nivel: f.nivel, kbps: f.kbps, oyentes: c.listeners, color: COL[f.sistema] }); });
      var porM = puntos.slice().sort(function (a, b) { return M.mejor === 'bajo' ? a.x - b.x : b.x - a.x; }), porO = puntos.slice().sort(function (a, b) { return b.y - a.y; });
      puntos.forEach(function (p) { p.rM = porM.indexOf(p); p.rO = porO.indexOf(p); p.n = p.rO + 1; p.d = p.rM - p.rO; });
      foco = null;
      $('cr-tarjetas').classList.remove('foco');
      $('cr-pendiente').classList.remove('foco');
      $('cr-extra').hidden=puntos.length<3;
      if (puntos.length<3) {
        $('cr-detalle').hidden = true;
        $('cr-fichas').replaceChildren();
        $('cr-lectura').textContent = 'La comparación estará disponible cuando haya puntuaciones para al menos tres sistemas.';
        return;
      }
      $('cr-detalle').hidden = false;
      var xs = puntos.map(function (p) { return p.x; }), lo = Math.min.apply(null, xs), hi = Math.max.apply(null, xs), pad = M.log ? null : Math.max((hi - lo) * 0.1, 0.05);
      grafico('g-cruce', { type: 'scatter', data: { datasets: [{ data: puntos, numeros: true, pointRadius: 10, pointHoverRadius: 12, pointBackgroundColor: 'rgba(0,0,0,0)', pointBorderColor: 'rgba(0,0,0,0)', pointHoverBackgroundColor: 'rgba(0,0,0,0)', pointHoverBorderColor: 'rgba(0,0,0,0)' }] },
        options: { responsive: true, maintainAspectRatio: false, interaction:{mode:'puesto'}, onHover: function (e, els) { var k = els.length ? clave(puntos[els[0].index]) : null; if (k !== foco) { foco = k; ['cr-pendiente', 'cr-tarjetas'].forEach(function (id) { var el = $(id); el.classList.toggle('foco', !!k); el.querySelectorAll('[data-clave]').forEach(function (x) { x.classList.toggle('activo', x.dataset.clave === k); }); }); } },
          plugins: { legend: { display: false }, tooltip: { displayColors: false, callbacks: { title: function (it) { return it.length ? it[0].raw.n + '. ' + it[0].raw.etiqueta + ' (nivel ' + it[0].raw.nivel + ')' : ''; }, label: function (i) { var p = i.raw; return [' ' + M.nombre + ': ' + fmt(p.x, m === 'stoi' ? 3 : 2) + ' (puesto ' + (p.rM + 1) + ')', ' MUSHRA: ' + fmt(p.y, 0) + (p.ci != null ? ' ± ' + fmt(p.ci, 0) : '') + ' (puesto ' + (p.rO + 1) + ', ' + p.oyentes + ' oyentes)']; } } } },
          scales: { x: { type: M.log ? 'logarithmic' : 'linear', reverse: M.mejor === 'bajo', min: M.log ? lo / 1.15 : lo - pad, max: M.log ? hi * 1.15 : hi + pad, grid: { color: '#00285610' }, title: { display: true, text: M.nombre + ' · mejor →' }, ticks: { callback: function (v) { return fmtK(Math.round(v * 100) / 100); }, maxTicksLimit: 5 } }, y: { min: 0, max: 100, title: { display: true, text: 'MUSHRA · mejor →' }, grid: { color: '#00285610' } } } } });
      var rho = E.spearman(puntos.map(function (p) { return M.mejor === 'bajo' ? -p.x : p.x; }), puntos.map(function (p) { return p.y; }));
      var iguales = puntos.filter(function (p) { return p.d === 0; }).length, cerca = puntos.filter(function (p) { return Math.abs(p.d) <= 1; }).length, peor = puntos.slice().sort(function (a, b) { return Math.abs(b.d) - Math.abs(a.d); })[0];
      const grado=rho>=.8?'alto':rho>=.6?'moderado':'bajo';
      $('cr-fichas').innerHTML=`<b>Acuerdo ${grado}</b> · Spearman ρ = ${fmt(rho,2)}
        <div class="medidor"><i style="--pos:${50*(rho+1)}%"></i></div><small><span>−1</span><span>0</span><span>1</span></small>`;
      $('cr-lectura').textContent=M.nombre+' y los oyentes coinciden en '+iguales+' de '+puntos.length+' puestos';
      $('cr-pie').textContent='Fuente · '+D.conjuntos_nombres[conjunto]+' y escucha MUSHRA. '+cerca+' sistemas a un puesto o menos.'+(nivel==='ambos'?' Tasas en kbps junto al nombre.':'');
      $('cr-dispersion').textContent=peor.d?'La mayor diferencia es de '+Math.abs(peor.d)+(Math.abs(peor.d)===1?' puesto':' puestos')+' para '+peor.etiqueta:'Ambos órdenes coinciden por completo';
      $('g-cruce').setAttribute('aria-description',$('cr-dispersion').textContent);
      pendiente(M);
      var xsN = puntos.map(function (p) { return M.mejor === 'bajo' ? -p.x : p.x; }), nLo = Math.min.apply(null, xsN), nHi = Math.max.apply(null, xsN);
      $('cr-tarjetas').innerHTML = porO.map(function (p, i) { var wM = nHi > nLo ? 15 + 85 * ((M.mejor === 'bajo' ? -p.x : p.x) - nLo) / (nHi - nLo) : 100; return '<div class="tarjeta" tabindex="0" data-clave="' + clave(p) + '" style="--c:' + p.color + ';--base:' + (p.sistema==='3c'?AZUL:GRIS) + '"><span class="num">' + p.n + '</span><b>' + p.etiqueta + '</b>' +
        '<div class="barra"><span style="text-align:left;color:var(--gris)">' + M.nombre + '</span><i style="--w:' + wM + '%"></i><span>' + fmt(p.x, m === 'stoi' ? 3 : 2) + '</span></div>' +
        '<div class="barra"><span style="text-align:left;color:var(--gris)">oyentes</span><i style="--w:' + p.y + '%"></i><span>' + fmt(p.y, 0) + (p.ci != null ? ' ± ' + fmt(p.ci, 0) : '') + '</span></div>' +
        '<div class="puestos">métrica <em>#' + (p.rM + 1) + '</em> · oyentes <em>#' + (p.rO + 1) + '</em> · <span class="' + (p.d === 0 ? 'd-ok' : Math.abs(p.d) <= 1 ? 'd-neutro' : 'd-mal') + '">' + (p.d === 0 ? 'coinciden' : p.d > 0 ? 'los oyentes lo suben ' + p.d : 'los oyentes lo bajan ' + (-p.d)) + '</span></div></div>'; }).join('');
    }
    $('cr-contenido').addEventListener('change', function () { metricas(); dibujar(); });
    $('cr-metrica').addEventListener('change', dibujar);
    $('cr-nivel').addEventListener('change', dibujar);
    metricas(); dibujar();
    render.cruce.refrescar = dibujar;
  };

  /* ------------------------------------------------------------------ carga */
  function estadoCabecera() {
    var e = $('estado-convocatoria'); if (!R) { e.querySelector('b').textContent = 'Sin datos de la prueba'; return; }
    var abierta = R.study && R.study.status === 'active';
    e.classList.toggle('ok', abierta); e.classList.toggle('cerrada', R.study && R.study.status === 'closed');
    e.querySelector('b').textContent = abierta ? 'Convocatoria abierta' : R.study && R.study.status === 'closed' ? 'Convocatoria cerrada' : 'Prueba en preparación';
    e.querySelector('span').textContent = R.totals.complete ? R.totals.complete + (R.totals.complete === 1 ? ' sesión completa' : ' sesiones completas') : '';
  }
  let solicitud = 0;
  async function cargarResultados() {
    const turno = ++solicitud;
    try {
      const r = await fetch('/api/resultados?versions='+encodeURIComponent($('ver').value));
      if (!r.ok) throw Error('HTTP '+r.status);
      const datos = await r.json();
      if (turno !== solicitud) return;
      const cambio = R?.totals.complete !== datos.totals.complete;
      const nuevasMedias = JSON.stringify(R?.cells) !== JSON.stringify(datos.cells);
      R = datos;
      estadoCabecera();
      $('fragmentos').textContent = R.study?.count ?? '–';
      if (D && (cambio || nuevasMedias)) resumen();
      if (hecho.escucha) render.escucha();
      if (hecho.cruce && nuevasMedias) render.cruce.refrescar();
    } catch (error) {
      if (turno !== solicitud) return;
      $('estado').textContent = 'No se pudieron leer los resultados ('+error.message+').';
      if (!R) estadoCabecera();
    }
  }
  opciones($('cat'), [['todo','Voz y música'],['voz','Solo voz'],['musica','Solo música']], 'todo');
  opciones($('nivel'), [['ambos','Ambos'],['bajo','Bajo'],['alto','Alto']], 'ambos');
  $('ver').addEventListener('change', cargarResultados);
  $('cat').addEventListener('change', render.escucha);
  $('nivel').addEventListener('change',render.escucha);
  const refresh = Number(document.querySelector('meta[name="evaluacion-refresh"]').content);
  const primeraEscucha = cargarResultados();
  setInterval(cargarResultados,refresh*1000);
  Promise.all([fetch('/evaluacion/datos.json').then(r => r.json()),document.fonts.ready,primeraEscucha]).then(([datos]) => {
    document.body.classList.remove('cargando');
    D = datos;
    resumen();
    recorrido();
  }).catch(error => {
    document.body.classList.remove('cargando');
    $('fichas-resumen').hidden = true;
    const aviso = document.createElement('p');
    aviso.role = 'alert';
    aviso.textContent = 'No se pudieron cargar los datos de la evaluación ('+error.message+').';
    document.querySelector('.cuerpo').prepend(aviso);
  });
})();
