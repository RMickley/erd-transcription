# design.md — Begleitdokument

Für jedes Bedienelement: wo es sitzt, was es auslöst, welche Zustände es
kennt, welches Tastenkürzel darauf liegt (Konzept 10). Damit sich das
Erscheinungsbild später ändern lässt, ohne erst den Code zu lesen.

**Stand:** alle vier Etappen stehen — Server, Datenmodell, Ausgabe, die
Kernschleife samt Oberfläche und das Spiel (§7): Punkte, Avatar, Vitrine,
Übergangskarte, Abzeichen, Shop als eigener Dienst.

---

## 1. Datenmodell

Ein Erfassungszustand (`draft.json` → `state`) sieht so aus:

```js
{
  uid: "autovermietung/001",
  entities:      [{ id, kind:"entity", name, etype:"stark"|"schwach",
                    attributes:[{id,name,pk,added?}], status, added?, uncertain?, note? }],
  relationships: [{ id, kind:"relationship", name,
                    participants:[{entityId, cardinality}],   // 2..n, reflexiv erlaubt
                    attributes:[...], status, added?, uncertain?, note? }],
  isa:           [{ id, kind:"isa", name, members:[{entityId, supertype}],
                    status, added?, uncertain?, note? }],
  orphanEdges:   [ …unverändert durchgereichte Wire-Kanten… ],
  strokes:       [{ id, pts:[{x,y}], itemId }]
}
```

**`status`** ist einer von `open` · `confirmed` · `dropped` — die drei
Zustände aus Konzept 6.3. Der alte Dreier-Zyklus hieß
`open/checked/removed`; umbenannt, weil `confirmed`/`dropped` das benennen,
was die beiden ausdrücklichen Aktionen tun.

**`uncertain`** ist ein unabhängiges Kennzeichen, kein vierter Zustand, und
trägt optional `note`.

**`dropped` am Attribut** ist das Gegenstück zu `status: "dropped"` auf
Elementebene (Etappe 3). Ein gestrichenes Attribut bleibt im Zustand stehen
und fällt nur aus der Ausgabe — würde es gelöscht, wäre das Zurückholen ein
Neuanlegen und die ID aus der Musterlösung verloren. Genau die trägt aber
die Umbenennungs-Zuordnung (`renames.js`). Ein *ergänztes* Attribut
verschwindet beim Streichen ganz: es hat kein Gegenstück, das man aufheben
müsste.

**`strokes`** sind Arbeitsspur, keine Ausgabe. Sie liegen in Bildkoordinaten
(Pixeln des Originals, nicht des Bildschirms), gehören zum Entwurf und
fallen mit `draft.json` beim Abschließen weg. `denormalizeToWire` kennt sie
nicht.

**`participants` statt `source`/`target`** — der Kern von Konzept 5.4. Damit
verschwindet `extraEdges` als Bedienfunktion, ohne dass n-äre Beziehungen
zerfallen. Nebenbei behoben: der Altbestand verlor bei **reflexiven**
Beziehungen still eine Kante (`if (r.target && r.target !== r.source)`).

**`orphanEdges`** ist kein Sammeleimer mit Bedienoberfläche, sondern ein
Datenbefund: Kanten, die in keine bekannte Form passen (Attribut↔Attribut,
Entität↔Entität direkt), werden unverändert zurückgeschrieben und nie
angezeigt. Sie tauchen im Anomalienprotokoll auf, nicht in der Liste.

---

## 2. Ausgabe

| Datei | Inhalt | kanonisch? |
|---|---|---|
| `submission.json` | `erd_schlageter.v1` | ja — sortiert, feste Schlüsselfolge, keine Zeitstempel/Namen |
| `diff.json` | `erfassung.diff.v1` | ja — Operationen nach Rang und ID sortiert |
| `journal.jsonl` | Aktionsprotokoll | chronologisch, Serverzeit |
| `meta.json` | Erfasser, Status, Dauer, unsicher, verifiziert | — |
| `_state/points.jsonl` | Punkteprotokoll, einzige Quelle für den Shop | — |
| `index.json` | Auswertung ohne Baumdurchlauf | — |

