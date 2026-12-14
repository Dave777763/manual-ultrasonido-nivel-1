#!/usr/bin/env python3
"""Servidor local para el Manual de Ultrasonido Nivel I con voces neuronales (edge-tts).

Uso:
    python herramientas/servidor.py [--port 8765] [--open]

Sirve los archivos estáticos de web/ y expone una API local de síntesis neural:
  GET  /api/tts/voces             Lista de voces neuronales en español disponibles
  POST /api/tts/sintetizar        Genera (o recupera de caché) MP3 + marcas por palabra
  GET  /api/tts/audio/<id>.mp3    Entrega el audio MP3 con soporte de rangos HTTP
"""
import argparse
import asyncio
import hashlib
import json
import os
import re
import sys
import threading
import time
import urllib.request
import webbrowser
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

try:
    import edge_tts
except ImportError:
    edge_tts = None

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB_DIR = os.path.join(RAIZ, 'web')
CACHE_DIR = os.path.join(RAIZ, 'herramientas', '_cache_voz')

VOCES = [
    {'id': 'es-MX-DaliaNeural',   'nombre': 'Dalia',   'genero': 'f', 'pais': 'México',        'lang': 'es-MX'},
    {'id': 'es-MX-JorgeNeural',   'nombre': 'Jorge',   'genero': 'm', 'pais': 'México',        'lang': 'es-MX'},
    {'id': 'es-CO-SalomeNeural',  'nombre': 'Salomé',  'genero': 'f', 'pais': 'Colombia',      'lang': 'es-CO'},
    {'id': 'es-CO-GonzaloNeural', 'nombre': 'Gonzalo', 'genero': 'm', 'pais': 'Colombia',      'lang': 'es-CO'},
    {'id': 'es-ES-ElviraNeural',  'nombre': 'Elvira',  'genero': 'f', 'pais': 'España',        'lang': 'es-ES'},
    {'id': 'es-ES-AlvaroNeural',  'nombre': 'Álvaro',  'genero': 'm', 'pais': 'España',        'lang': 'es-ES'},
    {'id': 'es-AR-ElenaNeural',   'nombre': 'Elena',   'genero': 'f', 'pais': 'Argentina',     'lang': 'es-AR'},
    {'id': 'es-AR-TomasNeural',   'nombre': 'Tomás',   'genero': 'm', 'pais': 'Argentina',     'lang': 'es-AR'},
    {'id': 'es-US-PalomaNeural',  'nombre': 'Paloma',  'genero': 'f', 'pais': 'EE. UU.',       'lang': 'es-US'},
    {'id': 'es-US-AlonsoNeural',  'nombre': 'Alonso',  'genero': 'm', 'pais': 'EE. UU.',       'lang': 'es-US'},
]
VOCES_IDS = {v['id'] for v in VOCES}
RE_ID_CACHE = re.compile(r'^[a-f0-9]{24}$')
RE_VOZ_VALIDA = re.compile(r'^es-[A-Z]{2}-[A-Za-z]+Neural$')

_locks_mu = threading.Lock()
_locks = {}


def _lock_para(clave):
    with _locks_mu:
        lk = _locks.get(clave)
        if lk is None:
            lk = threading.Lock()
            _locks[clave] = lk
        return lk


def _clave_cache(voz, texto):
    h = hashlib.sha256(('v1|' + voz + '\n' + texto).encode('utf-8')).hexdigest()
    return h[:24]


def _rutas_cache(clave):
    return (
        os.path.join(CACHE_DIR, clave + '.mp3'),
        os.path.join(CACHE_DIR, clave + '.json'),
    )


async def _generar_edge(texto, voz):
    com = edge_tts.Communicate(texto, voz, boundary='WordBoundary')
    audio_partes = []
    marcas = []
    async for chunk in com.stream():
        tipo = chunk.get('type')
        if tipo == 'audio':
            audio_partes.append(chunk['data'])
        elif tipo == 'WordBoundary':
            marcas.append({
                't': round(chunk['offset'] / 10_000_000, 4),
                'd': round(chunk['duration'] / 10_000_000, 4),
                'w': chunk.get('text', ''),
            })
    return b''.join(audio_partes), marcas


