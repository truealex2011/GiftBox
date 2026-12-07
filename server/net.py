import os
import socket


def lan_ips() -> list[str]:
    found: list[str] = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        found.append(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if ip not in found and not ip.startswith("127."):
                found.append(ip)
    except OSError:
        pass
    return found or ["127.0.0.1"]


def base_url() -> str:
    override = os.environ.get("GIFTBOX_PUBLIC_URL")
    if override:
        return override.rstrip("/")
    port = os.environ.get("GIFTBOX_PORT", "20050")
    return f"http://giftbox.mrrabbitson.lol:{port}"
