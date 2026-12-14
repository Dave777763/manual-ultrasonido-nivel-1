# Plan: página web del "Manual Ultrasonido Nivel I"

## 1. Diagnóstico de la fuente

- `Manual Ultrasonido Nivel I - Completo.pdf`: **187 páginas escaneadas**. Cada página es una sola imagen PNG de 1280 × 1650 px y **no tiene capa de texto**. Todo el texto se transcribe leyendo las imágenes.
- El número de página del PDF **coincide** con el "Página N" impreso en el pie de cada hoja.
- Las páginas ya están extraídas en `_paginas/p001.png … p187.png`.
- Cada página trae un encabezado ("Ultrasonido Nivel I"), un pie ("Departamento Técnico – Llog, s.a. de c.v. / Página N"), marcas de perforación a la izquierda y a veces anotaciones a mano. **Nada de eso se transcribe.**
- Las figuras llevan pie "Figura No. N: Título". También hay tablas ("Tabla No. N") y fórmulas (cap. 8 y en el texto).

### Estructura (páginas del manual)

| Sección | Páginas |
|---|---|
| Portada e índice | 1–5 |
| Introducción | 6–15 |
| Capítulo 1: Principios de Ultrasonido | 16–53 |
| Capítulo 2: Introducción al Equipo Ultrasónico | 54–100 |
| Capítulo 3: Técnicas de Inspección | 101–118 |
| Capítulo 4: Consideraciones Prácticas | 119–131 |
| Capítulo 5: Procedimientos de Calibración | 132–141 |
| Capítulo 6: Ejercicios Prácticos usando el USM 35 | 142–181 |
| Capítulo 7: Códigos y Especificaciones | 182 |
| Capítulo 8: Tablas y Fórmulas | 183–187 |

## 2. Resultado esperado

Sitio estático en `web/`, que se abre con doble clic en `web/index.html` (sin servidor):

```
web/
  index.html            portada + índice general enlazado
  introduccion.html
  capitulo-1.html … capitulo-8.html
  css/estilo.css
  js/app.js             menú lateral, buscador, visor de imágenes, botón "arriba"
  img/                  figuras recortadas (pNNN-figNN.png, pNNN-tabNN.png, pNNN-a.png)
  _frag/                fragmentos intermedios por lote (fuente del ensamblado)
```

Diseño: lectura cómoda (ancho de texto ~75 caracteres), menú lateral fijo con los capítulos y subtítulos, barra superior con título y buscador, modo responsivo (el menú se pliega en móvil), impresión limpia (`@media print`). Fórmulas con MathJax (CDN); si no hay internet se ven en notación TeX legible.

## 3. Fase A — Transcripción en paralelo (9 agentes Sonnet 5.5)

Cada agente toma un lote de páginas y escribe **un solo fragmento HTML** `web/_frag/NN.html` (NN = número de lote). Lotes:

| Lote | Páginas | Contenido |
|---|---|---|
| 01 | 1–15 | Portada, índice, Introducción |
| 02 | 16–34 | Cap. 1 (primera parte) |
| 03 | 35–53 | Cap. 1 (segunda parte) |
| 04 | 54–77 | Cap. 2 (primera parte) |
| 05 | 78–100 | Cap. 2 (segunda parte) |
| 06 | 101–118 | Cap. 3 |
| 07 | 119–141 | Cap. 4 y 5 |
| 08 | 142–161 | Cap. 6 (primera parte) |
| 09 | 162–187 | Cap. 6 (fin), 7, 8 |

### Reglas de transcripción (comunes a todos los lotes)