def sintetizar(texto, voz):
    if edge_tts is None:
        raise RuntimeError('edge-tts no está instalado en Python.')
    texto = texto.strip()
    if not texto:
        raise ValueError('Texto vacío.')
    if len(texto) > 6000:
        texto = texto[:6000]
    if voz not in VOCES_IDS and not RE_VOZ_VALIDA.match(voz):
        voz = VOCES[0]['id']

    clave = _clave_cache(voz, texto)
    mp3_path, json_path = _rutas_cache(clave)

    if os.path.isfile(mp3_path) and os.path.isfile(json_path):
        with open(json_path, encoding='utf-8') as f:
            marcas = json.load(f)
        return clave, marcas, True

    os.makedirs(CACHE_DIR, exist_ok=True)
    with _lock_para(clave):
        if os.path.isfile(mp3_path) and os.path.isfile(json_path):
            with open(json_path, encoding='utf-8') as f:
                marcas = json.load(f)
            return clave, marcas, True

        audio_bytes, marcas = asyncio.run(_generar_edge(texto, voz))
        if not audio_bytes:
            raise RuntimeError('No se recibió audio del servicio de voz neural.')

        tmp_mp3 = mp3_path + '.tmp.' + str(threading.get_ident())
        tmp_json = json_path + '.tmp.' + str(threading.get_ident())
        with open(tmp_mp3, 'wb') as f:
            f.write(audio_bytes)
        with open(tmp_json, 'w', encoding='utf-8') as f:
            json.dump(marcas, f, ensure_ascii=False, separators=(',', ':'))
        os.replace(tmp_mp3, mp3_path)
        os.replace(tmp_json, json_path)
        return clave, marcas, False


