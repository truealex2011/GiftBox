import argparse
import asyncio
import json
import os
import re
import sys
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[2]
VOICE_JSON = ROOT / "content" / "voice.json"
OUT = ROOT / "web" / "public" / "voice"
API = "https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"


def load_env() -> None:
    env = ROOT / ".env"
    if not env.exists():
        return
    for line in env.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def spoken(line: str | dict) -> str:
    if isinstance(line, dict):
        return line.get("tts") or line["text"]
    return line


def clean_name(text: str) -> str:
    return re.sub(r"\s{2,}", " ", text.replace("{name}", "")).strip()


async def synth(client: httpx.AsyncClient, key: str, voice_id: str, model: str, text: str, path: Path) -> None:
    r = await client.post(
        API.format(voice_id=voice_id),
        headers={"xi-api-key": key, "accept": "audio/mpeg"},
        params={"output_format": "mp3_44100_128"},
        json={"text": text, "model_id": model},
    )
    r.raise_for_status()
    path.write_bytes(r.content)


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--group")
    args = ap.parse_args()
    load_env()
    key, voice_id = os.environ.get("ELEVENLABS_API_KEY"), os.environ.get("ELEVENLABS_VOICE_ID")
    model = os.environ.get("ELEVENLABS_MODEL", "eleven_v4")
    if not key or not voice_id:
        sys.exit("Укажите ELEVENLABS_API_KEY и ELEVENLABS_VOICE_ID в файле .env")
    OUT.mkdir(parents=True, exist_ok=True)
    data = json.loads(VOICE_JSON.read_text(encoding="utf-8"))
    jobs = []
    for group, lines in data.items():
        if args.group and group != args.group:
            continue
        for i, line in enumerate(lines):
            path = OUT / f"{group}_{i}.mp3"
            if path.exists() and not args.force:
                continue
            jobs.append((group, i, clean_name(spoken(line)), path))
    if not args.group or args.group == "questions":
        for kind, fname in (("q", "facts.json"), ("p", "prompts.json")):
            for item in json.loads((ROOT / "content" / fname).read_text(encoding="utf-8")):
                for i, piece in enumerate(item["text"].split("___")):
                    text = piece.strip(" ,.—-")
                    path = OUT / f"{kind}_{item['id']}_{i}.mp3"
                    if text and (args.force or not path.exists()):
                        jobs.append((kind, i, text, path))
    sem = asyncio.Semaphore(3)
    async with httpx.AsyncClient(timeout=120) as client:
        async def run(group: str, i: int, text: str, path: Path) -> None:
            async with sem:
                try:
                    await synth(client, key, voice_id, model, text, path)
                    print(f"ok   {path.name}")
                except httpx.HTTPError as e:
                    print(f"FAIL {path.name}: {e}")
        await asyncio.gather(*(run(*j) for j in jobs))
    print(f"Готово: {len(jobs)} файлов в {OUT}")


if __name__ == "__main__":
    asyncio.run(main())
