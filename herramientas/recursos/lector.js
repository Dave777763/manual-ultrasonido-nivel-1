/* Lector en voz alta con voces neuronales (servidor local edge-tts) y respaldo Web Speech API.
   - Lee el capítulo bloque por bloque (títulos, párrafos, listas, pies de figura, tablas, fórmulas).
   - Voces neuronales naturales en español con caché, precarga de los siguientes párrafos y pausa/reanudación exacta.
   - Normalización de pronunciación técnica (unidades, fórmulas, números romanos, abreviaturas) manteniendo el resaltado palabra por palabra.
   - Respaldo automático a Web Speech API si se abre el HTML directamente sin servidor local. */
(function () {
  'use strict';
  var d = document, synth = window.speechSynthesis;
  var articulo = d.querySelector('main article');
  var btnAbrir = d.getElementById('btn-escuchar');
  if (!articulo || !btnAbrir) return;

  var tieneWebSpeech = !!(synth && window.SpeechSynthesisUtterance);

  /* ------------------------------------------------------------ bloques */
  var SEL = 'h1,h2,h3,h4,h5,h6,p,li,dt,dd,figcaption,caption,tr,.formula,blockquote';
  var OMITIR = '.pag,script,style,img,.lector-barra';

  function esBloqueCand(el) { return el.nodeType === 1 && el.matches(SEL); }
  function esTituloEl(el) { return /^H[1-6]$/.test(el.tagName); }

  // segmentos de texto de un bloque: [{n: nodoTexto|null, i: inicio, f: fin}]
  function segmentos(bloque) {
    var segs = [], texto = '';
    function agrega(t, nodo) {
      if (!t) return;
      segs.push({ n: nodo, i: texto.length, f: texto.length + t.length });
      texto += t;
    }
    function recorre(nodo) {
      for (var c = nodo.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) { agrega(c.nodeValue.replace(/\s+/g, ' '), c); continue; }
        if (c.nodeType !== 1) continue;
        if (c.matches(OMITIR)) continue;
        if (c.tagName === 'MJX-CONTAINER') { agrega(' ' + leerFormula(c) + ' ', null); continue; }
        if (esBloqueCand(c) && c !== bloque) continue;
        if (c.tagName === 'TD' || c.tagName === 'TH') {
          if (texto.trim()) agrega('; ', null);
          if (/^[\s—–\-]*$/.test(c.textContent) && c.textContent.trim()) agrega('sin dato', null);
          else recorre(c);
          continue;
        }
        if (c.tagName === 'BR') { agrega(' ', null); continue; }
        recorre(c);
      }
    }
    recorre(bloque);
    return { segs: segs, texto: texto };
  }

  var SIMB = {
    '=': ' igual a ', '+': ' más ', '−': ' menos ', '×': ' por ', '·': ' por ', '/': ' entre ',
    'λ': ' lambda ', 'θ': ' teta ', 'α': ' alfa ', 'β': ' beta ', 'ρ': ' ro ', 'φ': ' fi ', 'Δ': ' delta ',
    'µ': ' micro ', 'μ': ' micro ', '√': ' raíz de ', '≈': ' aproximadamente ', '°': ' grados ', '%': ' por ciento ',
    '±': ' más menos ', '≤': ' menor o igual que ', '≥': ' mayor o igual que '
  };

  function mathTexto(n) {
    if (n.nodeType === 3) return n.nodeValue;
    if (n.nodeType !== 1) return '';
    var h = Array.prototype.slice.call(n.children), tag = n.localName;
    function t(i) { return h[i] ? mathTexto(h[i]) : ''; }
    function todo() { return h.length ? h.map(mathTexto).join(' ') : n.textContent; }
    switch (tag) {
      case 'mfrac': return ' ' + t(0) + ' , entre , ' + t(1) + ' ';
      case 'msqrt': return ' raíz cuadrada de ' + todo() + ' , ';
      case 'mroot': return ' raíz ' + t(1) + ' de ' + t(0) + ' , ';
      case 'msup':
        var e = t(1).trim();
        return ' ' + t(0) + (e === '2' ? ' al cuadrado ' : e === '3' ? ' al cubo ' : ' elevado a ' + e + ' , ');
      case 'msub': return ' ' + t(0) + ' ' + t(1) + ' ';
      case 'msubsup': return ' ' + t(0) + ' ' + t(1) + ' elevado a ' + t(2) + ' ';
      case 'mtext': case 'mi': case 'mn': case 'mo': return ' ' + n.textContent + ' ';
      default: return todo();
    }
  }

  function leerFormula(mjx) {
    var mml = mjx.querySelector('mjx-assistive-mml math') || mjx.querySelector('mjx-assistive-mml');
    var t = mml ? mathTexto(mml) : '';
    t = t.replace(/[\u2061-\u2064]/g, ' ')
         .replace(/\barcsen\b/g, 'arco seno de')
         .replace(/\bantilog\b/g, 'antilogaritmo de')
         .replace(/\blog\b/g, 'logaritmo')
         .replace(/\bsen\b/g, 'seno de')
         .replace(/\bcos\b/g, 'coseno de')
         .replace(/\btan\b/g, 'tangente de')
         .replace(/[=+−×·\/λθαβρφΔµμ√≈°%±≤≥]/g, function (s) { return SIMB[s] || s; })
         .replace(/\(\s*/g, ' ').replace(/\s*\)/g, ' ').replace(/\s+,/g, ',').replace(/,\s*,/g, ',');
    return t.replace(/\s+/g, ' ').trim() || 'fórmula';
  }

  /* ------------------------------------------------------------ normalización hablada con mapa al texto original */
  var ROMANOS = { i: '1', ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10' };

  var REGLAS_HABLA = [
    // unidades compuestas primero
    [/gr\/cm²\s*[µμ]seg\b/gi, function () { return 'gramos por centímetro cuadrado microsegundo'; }],
    [/pulg\/[µμ]seg\b/gi, function () { return 'pulgadas por microsegundo'; }],
    [/cm\/[µμ]seg\b/gi, function () { return 'centímetros por microsegundo'; }],
    [/km\/seg\b/gi, function () { return 'kilómetros por segundo'; }],
    [/cm\/seg\b/gi, function () { return 'centímetros por segundo'; }],
    [/mm\/seg\b/gi, function () { return 'milímetros por segundo'; }],
    [/\bm\/seg\b/gi, function () { return 'metros por segundo'; }],
    [/\bm\/s\b/g, function () { return 'metros por segundo'; }],
    [/\bc\/seg\b/gi, function () { return 'ciclos por segundo'; }],
    [/pulsos\/seg\b/gi, function () { return 'pulsos por segundo'; }],
    [/\bcm²/gi, function () { return 'centímetros cuadrados'; }],
    [/\bmm²/gi, function () { return 'milímetros cuadrados'; }],
    [/\bm²/gi, function () { return 'metros cuadrados'; }],
    [/\bpulg²/gi, function () { return 'pulgadas cuadradas'; }],
    [/[µμ]seg\b/gi, function () { return 'microsegundos'; }],
    [/[µμ]s\b/g, function () { return 'microsegundos'; }],
    // unidades y símbolos frecuentes
    [/\bMHz\b/g, function () { return 'megahertz'; }],
    [/\bkHz\b/g, function () { return 'kilohertz'; }],
    [/\bHz\b/g, function () { return 'hertz'; }],
    [/\bdB\b/g, function () { return 'decibeles'; }],
    [/\bmm\b/g, function () { return 'milímetros'; }],
    [/\bcm\b/g, function () { return 'centímetros'; }],
    [/\bpulg\./gi, function () { return 'pulgadas'; }],
    [/\bpulg\b/gi, function () { return 'pulgadas'; }],
    [/\bNo\.(?=\s*\d)/g, function () { return 'número'; }],
    [/\bFig\./g, function () { return 'figura'; }],
    [/\bpágs\./gi, function () { return 'páginas'; }],
    [/\bpág\./gi, function () { return 'página'; }],
    [/\betc\./gi, function () { return 'etcétera'; }],
    [/\bp\.\s*ej\./gi, function () { return 'por ejemplo'; }],
    [/\bs\.a\.\s*de\s*c\.v\./gi, function () { return 'sociedad anónima de capital variable'; }],
    [/°C\b/g, function () { return ' grados Celsius'; }],
    [/°F\b/g, function () { return ' grados Fahrenheit'; }],
    [/°/g, function () { return ' grados'; }],
    [/±/g, function () { return ' más menos '; }],
    [/≤/g, function () { return ' menor o igual que '; }],
    [/≥/g, function () { return ' mayor o igual que '; }],
    [/≈/g, function () { return ' aproximadamente '; }],
    [/×/g, function () { return ' por '; }],
    [/\s[—–]\s/g, function () { return ', '; }]
  ];

  function aplicarRegla(piezas, re, fn) {
    var out = [];
    for (var i = 0; i < piezas.length; i++) {
      var p = piezas[i];
      if (!p.orig) { out.push(p); continue; }
      re.lastIndex = 0;
      var m, prev = 0;
      while ((m = re.exec(p.s)) !== null) {
        if (m[0].length === 0) { re.lastIndex++; continue; }
        if (m.index > prev) {
          out.push({ a: p.a + prev, b: p.a + m.index, s: p.s.slice(prev, m.index), orig: true });
        }
        var rep = fn.apply(null, m);
        out.push({ a: p.a + m.index, b: p.a + m.index + m[0].length, s: rep, orig: false });
        prev = m.index + m[0].length;
        if (!re.global) break;
      }
      if (prev < p.s.length) {
        out.push({ a: p.a + prev, b: p.b, s: p.s.slice(prev), orig: true });
      }
    }
    return out;
  }

  function prepararHablado(texto, esTitulo) {
    var piezas = [{ a: 0, b: texto.length, s: texto, orig: true }];
    if (esTitulo) {
      piezas = aplicarRegla(piezas, /^(\s*)(i|ii|iii|iv|v|vi|vii|viii|ix|x)\.\s+/i, function (_, esp, rom) {
        var n = ROMANOS[rom.toLowerCase()];
        return n ? esp + n + '. ' : _;
      });
    }
    for (var i = 0; i < REGLAS_HABLA.length; i++) {
      piezas = aplicarRegla(piezas, REGLAS_HABLA[i][0], REGLAS_HABLA[i][1]);
    }
    var hablado = '';
    for (var j = 0; j < piezas.length; j++) {
      piezas[j].hi = hablado.length;
      hablado += piezas[j].s;
      piezas[j].hf = hablado.length;
    }
    return { texto: hablado, piezas: piezas };
  }

  function mapearHabladoAOrig(prep, hIni, hFin) {
    var oIni = -1, oFin = -1;
    var piezas = prep.piezas;
    for (var i = 0; i < piezas.length; i++) {
      var p = piezas[i];
      if (p.hf <= hIni || p.hi >= hFin) continue;
      var a, b;
      if (p.orig) {
        a = p.a + Math.max(0, hIni - p.hi);
        b = p.a + Math.min(p.s.length, hFin - p.hi);
      } else {
        a = p.a;
        b = p.b;
      }
      if (oIni < 0 || a < oIni) oIni = a;
      if (b > oFin) oFin = b;
    }
    return oIni >= 0 ? [oIni, Math.max(oIni + 1, oFin)] : null;
  }

  var bloques = [];
  function preparar() {
    bloques = Array.prototype.filter.call(articulo.querySelectorAll(SEL), function (el) {
      if (el.closest('.lector-barra')) return false;
      return segmentos(el).texto.replace(/[\s;,.]/g, '').length > 0;
    });
  }

  function datosBloque(el) {
    var seg = segmentos(el);
    var prep = prepararHablado(seg.texto, esTituloEl(el));
    return { seg: seg, prep: prep };
  }

  /* ------------------------------------------------------------ motor y voces */
  var modo = 'web'; // 'neural' | 'web'
  var vocesNeurales = [];
  var vocesWeb = [];
  var neuralProbado = false;
  var avisoFallback = '';

  var MUJER = /sabina|helena|laura|dalia|elvira|paloma|elena|m[oó]nica|paulina|marisol|luc[ií]a|lupe|pen[eé]lope|conchita|ximena|abril|irene|in[eé]s|larissa|camila|salom[eé]|catalina|valentina|francisca|renata|beatriz|candela|nuria|sara|estrella|triana|vera|carlota|marta|andrea|yolanda|teresa|isabel|female|mujer|femenin|google espa/i;
  var HOMBRE = /ra[uú]l|pablo|[aá]lvaro|jorge|diego|carlos|juan|jos[eé]|gerardo|liberto|cecilio|luciano|pelayo|sa[uú]l|tom[aá]s|arnau|dar[ií]o|emilio|gonzalo|alonso|andr[eé]s|lorenzo|yago|rodrigo|mateo|alberto|enrique|ricardo|eduardo|federico|manuel|sergio|\bmale\b|hombre|masculin/i;

  function generoWeb(v) {
    var n = v.name;
    if (/female|mujer|femenin/i.test(n)) return 'f';
    if (HOMBRE.test(n)) return 'm';
    if (MUJER.test(n)) return 'f';
    return '?';
  }
  function puntajeWeb(v) {
    var s = 0, n = v.name;
    if (/natural|online|neural/i.test(n)) s += 25;
    if (/google/i.test(n)) s += 10;
    if (/desktop|sabina|raul|helena/i.test(n) && !/natural|online|neural/i.test(n)) s -= 8;
    if (/es[-_]MX/i.test(v.lang)) s += 5;
    else if (/es[-_](US|419|CO|AR)/i.test(v.lang)) s += 4;
    else if (/es[-_]ES/i.test(v.lang)) s += 2;
    return s;
  }

  /* ------------------------------------------------------------ interfaz */
  var barra = d.createElement('div');
  barra.className = 'lector-barra';
  barra.hidden = true;
  barra.setAttribute('role', 'region');
  barra.setAttribute('aria-label', 'Lectura en voz alta');
  barra.innerHTML =
    '<div class="lb-grupo">' +
      '<button type="button" data-acc="ant" title="Párrafo anterior" aria-label="Párrafo anterior">&#9198;</button>' +
      '<button type="button" data-acc="play" class="lb-play" title="Reproducir" aria-label="Reproducir">&#9654;</button>' +
      '<button type="button" data-acc="stop" title="Detener" aria-label="Detener">&#9209;</button>' +
      '<button type="button" data-acc="sig" title="Párrafo siguiente" aria-label="Párrafo siguiente">&#9197;</button>' +
    '</div>' +
    '<label class="lb-grupo lb-vel">Velocidad <input type="range" min="0.5" max="2" step="0.1" value="1" aria-label="Velocidad de lectura"> <output>1.0×</output></label>' +
    '<div class="lb-grupo lb-voz">' +
      '<span>Voz</span>' +
      '<button type="button" data-gen="f" class="lb-gen">Mujer</button>' +
      '<button type="button" data-gen="m" class="lb-gen">Hombre</button>' +
      '<select aria-label="Elegir voz"></select>' +
      '<span class="lb-motor" title="Motor de voz activo"></span>' +
    '</div>' +
    '<span class="lb-estado" aria-live="polite"></span>' +
    '<button type="button" data-acc="cerrar" class="lb-cerrar" title="Cerrar" aria-label="Cerrar lector">&#10005;</button>';
  d.body.appendChild(barra);

  var bPlay = barra.querySelector('.lb-play');
  var rango = barra.querySelector('input[type=range]');
  var salida = barra.querySelector('output');
  var sel = barra.querySelector('select');
  var motorBadge = barra.querySelector('.lb-motor');
  var estado = barra.querySelector('.lb-estado');
  var bGen = { f: barra.querySelector('[data-gen=f]'), m: barra.querySelector('[data-gen=m]') };

  var pref = {};
  try { pref = JSON.parse(localStorage.getItem('lector') || '{}'); } catch (e) { pref = {}; }
  function guardar() { try { localStorage.setItem('lector', JSON.stringify(pref)); } catch (e) {} }
  rango.value = pref.vel || 1;
  salida.textContent = Number(rango.value).toFixed(1) + '×';

  function actualizarBadge() {
    if (modo === 'neural') {
      motorBadge.textContent = 'Neuronal';
      motorBadge.className = 'lb-motor lb-motor-neural';
      motorBadge.title = 'Voz neuronal de alta naturalidad (edge-tts)';
    } else {
      motorBadge.textContent = 'Navegador';
      motorBadge.className = 'lb-motor lb-motor-web';
      motorBadge.title = 'Voz del navegador. Abre con «Abrir Manual.bat» para activar las voces neuronales.';
    }
  }

  function vozNeuralActual() {
    for (var i = 0; i < vocesNeurales.length; i++) if (vocesNeurales[i].id === sel.value) return vocesNeurales[i];
    return vocesNeurales[0] || null;
  }
  function vozWebActual() {
    for (var i = 0; i < vocesWeb.length; i++) if (vocesWeb[i].voiceURI === sel.value) return vocesWeb[i];
    return vocesWeb[0] || null;
  }

  function pintarVoces() {
    var et = { f: 'Mujer', m: 'Hombre', '?': 'Voz' };
    sel.innerHTML = '';
    actualizarBadge();

    if (modo === 'neural') {
      vocesNeurales.forEach(function (v) {
        var o = d.createElement('option');
        o.value = v.id;
        o.textContent = et[v.genero] + ' · ' + v.nombre + ' (' + v.pais + ')';
        sel.appendChild(o);
      });
      ['f', 'm'].forEach(function (g) {
        var hay = vocesNeurales.some(function (v) { return v.genero === g; });
        bGen[g].disabled = !hay;
        bGen[g].title = '';
      });
      if (pref.vozNeural && vocesNeurales.some(function (v) { return v.id === pref.vozNeural; })) {
        sel.value = pref.vozNeural;
      } else if (vocesNeurales.length) {
        elegirGenero(pref.gen || 'f', true);
      }
      marcarGenero();
      if (!estado.innerHTML && avisoFallback) estado.textContent = '';
      avisoFallback = '';
      return;
    }

    // modo Web Speech API
    vocesWeb.forEach(function (v) {
      var o = d.createElement('option');
      o.value = v.voiceURI;
      o.textContent = et[generoWeb(v)] + ' · ' + v.name.replace(/^Microsoft\s+/, '').replace(/\s*-\s*Spanish.*$/i, '') + ' (' + v.lang + ')';
      sel.appendChild(o);
    });
    ['f', 'm'].forEach(function (g) {
      var hay = vocesWeb.some(function (v) { return generoWeb(v) === g; });
      bGen[g].disabled = !hay;
      bGen[g].title = hay ? '' : 'No hay voz de ' + (g === 'f' ? 'mujer' : 'hombre') + ' en español instalada en este equipo';
    });
    var guardada = pref.vozWeb || pref.voz;
    if (guardada && vocesWeb.some(function (v) { return v.voiceURI === guardada; })) sel.value = guardada;
    else if (vocesWeb.length) elegirGenero(pref.gen || 'f', true);
    marcarGenero();
    if (location.protocol === 'file:' && !estado.textContent) {
      avisoFallback = 'Abre «Abrir Manual.bat» para voces neuronales';
      estado.textContent = avisoFallback;
    }
  }

  function elegirGenero(g, silencioso) {
    if (modo === 'neural') {
      var vn = vocesNeurales.filter(function (x) { return x.genero === g; })[0];
      if (!vn) return;
      sel.value = vn.id;
      pref.vozNeural = vn.id; pref.gen = g; guardar();
      marcarGenero();
      if (!silencioso) reiniciarBloqueActual();
      return;
    }
    var vw = vocesWeb.filter(function (x) { return generoWeb(x) === g; })[0];
    if (!vw) return;
    sel.value = vw.voiceURI;
    pref.vozWeb = vw.voiceURI; pref.voz = vw.voiceURI; pref.gen = g; guardar();
    marcarGenero();
    if (!silencioso) reiniciarBloqueActual();
  }

  function marcarGenero() {
    var g = '';
    if (modo === 'neural') {
      var vn = vozNeuralActual();
      g = vn ? vn.genero : '';
    } else {
      var vw = vozWebActual();
      g = vw ? generoWeb(vw) : '';
    }
    bGen.f.classList.toggle('activo', g === 'f');
    bGen.m.classList.toggle('activo', g === 'm');
  }

  function cargarVocesWeb() {
    if (!tieneWebSpeech) return;
    var todas = synth.getVoices();
    vocesWeb = todas.filter(function (v) { return /^es\b|^es[-_]/i.test(v.lang); });
    if (!vocesWeb.length) vocesWeb = todas.slice();
    vocesWeb.sort(function (a, b) { return puntajeWeb(b) - puntajeWeb(a); });
    if (modo === 'web') pintarVoces();
  }

  var promesaDeteccion = null;
  function detectarNeural() {
    if (promesaDeteccion) return promesaDeteccion;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') {
      neuralProbado = true;
      if (!tieneWebSpeech) {
        btnAbrir.title = 'Este navegador no permite la lectura en voz alta sin el servidor local';
        btnAbrir.disabled = true;
      }
      promesaDeteccion = Promise.resolve(false);
      return promesaDeteccion;
    }
    var ctrl = window.AbortController ? new AbortController() : null;
    var tId = ctrl ? setTimeout(function () { ctrl.abort(); }, 1800) : null;
    promesaDeteccion = fetch('/api/tts/voces', {
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (data) {
      if (tId) clearTimeout(tId);
      neuralProbado = true;
      if (data && data.ok && data.voces && data.voces.length) {
        vocesNeurales = data.voces;
        modo = 'neural';
        btnAbrir.disabled = false;
        pintarVoces();
        return true;
      }
      return false;
    }).catch(function () {
      if (tId) clearTimeout(tId);
      neuralProbado = true;
      if (!tieneWebSpeech) {
        btnAbrir.title = 'Este navegador no permite la lectura en voz alta';
        btnAbrir.disabled = true;
      } else {
        pintarVoces();
      }
      return false;
    });
    return promesaDeteccion;
  }

  /* ------------------------------------------------------------ resaltado */
  var resalta = (window.CSS && CSS.highlights && window.Highlight) ? new Highlight() : null;
  if (resalta) CSS.highlights.set('lector-palabra', resalta);
  var segsAct = null, prepAct = null;

  function marcarBloque(el) {
    var prev = articulo.querySelector('.lector-actual');
    if (prev && prev !== el) prev.classList.remove('lector-actual');
    if (!el) return;
    el.classList.add('lector-actual');
    var r = el.getBoundingClientRect(), alto = window.innerHeight;
    if (r.top < 70 || r.bottom > alto - barra.offsetHeight - 20) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }

  function marcarPalabra(ini, largo) {
    if (!resalta || !segsAct) return;
    resalta.clear();
    var fin = ini + Math.max(1, largo);
    segsAct.segs.forEach(function (s) {
      if (!s.n || s.f <= ini || s.i >= fin) return;
      var a = Math.max(ini, s.i) - s.i, b = Math.min(fin, s.f) - s.i;
      var real = mapaReal(s.n.nodeValue, a, b);
      try {
        var rg = d.createRange();
        rg.setStart(s.n, real[0]); rg.setEnd(s.n, real[1]);
        resalta.add(rg);
      } catch (e) {}
    });
  }

  function mapaReal(orig, a, b) {
    var k = 0, ra = -1, rb = orig.length, prevEsp = false;
    for (var i = 0; i < orig.length; i++) {
      var esp = /\s/.test(orig[i]);
      if (esp && prevEsp) continue;
      if (k === a && ra < 0) ra = i;
      if (k === b) { rb = i; break; }
      k++; prevEsp = esp;
    }
    return [ra < 0 ? 0 : ra, rb];
  }

  function normPalabra(s) {
    return (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  // alinea las marcas de tiempo de edge-tts con rangos exactos en segsAct.texto
  function alinearMarcas(marcas, prep) {
    if (!marcas || !marcas.length) return [];
    var hablado = prep.texto;
    var habladoNorm = normPalabra(hablado);
    // mapa de índice en habladoNorm a índice en hablado (para acentos compuestos)
    var normAOrig = [];
    for (var i = 0; i < hablado.length; i++) {
      var n = normPalabra(hablado[i]);
      for (var k = 0; k < n.length; k++) normAOrig.push(i);
    }
    normAOrig.push(hablado.length);

    var cursor = 0;
    var alineadas = [];
    for (var m = 0; m < marcas.length; m++) {
      var mk = marcas[m];
      var w = normPalabra(mk.w).trim();
      var posEnNorm = -1;
      if (w) {
        var limite = Math.min(habladoNorm.length, cursor + 140);
        posEnNorm = habladoNorm.indexOf(w, cursor);
        if (posEnNorm < 0 || posEnNorm > limite) {
          // intentar solo caracteres alfanuméricos de la palabra
          var wLimpia = w.replace(/[^a-z0-9]/g, '');
          if (wLimpia) {
            var p2 = habladoNorm.indexOf(wLimpia, cursor);
            if (p2 >= 0 && p2 <= limite) { posEnNorm = p2; w = wLimpia; }
            else posEnNorm = -1;
          } else {
            posEnNorm = -1;
          }
        }
      }
      if (posEnNorm >= 0) {
        var hIni = normAOrig[posEnNorm];
        var hFin = normAOrig[Math.min(normAOrig.length - 1, posEnNorm + w.length)];
        cursor = posEnNorm + w.length;
        var rangoOrig = mapearHabladoAOrig(prep, hIni, Math.max(hIni + 1, hFin));
        if (rangoOrig) {
          alineadas.push({ t: mk.t, d: mk.d, a: rangoOrig[0], b: rangoOrig[1] });
        }
      }
    }
    return alineadas;
  }

  /* ------------------------------------------------------------ caché y precarga neural */
  var cacheMem = {};
  var ordenCache = [];
  var MAX_CACHE = 45;

  function pedirAudioNeural(texto, vozId) {
    var clave = vozId + '|' + texto;
    if (cacheMem[clave]) return cacheMem[clave];
    var prom = fetch('/api/tts/sintetizar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texto: texto, voz: vozId })
    }).then(function (r) {
      return r.json().then(function (data) {
        if (!r.ok || !data.ok) throw new Error((data && data.error) || ('HTTP ' + r.status));
        return data;
      });
    }).catch(function (err) {
      delete cacheMem[clave];
      throw err;
    });
    cacheMem[clave] = prom;
    ordenCache.push(clave);
    if (ordenCache.length > MAX_CACHE) {
      var vieja = ordenCache.shift();
      delete cacheMem[vieja];
    }
    return prom;
  }

  function precargarSiguientes(desdeIdx, vozId) {
    for (var k = 1; k <= 2; k++) {
      var j = desdeIdx + k;
      if (j >= bloques.length) break;
      var db = datosBloque(bloques[j]);
      var txt = db.prep.texto.trim();
      if (txt) pedirAudioNeural(txt, vozId).catch(function () {});
    }
  }

  /* ------------------------------------------------------------ reproducción */
  var idx = -1, pos = 0, leyendo = false, gen = 0, trozoFin = 0;
  var audio = new Audio();
  audio.preload = 'auto';
  var audioListoBloque = -1;
  var audioListoVoz = '';
  var marcasAct = [];
  var ultimaMarca = -1;
  var rafId = 0;

  function aplicarVelocidadAudio() {
    var v = Number(rango.value);
    audio.playbackRate = v;
    if ('preservesPitch' in audio) audio.preservesPitch = true;
    else if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = true;
  }

  function detenerSync() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  }

  function bucleSync(mio) {
    if (mio !== gen || !leyendo) { rafId = 0; return; }
    var t = audio.currentTime;
    if (marcasAct.length) {
      var encontrada = -1;
      for (var i = 0; i < marcasAct.length; i++) {
        if (marcasAct[i].t <= t + 0.03) encontrada = i;
        else break;
      }
      if (encontrada >= 0 && encontrada !== ultimaMarca) {
        ultimaMarca = encontrada;
        var mk = marcasAct[encontrada];
        marcarPalabra(mk.a, mk.b - mk.a);
      }
    }
    rafId = requestAnimationFrame(function () { bucleSync(mio); });
  }

  function limpiarAudio() {
    detenerSync();
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
    audioListoBloque = -1;
    audioListoVoz = '';
    marcasAct = [];
    ultimaMarca = -1;
  }

  function hablarNeural() {
    if (tieneWebSpeech) synth.cancel();
    var mio = ++gen;
    if (idx < 0 || idx >= bloques.length) { terminar(); return; }
    var el = bloques[idx];
    var db = datosBloque(el);
    segsAct = db.seg;
    prepAct = db.prep;
    var txt = prepAct.texto.trim();
    if (!txt) { idx++; pos = 0; hablar(); return; }

    var v = vozNeuralActual();
    var vozId = v ? v.id : 'es-MX-DaliaNeural';
    marcarBloque(el);

    // si pausamos este mismo bloque y misma voz, reanudar desde el punto exacto
    if (audioListoBloque === idx && audioListoVoz === vozId && audio.src && !audio.ended) {
      estado.textContent = '';
      aplicarVelocidadAudio();
      audio.onended = function () {
        if (mio !== gen) return;
        detenerSync();
        if (resalta) resalta.clear();
        audioListoBloque = -1;
        idx++; pos = 0;
        if (leyendo) hablar();
      };
      audio.play().then(function () {
        if (mio !== gen) return;
        bucleSync(mio);
        precargarSiguientes(idx, vozId);
      }).catch(function (err) {
        if (mio !== gen) return;
        if (err && err.name === 'NotAllowedError') {
          estado.textContent = 'Haz clic en ▶ para iniciar el audio';
          pausar();
        }
      });
      return;
    }

    limpiarAudio();
    if (resalta) resalta.clear();
    var timerCargando = setTimeout(function () {
      if (mio === gen && leyendo) estado.textContent = 'Preparando voz…';
    }, 220);

    pedirAudioNeural(txt, vozId).then(function (data) {
      clearTimeout(timerCargando);
      if (mio !== gen || !leyendo) return;
      estado.textContent = '';
      marcasAct = alinearMarcas(data.marcas, prepAct);
      ultimaMarca = -1;
      audioListoBloque = idx;
      audioListoVoz = vozId;
      audio.src = data.audio;
      audio.currentTime = 0;
      aplicarVelocidadAudio();

      audio.onended = function () {
        if (mio !== gen) return;
        detenerSync();
        if (resalta) resalta.clear();
        audioListoBloque = -1;
        idx++; pos = 0;
        if (leyendo) hablar();
      };
      audio.onerror = function () {
        if (mio !== gen) return;
        detenerSync();
        audioListoBloque = -1;
        if (tieneWebSpeech) {
          estado.textContent = 'Error de audio: usando voz del navegador';
          hablarWeb();
        } else {
          estado.textContent = 'Error al reproducir el audio';
          pausar();
        }
      };

      precargarSiguientes(idx, vozId);
      return audio.play().then(function () {
        if (mio !== gen) return;
        bucleSync(mio);
      });
    }).catch(function (err) {
      clearTimeout(timerCargando);
      if (mio !== gen || !leyendo) return;
      if (err && err.name === 'NotAllowedError') {
        estado.textContent = 'Haz clic en ▶ para iniciar el audio';
        pausar();
        return;
      }
      // si falló el servicio neural (p. ej. sin internet), continuar con voz del navegador
      if (tieneWebSpeech) {
        estado.textContent = 'Sin conexión para voz neuronal · usando navegador';
        hablarWeb();
      } else {
        estado.textContent = 'Error de voz neuronal: ' + (err && err.message ? err.message : 'sin conexión');
        pausar();
      }
    });
  }

  // límite del siguiente trozo para Web Speech API: hasta fin de oración, max ~240 caracteres
  function finDeTrozo(t, desde) {
    if (t.length - desde <= 260) return t.length;
    var lim = desde + 240, m, re = /[.;:!?]\s/g, mejor = -1;
    re.lastIndex = desde + 40;
    while ((m = re.exec(t)) && m.index < lim) mejor = m.index + 1;
    if (mejor > 0) return mejor;
    var esp = t.lastIndexOf(' ', lim);
    return esp > desde ? esp : t.length;
  }

  function hablarWeb() {
    if (!tieneWebSpeech) {
      estado.textContent = 'Este navegador no soporta voz de respaldo';
      pausar();
      return;
    }
    synth.cancel();
    var mio = ++gen;
    if (idx < 0 || idx >= bloques.length) { terminar(); return; }
    var el = bloques[idx];
    var db = datosBloque(el);
    segsAct = db.seg;
    prepAct = db.prep;
    var t = prepAct.texto;
    while (pos < t.length && /\s/.test(t[pos])) pos++;
    if (pos >= t.length) { idx++; pos = 0; hablar(); return; }
    marcarBloque(el);
    trozoFin = finDeTrozo(t, pos);
    var base = pos;
    var u = new SpeechSynthesisUtterance(t.slice(base, trozoFin));
    var v = modo === 'web' ? vozWebActual() : (vocesWeb[0] || null);
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'es-MX';
    u.rate = Number(rango.value);
    u.onboundary = function (e) {
      if (mio !== gen || e.name === 'sentence') return;
      var ini = base + e.charIndex, largo = e.charLength;
      if (!largo) { var m = /^[^\s]+/.exec(t.slice(ini)); largo = m ? m[0].length : 1; }
      pos = ini;
      var rangoOrig = mapearHabladoAOrig(prepAct, ini, ini + largo);
      if (rangoOrig) marcarPalabra(rangoOrig[0], rangoOrig[1] - rangoOrig[0]);
    };
    u.onend = function () {
      if (mio !== gen) return;
      if (trozoFin < t.length) pos = trozoFin; else { idx++; pos = 0; }
      if (leyendo) hablar();
    };
    u.onerror = function (e) {
      if (mio !== gen || e.error === 'interrupted' || e.error === 'canceled') return;
      estado.textContent = 'Error de voz: ' + e.error;
      pausar();
    };
    synth.speak(u);
  }

  function hablar() {
    if (modo === 'neural') hablarNeural();
    else hablarWeb();
  }

  function primerVisible() {
    var tope = 70;
    for (var i = 0; i < bloques.length; i++) {
      if (bloques[i].getBoundingClientRect().bottom > tope) return i;
    }
    return 0;
  }

  function reproducir(desde) {
    if (!bloques.length) preparar();
    if (typeof desde === 'number') {
      limpiarAudio();
      idx = desde; pos = 0;
    } else if (idx < 0 || idx >= bloques.length) {
      limpiarAudio();
      idx = primerVisible(); pos = 0;
    }
    leyendo = true;
    if (estado.textContent !== avisoFallback) estado.textContent = '';
    bPlay.innerHTML = '&#9208;'; bPlay.title = 'Pausa'; bPlay.setAttribute('aria-label', 'Pausa');
    d.body.classList.add('lector-leyendo');
    if (!neuralProbado) {
      detectarNeural().then(function () { if (leyendo) hablar(); });
    } else {
      hablar();
    }
  }

  function pausar() {
    leyendo = false; gen++;
    detenerSync();
    if (!audio.paused) audio.pause();
    if (tieneWebSpeech) synth.cancel();
    bPlay.innerHTML = '&#9654;'; bPlay.title = 'Reproducir'; bPlay.setAttribute('aria-label', 'Reproducir');
    d.body.classList.remove('lector-leyendo');
  }

  function detener() {
    pausar();
    limpiarAudio();
    idx = -1; pos = 0;
    if (resalta) resalta.clear();
    marcarBloque(null);
  }

  function terminar() {
    detener();
    var sig = d.querySelector('.paginacion .sig');
    estado.innerHTML = sig ? 'Fin de la sección. <a href="' + sig.getAttribute('href') + '">Continuar →</a>' : 'Fin del manual.';
  }

  function reiniciarBloqueActual() {
    limpiarAudio();
    pos = 0;
    if (leyendo) hablar();
  }

  /* ------------------------------------------------------------ eventos */
  barra.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    var acc = b.getAttribute('data-acc'), g = b.getAttribute('data-gen');
    if (g) { elegirGenero(g); return; }
    if (acc === 'play') { leyendo ? pausar() : reproducir(); }
    else if (acc === 'stop') detener();
    else if (acc === 'sig') reproducir(Math.min(bloques.length - 1, Math.max(0, idx + 1)));
    else if (acc === 'ant') {
      var reiniciarActual = (modo === 'neural' && audioListoBloque === idx && audio.currentTime > 2.5) || (modo === 'web' && pos > 0);
      reproducir(Math.max(0, reiniciarActual ? idx : idx - 1));
    }
    else if (acc === 'cerrar') { detener(); abrir(false); }
  });

  rango.addEventListener('input', function () {
    salida.textContent = Number(rango.value).toFixed(1) + '×';
    pref.vel = Number(rango.value); guardar();
    if (modo === 'neural') aplicarVelocidadAudio();
  });
  rango.addEventListener('change', function () {
    if (modo === 'web' && leyendo) hablar();
  });

  sel.addEventListener('change', function () {
    if (modo === 'neural') {
      var vn = vozNeuralActual();
      pref.vozNeural = sel.value;
      if (vn) pref.gen = vn.genero;
      guardar();
      marcarGenero();
      reiniciarBloqueActual();
    } else {
      var vw = vozWebActual();
      pref.vozWeb = sel.value; pref.voz = sel.value;
      pref.gen = vw ? generoWeb(vw) : pref.gen;
      guardar();
      marcarGenero();
      if (leyendo) hablar();
    }
  });

  function abrir(si) {
    barra.hidden = !si;
    d.body.classList.toggle('lector-abierto', si);
    btnAbrir.setAttribute('aria-pressed', si ? 'true' : 'false');
    if (si) {
      preparar();
      detectarNeural();
      if (modo === 'web' && !vocesWeb.length) cargarVocesWeb();
    }
  }

  btnAbrir.addEventListener('click', function () {
    var si = barra.hidden;
    abrir(si);
    if (si) reproducir();
  });

  // con el lector abierto, clic en un párrafo = leer desde ahí
  articulo.addEventListener('click', function (e) {
    if (barra.hidden) return;
    if (e.target.closest('a,button,img,input,select,summary')) return;
    if (String(window.getSelection()).length) return;
    var el = e.target.closest(SEL);
    while (el && bloques.indexOf(el) < 0) el = el.parentElement && el.parentElement.closest(SEL);
    if (el) reproducir(bloques.indexOf(el));
  });

  window.addEventListener('beforeunload', function () {
    if (!audio.paused) audio.pause();
    if (tieneWebSpeech) synth.cancel();
  });
  // Chrome detiene la voz de Web Speech si la pestaña queda en segundo plano mucho tiempo
  d.addEventListener('visibilitychange', function () {
    if (!d.hidden && leyendo && modo === 'web' && tieneWebSpeech && !synth.speaking) hablar();
  });

  if (tieneWebSpeech) {
    cargarVocesWeb();
    if (synth.onvoiceschanged !== undefined) synth.onvoiceschanged = cargarVocesWeb;
    synth.cancel();
  }
  detectarNeural();
})();