class ManejadorManual(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WEB_DIR, **kwargs)

    def log_message(self, fmt, *args):
        # Registro limpio sin ruido excesivo
        if args and isinstance(args[0], str) and '/api/tts/' in args[0]:
            return
        super().log_message(fmt, *args)

    def _enviar_json(self, datos, status=HTTPStatus.OK):
        cuerpo = json.dumps(datos, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(cuerpo)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(cuerpo)

    def _servir_mp3(self, clave):
        if not RE_ID_CACHE.match(clave):
            self.send_error(HTTPStatus.BAD_REQUEST, 'ID de audio inválido')
            return
        mp3_path, _ = _rutas_cache(clave)
        if not os.path.isfile(mp3_path):
            self.send_error(HTTPStatus.NOT_FOUND, 'Audio no encontrado')
            return

        tam = os.path.getsize(mp3_path)
        rango = self.headers.get('Range')
        inicio, fin = 0, tam - 1
        parcial = False

        if rango and rango.startswith('bytes='):
            try:
                spec = rango[6:].split(',')[0].strip()
                a, b = spec.split('-')
                if a:
                    inicio = int(a)
                    fin = int(b) if b else tam - 1
                else:
                    ultimos = int(b)
                    inicio = max(0, tam - ultimos)
                    fin = tam - 1
                if inicio < 0 or fin >= tam or inicio > fin:
                    self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                    self.send_header('Content-Range', f'bytes */{tam}')
                    self.end_headers()
                    return
                parcial = True
            except ValueError:
                inicio, fin, parcial = 0, tam - 1, False

        largo = fin - inicio + 1
        self.send_response(HTTPStatus.PARTIAL_CONTENT if parcial else HTTPStatus.OK)
        self.send_header('Content-Type', 'audio/mpeg')
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Content-Length', str(largo))
        if parcial:
            self.send_header('Content-Range', f'bytes {inicio}-{fin}/{tam}')
        self.send_header('Cache-Control', 'public, max-age=31536000, immutable')
        self.end_headers()

        with open(mp3_path, 'rb') as f:
            f.seek(inicio)
            restante = largo
            while restante > 0:
                bloque = f.read(min(65536, restante))
                if not bloque:
                    break
                try:
                    self.wfile.write(bloque)
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                    break
                restante -= len(bloque)

    def do_GET(self):
        ruta = self.path.split('?', 1)[0]
        if ruta == '/api/tts/voces':
            self._enviar_json({
                'ok': edge_tts is not None,
                'motor': 'edge-tts',
                'voces': VOCES if edge_tts is not None else [],
            })
            return
        if ruta.startswith('/api/tts/audio/') and ruta.endswith('.mp3'):
            clave = ruta[len('/api/tts/audio/'):-4]
            self._servir_mp3(clave)
            return
        super().do_GET()

    def do_POST(self):
        ruta = self.path.split('?', 1)[0]
        if ruta != '/api/tts/sintetizar':
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        try:
            largo = int(self.headers.get('Content-Length', '0'))
        except ValueError:
            self._enviar_json({'ok': False, 'error': 'Content-Length inválido'}, HTTPStatus.BAD_REQUEST)
            return
        if largo <= 0 or largo > 65536:
            self._enviar_json({'ok': False, 'error': 'Cuerpo fuera de límite'}, HTTPStatus.BAD_REQUEST)
            return
        try:
            crudo = self.rfile.read(largo)
            datos = json.loads(crudo.decode('utf-8'))
        except Exception:
            self._enviar_json({'ok': False, 'error': 'JSON inválido'}, HTTPStatus.BAD_REQUEST)
            return

        texto = str(datos.get('texto', '')).strip()
        voz = str(datos.get('voz', VOCES[0]['id'])).strip()
        if not texto:
            self._enviar_json({'ok': False, 'error': 'Texto vacío'}, HTTPStatus.BAD_REQUEST)
            return

        try:
            clave, marcas, desde_cache = sintetizar(texto, voz)
            self._enviar_json({
                'ok': True,
                'id': clave,
                'audio': f'/api/tts/audio/{clave}.mp3',
                'marcas': marcas,
                'cache': desde_cache,
            })
        except Exception as exc:
            self._enviar_json({'ok': False, 'error': str(exc)}, HTTPStatus.BAD_GATEWAY)


def _servidor_ya_activo(puerto):
    url = f'http://127.0.0.1:{puerto}/api/tts/voces'
    try:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(url, timeout=1.2) as r:
            if r.status == 200:
                datos = json.loads(r.read().decode('utf-8'))
                return datos.get('motor') == 'edge-tts'
    except Exception:
        return False
    return False


def main():
    parser = argparse.ArgumentParser(description='Servidor del Manual con voces neuronales')
    parser.add_argument('--port', type=int, default=8765, help='Puerto HTTP local (por defecto 8765)')
    parser.add_argument('--host', default='127.0.0.1', help='Dirección de escucha (por defecto 127.0.0.1)')
    parser.add_argument('--open', action='store_true', help='Abrir el manual en el navegador al iniciar')
    args = parser.parse_args()

    url = f'http://{args.host}:{args.port}/index.html'
    if _servidor_ya_activo(args.port):
        print(f'El servidor del manual ya está activo en {url}')
        if args.open:
            webbrowser.open(url)
        return

    httpd = ThreadingHTTPServer((args.host, args.port), ManejadorManual)
    httpd.daemon_threads = True
    estado_tts = 'activas (edge-tts)' if edge_tts is not None else 'no disponibles (instala edge-tts)'
    print(f'Manual de Ultrasonido Nivel I en {url}')
    print(f'Voces neuronales: {estado_tts}')
    print('Presiona Ctrl+C para detener el servidor.')

    if args.open:
        def _abrir():
            time.sleep(0.35)
            webbrowser.open(url)
        threading.Thread(target=_abrir, daemon=True).start()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print('\nServidor detenido.')
    finally:
        httpd.server_close()


if __name__ == '__main__':
    main()
