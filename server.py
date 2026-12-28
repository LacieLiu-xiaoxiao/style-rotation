#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
风格轮动信号台 · 在线服务
- 静态托管 index.html / assets / data
- GET /data/data.json 时按需刷新（默认 30 分钟内不重复抓取；?force=1 强制）
- GET|POST /api/refresh 手动触发一次刷新，返回 JSON

启动: python3 server.py    （监听环境变量 PORT，默认 3000）
"""
import json
import os
import subprocess
import sys
import threading
import time
import urllib.parse
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(ROOT, "data", "data.json")
TTL = 1800            # 自动刷新间隔（秒）
FORCE_COOLDOWN = 45   # 手动强刷最小间隔（秒）

_lock = threading.Lock()
_state = {"last_ok": 0.0, "last_try": 0.0, "last_err": None, "last_log": "", "last_ms": 0}

if os.path.exists(DATA):
    _state["last_ok"] = os.path.getmtime(DATA)


def refresh(force=False):
    """调用 scripts/update.py 抓取最新收盘并重算 data.json。阻塞直到完成或失败。"""
    now = time.time()
    with _lock:
        if force:
            if now - _state["last_try"] < FORCE_COOLDOWN:
                return
        else:
            if now - _state["last_ok"] < TTL:
                return
        _state["last_try"] = now
        env = dict(os.environ, TZ="Asia/Shanghai")
        t0 = time.time()
        try:
            r = subprocess.run(
                [sys.executable, os.path.join(ROOT, "scripts", "update.py")],
                cwd=ROOT, env=env, capture_output=True, text=True, timeout=90,
            )
            _state["last_ms"] = int((time.time() - t0) * 1000)
            _state["last_log"] = ((r.stdout or "") + (r.stderr or ""))[-800:]
            if r.returncode == 0:
                _state["last_ok"] = time.time()
                _state["last_err"] = None
            else:
                _state["last_err"] = (r.stderr or r.stdout or "")[-300:]
        except Exception as e:  # noqa
            _state["last_ms"] = int((time.time() - t0) * 1000)
            _state["last_err"] = str(e)


def snapshot():
    try:
        with open(DATA, "r", encoding="utf-8") as f:
            d = json.load(f)
        return {
            "ok": _state["last_err"] is None,
            "data_date": d.get("latest", {}).get("date"),
            "ratio": d.get("latest", {}).get("ratio"),
            "zone": d.get("latest", {}).get("zone"),
            "generated_at": d.get("meta", {}).get("generated_at"),
            "err": _state["last_err"],
            "refresh_ms": _state["last_ms"],
            "refresh_log": _state["last_log"],
        }
    except Exception as e:  # noqa
        return {"ok": False, "err": str(e)}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        if u.path == "/data/data.json":
            q = urllib.parse.parse_qs(u.query)
            force = q.get("force", ["0"])[0] in ("1", "true", "yes")
            refresh(force)
        elif u.path == "/api/refresh":
            refresh(True)
            self._json(snapshot())
            return
        elif u.path == "/api/status":
            self._json(snapshot())
            return
        super().do_GET()

    def do_POST(self):
        u = urllib.parse.urlparse(self.path)
        if u.path == "/api/refresh":
            refresh(True)
            self._json(snapshot())
            return
        self.send_error(405)


def main():
    port = int(os.environ.get("PORT", "3000"))
    # 启动后后台预热一次（不阻塞端口就绪）
    threading.Thread(target=refresh, kwargs={"force": True}, daemon=True).start()
    srv = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print(f"serving {ROOT} on 0.0.0.0:{port}", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
