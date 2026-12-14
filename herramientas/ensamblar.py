#!/usr/bin/env python3
# Ensambla el sitio estatico a partir de web/_frag/*.html. Uso: python -I herramientas/ensamblar.py
import re, os, sys, json, html, glob

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(RAIZ, 'web')
FRAG = os.path.join(WEB, '_frag')
RECURSOS = os.path.join(RAIZ, 'herramientas', 'recursos')   # estilo.css y app.js base
TITULO = 'Manual de Ultrasonido Nivel I'


def escribir(ruta, txt):
    os.makedirs(os.path.dirname(ruta), exist_ok=True)
    with open(ruta, 'w', encoding='utf-8', newline='\n') as f:
        f.write(txt)


def leer(ruta):
    with open(ruta, encoding='utf-8') as f:
        return f.read()


def texto_plano(h):
    h = re.sub(r'<(script|style)[^>]*>.*?</\1>', ' ', h, flags=re.S)
    h = re.sub(r'<[^>]+>', ' ', h)
    return re.sub(r'\s+', ' ', html.unescape(h)).strip()


def esc(s):
    return html.escape(s, quote=True)


# ---------------------------------------------------------------- lectura y corte por <h1>
frags = sorted(glob.glob(os.path.join(FRAG, '[0-9][0-9].html')))
if not frags:
    sys.exit('No hay fragmentos en ' + FRAG)
todo = '\n'.join(leer(f) for f in frags)

trozos = re.split(r'(?=<h1[\s>])', todo)
PAGTAIL = re.compile(r'(<span class="pag"[^>]*></span>\s*)$')
# la marca de pagina que precede a un <h1> pertenece al trozo siguiente
for i in range(len(trozos) - 1):
    m = PAGTAIL.search(trozos[i])
    if m:
        trozos[i + 1] = m.group(1) + trozos[i + 1]
        trozos[i] = trozos[i][:m.start()]
pre, chunks = trozos[0], trozos[1:]

ARCH = {'indice': 'index.html', 'intro': 'introduccion.html'}
for n in range(1, 9):
    ARCH['cap-%d' % n] = 'capitulo-%d.html' % n
ORDEN = ['index.html', 'introduccion.html'] + ['capitulo-%d.html' % n for n in range(1, 9)]

contenido = {a: '' for a in ORDEN}
contenido['index.html'] = pre
for c in chunks:
    m = re.search(r'<h1[^>]*\bid="([^"]+)"', c)
    k = m.group(1) if m else None
    if k not in ARCH:
        sys.exit('h1 desconocido: %r' % k)
    contenido[ARCH[k]] += c

# ---------------------------------------------------------------- ids unicos por archivo
avisos = []


def dedup_ids(arch, h):
    vistos = {}

    def rep(m):
        v = m.group(2)
        if v in vistos:
            vistos[v] += 1
            nuevo = '%s-d%d' % (v, vistos[v])
            avisos.append('id duplicado en %s: %s -> %s' % (arch, v, nuevo))
            return '%sid="%s"' % (m.group(1), nuevo)
        vistos[v] = 1
        return m.group(0)
    return re.sub(r'(<[a-zA-Z][^>]*?\s)id="([^"]+)"', rep, h)


def asegurar_ids(h):
    ids = set(re.findall(r'\bid="([^"]+)"', h))
    cont = [0]

    def nuevo(pref):
        while True:
            cont[0] += 1
            v = '%s-%d' % (pref, cont[0])
            if v not in ids:
                ids.add(v)
                return v

    def mk(tag, pref):
        def rep(m):
            if re.search(r'\bid=', m.group(1)):
                return m.group(0)
            return '<%s id="%s"%s>' % (tag, nuevo(pref), m.group(1))
        return rep
    h = re.sub(r'<h([1-3])(\s[^>]*|)>', lambda m: m.group(0) if re.search(r'\bid=', m.group(2))
               else '<h%s id="%s"%s>' % (m.group(1), nuevo('sec'), m.group(2)), h)
    h = re.sub(r'<figure(\s[^>]*|)>', mk('figure', 'figs'), h)
    h = re.sub(r'<table(\s[^>]*|)>', mk('table', 'tabs'), h)
    return h


for a in ORDEN:
    contenido[a] = asegurar_ids(dedup_ids(a, contenido[a]))

