> **Note (erd-transcription):** original design notes from the earlier repo. Paths and start commands below are outdated; how to start: [README.md](../README.md).

# ERD-Erfassungstool

Eigenständiges Werkzeug zur Übertragung studentischer ERD-Diagramme (PNG) in
JSON. Kein Zugriff aufs Hauptrepo, kein Python, kein Netz nach außen.

**Stand:** alle vier Etappen sind umgesetzt. Etappe 1 bis 3: eigenständiger
Server, Datenmodell mit Teilnehmerlisten, kanonische Ausgabe, Diff, Journal,
Container und die Kernschleife samt Oberfläche. Etappe 4: Punkte, Avatar,
Vitrine, Übergangskarte, Abzeichen und der Shop als eigener Dienst.

## Nach einem Rechner-Neustart

Nichts. Beide Dienste stehen auf `restart: unless-stopped` und kommen mit
Docker Desktop von allein wieder hoch — einfach http://localhost:8080 öffnen.

Wenn die Seite nicht kommt: Docker Desktop braucht nach dem Anmelden eine
Weile, bis die Container laufen. Erst nachsehen, dann eingreifen:

```bash
docker compose ps            # erwartet: erfassung + shop, Up (healthy)
docker compose up -d         # nur falls nicht — ohne --build, es ist ja gebaut
```

`--build` braucht es nur, wenn sich der Code geändert hat. Vom Tablet aus geht
es über die LAN-Adresse: http://192.168.178.35:8080. Die steckt auch fest in
`SHOP_URL` in der `docker-compose.yml` — vergibt der Router dem Rechner eine
andere Adresse, zeigt der Verweis aus der Vitrine ins Leere und muss dort
nachgezogen werden.

Kein `npm start` daneben starten, solange die Container laufen: der Port 8080
ist dann belegt und die beiden Stände schreiben in verschiedene `out/`-Bäume.

## Die Musterlösungs-Instanz (Port 5182)

Ein zweiter Server auf denselben Code, aber mit eigenem `DATA_DIR`/`OUT_DIR`:
darin werden die **Musterlösungen** erfasst, nicht die Einsendungen. Läuft
nicht im Container und startet nach einem Neustart **nicht** von allein:

```powershell
$s = "C:\pfad\zu\musterloesung"
$env:DATA_DIR = "$s\data"; $env:OUT_DIR = "$s\out"
$env:ERFASSER = "anna"; $env:PORT = "5182"; $env:SHOP_URL = ""
node server/index.js          # aus erd-erfassung/ heraus
```

Dann http://localhost:5182. Der Bestand liegt in
`sindbad/dataprep/musterloesung/` — bewusst dort und nicht unter
`erd-erfassung/`, weil `data/` und `out/` hier gitignored sind und der Stand
sonst unversioniert wäre.

**Der 000-Trick.** Eine Musterlösung ist für das Werkzeug nichts anderes als
eine Einsendung. Sie hängt als Item `000` im Baum, mit der `reference.png` der
Aufgabe unter dem Namen `submission.png`:

```
data/bankfiliale/000/submission.png   <- 06-jsoned/bankfiliale/reference.png
data/krankenhaus/000/submission.png   <- 06-jsoned/krankenhaus/reference.png
```

