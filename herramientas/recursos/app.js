(function () {
  'use strict';
  var d = document;
  function $(s, r) { return (r || d).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || d).querySelectorAll(s)); }

  /* menu movil */
  var btn = $('#btn-menu');
  function menu(abrir) {
    d.body.classList.toggle('menu-abierto', abrir);
    if (btn) btn.setAttribute('aria-expanded', abrir ? 'true' : 'false');
  }
  if (btn) btn.addEventListener('click', function () { menu(!d.body.classList.contains('menu-abierto')); });
  var velo = $('#velo');
  if (velo) velo.addEventListener('click', function () { menu(false); });
  $$('#lateral a').forEach(function (a) { a.addEventListener('click', function () { menu(false); }); });

  /* resaltado de la seccion visible */
  var enlaces = {};
  $$('#esquema a').forEach(function (a) { enlaces[a.getAttribute('href').slice(1)] = a; });
  var cabs = $$('article h1[id], article h2[id], article h3[id]').filter(function (h) { return enlaces[h.id]; });
  var actual = null;
  function resaltar() {
    var elegido = null;
    for (var i = 0; i < cabs.length; i++) {
      if (cabs[i].getBoundingClientRect().top <= 100) elegido = cabs[i]; else break;
    }
    if (!elegido && cabs.length) elegido = cabs[0];
    if (elegido && elegido !== actual) {
      if (actual) enlaces[actual.id].classList.remove('activo');
      var e = enlaces[elegido.id];
      e.classList.add('activo');
      actual = elegido;
      var l = $('#lateral');
      if (l) {
        var r = e.getBoundingClientRect(), lr = l.getBoundingClientRect();
        if (r.top < lr.top + 40 || r.bottom > lr.bottom - 40) l.scrollTop += r.top - lr.top - lr.height / 3;
      }
    }
  }

  /* boton arriba */
  var arriba = $('#arriba'), tick = false;
  function alScroll() {
    if (tick) return;
    tick = true;
    requestAnimationFrame(function () {
      tick = false;
      resaltar();
      if (arriba) arriba.hidden = window.scrollY < 600;
    });
  }
  window.addEventListener('scroll', alScroll, { passive: true });
  window.addEventListener('hashchange', alScroll);
  if (arriba) arriba.addEventListener('click', function () { window.scrollTo({ top: 0 }); });
  resaltar();

  /* visor de imagenes (lightbox) */
  var lb = null;
  function cerrar() { if (lb) { lb.parentNode.removeChild(lb); lb = null; } }
  d.addEventListener('click', function (e) {
    var im = e.target;
    if (lb) { cerrar(); return; }
    if (im.tagName === 'IMG' && im.closest('figure') && !im.closest('figure.portada')) {
      lb = d.createElement('div');
      lb.className = 'lightbox';
      var big = d.createElement('img');
      big.src = im.currentSrc || im.src;
      big.alt = im.alt;
      lb.appendChild(big);
      var cap = im.closest('figure').querySelector('figcaption');
      if (cap) { var p = d.createElement('p'); p.textContent = cap.textContent; lb.appendChild(p); }
      d.body.appendChild(lb);
    }
  });
  d.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { cerrar(); ocultar(); menu(false); }
  });

  /* buscador */
  var q = $('#q'), res = $('#resultados'), base = null;
  function norm(s) { return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function ocultar() { if (res) res.hidden = true; }
  function escHtml(s) { return s.replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function nombreArchivo(a) {
    if (a === 'index.html') return 'Portada e índice';
    if (a === 'introduccion.html') return 'Introducción';
    var m = /capitulo-(\d+)/.exec(a);
    return m ? 'Capítulo ' + m[1] : a;
  }
  function preparar() {
    if (base || !window.BUSQUEDA) return;
    base = window.BUSQUEDA.map(function (s) { return { s: s, t: norm(s.titulo), x: norm(s.texto) }; });
  }
  function patron(p) {
    var r = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var map = { a: '[aáàäâ]', e: '[eéèëê]', i: '[iíìïî]', o: '[oóòöô]', u: '[uúùüû]', n: '[nñ]' };
    return r.replace(/[aeioun]/g, function (v) { return map[v]; });
  }
  function buscar() {
    preparar();
    var termino = norm(q.value.trim());
    if (termino.length < 2 || !base) { ocultar(); return; }
    var palabras = termino.split(/\s+/).filter(Boolean);
    var out = [];
    base.forEach(function (b) {
      var ok = true, punt = 0;
      palabras.forEach(function (p) {
        var it = b.t.indexOf(p) >= 0, ix = b.x.indexOf(p) >= 0;
        if (!it && !ix) ok = false;
        if (it) punt += 10;
        if (ix) punt += 1;
      });
      if (ok) out.push({ b: b, p: punt });
    });
    out.sort(function (a, b) { return b.p - a.p; });
    var total = out.length;
    out = out.slice(0, 40);
    var h = '';
    if (!out.length) h = '<div class="vacio">Sin resultados para «' + escHtml(q.value) + '».</div>';
    out.forEach(function (o) {
      var s = o.b.s, snip = '';
      var re0 = new RegExp(patron(palabras[0]), 'i');
      var m = re0.exec(s.texto);
      if (m) {
        var ini = Math.max(0, m.index - 60);
        snip = (ini > 0 ? '…' : '') + s.texto.substr(ini, 170) + '…';
        snip = escHtml(snip);
        palabras.forEach(function (p) {
          snip = snip.replace(new RegExp(patron(p), 'gi'), function (x) { return '<mark>' + x + '</mark>'; });
        });
      }
      h += '<a href="' + s.archivo + '#' + s.id + '"><div class="r-a">' + escHtml(nombreArchivo(s.archivo)) +
        '</div><div class="r-t">' + escHtml(s.titulo) + '</div><div class="r-x">' + snip + '</div></a>';
    });
    if (total > out.length) h += '<div class="vacio">Mostrando 40 de ' + total + ' resultados. Afina la búsqueda.</div>';
    res.innerHTML = h;
    res.hidden = false;
  }
  if (q && res) {
    var t = null;
    q.addEventListener('input', function () { clearTimeout(t); t = setTimeout(buscar, 150); });
    q.addEventListener('focus', buscar);
    q.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { var a = $('a', res); if (a) location.href = a.getAttribute('href'); }
    });
    d.addEventListener('click', function (e) { if (!e.target.closest('.buscador')) ocultar(); });
    res.addEventListener('click', ocultar);
  }
})();