**ID-Regel:** Elemente aus der Musterlösung behalten ihre ID auch beim
Umbenennen (die Umbenennung ist eine Operation *an* diesem Element).
Ergänzte Elemente bekommen ihre endgültige ID erst beim Abschließen, aus
dem Namen, den sie dann tragen. Zwei Erfasser, die beide *Rechnung*
ergänzen, erzeugen damit dieselbe ID — Voraussetzung dafür, dass die zweite
Erfassung überhaupt sinnvoll diffbar ist.

**Diff-Operationen:** `remove`, `add`, `rename`, `etype`, `cardinality`,
`participants`, `isa_member`, `attr_add`, `attr_remove`, `pk_change`.
`participants` und `isa_member` stehen nicht im Konzeptbeispiel, sind aber
nötig — sonst wären n-äre Beziehungen und ISA im Diff unsichtbar.

**Journal-Ereignisse:** die Liste aus Konzept 4.3, ergänzt um `participants`
und `etype` — aus demselben Grund. Ohne sie wären das Verschieben einer
Teilnehmermenge und der Wechsel stark/schwach die einzigen Bedienhandlungen
ohne Spur im Protokoll.

---

## 3. Endpunkte

| Route | Zweck |
|---|---|
| `GET/POST /api/session` | wer bin ich, Namensliste |
| `GET /api/queue?state=` | Warteschlange, zurückgestellte ans Ende |
| `GET /api/item/:task/:id` | Entwurf, Musterlösung, Bild-URL, Zustand, Schwierigkeit |
| `POST …/draft` | Zwischenstand **plus** Journal-Ereignisse seit dem letzten Push |
| `POST …/defer` | zurückstellen (`{grund}`) / zurückholen (`{undo:true}`) |
| `POST …/finish` | abschließen → alle vier Dateien, Punkte, `index.json` |
| `GET /api/reference/:task` | Musterlösung |
| `GET /img/:task/:id/submission.png` | Bild |
| `POST /api/dot` | Graph → DOT (ersetzt `/api/render-dot`) |
| `GET /api/haeufig/:task` | Schnellergänzung: wiederholte eigene Ergänzungen |
| `GET /api/points` | der ganze Spielstand: Stand, Verlauf, Ausstattung, Abzeichen, Statistik, Schub |
| `POST /api/points/gesehen` | Verifikationsschub abhaken (`{bis}`) |
| `POST /api/verify-import` | Rückfluss `uid;ergebnis;notiz` |
| `GET /api/presence` | wer arbeitet gerade woran |

**Ein Endpunkt für das ganze Spiel.** Die Warteschlange und die Vitrine
zeigen dieselben Zahlen; zwei Endpunkte dafür wären zwei Gelegenheiten,
verschiedene zu zeigen. Gerechnet wird alles aus `points.jsonl` und
`index.json` — es gibt keinen dritten Ort, an dem ein Punktestand gepflegt
wird, und keine Datei, in der Abzeichen stehen.

Der Shop-Dienst hat seine eigenen vier (§7.4):

| Route | Zweck |
|---|---|
| `GET /api/bestand?user=` | Artikelliste, Besitz, Kontostand, Ausstattung |
| `POST /api/kauf` | kaufen — Zierrat sofort, echte Belohnung als Antrag |
| `POST /api/anlegen` · `/api/ablegen` | tragen und abnehmen, kostet nichts |
| `POST /api/antrag` | Antrag einlösen oder zurückgeben |

Anmeldung: Name im Kopf `x-erfasser`, gegen `ERFASSER` geprüft. Kein
Passwort, kein Sperren — bei zwei Personen genügt Sichtbarkeit.

**Journal-Zeitstempel kommen vom Server.** Der Client schickt die Ereignisse
gebündelt mit dem entprellten Entwurf; die Uhr des Browsers ist für eine
Auswertung, die später Zögern messen soll, keine verlässliche Quelle. Die
Ungenauigkeit ist damit höchstens ein Entprell-Intervall.

---

## 4. Oberfläche

Buildless: der Browser lädt ES-Module direkt aus `public/js/`, `core/` liefert
der Server unverändert aus (`server/index.js`, Muster `/core/*.js`). Kein
Bündler, keine Abhängigkeit, keine Baustufe im Container — und die
Umwandlungslogik existiert genau einmal statt einmal im Server und einmal
kompiliert daneben. `core/` ist genau dafür React-frei gehalten.

