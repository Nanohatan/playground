"""Temporary authenticated HTTPS bridge to VS Code's localhost port on macOS."""
import argparse
import base64
import hashlib
import http.client
import ipaddress
import os
from pathlib import Path
import re
import secrets
import ssl
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PRIVATE = Path(__file__).resolve().parent / "private"
LOCAL = "127.0.0.1"
PORT = 8765


def interface(address):
    output = subprocess.check_output(["/sbin/ifconfig"], text=True)
    choices = []
    for ip, mask in re.findall(r"inet ([0-9.]+) netmask (0x[0-9a-f]+)", output):
        if not ip.startswith(("192.168.", "10.")) and ipaddress.ip_address(ip) not in ipaddress.ip_network("172.16.0.0/12"):
            continue
        if address and ip != address:
            continue
        net = ipaddress.ip_interface(f"{ip}/{ipaddress.IPv4Address(int(mask,16))}")
        if net.network.prefixlen >= 8:
            choices.append(net)
    if len(choices) != 1:
        raise SystemExit("Wi-FiのIPv4アドレスを指定してください。python3 mobile.py --ip 192.168.x.x")
    return choices[0]


class Bridge(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def do_GET(self):
        self.forward(False)

    def do_POST(self):
        self.forward(True)

    def forward(self, post):
        origin = self.server.origin
        if (ipaddress.ip_address(self.client_address[0]) not in self.server.network
                or self.headers.get("Host") != origin[8:]):
            return self.send_error(403)
        if not secrets.compare_digest(self.headers.get("Authorization","").encode(),self.server.auth):
            self.send_response(401)
            self.send_header("WWW-Authenticate",'Basic realm="Novel Maker"')
            self.send_header("Cache-Control","no-store")
            self.end_headers()
            return
        if not self.path.startswith("/") or self.path.startswith("//"):
            return self.send_error(400)
        headers = {}
        body = None
        if post:
            if (self.headers.get("Origin") != origin or self.headers.get("X-Editor") != "1"
                    or self.headers.get_content_type() != "application/json"):
                return self.send_error(403)
            try:
                size = int(self.headers.get("Content-Length","0"))
            except ValueError:
                return self.send_error(400)
            if not 0 < size <= 3200000:
                return self.send_error(413)
            body = self.rfile.read(size)
            if len(body) != size:
                return self.send_error(400)
            headers = {"Origin":f"http://{LOCAL}:{PORT}", "Content-Type":"application/json",
                       "X-Editor":"1","X-Project":self.headers.get("X-Project","original")}
        conn = http.client.HTTPConnection(LOCAL,PORT,timeout=240)
        try:
            conn.request(self.command,self.path,body,headers)
            result=conn.getresponse()
            content=result.read()
            mime=result.getheader("Content-Type","application/octet-stream")
        except (OSError,http.client.HTTPException):
            return self.send_error(502,"Check the Dev Container and forwarded port 8765")
        finally:
            conn.close()
        self.send_response(result.status)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(len(content)))
        self.send_header("Cache-Control","no-store")
        self.send_header("X-Frame-Options","DENY")
        self.send_header("Referrer-Policy","no-referrer")
        self.end_headers()
        self.wfile.write(content)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--ip")
    args=parser.parse_args()
    net=interface(args.ip)
    origin=f"https://{net.ip}:8766"
    password=secrets.token_urlsafe(15)
    os.umask(0o077)
    PRIVATE.mkdir(exist_ok=True)
    note=PRIVATE/"mobile.txt"
    with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer((str(net.ip),8766),Bridge) as server:
        cert=Path(tmp)/"cert.pem"
        key=Path(tmp)/"key.pem"
        config=Path(tmp)/"cert.cnf"
        config.write_text(f"[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\nCN={net.ip}\n[ext]\nsubjectAltName=IP:{net.ip}\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n")
        subprocess.run(["openssl","req","-x509","-newkey","rsa:2048","-nodes","-sha256","-days","1",
                        "-config",str(config),"-keyout",str(key),"-out",str(cert)],check=True,capture_output=True)
        context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.minimum_version=ssl.TLSVersion.TLSv1_2
        context.load_cert_chain(cert,key)
        server.socket=context.wrap_socket(server.socket,server_side=True,do_handshake_on_connect=False)
        server.network=net.network
        server.origin=origin
        server.auth=b"Basic "+base64.b64encode(("novel:"+password).encode())
        fingerprint=hashlib.sha256(ssl.PEM_cert_to_DER_cert(cert.read_text())).hexdigest().upper()
        note.unlink(missing_ok=True)
        with note.open("x") as file:
            file.write(f"{origin}/\nユーザー名 novel\nパスワード {password}\n証明書 SHA-256 {fingerprint}\nPID {os.getpid()}\n")
        print(f"{origin}/  ログイン情報 {note}  2時間で停止（Ctrl+Cでも停止）",flush=True)
        timer=threading.Timer(7200,server.shutdown)
        timer.daemon=True
        timer.start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            timer.cancel()
            note.unlink(missing_ok=True)


if __name__=="__main__":
    main()
