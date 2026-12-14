# Manual de Ultrasonido Nivel I — versión web

Versión web del *Manual de Ultrasonido Nivel I*, transcrita de un escaneo de 187 páginas: texto completo, 141 figuras, 15 tablas y fórmulas (MathJax).

**Ver en línea:** https://dave777763.github.io/manual-ultrasonido-nivel-1/

## Funciones
- Índice general, una página por capítulo, menú lateral y buscador.
- Lista de figuras y de tablas; clic en una figura para ampliarla.
- Lectura en voz alta con resaltado de párrafo y palabra, control de velocidad y voz de mujer u hombre.
  - En línea usa las voces del navegador (en Microsoft Edge suenan más naturales).
  - En local, `Abrir Manual.bat` inicia `herramientas/servidor.py`, que ofrece voces neuronales (requiere `pip install edge-tts`).

## Estructura
- `web/` — el sitio publicado.
- `web/_frag/` — transcripción por lotes (fuente del sitio).
- `herramientas/ensamblar.py` — regenera el sitio: `python -I herramientas/ensamblar.py`.
- `herramientas/recursos/` — plantilla, estilos y scripts base.
- `PLAN_PAGINA_WEB.md` — plan de trabajo.