```
public/
  index.html            Hülle, lädt js/app.js als Modul
  app.css               ein Stilblatt, Typfarben aus core/dot.js
  js/
    app.js              Wegweiser: #/ und #/e/<task>/<id>
    api.js              Serverzugriffe, Kopf x-erfasser
    dom.js              h() · fill() · keepFocus() · istNeubau()
    erfassung.js        Zustand, Rückgängig, Journalpuffer, Speichern
    tasten.js           Tastenbelegung — EINE Tabelle
    liste.js            Elementliste + Inline-Editor + Ergänzungszeile
    buehne.js           Bildfläche: schieben, zoomen, Marker, Radierer
    graph.js            Live-Graph (eigener Layoutlauf) + DOT
    tafeln.js           Hilfe · Abschluss · Übergangskarte · Zurückstellen · Konfetti
    zierrat.js          Avatar, Ausstattung, Punkte — alles Spielbare
    ansicht-erfassung.js   die zwei Spalten
    ansicht-warteschlange.js   Einstieg und Warteschlange
    ansicht-vitrine.js
```

### 4.1 Grundriss

| Bereich | Sitzt | Enthält |
|---|---|---|
| Streifen | oben, 76 px | zurück · uid · Leiter · Zähler · Speicherstand |
| Bühne | links, ortsfest | Bild, Markierungen, darunter die Werkzeugleiste |
| Werkzeugleiste | unter der Bühne, 76 px | Schieben/Marker/Radierer · Zoom · Lupe |
| Spalte | rechts, 430 px | Elementliste (scrollt), darunter der Live-Graph |

Unter 1000 px Breite stapeln sich beide Spalten (Bühne 46 vh oben).

**Die beiden Bedienleisten sind rund doppelt so groß wie der Rest** — 16 px
statt 13 px Schrift, 76 px statt 46 px Höhe, entsprechend größere Knöpfe. Sie
liest man im Vorbeigehen, während Liste und Editor direkt unter den Augen
liegen; bei 10 px Tastenkappen war das nicht möglich. Das Maß hängt an fünf
Tokens in `:root` (`--leiste-schrift`, `--leiste-klein`, `--leiste-hoehe`,
`--leiste-polster`, `--leiter-hoehe`) und an sonst nichts — wer sie noch
größer will, dreht dort, nicht an dreißig Selektoren.

**Kontrast.** Ränder von Bedienelementen stehen auf `--rand`, Trennlinien auf
`--linie`. Vorher trug ein einziger, sehr blasser Ton beides, und Knöpfe sahen
randlos aus. `--rand` hält in beiden Farbschemata 3:1 gegen den Grund
(WCAG 1.4.11), Kleintext auf `--leise` mindestens 4,5:1. Das aktive Werkzeug
wird **gefüllt** dargestellt (`--typ-entity` auf `--papier`, ~8:1), nicht nur
getönt — sonst musste man hinsehen, um zu wissen, ob man markiert oder
radiert.

### 4.1.1 Die Ebenen der Bühne

Genau **eine** Ebene nimmt Zeiger an: `.buehne`. Bild und SVG-Lage darin
stehen auf `pointer-events: none`, ebenso der Hinweis `.kein-bild`.

Das ist kein Feinschliff, sondern der Grund, warum das Zeichnen funktioniert.
Ein `<img>` ist von Haus aus eine Drag-Quelle: drückt man darauf und zieht,
startet Firefox einen nativen Drag-and-Drop, schickt dem laufenden Strich ein
`pointercancel` — und man verschiebt das Bild, statt zu markieren.
`-webkit-user-drag: none` allein genügt nicht, das kennt nur
Chrome/Edge/Safari. Nimmt man das Bild dagegen aus dem Hit-Test, gibt es keine
Drag-Quelle mehr.

Dazu zwei Sicherungen in `buehne.js`, weil jede für sich ausfallen kann:
`bild.draggable = false` (direkt am Knoten — durch `h()` geht es nicht, dort
fällt jedes `false` weg) und ein `dragstart`-Handler auf der Bühne.

### 4.2 Fortschritt

