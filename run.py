import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
PORT = int(os.environ.get("GIFTBOX_PORT", "20050"))
os.environ["GIFTBOX_PORT"] = str(PORT)


def sh(cmd: list[str], cwd: Path) -> None:
    subprocess.run(cmd, cwd=cwd, check=True, shell=(os.name == "nt"))


def ensure_python_deps() -> None:
    try:
        import fastapi, socketio, uvicorn  # noqa: F401
    except ImportError:
        sh([sys.executable, "-m", "pip", "install", "-r", "requirements.txt"], ROOT)


def ensure_web(force: bool) -> None:
    if (WEB / "dist" / "index.html").exists() and not force:
        return
    if not shutil.which("npm"):
        sys.exit("Node.js не найден. Установите Node 20+ с https://nodejs.org и повторите запуск.")
    if not (WEB / "node_modules").exists():
        sh(["npm", "install", "--no-audit", "--no-fund"], WEB)
    sh(["npm", "run", "build"], WEB)


def main() -> None:
    ensure_python_deps()
    ensure_web("--build" in sys.argv)
    from server.net import lan_ips

    ips = lan_ips()
    print("\n  Giftbox запущен\n")
    print(f"  Экран хоста (откройте на ноутбуке/проекторе): http://giftbox.mrrabbitson.lol:{PORT}/host")
    for ip in ips:
        print(f"  Телефоны в той же Wi-Fi сети:                http://{ip}:{PORT}/play")
    print(f"  Метрики для отчёта:                          http://giftbox.mrrabbitson.lol:{PORT}/stats\n")
    import uvicorn

    uvicorn.run("server.main:app", host="0.0.0.0", port=PORT, log_level="warning")


if __name__ == "__main__":
    main()
