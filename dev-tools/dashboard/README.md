> **Note (erd-transcription):** original design notes from the earlier repo. Paths and start commands below are outdated; how to start: [README.md](../../README.md).

# ERD-Erfassung Dashboard (nx)

React+Vite-Dashboard auf **Port 5180**. Datenquelle: `data-prep/data/06-jsoned/`,
Manifeste/Drafts/Logs unter `sindbad/dataprep/`.

## Schnellstart -- "nicht das erste Mal" (nach Rechner-Neustart)

```bash
cd data-prep/dashboard
npm run dev
```

Dann http://localhost:5180 oeffnen. Das war's -- kein `npm install`, kein venv,
kein Build.

Der comparator-service auf Port 8000 laeuft als Docker-Container mit
`restart: unless-stopped`, kommt also mit Docker Desktop von allein wieder hoch.
Kurz gegenpruefen, bevor man das Dashboard falsch verdaechtigt:

```bash
curl http://localhost:8000/health          # erwartet: 200
docker ps --filter name=graph-comparator   # erwartet: Up
```

Falls er doch aus ist:

```bash
docker compose -f graph-comparator-service/docker-compose.yml up -d
```

**Symptome, wenn 8000 fehlt:** Dashboard laedt, aber Overview-Scan,
Reference-Match und Promote liefern Fehler. Export laeuft auch ohne Comparator
durch (liest nur `data/07-final`).

## Was sonst noch laufen muss

| Teil | Wie | Nach Neustart |
|---|---|---|
| Vite-Devserver + API (Port 5180) | `npm run dev` in `data-prep/dashboard/` | **muss man selbst starten** |
| comparator-service (Port 8000) | Docker, `graph-comparator-service/docker-compose.yml` | startet automatisch mit Docker Desktop |
| `graph_comparator_tools` (Python-CLI) | globales Python 3.11, editable installiert | nichts zu tun |

Das Dev-Backend (`devserver/plugin.js`) spawnt die Python-CLIs mit
`cwd=data-prep/` -- Overview-Scan, Reference-Match, Promote, Export laufen also
ueber `PYTHON_BIN` (Default `python`), nicht ueber ein venv.

Ueberschreibbar per Env: `COMPARATOR_URL` (Default `http://localhost:8000`),
`PYTHON_BIN` (Default `python`).

## Erstes Mal / neue Maschine

```bash
# 1. Node-Deps
cd data-prep/dashboard && npm install

# 2. Python-Tools editable installieren (aus der Repo-Wurzel)
pip install -e graph-comparator-tools

# 3. Comparator bauen und starten
docker compose -f graph-comparator-service/docker-compose.yml up -d --build
```

## Smoke-Test

```bash
curl http://localhost:5180/api/overview-nx | head -c 200
```

Liefert `{"ok":true,...,"kpis":{...}}` -- damit sind Vite, Dev-Backend,
Python-CLI und Comparator gemeinsam bestaetigt.

## Port 5180, nicht 5173

5173 gehoert dem alten jsx-Dashboard (Datenstand `05-migration`), 5174 war auf
dieser Maschine belegt. `strictPort: true` -- wenn 5180 besetzt ist, startet
Vite nicht und weicht auch nicht aus.