Statt eines Balkens **eine Sprosse je Element der Musterlösung**, eingefärbt
nach Typ (dieselben Farben wie Liste und Graph), Deckkraft nach Zustand:
offen blass, bestätigt voll, gestrichen halb, unsicher schraffiert. Die
aktive Sprosse ist umrandet, jede ist anklickbar. Der Streifen sagt damit
nicht nur *wie viel* entschieden ist, sondern auch *wo* die Lücken sind und
von welcher Art sie sind.

Der Nenner zählt ausschließlich Elemente der Musterlösung. Ergänzungen
stehen als eigener Zähler daneben (`+5 ergänzt`) und gehen nie ein — der
Balken kann nicht rückwärts laufen.

### 4.3 Zustände in der Liste

| Zustand | Zeile | Haken rechts |
|---|---|---|
| offen | normal | `·` |
| bestätigt | normal | `✓` grün |
| gestrichen | blass, durchgestrichen | `✕` rot |
| unsicher (dazu) | violetter Grund + Merkzeichen | unverändert |
| ergänzt (dazu) | grünes Merkzeichen | unverändert |

Der Dreier-Zyklus des alten Statuspunkts bleibt als Mausabkürzung am
Zeilenkopf; der Hauptweg sind die beiden beschrifteten Knöpfe im Editor.

### 4.4 Tastaturbelegung

Aus Konzept 6.2. Die Tabelle steht **einmal** in `js/tasten.js` und bedient
sowohl die Tastatur als auch die Kürzelübersicht unter `?` — zwei Listen
könnten auseinanderlaufen.

| Taste | Wirkung |
|---|---|
| `↓`/`↑`, `J`/`K` | nächstes / vorheriges Element (alle, kein Umlauf) |
| `Enter` | bestätigen → springt aufs nächste **offene** |
| `X` | streichen → springt aufs nächste offene |
| `U`, `Strg+Z` | rückgängig |
| `R` | umbenennen (Fokus ins Namensfeld) |
| `A` | Attribut zum aktiven Element |
| `N` | neues Element ergänzen |
| `F` | unsicher umschalten |
| `M`/`P`/`E` | Marker / Verschieben / Radierer |
| `Strg+Enter` | abschließen |
| `?` | Kürzelübersicht |

**Ergänzungen zur Konzepttabelle** — ohne sie käme man an drei Stellen nicht
ohne Maus weiter:

| Taste | Wirkung |
|---|---|
| `D` | zurückstellen |
| `G` | Live-Graph auf/zu |
| `Esc` | Feld verlassen · Tafel schließen |
| Leertaste halten | verschiebt, ohne das Werkzeug zu wechseln |

