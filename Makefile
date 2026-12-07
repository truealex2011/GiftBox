PY ?= python

.PHONY: dev build install tts

dev:
	$(PY) run.py

install:
	$(PY) -m pip install -r requirements.txt
	cd web && npm install

build:
	cd web && npm run build

tts:
	$(PY) server/scripts/tts.py