# ---------------------------------------------------------------- reescritura de enlaces
ids_por_arch = {a: set(re.findall(r'\bid="([^"]+)"', contenido[a])) for a in ORDEN}
global_id = {}
for a in ORDEN:
    for i in ids_por_arch[a]:
        global_id.setdefault(i, []).append(a)


def reescribir(arch, h):
    def rep(m):
        v = m.group(1)
        if v in ids_por_arch[arch]:
            return m.group(0)
        d = global_id.get(v)
        if d:
            return 'href="%s#%s"' % (d[0], v)
        return m.group(0)
    return re.sub(r'href="#([^"]*)"', rep, h)


for a in ORDEN:
    contenido[a] = reescribir(a, contenido[a])

# ---------------------------------------------------------------- estructura
TIT = {a: '' for a in ORDEN}
for a in ORDEN:
    m = re.search(r'<h1[^>]*>(.*?)</h1>', contenido[a], re.S)
    TIT[a] = texto_plano(m.group(1)) if m else ''
TIT['index.html'] = TITULO
TIT_MENU = dict(TIT)
TIT_MENU['index.html'] = 'Portada e índice'


def cabeceras(h):
    return [(int(m.group(1)[1]), m.group(2), texto_plano(m.group(3)))
            for m in re.finditer(r'<(h[1-3])\b[^>]*\bid="([^"]+)"[^>]*>(.*?)</\1>', h, re.S)]


def listas():
    figs, tabs = [], []
    for a in ORDEN[1:]:
        h = contenido[a]
        for m in re.finditer(r'<figure\b[^>]*\bid="([^"]+)"[^>]*>(.*?)</figure>', h, re.S):
            c = re.search(r'<figcaption[^>]*>(.*?)</figcaption>', m.group(2), re.S)
            if c and texto_plano(c.group(1)):
                figs.append((a, m.group(1), texto_plano(c.group(1))))
        for m in re.finditer(r'<table\b[^>]*\bid="([^"]+)"[^>]*>(.*?)</table>', h, re.S):
            c = re.search(r'<caption[^>]*>(.*?)</caption>', m.group(2), re.S)
            tabs.append((a, m.group(1), texto_plano(c.group(1)) if c else 'Tabla (%s)' % m.group(1)))
    return figs, tabs


FIGS, TABS = listas()


def html_lista(items, idh, titulo):
    out = ['<h1 id="%s">%s</h1>' % (idh, titulo)]
    actual = None
    for a, i, t in items:
        if a != actual:
            if actual is not None:
                out.append('</ul>')
            out.append('<h2 id="%s-%s">%s</h2>\n<ul class="lista-ref">' % (idh, a[:-5], esc(TIT_MENU[a])))
            actual = a
        out.append('<li><a href="%s#%s">%s</a></li>' % (a, i, esc(t)))
    if actual is not None:
        out.append('</ul>')
    return '\n'.join(out)


SIN_LISTAS = contenido['index.html']
contenido['index.html'] += ('\n' + html_lista(FIGS, 'lista-figuras', 'Lista de figuras') + '\n' +
                            html_lista(TABS, 'lista-tablas', 'Lista de tablas') + '\n')

# ---------------------------------------------------------------- plantilla
PLANT = leer(os.path.join(RECURSOS, 'plantilla.html'))


def nav_pie(a):
    k = ORDEN.index(a)
    ant = ORDEN[k - 1] if k > 0 else None
    sig = ORDEN[k + 1] if k < len(ORDEN) - 1 else None
    s = '<nav class="paginacion" aria-label="Navegación entre capítulos">'
    s += '<a class="ant" href="%s">&larr; %s</a>' % (ant, esc(TIT_MENU[ant])) if ant else '<span></span>'
    s += '<a class="sig" href="%s">%s &rarr;</a>' % (sig, esc(TIT_MENU[sig])) if sig else '<span></span>'
    return s + '</nav>'


