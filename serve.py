#!/usr/bin/env python3
"""chiptune-studio のサーバー — 静的ファイル配信 + 曲の保存API（songs/*.json）

    python3 serve.py [port]      # 既定 8765 → http://localhost:8765/

API
    GET  /api/songs          曲の一覧 [{name, updated}]（新しい順）
    GET  /api/songs/<name>   曲を読む {name, channels, chips}（chips は保存してあるときだけ）
    PUT  /api/songs/<name>   曲を書く {channels, chips?}。chips は使う音源チップ（例 ["core", "ex6", "wm8:4"]）。If-None-Match: * なら既存があるとき 409。
                             If-Match: <version> なら、版が違う（別のところで保存された）とき 409
    曲の一覧・読み込み・保存の応答には version（版）が入る
    GET  /api/presets        登録した楽器の一覧 [{name, label, note, body}]（presets.json）
    PUT  /api/presets/<name> 楽器を登録 {body, label?, note?}。同じ名前は置き換え
"""
import json
import os
import re
import sys
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parent
SONGS = ROOT / 'songs'
CHIP_ID = re.compile(r'^[a-z0-9]{1,16}(:[0-9]{1,2})?$')   # "wm8:4" のようにチャンネル数を付けられる
BAD_NAME = re.compile(r'[\\/:*?"<>|\x00-\x1f]')


PRESETS = ROOT / 'presets.json'
PRESET_NAME = re.compile(r'^[a-z][a-z0-9_]{0,30}$')


def load_presets():
    """登録した楽器の一覧 [{name, label, note, body}]。ファイルが無い・壊れているときは空"""
    try:
        data = json.loads(PRESETS.read_text(encoding='utf-8'))
        return data if isinstance(data, list) else []
    except (OSError, ValueError):
        return []


def version(path):
    """曲の版：ファイルの更新時刻（ナノ秒）。保存するたびに変わる"""
    return str(path.stat().st_mtime_ns)


def song_path(name):
    name = name.strip()
    if not name or name.startswith('.') or len(name) > 80 or BAD_NAME.search(name):
        return None
    return SONGS / f'{name}.json'


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')   # worklet などの古いキャッシュで混乱しないように
        super().end_headers()

    def send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    # 登録した楽器：同じ名前があれば置き換え、無ければ足す
    def put_preset(self, name):
        if not PRESET_NAME.match(name):
            return self.send_json(400, {'error': '楽器の名前は英小文字で始まる英小文字・数字・_（31文字まで）'})
        try:
            data = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))))
            body = data['body']
            label = str(data.get('label') or name)[:40]
            note = int(data.get('note', 72))
            if not isinstance(body, str) or '\n' in body or len(body) > 500:
                raise ValueError
        except (ValueError, KeyError, TypeError):
            return self.send_json(400, {'error': '形式が不正'})
        presets = [p for p in load_presets() if p.get('name') != name]
        presets.append({'name': name, 'label': label, 'note': note, 'body': body.strip()})
        tmp = PRESETS.with_name(PRESETS.name + '.tmp')
        tmp.write_text(json.dumps(presets, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        os.replace(tmp, PRESETS)
        return self.send_json(200, {'name': name})

    def api_name(self):
        path = self.path.split('?', 1)[0]
        if path == '/api/songs':
            return ''
        if path.startswith('/api/songs/'):
            return unquote(path[len('/api/songs/'):])
        return None

    def do_GET(self):
        if self.path.split('?', 1)[0] == '/api/presets':
            return self.send_json(200, load_presets())
        name = self.api_name()
        if name is None:
            return super().do_GET()
        if name == '':
            SONGS.mkdir(exist_ok=True)
            items = [
                {'name': f.stem, 'updated': datetime.fromtimestamp(f.stat().st_mtime, timezone.utc).isoformat(), 'version': version(f)}
                for f in SONGS.glob('*.json')
            ]
            items.sort(key=lambda s: s['updated'], reverse=True)
            return self.send_json(200, items)
        path = song_path(name)
        if not path or not path.is_file():
            return self.send_json(404, {'error': '曲が見つからない'})
        try:
            data = json.loads(path.read_text(encoding='utf-8'))
        except ValueError:
            return self.send_json(500, {'error': 'ファイルが壊れている'})
        song = {'name': path.stem, 'channels': data.get('channels', {}), 'version': version(path)}
        if isinstance(data.get('chips'), list):
            song['chips'] = data['chips']
        return self.send_json(200, song)

    def do_PUT(self):
        path0 = self.path.split('?', 1)[0]
        if path0.startswith('/api/presets/'):
            return self.put_preset(unquote(path0[len('/api/presets/'):]))
        name = self.api_name()
        path = song_path(name or '')
        if not path:
            return self.send_json(400, {'error': '使えない曲名（\\ / : * ? " < > | は不可）'})
        try:
            data = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))))
            channels = data['channels']
            if not isinstance(channels, dict) or not all(isinstance(v, str) for v in channels.values()):
                raise ValueError
            chips = data.get('chips')
            if chips is not None and (not isinstance(chips, list) or len(chips) > 16
                                      or not all(isinstance(c, str) and CHIP_ID.match(c) for c in chips)):
                raise ValueError
        except (ValueError, KeyError, TypeError):
            return self.send_json(400, {'error': '形式が不正'})
        if self.headers.get('If-None-Match') == '*' and path.exists():
            return self.send_json(409, {'error': '同じ名前の曲がある'})
        # If-Match：画面で開いたときの版。別のところで保存されて版が変わっていたら上書きしない
        expected = self.headers.get('If-Match')
        if expected and path.exists() and version(path) != expected:
            return self.send_json(409, {'error': '別のところで保存された新しい版があります', 'version': version(path)})
        SONGS.mkdir(exist_ok=True)
        tmp = path.with_name(path.name + '.tmp')
        song = {'name': path.stem, 'channels': channels}
        if chips is not None:
            song['chips'] = chips
        tmp.write_text(json.dumps(song, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        os.replace(tmp, path)      # 書きかけのファイルが残らないよう、一時ファイルから置き換える
        return self.send_json(200, {'name': path.stem, 'version': version(path)})


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    # 保存APIがあるので、LAN には公開せず自分のPCからだけ受ける
    server = ThreadingHTTPServer(('127.0.0.1', port), Handler)
    print(f'http://localhost:{port}/  (songs → {SONGS})', flush=True)
    server.serve_forever()