In Textfeldern sind alle Einzeltasten ausgeschaltet (sonst ließe sich kein
Name mit „x" tippen); nur `Strg+Z`, `Strg+Enter` und `Esc` wirken dort. Bei
offener Tafel wirken **keine** Kürzel der Liste dahinter — sonst bestätigte
`Enter` auf dem Knopf „nächste Einsendung" ein Element, statt den Knopf zu
drücken.

### 4.5 Rückgängig

Ein Stapel von Schnappschüssen (200 tief), kein Wiederherstellen: das
Journal soll den Weg zeigen, und ein Vor-und-zurück-Paar sagt weniger als
ein ehrliches „hier war Zögern". Jede Rücknahme schreibt eine `undo`-Zeile
mit `of` (welche Art zurückgenommen wurde) und `id`.

Zwei Handlungen werden bewusst zu **einem** Schritt zusammengefasst:

- **Umbenennen** — nicht je Tastendruck, sondern beim Verlassen des Feldes.
  Sonst stünden acht `rename`-Zeilen im Protokoll für „Kunde" → „Kunde/in".
- **Radieren** — alle Striche eines Wischzugs zusammen, egal wie lang.

### 4.6 Neuzeichnen

Die Liste wird bei jeder Änderung komplett neu gebaut; bei dreißig Zeilen
ist das schneller als jede Feinabstimmung. Zwei Vorkehrungen halten das
zusammen:

- `keepFocus` merkt sich vor dem Neubau Fokus und Cursorposition am Anker
  `data-fk` und setzt beides danach zurück.
- `istNeubau()` schaltet die Blur-Handler ab. Das Entfernen eines
  fokussierten Feldes löst `blur` aus; ohne die Abfrage würde jeder
  Tastendruck als abgeschlossene Umbenennung gelten und ein Blur-Handler,
  der den Zustand anfasst, riefe das Neuzeichnen mitten im Neubau erneut auf.

Eine Bedienhandlung löst genau **ein** Neuzeichnen aus (Bündelung im
Zustand). Das Speichern meldet nur den Streifen, nicht die Liste — sonst
spränge beim Tippen alle 1,2 s der Cursor.

### 4.7 Bildfläche

Verschieben (Werkzeug `P`, Alt, oder Leertaste halten), Zoomen (Rad, zeigt
auf den Mauszeiger), Marker (`M`), Radierer (`E`, Radius 14 Bildpixel).

Ein Strich gehört dem Element, das beim Zeichnen aktiv war, und trägt dessen
Typfarbe; fremde Striche stehen blass daneben. Beim Durchgehen der Liste
leuchtet damit auf, was man an dieser Stelle markiert hat.

### 4.8 Live-Graph

Einklappbar unter der Liste, standardmäßig zu, wird nur gerechnet, wenn er
offen ist. Gezeichnet mit einem eigenen Federlauf (deterministisch gestartet
— gleicher Graph, gleiches Bild) in Chen-Formen. Kein wasm-graphviz, weil
der Container keine Verbindung nach außen hat und das Modul mit ins Abbild
müsste. Der DOT-Quelltext steht daneben und kommt aus `core/dot.js`, also
aus derselben Datei wie serverseitig.

Die Abstoßung wirkt nur in der Nachbarschaft (3k). Ohne diese Grenze fliegt
ein Knoten **ohne Kanten** davon — nur die schwache Mittenkraft hält ihn,
und die kommt erst bei rund zweitausend Pixeln ins Gleichgewicht, was den
Rest des Graphen auf Briefmarkengröße drückt. In der Beispiel-Musterlösung
ist `Buchungsposten` genau so ein Knoten.

### 4.9 Schnellergänzung

Kandidaten sind Namen, die in den **eigenen** bereits abgeschlossenen
Erfassungen derselben Aufgabe mindestens zweimal ergänzt wurden (höchstens
acht, je Einsendung einmal gezählt, die laufende ausgenommen, bereits
vorhandene Namen ausgeblendet).

Nur die eigenen: zöge die Auszählung fremde Erfassungen heran, wäre die
Zweiterfassung nicht mehr unbeeinflusst — und deren Unabhängigkeit ist der
Grund, warum der Benutzername ein Pfadsegment ist (Konzept 3).

Die Kürzel stehen unter der Eingabe, neutral beschriftet („schon getippt"),
mit der Zahl dahinter. Keine Vorbelegung, kein „fehlt vermutlich" — das
lenkt den Blick, und am Ende erfasst man die eigene Statistik statt das
Diagramm.

## 5. Offene Festlegungen

1. ~~**Nenner des Fortschritts.**~~ **Entschieden mit Etappe 3:** gezählt
   wird die oberste Ebene (Entität, Beziehung, ISA), Attribute nicht. Der
   Grund kommt aus der Bedienung, nicht aus der Zahl: Attribute haben keinen
   eigenen Dreier-Zustand, sie werden im Editor ihres Eigentümers erledigt.
   Sie in den Nenner zu nehmen hieße, ihnen einen eigenen Zustand und eine
   eigene Zeile in der Liste zu geben — und damit die Schleife zu verdoppeln.
   „24 von 31" aus Konzept 7 war eine Veranschaulichung, keine Festlegung.
2. **DOT-Erscheinungsbild.** Unverändert offen. Die JS-Fassung ist eine
   Neuschöpfung, keine Portierung — `render/dot.py` lag nicht bei.
   Angleichung betrifft nur `core/dot.js`.
3. ~~**Shop-Bestand.**~~ **Entschieden mit Etappe 4:** ein Schreiber je
   Datei, in beide Richtungen nur lesend (§7.4). Die Freischaltungen sind
   aus `profile.<user>.json` heraus in `shop-data/bestand.<user>.json`
   gewandert, den ausschließlich der Shop schreibt; die Erfassung liest ihn
   read-only. Im Profil blieb, was die Erfassung selbst führt:
   Zurückstellungen und `punkte_gesehen`.
4. **Wohin mit den Markierungen?** Neu. Die Striche fallen mit `draft.json`
   beim Abschließen weg. Für die Erfassung ist das richtig — sie sind
   Arbeitsspur. Wenn die Verifikation im Hauptrepo aber sehen soll, *wo* im
   Bild der Erfasser etwas gefunden hat, müssten sie in eine fünfte Datei.
   Bisher hat niemand danach gefragt.
5. **Zweite Erfassung sichtbar machen?** Neu. Das Werkzeug lädt nur den
   eigenen Entwurf und zeigt fremde Ergebnisse nie an (Konzept 3) — richtig
   für die Unabhängigkeit, aber es gibt damit auch keine Ansicht, die zwei
   Erfassungen derselben Einsendung gegeneinanderstellt. Die kanonische
   Ausgabe ist genau dafür gebaut; die Ansicht dazu fehlt und gehört
   vermutlich ins Hauptrepo, nicht hierher.
6. **Wer bestätigt einen Antrag?** Neu, mit Etappe 4. Der Shop hat wie die
   Erfassung keine Anmeldung — die Namensauswahl kommt aus `ERFASSER`, und
   wer die Seite offen hat, kann für jeden kaufen und jeden Antrag als
   eingelöst markieren. Bei zwei Personen genügt das (Konzept 9.3), aber es
   heißt eben auch: „Kaffee geht auf mich" kann sich jeder selbst
   abhaken. Wenn daraus je ein Problem wird, ist die kleinste Antwort ein
   zweiter Name im Antrag, nicht ein Passwort.
7. **Der Avatar wechselt die Farbfassung nicht im Betrieb.** Neu. Hell und
   dunkel haben je eine Palette (§7.1); welche gilt, wird beim Zeichnen
   entschieden. Wer das Erscheinungsbild des Systems umstellt, während die
   Seite offen ist, sieht die alte Fassung bis zum nächsten Neuzeichnen.
   Ein `matchMedia`-Horcher wäre drei Zeilen — aber er bräuchte einen
   Anlass zum Neuzeichnen, den es auf der Vitrine sonst nicht gibt.

---

## 6. Was der erste Browserlauf gefunden hat

Festgehalten, weil es alles Fehler sind, die eine Syntaxprüfung und die
Kerntests **nicht** finden — sie brauchen ein echtes Fenster:

| Fehler | Ursache |
|---|---|
| Bild unsichtbar, Zoom 0 % | `.buehne` hatte im Grid keine Höhe |
| abgebrochener Listenneubau | Blur → Neuzeichnen im Neuzeichnen |
| acht `rename`-Zeilen für ein Wort | derselbe Blur, je Tastendruck einmal |
| `confirm` **nach** `finish` | Kürzel schlugen durch die offene Tafel |
| „null" als Text in der Tafel | `Element.append(null)` schreibt den String |
| Graph briefmarkengroß | kantenloser Knoten sprengte den viewBox |
| Kürzel tippten ins Feld | Fokus blieb nach dem Ergänzen im Namensfeld |

---

## 7. Das Spiel (Etappe 4)

Konzept 8. Die Regel, an der sich alles hier messen lassen muss, steht in
8.2: **verkauft wird nur Zierrat, nie Bedienkomfort.** Dunkelmodus,
Schriftgröße, sichtbarer Fokus und jedes Tastenkürzel sind von Anfang an da.

### 7.1 Avatar

Erzeugt, nicht gezeichnet: `core/avatar.js` baut aus vier Parametern ein
SVG. Keine Bilddatei im Abbild, kein Paket, keine Verbindung nach außen —
der Shop verkauft buchstäblich Parameterwerte.

Gezeichnet wird aus dem Formenvorrat der Chen-Notation, und das ist kein
Gag: wer das Werkzeug bedient, lernt diese Zuordnung ohnehin, der Avatar
wiederholt sie beiläufig.

| Teil | Form | in der Notation |
|---|---|---|
| Kopf | Rechteck, abgerundet | Entität |
| Körper | Raute, per Kante am Kopf | Beziehung |
| Augen | Ellipsen | Attribute |
| ISA-Hut | Dreieck | ISA |
| Ohrring | Ellipse mit Unterstrich | Primärschlüssel |
| Doppelrand | zweiter Rahmen | schwache Entität |

Drei Festlegungen tragen die Datei:

- **Eine Farbe.** Die ganze Figur zeichnet in genau einem Ton mit
  verschiedenen Deckkräften. Nur deshalb sitzt derselbe Avatar auf hellem
  wie auf dunklem Papier. Für den dunklen Grund gibt es eine zweite,
  aufgehellte Palette — dieselbe Lösung, die `app.css` für die Typfarben
  hat. `light-dark()` im Attribut wäre kürzer gewesen, fällt in Browsern,
  die es nicht kennen, aber auf Schwarz zurück.
- **Keine `id`.** Auf Vitrine und Übergangskarte stehen mehrere Avatare
  gleichzeitig im Dokument; ein Verlauf oder eine Maske mit fester `id`
  wäre doppelt vergeben, und im Zweifel gewänne der erste. Ein Test hält
  das fest.
- **Nie eine fremde Zeichenkette.** Alle Werte stammen aus den Tabellen der
  Datei, unbekannte Schlüssel fallen auf den Standard zurück. Nur deshalb
  darf das Ergebnis per `innerHTML` eingehängt werden (dom.js: „nur für
  eigenes Markup"). Der Titel steht als Textknoten daneben, nicht im Bild.

### 7.2 Artikel und Preise

33 Stück, zusammen 2.860 Punkte bei rund 2.900 verdienbaren (Konzept 8.2):
rund neun von zehn Dingen sind erreichbar — genug, dass man sich entscheiden
muss, aber niemand steht am Ende vor einem halbleeren Schrank.

**Nachgerechnet an echten Daten:** Die Musterlösung `autovermietung` hat 13
Elemente auf oberster Ebene, das ergibt Schwierigkeitsfaktor 1,0 und damit
10 Punkte je Einsendung. Über hundert Einsendungen sind das 1.000 Grund- und
bei neun von zehn bestätigten Erfassungen 1.350 Verifikationspunkte, dazu
die Tagesserien — zusammen also eher **2.400 bis 2.600** als die im Konzept
veranschlagten 2.800 bis 3.000. Das verschiebt die Rechnung um etwa vier
Artikel und ist damit noch im Rahmen. Wer es genau treffen will, hat zwei
Stellschrauben, und **keine davon ist die Zahl der Elemente**: entweder die
Staffel in `schwierigkeitsfaktor` (sie beginnt erst über 15 Elementen zu
greifen) oder die Preise. Punkte pro Element einzuführen wäre die dritte und
falsche — dann lohnte sich Aufblähen.

| Kategorie | Stück | Preis | wirkt auf |
|---|---|---|---|
| Grundfarben | 6 | 40 | Avatar |
| Frisuren | 5 | 80 | Avatar |
| Kopfbedeckung, Zubehör | 5 | 120 | Avatar |
| Hintergrund, Rahmen | 4 | 150 | Avatar |
| Konfetti | 3 | 100 | Abschluss |
| Marker und Stifte | 4 | 90 | Markierungsspur |
| Titel | 6 | 60 | unter dem Namen |

**Jede Kategorie hat einen kostenlosen Standardwert**, der nicht im Regal
steht — sonst verkaufte der Shop die Grundausstattung, und der Avatar stünde
beim ersten Anmelden ohne Farbe da. Ein Test prüft genau das.

Der Stift ist der einzige Artikel, der auf der Erfassungsseite ankommt: er
ändert Strichbreite, Deckkraft und Kappe, der Rotstift auch die Farbe.
Standard bleibt die **Typfarbe** — ein Strich gehört dem Element, das beim
Zeichnen aktiv war, und trägt dessen Farbe wie Liste, Leiter und Graph.

### 7.3 Wo der Avatar auftaucht

| Ort | Was |
|---|---|
| Einstieg (Warteschlange) | Avatar groß, Namensauswahl, Punktestand, Knopf weiter — der Knopf hat den Fokus, `Enter` genügt |
| Übergangskarte | Avatar seitlich, Posten einzeln, Set-Balken rückt vor (§7.5) |
| Vitrine (`#/vitrine`) | Avatar, Titel, Abzeichen, Gesamtstatistik, Verweis zum Shop |
| Freischaltung (Shop) | vorher und nachher nebeneinander — der einzige Moment, der stehenbleiben darf |
| Erfassungsseite | **nichts** |

**Abweichung von Konzept 8.3.** Dort steht sowohl „dauerhaft klein oben
rechts als Miniatur" als auch „die Erfassungsseite bleibt frei von
Spielkram". Beides geht nicht: außerhalb der Erfassung gibt es nur zwei
Ansichten, und beide zeigen den Avatar ohnehin groß — die Miniatur hätte
also nur dort gestanden, wo sie überflüssig ist, oder dort, wo sie
ausdrücklich nicht hingehört. Die zweite Regel hat Vorrang bekommen; der
Avatar auf dem Einstieg ist anklickbar und führt zur Vitrine.

### 7.4 Wer schreibt was

Der Shop ist ein eigener Dienst mit eigenem Abbild (Konzept 9.1). Verbunden
sind beide nicht über eine Schnittstelle, sondern über zwei Dateien mit je
**einem** Schreiber:

| Datei | schreibt | liest |
|---|---|---|
| `out/_state/points.jsonl` | Erfassung | Shop |
| `shop-data/bestand.<user>.json` | Shop | Erfassung |

Beide Richtungen read-only gemountet. Daraus folgt alles Übrige: keine
Sperre zwischen den Diensten nötig, kein Kreis, und ein ausgefallener Shop
macht die Gegendatei nur alt, nicht kaputt. Die Erfassung fragt ihn nie —
sie liest eine Datei und merkt deshalb gar nicht, ob er läuft. Ohne Shop
trägt man die Standardausstattung; das ist kein Fehlerfall, sondern der
erste Tag.

Vom übrigen Bestand kennt der Shop drei Dateien, alle rein und ohne
Dateizugriff: `core/shop.js`, `core/avatar.js` und aus `core/points.js` nur
den Kontostand. Sein eigener Server liefert `/core/model.js` mit 404 aus —
die Entkopplung ist erzwungen, nicht versprochen.

Das atomare Schreiben (temp + rename) steht in `shop/server.js` noch einmal,
statt aus `server/store.js` importiert zu werden. Fünf Zeilen doppelt sind
hier billiger als eine Abhängigkeit auf den Erfassungscode.

### 7.5 Übergangskarte

Die Bühne zwischen zwei Diagrammen: Avatar seitlich, die verdienten Punkte
einzeln aufploppend, darunter der Stand, darunter der Set-Balken, der von
seinem Wert **vor** dieser Einsendung auf den neuen rückt. Ohne diesen
Startwert stünde er fertig da, und die Strecke, die man gerade gemacht hat,
wäre unsichtbar. Ein neu verdientes Abzeichen ist selten genug, dass es
danebenstehen darf.

**Der Fokus sitzt vor der Animation.** `Enter` überspringt sofort; keine
Zeile wartet auf eine andere, und die Zeitschaltuhren werden beim Schließen
abgeräumt. Etwas, das fünfzigmal drei Sekunden erzwingt, wird beim zwölften
Mal zum Ärgernis. Bei `prefers-reduced-motion` steht alles sofort da.

Alles, was die Karte braucht, kommt aus der Antwort auf `finish` — Posten,
Stand, Set-Zähler, neue Abzeichen. Sie fragt nicht nach, während sie schon
steht.

---

## 8. Was das erste Rendern des Avatars gefunden hat

Wie §6, aus demselben Grund: es sind Fehler, die weder eine Syntaxprüfung
noch die Kerntests finden können — sie brauchen ein Bild. Der Avatar wurde
dafür in eine Kontaktbogen-Grafik ausgegeben und angesehen.

| Fehler | Ursache |
|---|---|
| Raute stand quer über dem Mund | Kopf ist durchscheinend, die „verdeckte" Spitze schien durch |
| Ersatz sah aus wie ein Kegel | an der Kinnlinie abgeschnittene Raute läuft nach unten breit auseinander |
| „Welle" nicht von „kurz" zu unterscheiden | nur der Saum war gewellt, die Kuppe glatt |
| Avatar fast unsichtbar im Dunkelmodus | eine Palette für zwei Papiere |

Die Lösung für die ersten beiden ist zugleich die bessere Erzählung: Kopf
und Körper stehen jetzt als **Entität — Kante — Beziehung** untereinander,
also als ein Ausschnitt aus genau dem Diagramm, das nebenan erfasst wird.
