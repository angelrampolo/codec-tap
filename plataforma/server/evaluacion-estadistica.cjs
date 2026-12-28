/* Procedimiento estadístico de la evaluación objetiva (Sección 3.5 de la tesis), en JavaScript puro para que
   lo ejecuten por igual el navegador (página /evaluacion) y las pruebas en Node.
   - diferencias pareadas audio por audio, con signo positivo cuando gana el códec propio;
   - media e IC 95 % por bootstrap por grupos (hablante o clip), 10 000 remuestreos;
   - valor p por prueba de permutación de signos por grupos (exacta hasta 16 grupos, 10 000 sorteos después);
   - corrección de Holm–Bonferroni sobre los p de una misma métrica;
   - prueba de equivalencia TOST con margen ±δ (IC 90 % dentro del margen);
   - tasa equivalente: tasa que necesita una referencia para igualar una calidad dada, interpolando su curva
     en escala logarítmica de la tasa. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Estadistica = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function rng(seed) { // mulberry32: determinista, para que la página dé siempre el mismo resultado
    var a = seed >>> 0;
    return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function mean(v) { var s = 0; for (var i = 0; i < v.length; i++) s += v[i]; return v.length ? s / v.length : NaN; }
  function quantile(sorted, q) { var pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos); return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo); }
  function sd(v) { var m = mean(v), s = 0; for (var i = 0; i < v.length; i++) s += (v[i] - m) * (v[i] - m); return v.length > 1 ? Math.sqrt(s / (v.length - 1)) : NaN; }
  var T95 = [12.71, 4.30, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.20, 2.18, 2.16, 2.14, 2.13, 2.12, 2.11, 2.10, 2.09, 2.09, 2.08, 2.07, 2.07, 2.06, 2.06, 2.06, 2.05, 2.05, 2.05, 2.04];
  function tcrit(df) { return df < 1 ? NaN : df <= 30 ? T95[df - 1] : 1.96 + 0.3 / df; }
  /* Media e IC 95 % (t de Student por audio) de una lista de valores: es lo que dibujan las curvas. */
  function resumen(values) {
    var v = values.filter(function (x) { return x != null && isFinite(x); });
    var m = mean(v), e = v.length > 1 ? tcrit(v.length - 1) * sd(v) / Math.sqrt(v.length) : NaN;
    return { n: v.length, media: m, ic_bajo: m - e, ic_alto: m + e };
  }
  /* Diferencias pareadas: a = códec propio, b = referencia, ambos en el mismo orden de audios; mejor = 'alto' | 'bajo'. */
  function diferencias(a, b, grupos, mejor) {
    var d = [], g = [];
    for (var i = 0; i < a.length; i++) {
      if (a[i] == null || b[i] == null || !isFinite(a[i]) || !isFinite(b[i])) continue;
      d.push(mejor === 'bajo' ? b[i] - a[i] : a[i] - b[i]); g.push(grupos[i]);
    }
    return { d: d, g: g };
  }
  /* Agrupa las diferencias por grupo (media por grupo): la unidad que se remuestrea y cuyo signo se permuta. */
  function porGrupo(d, g) {
    var acc = {}, orden = [];
    for (var i = 0; i < d.length; i++) { if (!acc[g[i]]) { acc[g[i]] = []; orden.push(g[i]); } acc[g[i]].push(d[i]); }
    return orden.map(function (k) { return mean(acc[k]); });
  }
  function bootstrap(grupoMedias, B, seed) {
    var n = grupoMedias.length, rnd = rng(seed || 7), medias = new Array(B);
    for (var b = 0; b < B; b++) { var s = 0; for (var i = 0; i < n; i++) s += grupoMedias[Math.floor(rnd() * n)]; medias[b] = s / n; }
    medias.sort(function (x, y) { return x - y; });
    return { ic95: [quantile(medias, 0.025), quantile(medias, 0.975)], ic90: [quantile(medias, 0.05), quantile(medias, 0.95)] };
  }
  function permutacion(grupoMedias, B, seed) {
    var n = grupoMedias.length, obs = Math.abs(mean(grupoMedias)), extremos = 0, total;
    if (n <= 16) { // todas las 2^n combinaciones de signos
      total = 1 << n;
      for (var mask = 0; mask < total; mask++) { var s = 0; for (var i = 0; i < n; i++) s += (mask & (1 << i)) ? -grupoMedias[i] : grupoMedias[i]; if (Math.abs(s / n) >= obs - 1e-12) extremos++; }
      return { p: extremos / total, exacta: true, sorteos: total };
    }
    var rnd = rng(seed || 11); total = B;
    for (var b = 0; b < B; b++) { var t = 0; for (var j = 0; j < n; j++) t += rnd() < 0.5 ? -grupoMedias[j] : grupoMedias[j]; if (Math.abs(t / n) >= obs - 1e-12) extremos++; }
    return { p: (extremos + 1) / (total + 1), exacta: false, sorteos: total };
  }
  /* Holm–Bonferroni: recibe una lista de p y devuelve los p ajustados en el mismo orden. */
  function holm(ps) {
    var idx = ps.map(function (p, i) { return [p, i]; }).sort(function (a, b) { return a[0] - b[0]; });
    var m = ps.length, out = new Array(m), prev = 0;
    for (var k = 0; k < m; k++) { var adj = Math.min(1, Math.max(prev, (m - k) * idx[k][0])); out[idx[k][1]] = adj; prev = adj; }
    return out;
  }
  /* Una comparación completa. margen: número (δ) o '2%' (2 % de la media de los valores del códec propio). */
  function comparar(propio, referencia, grupos, mejor, margen, B) {
    B = B || 10000;
    var dif = diferencias(propio, referencia, grupos, mejor);
    if (dif.d.length < 2) return null;
    var gm = porGrupo(dif.d, dif.g), media = mean(dif.d), bs = bootstrap(gm, B, 7), perm = permutacion(gm, B, 11);
    var delta = typeof margen === 'string' && /%$/.test(margen) ? parseFloat(margen) / 100 * Math.abs(mean(propio.filter(function (x) { return x != null; }))) : Number(margen);
    var gana = 0; for (var i = 0; i < dif.d.length; i++) if (dif.d[i] > 0) gana++;
    return { n: dif.d.length, grupos: gm.length, media: media, mediaGrupos: mean(gm), ic95: bs.ic95, ic90: bs.ic90, p: perm.p, exacta: perm.exacta, sorteos: perm.sorteos,
      delta: delta, equivalente: bs.ic90[0] > -delta && bs.ic90[1] < delta, gana: gana / dif.d.length, diferencias: dif.d };
  }
  function veredicto(c, pHolm) {
    if (!c) return null;
    if (pHolm < 0.05) return c.media > 0 ? 'propio' : 'referencia';
    return c.equivalente ? 'equivalentes' : 'no concluyente';
  }
  /* Tasa (kbps) a la que la curva {kbps, media} de una referencia alcanza la calidad objetivo; mejor = 'alto' | 'bajo'.
     Interpola linealmente en log2(kbps); devuelve {kbps} o {fuera:'menor'|'mayor'} si no la alcanza dentro de sus tasas. */
  function tasaEquivalente(curva, objetivo, mejor) {
    var pts = curva.slice().sort(function (a, b) { return a.kbps - b.kbps; });
    var alcanza = function (v) { return mejor === 'bajo' ? v <= objetivo : v >= objetivo; };
    if (!pts.length) return null;
    if (alcanza(pts[0].media)) return { fuera: 'menor', kbps: pts[0].kbps };
    for (var i = 1; i < pts.length; i++) {
      if (alcanza(pts[i].media)) {
        var a = pts[i - 1], b = pts[i], f = (objetivo - a.media) / (b.media - a.media);
        return { kbps: Math.pow(2, Math.log2(a.kbps) + f * (Math.log2(b.kbps) - Math.log2(a.kbps))) };
      }
    }
    return { fuera: 'mayor', kbps: pts[pts.length - 1].kbps };
  }
  function spearman(x, y) {
    var n = x.length; if (n < 3) return NaN;
    var rank = function (v) { var idx = v.map(function (a, i) { return [a, i]; }).sort(function (a, b) { return a[0] - b[0]; }), r = new Array(n); for (var i = 0; i < n; i++) r[idx[i][1]] = i + 1; return r; };
    var rx = rank(x), ry = rank(y), s = 0; for (var i = 0; i < n; i++) s += (rx[i] - ry[i]) * (rx[i] - ry[i]);
    return 1 - 6 * s / (n * (n * n - 1));
  }
  return { rng: rng, mean: mean, sd: sd, resumen: resumen, diferencias: diferencias, porGrupo: porGrupo, bootstrap: bootstrap, permutacion: permutacion, holm: holm, comparar: comparar, veredicto: veredicto, tasaEquivalente: tasaEquivalente, spearman: spearman };
});