1. **Leer cada página** con la herramienta Read (`_paginas/pNNN.png`), en orden, sin saltar ninguna.
2. **Texto fiel y completo**, en español, con acentos y ñ correctos. Unir líneas cortadas por el ancho de página; unir párrafos que continúan en la página siguiente dentro del lote. No resumir ni corregir el contenido técnico; sí corregir errores obvios de OCR visual (letra mal leída).
3. **Marca de página** al inicio de cada página: `<span class="pag" id="pag-21" data-pag="21"></span>`.
4. **Títulos**: inicio de capítulo → `<h1 id="cap-1">Capítulo 1: …</h1>`; secciones con números romanos → `<h2 id="c1-iii">iii. Onda Ultrasónica</h2>`; subsecciones numeradas → `<h3 id="c1-iii-2">2. Longitud de Onda</h3>`; títulos menores sin número → `<h4>`. Los `id` siguen el patrón `cN-romano[-n]` (Introducción usa `intro-…`, cap. 8 `c8-…`). Si un lote empieza a mitad de capítulo no repite el `<h1>`.
5. **Listas** → `<ul>`/`<ol>`; **negritas, cursivas y comillas** se conservan.
6. **Figuras**: recortar cada figura del escaneo con
   `python -I herramientas/recortar.py <pag> <x0> <y0> <x1> <y1> <nombre.png>`
   (coordenadas en píxeles de la imagen 1280×1650; ejecutar desde la carpeta del proyecto). El recorte **no incluye** el pie de figura (va como texto). Después de recortar, **abrir el PNG resultante con Read y comprobar** que la figura sale completa y sin texto de párrafo ajeno; si no, ajustar y repetir. Nombre: `p021-fig04.png`; imágenes sin número: `p021-a.png`, `p021-b.png`. HTML:
   ```html
   <figure id="fig-4"><img src="img/p021-fig04.png" alt="Ciclo de vibración" loading="lazy">
   <figcaption><b>Figura No. 4:</b> Ciclo de Vibración</figcaption></figure>
   ```
   Fotos, dibujos, gráficas, pantallas del equipo y diagramas son figuras aunque no tengan número.
7. **Tablas**: transcribir como `<table>` real (con `<caption>` "Tabla No. N: …", `<thead>` y `<tbody>`, celdas combinadas con `colspan/rowspan`), con `id="tab-N"`, dentro de `<div class="tabla">`. Si la tabla es en realidad un dibujo o es ilegible como texto, recortarla como figura (`p140-tab03.png`) **y además** intentar la tabla HTML si es razonable. Listas de equivalencias en columnas (p. ej. múltiplos de Hz) también van como tabla.
8. **Fórmulas**: MathJax en línea `\( … \)` o en bloque `<div class="formula">\[ … \]</div>`. Fórmulas numeradas del cap. 8 en `<ol class="formulas">`. Definir variables ("Donde: …") como `<dl>` o lista.
9. **Notas, advertencias y recuadros** del original → `<aside class="nota">`.
10. **Ejercicios / preguntas** (cap. 6) → `<ol>` con la estructura del original; datos de ajuste del equipo en tablas.
11. Texto ilegible → `<span class="ilegible">[ilegible]</span>`; nunca inventar.
12. Página en blanco o solo portada → dejar la marca de página y, si tiene imagen, recortarla como figura.
13. Al final, el agente informa: páginas procesadas, nº de figuras y tablas, y cualquier página dudosa.

El lote 01 además: recorta la portada completa (`p001-portada.png`) y transcribe el **índice** (págs. 2–5) dentro de `<nav id="indice-original">` (se usará para el índice del sitio, enlazando a `#pag-N`).

## 4. Fase B — Ensamblado (1 agente Sonnet 5.5)

1. Crear `css/estilo.css` y `js/app.js` según el diseño de la sección 2.
2. Concatenar los fragmentos en orden y repartirlos por capítulo (cortando en cada `<h1>`) en `introduccion.html` y `capitulo-N.html`, con una plantilla común: `<head>` (meta UTF‑8, viewport, CSS, MathJax), barra superior, menú lateral generado de los `<h1>/<h2>/<h3>`, contenido en `<main><article>`, navegación "anterior / siguiente" al pie.
3. `index.html`: portada (imagen), título, índice general enlazado a cada capítulo/sección (reescribir los enlaces `#pag-N` al archivo correcto), lista de figuras y lista de tablas enlazadas.
4. Buscador: índice JSON incrustado (`js/busqueda.js`) con título + texto plano por sección; resultados enlazan a la sección.
5. Visor: clic en una figura la abre ampliada (lightbox), Esc cierra.
6. Revisar: que cada `img` existe, que no hay `id` duplicados, que no quedan enlaces rotos, y que todas las páginas 1–187 tienen su marca `pag-N` (informar las que falten).
7. Hacerlo con un script de Python (`herramientas/ensamblar.py`) para poder regenerar el sitio si se corrige un fragmento.

## 5. Fase C — Verificación (Opus)

- Abrir el sitio en el navegador integrado; revisar portada, un capítulo con muchas figuras, una tabla, el cap. 8 (fórmulas), el buscador y la vista móvil.
- Muestreo: comparar 4–5 páginas al azar contra el escaneo.
- Corregir lo que falle (o reencargarlo al agente del lote correspondiente).