for a in ORDEN:
    h = contenido[a]
    caps = '\n'.join('<li><a%s href="%s">%s</a></li>' % (' class="actual"' if x == a else '', x, esc(TIT_MENU[x]))
                     for x in ORDEN)
    esq = '\n'.join('<li class="n%d"><a href="#%s">%s</a></li>' % (n, i, esc(t)) for n, i, t in cabeceras(h))
    pagina = (PLANT.replace('@@TITULO@@', esc(TIT[a])).replace('@@SITIO@@', TITULO)
              .replace('@@ARCH@@', a).replace('@@CAPS@@', caps).replace('@@ESQUEMA@@', esq)
              .replace('@@PIE@@', nav_pie(a)).replace('@@CUERPO@@', h))
    escribir(os.path.join(WEB, a), pagina)

escribir(os.path.join(WEB, 'css', 'estilo.css'), leer(os.path.join(RECURSOS, 'estilo.css')))
escribir(os.path.join(WEB, 'js', 'app.js'), leer(os.path.join(RECURSOS, 'app.js')))
escribir(os.path.join(WEB, 'js', 'lector.js'), leer(os.path.join(RECURSOS, 'lector.js')))

# ---------------------------------------------------------------- indice de busqueda
entradas = []
for a in ORDEN:
    h = SIN_LISTAS if a == 'index.html' else contenido[a]
    marcas = list(re.finditer(r'<(h[1-3])\b[^>]*\bid="([^"]+)"[^>]*>(.*?)</\1>', h, re.S))
    for k, m in enumerate(marcas):
        fin = marcas[k + 1].start() if k + 1 < len(marcas) else len(h)
        entradas.append({'archivo': a, 'id': m.group(2), 'titulo': texto_plano(m.group(3)),
                         'texto': texto_plano(h[m.end():fin])})
escribir(os.path.join(WEB, 'js', 'busqueda.js'),
         '// Generado por herramientas/ensamblar.py\nwindow.BUSQUEDA = ' +
         json.dumps(entradas, ensure_ascii=False, separators=(',', ':')) + ';\n')

# ---------------------------------------------------------------- comprobaciones
print('Archivos generados:')
for a in ORDEN + ['css/estilo.css', 'js/app.js', 'js/lector.js', 'js/busqueda.js']:
    print('  web/%s (%d bytes)' % (a, os.path.getsize(os.path.join(WEB, a))))

print('\n== Comprobaciones ==')
paginas = {a: leer(os.path.join(WEB, a)) for a in ORDEN}
faltan, nimg = [], 0
for a, t in paginas.items():
    for src in re.findall(r'<img\b[^>]*\bsrc="([^"]+)"', t):
        nimg += 1
        if not os.path.isfile(os.path.join(WEB, src)):
            faltan.append((a, src))
print('Imagenes: %d referenciadas, %d inexistentes %s' % (nimg, len(faltan), faltan))
dups = []
for a, t in paginas.items():
    vistos = set()
    for i in re.findall(r'\sid="([^"]+)"', t):
        if i in vistos:
            dups.append((a, i))
        vistos.add(i)
print('Ids duplicados tras desambiguar: %d %s' % (len(dups), dups))
for v in avisos:
    print('  aviso:', v)
idsf = {a: set(re.findall(r'\sid="([^"]+)"', t)) for a, t in paginas.items()}
rot, tot = [], 0
for a, t in paginas.items():
    for href in re.findall(r'<a\b[^>]*\bhref="([^"]*)"', t):
        if href.startswith(('http:', 'https:', 'mailto:')):
            continue
        tot += 1
        f, _, anc = href.partition('#')
        f = f or a
        if f not in idsf or (anc and anc not in idsf[f]):
            rot.append((a, href))
print('Enlaces internos: %d revisados, %d rotos %s' % (tot, len(rot), rot[:30]))
todas = set()
for t in paginas.values():
    todas.update(int(n) for n in re.findall(r'<span class="pag" id="pag-(\d+)"', t))
falt = [n for n in range(1, 188) if n not in todas]
print('Marcas pag-1..187 ausentes: %s' % (falt if falt else 'ninguna'))
print('Figuras en lista: %d | Tablas en lista: %d | Secciones en buscador: %d' % (len(FIGS), len(TABS), len(entradas)))
for a in ORDEN:
    n = len(re.findall(r'<figure\b', contenido[a]))
    t = len(re.findall(r'<table\b', contenido[a]))
    pr = re.findall(r'id="pag-(\d+)"', contenido[a])
    print('  %-18s figuras=%3d tablas=%2d pags=%s' % (a, n, t, (pr[0] + '-' + pr[-1]) if pr else '-'))
