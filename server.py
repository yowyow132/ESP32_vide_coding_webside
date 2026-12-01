"""
ESP32 AI 指揮官 — 本機靜態伺服器 ＋ OpenAI Responses API 代理
================================================================
- 預設於 http://127.0.0.1:8090 提供網頁介面
- 提供 /api/openai 轉送 OpenAI /v1/responses，避免瀏覽器直接連線遇 CORS 限制
- 嚴格不記錄、不寫入任何 API Key
"""

import argparse
import http.server
import json
import mimetypes
import os
import socketserver
import ssl
import sys
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path
from urllib.parse import urlparse

if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

ROOT_DIR = Path(__file__).resolve().parent
DEFAULT_BASE_URL = "https://api.openai.com/v1"

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("text/plain", ".py")

FORBIDDEN_FILES = {"server.py", "run.bat", "flash_esp32.bat", ".env", ".gitignore"}
FORBIDDEN_DIRS = {".git", ".venv", "__pycache__"}


def is_allowed_base_url(raw: str) -> bool:
    try:
        parsed = urlparse(raw.strip())
    except Exception:
        return False
    if parsed.scheme == "https" and parsed.netloc:
        return True
    if parsed.scheme == "http" and parsed.hostname in ("127.0.0.1", "localhost"):
        return True
    return False


def sanitize_ssl_keylog_env():
    """Ignore SSLKEYLOGFILE when it points to an unwritable/missing directory."""
    keylog = (os.environ.get("SSLKEYLOGFILE") or "").strip()
    if not keylog:
        return
    try:
        ssl.create_default_context()
    except OSError as exc:
        os.environ.pop("SSLKEYLOGFILE", None)
        print(
            f"[提示] 偵測到無效的 SSLKEYLOGFILE（{keylog}：{exc}），已於本伺服器略過。",
            flush=True,
        )


class AppHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):
        # 僅輸出精簡請求路徑，絕不印出 Authorization Header
        sys.stdout.write(f"[HTTP] {self.address_string()} - {format % args}\n")
        sys.stdout.flush()

    def _send_bytes(self, status: int, content_type: str, body: bytes):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_json(self, status: int, data: dict):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self._send_bytes(status, "application/json; charset=utf-8", body)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/health":
            self._send_json(200, {"ok": True, "proxy": True})
            return

        rel_path = parsed.path.lstrip("/") or "index.html"
        if rel_path.endswith("/"):
            rel_path += "index.html"

        try:
            target = (ROOT_DIR / rel_path).resolve()
            target.relative_to(ROOT_DIR)
        except Exception:
            self._send_bytes(403, "text/plain; charset=utf-8", b"Forbidden")
            return

        if any(part in FORBIDDEN_DIRS for part in target.parts) or target.name in FORBIDDEN_FILES:
            self._send_bytes(403, "text/plain; charset=utf-8", b"Forbidden")
            return

        if not target.is_file():
            self._send_bytes(404, "text/plain; charset=utf-8", b"Not Found")
            return

        mime, _ = mimetypes.guess_type(str(target))
        if not mime:
            mime = "application/octet-stream"
        if mime.startswith("text/") or mime in ("application/javascript", "application/json"):
            mime = f"{mime}; charset=utf-8"

        self._send_bytes(200, mime, target.read_bytes())

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path != "/api/openai":
            self._send_json(404, {"error": {"message": "Not Found"}})
            return

        auth = (self.headers.get("Authorization") or "").strip()
        if not auth.lower().startswith("bearer ") or len(auth) < 12:
            self._send_json(401, {"error": {"message": "缺少有效的 OpenAI API Key (Authorization Bearer)"}})
            return

        base_url = (self.headers.get("X-OpenAI-Base-URL") or DEFAULT_BASE_URL).strip().rstrip("/")
        if not is_allowed_base_url(base_url):
            self._send_json(400, {"error": {"message": "不允許的 Base URL（僅支援 https:// 或本機 localhost）"}})
            return

        try:
            length = int(self.headers.get("Content-Length") or "0")
        except ValueError:
            length = 0
        if length <= 0 or length > 2_000_000:
            self._send_json(400, {"error": {"message": "無效的請求內容長度"}})
            return

        body = self.rfile.read(length)
        target_url = f"{base_url}/responses"
        req = urllib.request.Request(
            target_url,
            data=body,
            method="POST",
            headers={
                "Content-Type": "application/json",
                "Authorization": auth,
            },
        )

        try:
            sanitize_ssl_keylog_env()
            with urllib.request.urlopen(req, timeout=120) as resp:
                resp_body = resp.read()
                ctype = resp.headers.get("Content-Type") or "application/json; charset=utf-8"
                self._send_bytes(resp.status, ctype, resp_body)
        except urllib.error.HTTPError as err:
            err_body = err.read()
            ctype = err.headers.get("Content-Type") if err.headers else None
            if not ctype:
                ctype = "application/json; charset=utf-8"
            self._send_bytes(err.code, ctype, err_body or b"{}")
        except urllib.error.URLError as err:
            self._send_json(502, {"error": {"message": f"無法連線至 OpenAI API：{err.reason}"}})
        except Exception as exc:
            self._send_json(502, {"error": {"message": f"代理轉送發生錯誤：{exc}"}})


class ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main():
    sanitize_ssl_keylog_env()
    parser = argparse.ArgumentParser(description="ESP32 AI 指揮官本機伺服器")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8090)
    parser.add_argument("--open", action="store_true", help="啟動後自動開啟瀏覽器")
    args = parser.parse_args()

    url = f"http://{args.host}:{args.port}/"
    server = ThreadingHTTPServer((args.host, args.port), AppHandler)
    print("=" * 56)
    print("ESP32 AI 指揮官伺服器已啟動")
    print(f"  開啟網址：{url}")
    print("  API 代理：POST /api/openai -> OpenAI /v1/responses")
    print("=" * 56, flush=True)

    if args.open:
        try:
            webbrowser.open(url)
        except Exception:
            pass

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