Und zwar **ohne `reference.json` daneben** — genau deren Fehlen schaltet den
Freiform-Modus frei (`uebernehmen.js`: „keine reference.json — Erfassung läuft
ohne Musterlösung"). Mit Musterlösung im Ordner gäbe es nichts zu erfassen,
man würde die Lösung gegen sich selbst abgleichen.

Das Ergebnis ist `out/<task>/000/anna/submission.json`. Das ist die künftige
`reference.json` der Aufgabe: von Hand nach
`data-prep/data/06-jsoned/<task>/reference.json` legen — `npm run uebernehmen`
nimmt Musterlösungen bewusst nicht mit.

Warum eine eigene Instanz und nicht der 8080-Container: das produktive `out/`
bleibt unberührt, und die Warteschlange zeigt zwei Items statt hundertsechzig.

## Loslegen

Das hier ist der Weg beim ersten Mal oder zum Entwickeln ohne Container:

```bash
npm run beispiel      # legt ./data mit zwei Aufgaben an (ohne echte Daten)
npm start             # http://localhost:8080
npm run shop          # http://localhost:8081 — eigener Dienst, optional
npm test              # 88 Tests: Kern, Kernschleife, Spiel, beide Dienste, echte Daten
```

Mit Container:

```bash
docker compose up --build      # Erfassung auf 8080, Shop auf 8081
```

`./data` wird read-only gemountet, `./out` beschreibbar. Der gesamte Ertrag
steckt in `out/`: ins Hauptrepo ziehen, sichern oder wegwerfen ist jeweils
ein einziger Vorgang.

## Aufbau

```
core/      isomorph, ohne React — läuft im Server UND im Browser
  ids.js         slugify / disambigId / edgeKey
  model.js       Wire-Format <-> Erfassungszustand (Teilnehmerlisten!)
  canonical.js   kanonische IDs und byte-stabile Serialisierung
  diff.js        Musterlösung -> Endstand als Operationsliste
  journal.js     Ereignisvokabular und Auswertung
  dot.js         DOT-Erzeugung (ersetzt render_dot.py)
  points.js      Punktewirtschaft
  renames.js     Umbenennungen als eigene Spur (Bezeichnervarianten)
  avatar.js      Avatar als SVG aus Parametern — keine Bilddatei, kein Paket
  shop.js        Artikelbestand: 33 Stück, 2.860 Punkte
  abzeichen.js   Abzeichen, aus points.jsonl und index.json abgeleitet
server/    node:http, kein Framework
public/    die Oberfläche — ES-Module direkt, kein Bündel, kein Bauschritt
  app.css        ein Stilblatt; Typfarben aus core/dot.js
  js/erfassung.js  Zustand, Rückgängig, Journalpuffer, Speichern
  js/tasten.js     Tastenbelegung — eine Tabelle für Bedienung und `?`
  js/liste.js      Elementliste, Inline-Editor, Ergänzungszeile
  js/buehne.js     Bildfläche: schieben, zoomen, Marker, Radierer
  js/graph.js      Live-Graph (eigener Layoutlauf) und DOT
test/      node:test, Kern und Ende-zu-Ende
  echt/          echte Musterlösung + zwei Einsendungen (autovermietung), nicht im Repo
design.md  Begleitdokument (Konzept 10) — Grundriss, Tasten, Zustände
```

## Umgebung

| Variable     | Vorgabe         | Zweck                                           |
| ------------ | --------------- | ----------------------------------------------- |
| `DATA_DIR` | `./data`      | Eingabe, read-only                              |
| `OUT_DIR`  | `./out`       | Ausgabe                                         |
| `PORT`     | `8080`        |                                                 |
| `ERFASSER` | `max,anna`    | Namensauswahl ohne Passwort                     |
| `SHOP_DIR` | `./shop-data` | Bestand des Shops —**nur gelesen**       |
| `SHOP_URL` | —              | Verweis aus der Vitrine; leer heißt: kein Shop |

Und für den Shop-Dienst:

| Variable       | Vorgabe          | Zweck                                    |
| -------------- | ---------------- | ---------------------------------------- |
| `LEDGER_DIR` | `./out/_state` | Punkteprotokoll —**nur gelesen**  |
| `SHOP_DIR`   | `./shop-data`  | eigener Bestand — der einzige Schreiber |
| `PORT`       | `8081`         |                                          |

## Was aus dem alten Dashboard übernommen wurde

`slugify`/`disambigId` unverändert, die Umwandlungslogik des `normalizer.js`
sinngemäß (mit Teilnehmerlisten statt `source`/`target`), das atomare
Schreiben. Die `ImageStage` sollte laut Konzept unverändert übernommen werden; der
Code lag dem Bestand aber nicht bei und ist in `public/js/buehne.js` neu
gebaut — Verschieben, Zoomen, Marker, Radierer, Spur je Element.

Nicht übernommen: Python-Endpunkte, Vite-Plugin-Backend, Meta-Block,
JSON-Editor, Fremdansichten, `extraEdges` als Bedienfunktion.

## Bedienung

Die Erfassung läuft ohne Maus, bis auf das Markieren im Bild. `?` zeigt die
Übersicht; die wichtigsten:

| Taste                          | Wirkung                                     |
| ------------------------------ | ------------------------------------------- |
| `Enter`                      | ist im Bild → springt aufs nächste offene |
| `X`                          | nicht im Bild → springt weiter             |
| `↓`/`↑` bzw. `J`/`K` | nächstes / vorheriges Element              |
| `U`, `Strg+Z`              | rückgängig                                |
| `R` `A` `N`              | umbenennen · Attribut · neues Element     |
| `F`                          | unsicher kennzeichnen (mit Notiz)           |
| `M` `P` `E`              | Marker · Verschieben · Radierer           |
| `D`                          | zurückstellen                              |
| `Strg+Enter`                 | abschließen                                |

Der Fortschritt oben ist keine Leiste, sondern **eine Sprosse je Element der
Musterlösung**, eingefärbt nach Typ. Man sieht damit nicht nur, wie viel
entschieden ist, sondern auch wo die Lücken sind. Ergänzungen stehen als
eigener Zähler daneben und gehen nie in den Nenner ein — der Balken kann
nicht rückwärts laufen.

Vollständig ist nicht fertig: **Abschließen bleibt ein bewusster Klick**,
weil man auch bei hundert Prozent noch etwas ergänzen können muss.

## Oberfläche ohne Bauschritt

Es gibt kein Frontend-Bündel. Der Browser lädt ES-Module direkt aus
`public/js/`, und `core/` liefert der Server unverändert aus — der Kern ist
genau dafür React-frei gehalten. Folgen: weiterhin keine einzige
Abhängigkeit, kein `npm ci` im Container, kein Netz beim Bauen, und die
Umwandlungslogik existiert einmal statt einmal im Server und einmal
kompiliert daneben.

Der Live-Graph rechnet aus demselben Grund selbst, statt wasm-graphviz
mitzuliefern. Für die Frage „stimmt der gebaute Graph?" reicht ein
Federlauf über zwanzig Knoten; wer ein sauberes Bild braucht, nimmt den
DOT-Quelltext daneben. Ein Wechsel auf wasm-graphviz beträfe nur
`public/js/graph.js`.

## Schnellergänzung

Was in den **eigenen** bereits abgeschlossenen Erfassungen derselben Aufgabe
mindestens zweimal ergänzt wurde, erscheint als Tippkürzel unter der
Ergänzungszeile (`GET /api/haeufig/:task`). Reines Auszählen, keine
Vorhersage — Vorbelegungen oder Hinweise der Art „fehlt vermutlich" lenken
den Blick, und am Ende erfasst man die eigene Statistik statt das Diagramm.

Nur die eigenen: zöge die Auszählung fremde Erfassungen heran, wäre die
Zweiterfassung nicht mehr unbeeinflusst.

## Umbenennungen

Beim Abschließen entsteht neben den vier Dateien eine fünfte Spur:
`out/_state/umbenennungen.jsonl`. Jede Zeile ist ein Paar aus dem Wort der
Musterlösung und dem Wort des Studenten — `Ort`/`Standort`, `Telefon`/`Tel`,
`betreibt`/`Betreiben`.

Das Vokabular der Korrektur bleibt davon unberührt: eine umbenannte Beziehung
ist im Diff weiterhin `rename`, ein umbenanntes Attribut weiterhin
`attr_remove` + `attr_add`. Die Liste läuft nur nebenher mit, weil über
hundert Einsendungen eine brauchbare Sammlung echter Bezeichnervarianten
zusammenkommt.

`GET /api/umbenennungen[?task=…]` liefert die Auswertung (welches Wort wurde
wie oft wodurch ersetzt) und die Rohzeilen dahinter.

Attribute werden dafür über die **ID** gepaart, nicht über das Label — die ID
stammt aus der Musterlösung und überlebt das Umbenennen. Nur Ergänzungen
bekommen beim Kanonisieren eine neue ID aus ihrem Namen.

## Punkte, Avatar, Shop

Zehn Punkte je abgeschlossener Einsendung mal Schwierigkeitsfaktor, dazu die
Tagesserie — und **fünfzehn für jede Einsendung, die aus der Verifikation als
„passt" zurückkommt**. Das ist der größte Einzelposten, und zwar mit Absicht:
Sorgfalt zahlt sich damit besser aus als Tempo. Ausdrücklich keine Punkte pro
Element (sonst lohnt sich Aufblähen) und keine Zeitboni (sonst lohnt sich
Hetzen).

Die Verifikationsboni kommen in Schüben. Werden im Hauptrepo acht Stück am
Stück bestätigt, steht beim nächsten Anmelden „8 Einsendungen von der
Verifikation bestätigt: +120" — ein zweiter Belohnungsmoment ohne jeden
Zusatzaufwand.

Der Avatar wird **erzeugt, nicht gezeichnet**: `core/avatar.js` baut aus vier
Parametern ein SVG, aus dem Formenvorrat der Chen-Notation. Der Kopf ist eine
Entität, der Körper eine Beziehung, dazwischen eine Kante, die Augen sind
Attribute, der Ohrring ein unterstrichenes Attribut — also ein
Primärschlüssel. Keine Bilddatei im Abbild, kein Paket, keine Verbindung nach
außen. Der Shop verkauft schlicht Parameterwerte.

**Verkauft wird nur Zierrat, nie Bedienkomfort.** Dunkelmodus, Schriftgröße,
sichtbarer Fokus und alle Tastenkürzel sind von Anfang an da. Ergonomie hinter
Punkte zu sperren, macht das Werkzeug für den, der damit arbeiten muss,
schlechter. Jede Kategorie hat außerdem einen kostenlosen Standardwert — sonst
verkaufte der Shop die Grundausstattung.

Die Erfassungsseite selbst bleibt frei von Spielkram. Dort zählt nur das
Diagramm; das Einzige, was durchschlägt, ist der gekaufte Stift, und den sieht
man am Strich, nicht an einer Zahl.

### Zwei Dienste, zwei Dateien, je ein Schreiber

Der Shop ist ein eigener Dienst mit eigenem Abbild. Er kennt vom übrigen
Bestand drei Dateien, alle rein und ohne Dateizugriff: `core/shop.js`,
`core/avatar.js` und aus `core/points.js` nur den Kontostand. Nichts aus
`server/`, nichts aus `public/` — `GET /core/model.js` beantwortet er mit 404.

Verbunden sind beide nicht über eine Schnittstelle, sondern über zwei Dateien:

| Datei                             | schreibt  | liest     |
| --------------------------------- | --------- | --------- |
| `out/_state/points.jsonl`       | Erfassung | Shop      |
| `shop-data/bestand.<user>.json` | Shop      | Erfassung |

Beide Richtungen sind read-only gemountet. Deshalb braucht es keine Sperre
zwischen den Diensten, und ein ausgefallener Shop macht die Gegendatei nur
alt, nicht kaputt: **fällt er aus, läuft die Erfassung weiter** — sie liest
den Bestand als Datei, statt zu fragen, und merkt gar nicht, ob er läuft.

Ohne Shop trägt man die Standardausstattung. Das ist kein Fehlerfall, sondern
der erste Tag.

### Echte Belohnungen

Eine Einlösung erzeugt ohnehin nur einen Antrag, der bestätigt wird — deshalb
steht „Kaffee geht auf mich" für 300 Punkte als eine Zeile in derselben
Artikelliste wie die Frisuren. Sie zieht aus demselben Topf: wer Kaffee will,
verzichtet auf zwei Frisuren. Ein abgelehnter Antrag gibt die Punkte frei.
