# Struktur (structure) — Entwurf

Entwicklerdokumentation zu `src/structure/`. Diese Datei trägt die Begründungen;
der Code trägt nur kurze Verweise hierher. Gleiche Aufteilung wie bei
`src/semantics/DESIGN.md` und `src/pipeline_modules/mmu/DESIGN.md`.

Das Paket beantwortet **eine** Frage, von zwei Seiten:
*Welche Knoten können einander überhaupt entsprechen — allein aufgrund ihrer Lage
im Graphen?* Es paart nicht, urteilt nicht und liest keinen Bezeichner.

---

## 1. Zwei Verfahren, ein Vertrag

| | Aussage | Kosten |
| --- | --- | --- |
| `coloring.wl_refine` | **notwendig** — nur gleichfarbige Knoten sind aufeinander abbildbar | billig |
| `probe.erzwungen` | **hinreichend** — unter den gegebenen Ankern ist kein anderer Partner möglich | teuer |

Die Trennung ist der ganze Zweck des Pakets. WL färbt Knoten nach ihrer
strukturellen Position: zwei Knoten teilen genau dann eine Farbe, wenn die
Verfeinerung sie nicht unterscheiden kann. Ein Isomorphismus erhält WL-Farben,
also *können* nur gleichfarbige Knoten aufeinander abgebildet werden — der Filter
verwirft nie ein mögliches Paar. Umgekehrt gilt es nicht: gleiche Farbe heißt
nicht, dass eine Abbildung existiert (WL ist unvollständig, klassisch bei
regulären Graphen).

**Als Vorfilter und Partitionierung ist WL darum richtig; als Beweis einer
Zuordnung nicht.** Wer beides mischt, bekommt eine Zuordnung, die präzise aussieht
und keine ist. Deshalb liegen die beiden Verfahren in einem Paket, aber in zwei
Dateien mit zwei verschiedenen Zusagen — und deshalb steht in
`mapping/DESIGN_mapping.md` §5.5 die WL-Zelle `N4-K2` **vor** der Probe `N4-K3`:
was der billige Vorfilter schon eindeutig macht, muss nicht bewiesen werden.

Beide Verfahren sind **labelfrei**. Das ist keine Einschränkung, sondern die
Arbeitsteilung: Bezeichner-Evidenz liefern `normalize`, `synonyms` und `semantic`,
Struktur-Evidenz liefert dieses Paket, und entschieden wird ausschließlich in
`mapping`.

---

## 2. Warum das Paket auf `src/`-Ebene liegt

Es steht neben `src/normalization/` und `src/semantics/` und nicht unter
`src/pipeline_modules/`. Zwei Gründe, und der zweite ist der tragende.

**Erstens: mehrere Steps greifen darauf zu.** `wl_refine` lag früher als privates
`_wl_refine` in `isomorph/compute.py` und wurde von `mapping` und `ged_aware` von
dort importiert. Das band die interne Strategie eines Steps an zwei fremde Steps:
`isomorph` konnte sein Verfahren nicht ändern, ohne die beiden mitzureißen.
Zwischenstation war `pipeline_modules/_structure.py`.

**Zweitens: die Probe wäre sonst zweimal im Repo.** `mapping` braucht sie für
Zelle `N4-K3` (`mapping/DESIGN_mapping.md` §13, Phase 0). Hätte sie privat in
`isomorph` weitergewohnt, hätte `mapping` sie nachgebaut — und dann beantworteten
zwei Orte dieselbe Frage mit möglicherweise auseinanderlaufenden Antworten. Genau
diesen Defekt hat `isomorph` mit dem Ausbau seiner Resolver-Kaskade schon einmal
beseitigt.

### Die harte Regel

> `src/structure/` importiert ausschließlich `src/schemata/`. Nie
> `pipeline_modules`, nie `core`.

Eine Bibliothek, die die Step-Schicht importiert, ist keine Bibliothek mehr.
`tests/arch/test_import_layering.py::test_structure_stays_below_the_steps` hält
die Richtung fest — die Regel stand vorher nur in Docstrings, und Docstrings
brechen nicht, wenn jemand sie verletzt.

