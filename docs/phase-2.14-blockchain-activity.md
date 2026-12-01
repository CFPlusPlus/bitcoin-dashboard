# Phase 2.14 – Blockchain-Aktivität und bestätigte Transaktionen

Basis war der am 1. Dezember 2026 mit GitHub abgeglichene `main` bei `af940b8e9a19da1e74090993f5f38c51d3237238`. Die Blockchain-Referenzseite teilte bereits eine validierte Liste von bis zu zehn Blöcken zwischen Netzwerkbereich und Tabelle. Für Blockzeit und Durchsatz zeigte sie Platzhalter. Die Erweiterung ergänzt drei Kennzahlen sowie den Bereich **Transaktionsaktivität**.

**Fachliche Grenze:** Eine historische Reihe exakter UTC-Tagessummen bleibt offen. Der frei zugängliche Index stellt bestätigte Transaktionen für längere Zeiträume in festen Blockgruppen bereit. Der Verlauf zeigt deren gemessene Summen. Der aktuelle 24-Stunden-Wert hat ein eigenes, sekundengenau definiertes Fenster.

## Geprüfte Quellen

Geprüft wurden die öffentliche REST-Referenz, deren Beispiele und der Quellstand `7125677f7b3f1d2099705f7260b759dbbb9b5f66`. Alle produktiven Anfragen gehen an Bitcoin Mainnet auf `https://mempool.space`. [REST-Referenz](https://mempool.space/docs/api/rest) · [Dokumentationsdaten](https://github.com/mempool/mempool/blob/7125677f7b3f1d2099705f7260b759dbbb9b5f66/frontend/src/app/docs/api-docs/api-docs-data.ts)

| Kandidat                                                | Ergebnis                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Esplora `/api/blocks[/{height}]`                        | Zehn Blöcke einschließlich der Starthöhe, mit Hash, Vorgänger, Headerzeit und `tx_count`. Geeignet zum gezielten Ergänzen einer Fenstergrenze.                                                                                                                                                                                            |
| `/api/v1/blocks[/{height}]` und `blocks-bulk`           | Die erweiterten Blocklisten dokumentieren 15 Blöcke. Der öffentliche Bulk-Zugang dokumentiert bis zu zehn je Anfrage. Schon ein Monat würde mehrere hundert Seiten benötigen.                                                                                                                                                             |
| `/api/v1/mining/reward-stats/144`                       | Die untersuchte Route übergibt fest 144. Das SQL summiert die letzten kanonischen Blockzeilen und liefert deren Grenzhöhen. Die Stichprobe ergab 506.270 Transaktionen und die Höhen 978.197–978.340. Beide Grenzzeitstempel fehlen.                                                                                                      |
| Difficulty, Hashrate, Mining-Gebühren und `/statistics` | Prognosen und Rechenleistung, historische Gebührenmittel sowie Mempool-Messungen liefern keine bestätigten Tagessummen.                                                                                                                                                                                                                   |
| `/api/v1/goggles/24h/1`                                 | Der ungefilterte Index liefert 144 Höhen mit einzelnen Blockzeitstempeln. `24h` bezeichnet hier eine Höhenretention. Eine Stichprobe enthielt `bucketSize: "1"`, `startHeight: 978336`, `avgTimestamp: 1796133245` und `txCount: "2926"`. Eine separate Esplora-Abfrage derselben Höhe bestätigte Zeit und sämtliche 2.926 Transaktionen. |
| `/api/v1/goggles/1y/1008` und `2y/1008`                 | Die Stichproben enthielten 48 bzw. 96 Gruppen zu je 1.008 Blöcken. Die längere Retention ermöglicht einen echten 365-Tage-Ausschnitt trotz schwankender Blockzeiten.                                                                                                                                                                      |

Der Provider liest blockhashgebundene Zusammenfassungen kanonischer Blöcke. Für jede Transaktion erhöht er genau einen Zähler, auch ohne Klassifikationsflag. Unvollständig indexierte Gruppen überspringt er. Die ungefilterte API summiert die Zähler pro Starthöhe. Sie liefert außerdem die mittlere Headerzeit der Gruppe. Coinbase zählt in beiden Ressourcen mit. Eine Transaktion kann mehrere Zahlungen enthalten. Mempool-Zugänge und Lightning bleiben außerhalb der Messung. [Indexierung](https://github.com/mempool/mempool/blob/7125677f7b3f1d2099705f7260b759dbbb9b5f66/backend/src/api/blocks.ts) · [Kanonische Blockzusammenfassungen](https://github.com/mempool/mempool/blob/7125677f7b3f1d2099705f7260b759dbbb9b5f66/backend/src/repositories/BlocksSummariesRepository.ts) · [Retention, Auflösung und Summen](https://github.com/mempool/mempool/blob/7125677f7b3f1d2099705f7260b759dbbb9b5f66/backend/src/repositories/FlagValueRepository.ts) · [Reward-Route](https://github.com/mempool/mempool/blob/7125677f7b3f1d2099705f7260b759dbbb9b5f66/backend/src/api/mining/mining-routes.ts)

## Kennzahlen und API-Vertrag

Beide GET-Routen unter `/api/bitcoin/` akzeptieren keine Parameter. Der Antwortumschlag enthält `source: "mempool.space"`, den erfolgreichen Abruf `updatedAt` als UTC-ISO-String und `data`. Zeiten innerhalb der Daten sind Unix-Sekunden. Die bestehenden vier Blockchain-Queries behalten ihre jeweils eigene Zeitbasis.

- **`activity`** liefert `startHeight`, `endHeight`, `startTime`, `endTime`, `intervals`, `transactions`, `secondsPerBlock`, `transactionsPerSecond` und `rolling`.
- **Blockzeit** = (letzte Headerzeit − erste Headerzeit) / 143. Die 144 Einzelblöcke werden nach Höhe sortiert. Jede Höhe muss genau einmal vorkommen. Identische oder rückläufige Einzelzeiten bleiben erhalten. Ein nichtpositiver Gesamtzeitraum verwirft den Messwert. Das langfristige Protokollziel von etwa zehn Minuten dient als Kontext.
- **TX/s** = Summe der Transaktionen in den 143 Blöcken nach dem Startblock / dieselbe Zeitdifferenz in Sekunden. Das Fenster endet am jüngsten vollständig indexierten Block. Ein alter Indexstand wird unabhängig vom erfolgreichen Abruf gekennzeichnet.
- **Rollierende 24 Stunden** verwenden die monotone Medianzeit der Kette (Median Time Past, MTP). Für jede Höhe ist sie der Median der elf Headerzeiten einschließlich dieser Höhe. Für den Snapshot bis zur letzten indexierten Höhe zählt jeder Block mit `startMtp < MTP ≤ endMtp`, wobei `startMtp = endMtp − 86.400`. Der Endpunkt entspricht der Medianzeit des letzten indexierten Blocks. Die Kettenuhr kann gegenüber der Wanduhr zurückliegen. Die Oberfläche zeigt beide UTC-Grenzen. Damit zählt die Summe ein gleitendes Fenster der Kettenuhr. [Medianzeit in Bitcoin Core](https://github.com/bitcoin/bitcoin/blob/master/src/chain.h#L208-L220)
- Für den Nachweis der linken Grenze muss mindestens ein berechenbarer Median auf oder vor dem Fensteranfang liegen. Bei Bedarf ergänzt der Worker bis zu drei historische Zehnerlisten. Die erste Seite muss in Höhe, Zeit und Anzahl an zwei bekannten Blöcken anschließen. Weitere Seiten überlappen am selben Hash. Innerhalb der Listen werden Höhe und Vorgängerhash geprüft. Das maximale Budget sind vier Requests für alle drei KPIs zusammen. Reicht die Abdeckung danach nicht, bleibt allein `rolling.transactions` gleich `null`. Widersprüchliche Antworten verwerfen den Snapshot. Der Goggles-Index selbst liefert keine Blockhashes. Kanonizität und nachträgliche Reorganisationen innerhalb dieses Index unterliegen der Providerindexierung.
- **`activity-history`** liefert `blocksPerPoint: 1008` sowie bis zu 96 aufsteigende `points` mit `startHeight`, `timestamp` und `transactions`. Eine Säule umfasst die Höhen `startHeight … startHeight + 1007`. Ihre x-Position ist die mittlere Headerzeit, ihre Höhe die vollständige Summe. Die Browserauswahl filtert diese Zeitpunkte auf die letzten 30, 90 oder 365 Tage vor dem Abruf. Die Standardansicht umfasst 30 Tage. Der Datumsfilter schneidet keine Blockgruppe rechnerisch in Tagesanteile. Sieben Tage ergäben typischerweise nur einen einzelnen Punkt. Lücken und leere Ausschnitte sind sichtbar. Der laufende UTC-Tag erhält keinen Tageswert.

Backend und Browser begrenzen und validieren Quelle, Abruf- und Beobachtungszeiten, endliche Werte, sichere Ganzzahlen, Formeln, Fensterlänge, Auflösung und Reihenfolge. Anbieter-Strings werden nur als sichere positive Dezimalzähler akzeptiert. Unbekannte Felder werden verworfen. Für den Index gelten 32 KiB Rohdaten pro Antwort, für einzelne Esplora-Seiten 64 KiB. Der Browser begrenzt KPI-Antworten auf 4 KiB und den Verlauf auf 32 KiB.

## Cache, Fehler und Zugriffsschutz

Der Provider setzt auf den Goggles-Routen Ablaufhinweise in Abhängigkeit von der Bucketgröße. Für Einzelblöcke ergibt die Formel zehn Minuten, für den ersten Langzeit-Bucket sieben Tage. Dies ist ein Hinweis für HTTP-Caches. Tatsächlicher Indexstand, Veröffentlichung neuer Gruppen und Rate-Limit können abweichen. Eine feste öffentliche Abrufquote wurde nicht bestätigt. [Providerroute](https://github.com/mempool/mempool/blob/7125677f7b3f1d2099705f7260b759dbbb9b5f66/backend/src/api/bitcoin/bitcoin.routes.ts)

Die Function hält pro Ressource einen erfolgreichen normalisierten Snapshot und bündelt parallele Anfragen innerhalb desselben Isolates. Die TTL beträgt zehn Minuten für aktuelle Daten und eine Stunde für die Historie. Letztere kann inzwischen geschlossene Gruppen oder Korrekturen beim nächsten Abruf übernehmen. Der Arbeitsspeicher ist flüchtig und pro Isolate getrennt. Es gibt keine Datenbank oder persistente Zwischenspeicherung.

TanStack Query verwendet `['blockchain','activity']` und `['blockchain','history']`. Alle Zeiträume teilen dieselbe Historienantwort. Erfolgreicher Abrufzeitpunkt, sichtbares Polling, Cachealter, Offline-Pause und Reconnect folgen dem gemeinsamen Query-Verhalten der Mining-Analyse. Bei Fehlern bleiben bereits geladene Werte mit Status sichtbar. Ein 429 pausiert Abrufe der Ressource zehn Minuten und liefert `Retry-After: 600`. Es gibt keine automatischen Sofortwiederholungen. Bei 401/403 weist die Oberfläche auf die Anmeldung hin. Deaktivierte Routen liefern 503/`ACTIVITY_NOT_RELEASED`, Methodenfehler 405, ungültige Parameter 400, Zeitüberschreitungen 504 und Provider- oder Vertragsfehler 502.

Die festen Mainnet-Ziele erhalten ausschließlich neu aufgebaute Requests. Für die Blocklisten stammt der variable Pfadteil aus einer validierten ganzzahligen Höhe. Redirects werden abgewiesen. Access-Cookies, Authorization und JWTs verlassen die Schutzgrenze nicht. Beide Routen liegen unter dem bestehenden `/api/*`-Routing und verwenden die bisherigen Sicherheitsheader einschließlich `no-store`. Die KPI-Anfragen teilen eine Acht-Sekunden-Deadline, der Browser hat 15 Sekunden.

## Darstellung und Prüfbilder

Die drei Kennzahlen schließen über die volle Breite an Netzwerkstand und Mempool an. Damit bleibt die schmale Netzwerkspalte lesbar. Die Transaktionsaktivität belegt unter den Gebühren und den jüngsten Blöcken die volle Analysebreite. ECharts lädt das Balkenmodul bei Bedarf. UTC-Zeitachse, eine lineare Wertachse und Balken ohne Animation verwenden die bestehenden Farbtokens. Zeitraumtasten, aufklappbare exakte Datentabelle und Fensterdetails sind per Tastatur bedienbar. Der Tooltip zeigt den mittleren Zeitpunkt, beide Höhen und die exakte Anzahl. Die drei Ausschnitte und die Tabelle erlauben die Inspektion der höchstens rund 52 sichtbaren Gruppen ohne zusätzlichen Zoom.

Die Abbildungen zeigen den lokalen Produktionsbuild mit deterministischen, markierten Testdaten.

- Gesamtseite bei 1.440 px. [Dark](screenshots/phase-2.14/blockchain-1440-100-dark-fixture.png) · [Light](screenshots/phase-2.14/blockchain-1440-100-light-fixture.png)
- Mobile Gesamtseite bei 390 px. [Dark](screenshots/phase-2.14/blockchain-390-100-dark-fixture.png) · [Light](screenshots/phase-2.14/blockchain-390-100-light-fixture.png)
- 320 px bei 200 % Schriftgröße. [Dark](screenshots/phase-2.14/blockchain-320-200-dark-fixture.png) · [Light](screenshots/phase-2.14/blockchain-320-200-light-fixture.png)
- Details und Interaktionen. [Netzwerkkennzahlen](screenshots/phase-2.14/network-detail-fixture.png) · [90 Tage](screenshots/phase-2.14/history-90d-fixture.png) · [Tooltip](screenshots/phase-2.14/history-tooltip-fixture.png) · [Fehlgeschlagene Aktualisierung](screenshots/phase-2.14/history-stale-fixture.png)

Die Sichtprüfung der erzeugten Bilder zeigte bei 390 px vier getrennt erkennbare Säulen im Monatsfenster. Bei 320 px und doppelter Schrift brechen die Erläuterungen innerhalb der Karte um. Im 90-Tage-Bild bleibt die fehlende Gruppe als Abstand sichtbar. Der Tooltip enthält das vollständige Datum, beide Höhen und die exakte Summe. Der Stale-Zustand erhält die Säulen und zeigt die Fehlerursache separat. Die Fensterdetails lassen Abstand zum sichtbaren Tastaturfokus. Der Reflow-Test hat außerdem einen Überlauf des gemeinsamen Headers bei 1.024 px und 200 % Schrift aufgedeckt. Header und Navigation dürfen jetzt bei Platzmangel umbrechen.

## Lokale Live-Verifikation

Am **1. Dezember 2026 um 14:32 UTC** verarbeitete der lokal kompilierte Pages-Worker echte HTTPS-Antworten von mempool.space. Nur die temporäre Worker-Instanz hatte aktive Flags. Beide Dashboard-Routen lieferten HTTP 200.

| Beobachtung          | Ergebnis                                                                                                                |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Providerabrufe       | Einzelblockindex 15.134 Bytes, eine historische Zehnerliste ab Höhe 978.192 mit 4.410 Bytes, Langzeitindex 10.951 Bytes |
| Blockfenster         | Höhen 978.191–978.334, Zeitdifferenz 89.801 s, 143 Intervalle, 511.577 bestätigte Transaktionen                         |
| Blockzeit und TX/s   | 627,98 s und 5,6968 TX/s                                                                                                |
| Rollierendes Fenster | MTP 1.796.040.739 bis 1.796.127.139, genau 86.400 s, 492.468 Transaktionen                                              |
| Historie             | 96 aufeinanderfolgende vollständige Gruppen. Letzte Gruppe ab Höhe 976.752 mit 3.917.079 Transaktionen.                 |

Die Zählweise lässt sich am Esplora-Einzelblock gegenprüfen. Die letzte vollständige historische Gruppe und das aktuelle KPI-Fenster betreffen unterschiedliche Höhen. Eine Gleichheit ihrer Summen wäre kein geeigneter Konsistenztest. Der historische Index kann gegenüber der Spitze verzögert sein. Es gab keinen Produktionsabruf gegen die Dashboard-Hosts.

Eine zweite, begrenzte Abnahme um **15:29:20 UTC** verwendete den finalen Worker und verarbeitete beide Antworten zusätzlich mit dem Browservertrag. Drei Providerabrufe lieferten HTTP 200. Die Höhen 978.202–978.345 umfassten 87.827 Sekunden und 514.519 gezählte Transaktionen. Das ergab 614,17 Sekunden pro Block und 5,8583 TX/s. Im vollständigen MTP-Fenster wurden 501.402 Transaktionen gezählt. Der Langzeitindex enthielt erneut 96 Gruppen.

## Automatisierte Abnahme

Die lokale Suite verwendet Node 22.22.2 und npm 10.9.7. Die 956 Unit- und Integrationstests in 41 Dateien prüfen unter anderem von Hand berechnete Fenstergrenzen, nichtmonotone Zeiten einzelner Blöcke, fehlende Abdeckung, Reorganisationskonflikte, Summen, Cacheablauf, Sperren, 429, Größenlimits und den isolierten Diagrammimport. Die 216 Playwright-Prüfungen umfassen den kompilierten Worker, Tastaturbedienung sowie Offline-Pause und Wiederverbindung. Der Layouttest deckt beide Themes bei 320, 390, 768, 1.024, 1.440 und 1.920 px mit jeweils 100 und 200 % Textgröße ab. Die Prüfung erfolgte in Chromium. Screenreader auf realen Geräten sowie Firefox und Safari wurden nicht separat getestet.

| Lokale Prüfung                         | Ergebnis                                               |
| -------------------------------------- | ------------------------------------------------------ |
| `npm ci`                               | 300 Pakete aus dem Lockfile installiert                |
| `npm run lint`, `npm run format:check` | Bestanden                                              |
| `npm run typecheck`                    | Frontend, Functions, Functions-Tests und E2E bestanden |
| `npm test`                             | 956 von 956 bestanden                                  |
| `npm run build`, `npm run pages:check` | Produktionsbuild und lokaler Pages-Worker kompiliert   |
| `npm run test:e2e`                     | 216 von 216 bestanden                                  |
| `git diff --check`                     | Bestanden                                              |

## Build und Freigabe

Node 22.22.2 und npm 10.9.7 entsprechend der Repository-Vorgabe. Beim Vergleich mit dem unveränderten Basisbuild wächst das initiale JS einschließlich Preloads von 424,02 auf 433,10 kB (gzip 131,73 auf 134,50 kB). CSS wächst von 56,26 auf 57,63 kB. Der dynamische Activity-Chart einschließlich ECharts-Balkenmodul benötigt 23,27 kB (9,02 kB gzip). Das gemeinsame Canvas-Modul wächst von 496,61 auf 498,27 kB. Es wurden keine Abhängigkeiten hinzugefügt.

1. **Lokal testen.** In der ignorierten `.dev.vars` je nach gewünschter Ressource `BLOCKCHAIN_ACTIVITY_ENABLED=true` und/oder `BLOCKCHAIN_ACTIVITY_HISTORY_ENABLED=true` setzen. Lokalen Pages-Worker neu starten.
2. **Preview abnehmen.** Beide Standardwerte in `wrangler.jsonc` sind lokal, in Preview und in Production `"false"`. Für eine spätere Preview-Freigabe ausschließlich das gewünschte Flag unter `env.preview.vars` ändern und nach Freigabe dieser Umgebung bereitstellen. Auf jedem Preview-Host HTML, Assets und beide API-Routen anonym auf Access-Sperre prüfen. Authentifiziert zuerst Status, Schema, Quelle, Zeitraum und Cache prüfen. [Access-Abnahme](cloudflare-pages-verification.md)
3. **Production freigeben.** Nach unabhängiger Freigabe das betreffende Flag in `env.production.vars` setzen und die Abnahme auf beiden Produktionshostnamen wiederholen. Die Branch-Commits verwenden `[CF-Pages-Skip]`. Die zuständige Person muss die Konvention beim späteren Merge beachten.
4. **Rollback.** Das betroffene Flag auf `"false"` setzen und die Zielumgebung kontrolliert neu bereitstellen. Das Gate greift vor dem Isolate-Cache. Authentifiziert muss auch ein zuvor geladener Endpunkt 503 liefern. Ein offener Tab kann gespeicherte Daten bis zur nächsten Abfrage und danach mit Fehlerhinweis zeigen. Ein neuer Tab ohne Query-Cache zeigt den Freigabehinweis.

Für eine tägliche 7-/30-/90-/365-Tage-Reihe bleibt eine geeignete, freigegebene Quelle mit vollständiger Tagesauflösung erforderlich. Die externe Access-Abnahme und die Produktionsfreigabe sind eigenständige spätere Schritte.