Das ist **nicht** derselbe Vertrag wie bei `normalization/` und `semantics/`.
Jene sind reine Textbibliotheken und dürfen weder `networkx` noch `schemata`
sehen. Dieses Paket ist eine Graphbibliothek: `networkx` ist sein Gegenstand, und
das `DomainSchema` sagt ihm, welche Properties überhaupt zählen. Gemeinsam haben
die drei die Rolle — geteiltes Verfahren, keinem Step gehörend — nicht die
Verbotsliste.

**Der Umzug von `_helper.py` gehört zu dieser Regel.** Das schema-bewusste
Element-Vokabular (`node_type`, `node_props`, `_norm`, `canonical`,
`edge_props_for_pair`, …) lag in `pipeline_modules/_helper.py`. Beide Verfahren
hier brauchen es. Es ist deshalb nach `src/schemata/props.py` gezogen — dorthin,
wo `DomainSchema` und `equivalents_for` ohnehin wohnen. Der Docstring des alten
Orts begründete ihn ausschließlich *gegen* `core/` („core stays schema-free") und
gegen `schemata/` gar nicht.

---

## 3. Die Färbung (`coloring.py`)

Gemeinsam über **beide** Graphen und nicht je Graph einzeln: die Farben sollen
über die Graphgrenze hinweg vergleichbar sein. Wer in beiden Graphen dieselbe
Farbe trägt, steht in strukturell ununterscheidbarer Position — unabhängig von
den Knoten-IDs, die aus verschiedenen Quellen stammen dürfen.

Der Strukturbegriff ist: **Knotentyp + alle schema-deklarierten Properties**, dazu
die Kantenfarben des jeweiligen Typpaars. Das Label geht nie ein.

**`canonical` ist keine Kosmetik.** Die alte Färbung sortierte rohe
`frozenset`-Werte, und weil `<` dort die Teilmengen-Relation ist, ließ `sorted`
unvergleichbare Paare in Eingabereihenfolge stehen. Gleiche
Nachbarschafts-Multimengen konnten so verschiedene Farben bekommen — die Färbung
hat **über-verfeinert** und strukturell austauschbare Knoten getrennt. Nachweisbar
falsch, nicht bloß anders: in den betroffenen Fällen gibt es einen Automorphismus
zwischen den getrennten Knoten, und WL-Farben sind isomorphie-invariant. Auf
`autovermietung` betraf das einen von 76 Datensätzen (032). Der Regressionsfall
steht in `tests/unit/structure/test_coloring.py`.

Iteriert wird über **Kanten**, nicht über Nachbarn: unter `MultiGraph` liefert
`neighbors` jeden Nachbarn genau einmal, egal über wie viele Parallelkanten er
hängt — eine reflexive Beziehung sähe dann aus wie eine einfache.

---

## 4. Die Probe (`probe.py`)

Pro Kandidatenpaar ein *verankerter* VF2-Lauf: die feststehenden Paare bekommen
kurzzeitig ein `anchor`-Attribut, das `node_match` mitvergleicht. Damit ist `r`
nur noch auf `s` abbildbar und `s` nur noch von `r` erreichbar, und ein
Matcher-Lauf beantwortet exakt: *existiert ein vollständiger Isomorphismus mit
`r ↦ s`, der alle Anker respektiert?*

Verankert statt Enumeration, weil alle Isomorphismen aufzuzählen im Symmetriefall
faktoriell ist; die verankerte Probe beantwortet dieselbe Frage pro Paar in einem
VF2-Lauf.

**Jedes Ankerpaar trägt sein eigenes Token** — den Referenzknoten selbst, nicht
ein gemeinsames `True`. Mit einem gemeinsamen Token wären zwei Anker untereinander
vertauschbar, und die Probe beantwortete eine schwächere Frage als die gestellte.
Bei genau einem Anker ist beides gleichbedeutend; so ruft `isomorph` sie auf, und
deshalb ist der Umzug für diesen Step verhaltensneutral.

**Der Cache ist ergebnisneutral.** Eine erfolgreiche Probe liefert eine
vollständige Isomorphismus-Zeile, und *alle* Paare darin sind unter denselben
Ankern als möglich bewiesen — die Zeile ist ja ein Zeuge für jedes einzelne von
ihnen. Der Cache markiert nur bewiesene Paare; jedes nicht gecachte Paar wird
weiter explizit geprüft. Die Ergebnismenge hängt darum nicht an der
Probe-Reihenfolge.

**Weg B und nicht `ISMAGS.largest_common_subgraph()` (Weg A).** Weg A sucht den
größten gemeinsamen Teilgraphen ohne jede Bezeichner-Information und muss deshalb
den vollen Suchraum durchlaufen — im symmetrischen Fall exponentiell. Weg B
startet bei über 80 % bereits fester Paare (`exact` allein trägt 82,6 % auf
`autovermietung`); diese Anker brechen die Symmetrie, bevor die Probe anläuft, und
der Rest ist klein. Weg A bleibt als Option notiert — als Zelle `N4-K3-full` mit
Zeitschranke, umzusetzen nur, wenn Weg B nachweislich zu wenig findet. Erst
messen.

### Offener Punkt für Phase 5 — was heißt „auf dem Rest"?

`erzwungen` fragt nach einem **vollständigen** Isomorphismus. Fehlt in der
Einsendung ein einziger Knoten, existiert keiner, und die Funktion liefert `{}` —
also genau in dem Fall nichts, der den Regelfall einer fehlerhaften Einsendung
ausmacht.

`mapping/DESIGN_mapping.md` §9 sagt, `N4-K3` rechne „die Probe selbst und auf dem
Rest, wo sie billig ist". Was „auf dem Rest" strukturell heißt — induzierter
Teilgraph? Monomorphismus? Nachbarschaftsradius? — steht dort nicht, und dieses
Paket hat es bewusst nicht erfunden. Phase 0 war ein Umzug; eine ungemessene
Semantik hätte daraus eine Verhaltensänderung gemacht, die niemand belegen kann.

Phase 5 entscheidet das mit einer Messung.
`tests/unit/structure/test_probe.py::test_erzwungen_liefert_nichts_ohne_vollstaendigen_isomorphismus`
hält die Grenze bis dahin als Test fest — ein leeres Ergebnis dort ist Vertrag und
kein Defekt.

---

## 5. Was hier bewusst *nicht* liegt

**Der signaturbasierte WL-Vorfilter von `isomorph`.** `isomorph/compute.py`
färbt in `_prefilter_colors` über seine eigenen Signaturen und nicht über
`coloring.wl_refine`. Das ist kein Versehen und kein Kandidat für den nächsten
Umzug: `wl_refine` färbt fest nach Typ + *allen* Schema-Properties, also nach dem
Begriff von `property_mode="schema"`. Unter `property_mode="none"` wäre diese
Färbung **feiner** als der Modus — zwei Knoten mit verschiedenem `key` bekämen
verschiedene Farben, obwohl der Modus sie aufeinander abbilden darf. Ein
Vorfilter, der ein mögliches Paar verwirft, ist kein Vorfilter, sondern ein
Fehler.

`isomorph` reicht dem Paket darum nur seine Property-Auswahl herein
(`signatur_kopie(..., node_properties=…, edge_properties=…)`): was
`property_mode` bedeutet, ist Sache des Steps; wie eine Signatur aussieht, ist
Sache der Bibliothek.

**Bezeichner.** Weder Label noch Normalform noch Synonymie. Sobald ein Bezeichner
in ein Verfahren dieses Pakets einginge, wäre seine Aussage keine strukturelle
mehr — und `mapping` könnte Struktur- und Bezeichner-Evidenz nicht mehr
getrennt gegeneinander halten.

**Entscheidungen.** Das Paket liefert Farbklassen und erzwungene Paare. Was daraus
eine Zuordnung wird, entscheidet ausschließlich `mapping`
(`mapping/DESIGN_mapping.md` §2).

---

## 6. Anforderungsbezug

| Anforderung | Beitrag |
| --- | --- |
| REQ-N01 | deterministisch: kanonische Ordnung überall, keine `frozenset`-`repr` in einem Sortierschlüssel, keine Uhrzeit, kein Netz |
| REQ-N02 | `erzwungen` liefert Element-IDs; der Beleg eines Paares ist die Probe selbst |
| REQ-C02 | keine Zahl entscheidet — beide Verfahren liefern diskrete Aussagen, kein Score und keine Schwelle |
