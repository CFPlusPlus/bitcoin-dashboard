# Phase 2.13 – Mining-Historie und Pool-Verteilung

Stand der lokalen Prüfung am 30. November 2026. Ausgangspunkt war der frisch abgeglichene `origin/main` bei `a7f6910998b1c456130d9bf86e65f9d98d44bcf9` aus PR #28. Der Branch `feature/phase-2.13-mining-history-and-pools` ersetzt die beiden geplanten Analysen auf `/mining`. Die fünf Kennzahlen, die Difficulty-Prognose und die Halving- und Angebotsmodelle verwenden weiterhin ihre bisherigen Ressourcen.

## Datenquellen und Stichproben

Der gemeinsame Mining-Endpunkt liefert Tageswerte der geschätzten Rechenleistung und eine zweite Reihe aus den indexierten Difficulty-Anpassungen. Der separate Endpunkt für rohe Difficulty-Anpassungen wäre ein weiterer Request. Für eine Darstellung auf Tagesbasis reicht die gemeinsame Antwort. Das bestehende Feld `currentHashrate` beschreibt eine eigene Bitcoin-Core-Schätzung über 1.008 Blöcke. Es wird nicht als zusätzlicher historischer Tageswert angehängt. [Offizielle API](https://mempool.space/docs/api/rest) · [Mining-Routen](https://github.com/mempool/mempool/blob/master/backend/src/api/mining/mining-routes.ts) · [Hashrate-Abfrage](https://github.com/mempool/mempool/blob/master/backend/src/repositories/HashratesRepository.ts)

Die Provider-Intervalltabelle bestätigt alle angebotenen Kürzel. Ein unbekanntes Kürzel kann beim Provider den Zeitfilter entfallen lassen. Deshalb lehnt die eigene API unbekannte oder mehrfach angegebene Zeiträume vor dem Abruf ab. Der Poolanbieter berechnet die Statistik für festgelegte Intervalle und summiert die Blöcke seiner Poolzeilen. Die HTTP-Ablaufhinweise im Quellcode betragen fünf Minuten für die Historie und eine Minute für Pools. Daraus folgt keine garantierte Publikationsfrequenz. Eine feste öffentliche Requests-pro-Minute-Quote wurde nicht bestätigt. [Intervalltabelle](https://github.com/mempool/mempool/blob/master/backend/src/api/common.ts) · [Poolabfrage](https://github.com/mempool/mempool/blob/master/backend/src/repositories/PoolsRepository.ts) · [Aggregation](https://github.com/mempool/mempool/blob/master/backend/src/api/mining/mining.ts)

| Lesende HTTPS-Stichprobe      | Ergebnis                                                                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/v1/mining/hashrate/1y`  | HTTP 200, 24.921 Bytes, 365 Tageswerte und 26 Difficulty-Werte. Die ersten Beobachtungen der Reihen lagen an unterschiedlichen Tagen. |
| `/api/v1/mining/hashrate/all` | HTTP 200, rund 433 kB, 6.541 Tageszeilen seit Genesis und 471 Difficulty-Zeilen. Sechs Tageszeilen enthielten exakt null H/s.         |
| `/api/v1/mining/pools/1w`     | HTTP 200, rund 3,5 kB, 17 Pools. Die erste Stichprobe enthielt 983 beobachtete Blöcke.                                                |

Im zweiten Schritt verarbeitete der lokal kompilierte Pages-Worker echte Antworten mit ausschließlich im Testspeicher aktivierten Flags. Nach Berücksichtigung der sechs fehlenden Schätzungen lieferte die eigene Gesamthistorie um 14:58 UTC HTTP 200 mit 6.535 positiven Hashrate- und 471 Difficulty-Werten. Die eigene Wochenroute lieferte HTTP 200 mit 981 Blöcken in 17 Pools. Die unterschiedlichen Wochensummen stammen aus zwei Abrufen eines rollierenden Fensters. Weitere Intervalle wurden anhand des Providerquellcodes und deterministischer Routentests geprüft. Es gab keine Serienabfrage aller Kombinationen und keinen Live-Lasttest.

## Same-Origin-Verträge

| GET-Ressource                  | Fester Providerpfad auf `https://mempool.space` | Erlaubte Werte für `period` | Vorauswahl |
| ------------------------------ | ----------------------------------------------- | --------------------------- | ---------- |
| `/api/mining/history?period=…` | `/api/v1/mining/hashrate/{period}`              | `1m, 3m, 6m, 1y, 2y, all`   | 1 Jahr     |
| `/api/mining/pools?period=…`   | `/api/v1/mining/pools/{period}`                 | `24h, 3d, 1w, 1m, 3m, 1y`   | 1 Woche    |

Beide Antworten tragen `source: "mempool.space"`, den erfolgreichen Abruf als kanonisches UTC-ISO-Datum in `updatedAt` und das Objekt `data`. Alle historischen Zeitstempel sind Unix-Sekunden. Die Multiplikation mit 1.000 erfolgt an der Datums- und Diagrammgrenze.

| Feld in `data` | Bedeutung                                                                                |
| -------------- | ---------------------------------------------------------------------------------------- |
| `period`       | Validierter angeforderter Zeitraum, auch auf dem Client mit der Auswahl abgeglichen      |
| `hashrates[]`  | `{ timestamp, avgHashrate }`, geschätzte Hashes pro Sekunde                              |
| `difficulty[]` | `{ time, height, difficulty }`, Providerzeit, Blockhöhe und dimensionslose Schwierigkeit |
| `pools[]`      | `{ poolId, name, blockCount }`, nach Blockanzahl absteigend, bei Gleichstand nach ID     |
| `blockCount`   | Gesamtzahl der für den angefragten Poolzeitraum erfassten Blöcke                         |

Historie und Pooldaten haben jeweils einen eigenen Vertrag. Bei Pools liefert der Anbieter keine exakten Start- und Endzeitstempel des ausgewerteten Snapshots. Die Oberfläche nennt das gewählte Intervall und den Abrufzeitpunkt. Links, Logos, weitere Schätzungen und Gebührenfelder des Providers werden verworfen. Der Header `X-total-count` gehört zur Gesamtblockstatistik und wird für Poolanteile nicht verwendet.

## Methodik

**Hashrate.** Die Linie zeigt tägliche Schätzungen. Beide Validierungsgrenzen prüfen endliche Zahlen, plausible positive H/s, UTC-Sekunden, Zeitfenster und Arraygrößen. Die Normalisierung sortiert nach Zeit. Mehrdeutige doppelte Tages-Buckets werden abgewiesen. Nullschätzungen entfallen. Zwischen zwei durch fehlende UTC-Tage getrennten Werten unterbricht ein leerer Linienpunkt die Verbindung. Es gibt keine Glättung, Ersatzwerte oder nachträgliche Ausdünnung.

**Difficulty.** mempool.space gruppiert seine Einträge der Anpassungstabelle pro UTC-Tag und mittelt dabei Zeit, Höhe und Difficulty. Im Gesamtverlaufs-Sample lagen sämtliche Höhen auf Epochengrenzen. Der Chart verwendet den Beobachtungstag und verbindet ausschließlich aufeinanderfolgende Grenzen mit 2.016 Blöcken Abstand als Stufe. Fehlende Grenzen oder aggregierte Zwischenhöhen unterbrechen die Linie. Die Serie beginnt mit der ersten vorhandenen Beobachtung und endet mit der letzten. Die Karte weist für jede Reihe deren letzten Wert und Tag gesondert aus. [SQL für die Difficulty-Reihe](https://github.com/mempool/mempool/blob/master/backend/src/repositories/DifficultyAdjustmentsRepository.ts)

**Pools.** Anteil = Blöcke der Zeile / `data.blockCount` × 100. Sicher ganzzahlige, nichtnegative Einzelwerte müssen exakt die Gesamtsumme ergeben. Doppelte IDs machen die Antwort ungültig. Die Providerkategorie `Unknown` erscheint als „Unbekannte Zuordnung“. Ab zehn bekannten Pools zeigt die kompakte Rangliste acht bekannte Pools einzeln und summiert den Rest unter „Weitere Pools (n)“. Unbekannte Zuordnungen bleiben einzeln sichtbar. Die gruppierte Zeile nimmt entsprechend ihrer Blocksumme an der Sortierung teil. „Alle Pools anzeigen“ schlüsselt die Summe auf. Prozentwerte werden unabhängig gerundet, Werte zwischen null und 0,01 Prozent als „< 0,01 %“ angegeben. Ein leerer Auswertungszeitraum erhält einen eigenen Hinweis. Die Statistik beschreibt beobachtete Blockfunde. Insbesondere bei kurzen Zeiträumen schwanken sie gegenüber dem langfristigen Hashrate-Anteil. [Definition der unbekannten Zuordnung](https://github.com/mempool/mempool/blob/master/backend/src/api/pools-parser.ts)

## Cache, Fehler und Ressourcenverbrauch

| Ressource | Zeiträume                     | Isolate-TTL, Browserfrische und sichtbares Polling |
| --------- | ----------------------------- | -------------------------------------------------- |
| Historie  | 1 / 3 Monate                  | 1 Stunde                                           |
| Historie  | 6 Monate, 1 / 2 Jahre, gesamt | 6 Stunden                                          |
| Pools     | 24 Stunden, 3 Tage, 1 Woche   | 15 Minuten                                         |
| Pools     | 1 / 3 Monate, 1 Jahr          | 1 Stunde                                           |

Historische Tageswerte ändern sich langsamer als die Blockzusammensetzung eines kurzen Poolfensters. Die obigen Werte sind Abrufziele des Dashboards. Der Browser berücksichtigt bei der Frischeberechnung das ursprüngliche `updatedAt`. Bei doppeltem TTL-Alter oder fehlgeschlagener Aktualisierung kennzeichnet die Karte gespeicherte Werte als veraltet. Der Browser behält inaktive Daten für mindestens eine Stunde beziehungsweise zwei TTLs.

- TanStack Query verwendet `['mining', resource, period]`. Nur die ausgewählten Zeiträume werden geladen. Gleichzeitige Verbraucher teilen einen Request, Navigation nutzt frische Daten wieder. Ein neuer Zeitraum startet mit seinem eigenen Cache. Abbruchsignale begrenzen überholte Browserabrufe.
- Die Functions speichern pro Isolate und erlaubtem Zeitraum nur erfolgreiche, normalisierte Ergebnisse. Laufende Promises bündeln identische Anfragen. Ein Isolatewechsel kann zu einem erneuten Providerabruf führen. Eine globale Quoten- oder Cachegarantie besteht nicht. Diese Strategie folgt der vorhandenen Architektur hinter Cloudflare Access. [Markthistorie und Cacheentscheidung](phase-2.8-market-history.md)
- KPI und Historie teilen den öffentlichen Monatsabruf. Die beiden Projektionen werden unabhängig validiert. Innerhalb von 15 Minuten kann die jeweils andere Route die gültige Projektion wiederverwenden. Der eigene Historiencache darf sie länger halten. Der bestehende KPI-Vertrag und dessen Freigabe bleiben erhalten.
- HTTP 429 löst einen zehnminütigen Cooldown aus. Die Functions setzen `Retry-After: 600`. Reguläre Intervalle respektieren die Pause. Polling im inaktiven Tab ist deaktiviert. Offline bleiben vorhandene Daten sichtbar. Nach Wiederverbindung werden pausierte, fehlgeschlagene oder fällige Abfragen fortgesetzt.
- Fehler erhalten die bisherige Statuskonvention. Ungültige Parameter liefern 400, andere Methoden 405 mit `Allow: GET`, gesperrte Ressourcen 503 mit `MINING_NOT_RELEASED`, Rate-Limits 429, Zeitüberschreitungen 504 und sonstige Provider-/Validierungsfehler 502. Client und Server geben keine Providerfehlertexte weiter.
- Der Transport begrenzt auch gestreamte Antworten. Historie maximal 1 MiB und 16.000 Hashrate- bzw. 4.096 Difficulty-Einträge, Pools maximal 128 KiB und 1.024 Zeilen. Für den gemeinsam genutzten Monatsabruf bleibt das bisherige 128-KiB-Limit bestehen. Serverseitige Deadline 8 Sekunden einschließlich Body, Browser-Deadline 15 Sekunden.

## Darstellung, Accessibility und Performance

Beide Karten belegen die zwölf Grid-Spalten unterhalb der bestehenden Fundamentalanalyse. Der Chart nutzt die vorhandene ECharts-Canvas mit zwei übereinanderliegenden Rastern, getrennten Wertachsen und gekoppeltem Zeitcursor. Vergrößern, Position und Reset bedienen denselben Zeitausschnitt per Maus, Touch oder Tastatur. Die Zeitachse zeigt UTC. Der Wertebereich bleibt linear, sodass Tickabstände gleich große absolute Änderungen ausdrücken. Über viele Größenordnungen sind frühe Werte visuell entsprechend klein. Die Daten werden vollständig übergeben.

Die Rangliste verwendet HTML-Text für Namen, Blockanzahl und Anteil. Dekorative Balken sind für assistive Technik ausgeblendet. Bei schmaler Darstellung oder Textvergrößerung ordnen sich die Werte untereinander an. Die Zeitraumschalter verwenden sichtbaren Fokus und `aria-pressed`. Die ECharts-Beschreibung enthält Zeitraum, sichtbaren Ausschnitt sowie die Spanne der beobachteten Werte beider Reihen. Werte und letzte Beobachtungen sind auch im HTML verfügbar. Diagrammanimationen sind abgeschaltet. Der bestehende Canvas-Lebenszyklus behandelt Themewechsel, ResizeObserver und Freigabe der Instanz.

Die neuen Karten und das Diagramm laden bei Bedarf. ECharts erhält keine weiteren Module. Gegen den Basisbuild mit derselben Toolchain steigt das initiale JavaScript inklusive der beiden neuen vorab geladenen gemeinsamen Chunks von rund 423,86 auf 424,02 kB. Gzip rund 130,30 auf 131,73 kB. Die zusätzliche Diagrammkonfiguration und die Kartenlogik liegen in den dynamischen Chunks. Das gemeinsame Chartmodul bleibt bei rund 496,6 kB bzw. 168,2 kB gzip. Das ausgelieferte CSS liegt bei rund 56 kB, vor Beginn lag das vorhandene Buildartefakt bei 53 kB. Es wurden keine Pakete hinzugefügt.

## Dateien und Nachweise

| Dateien                                                                                                                                | Änderung                                                                                                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/mining.ts`                                                                                                                     | Allowlisten, Zeitregeln, Typen, Normalisierung und gemeinsamer Browservertrag                                                                                                                                   |
| `functions/api/mining/{history,pools,hashrate}.ts`, `functions/lib/{mining-analysis,mining-cache,hashrate}.ts`                         | Statische Routen, Flags, Frische, Cooldown und unabhängige Monatsprojektionen                                                                                                                                   |
| `src/lib/{mining-analysis,mining-display}.ts`                                                                                          | Query-Lebenszyklus, Lücken, Einheiten, Rangbildung                                                                                                                                                              |
| `src/components/mining/{analysis-frame,history,history-chart,pools,fundamentals}.tsx`, `src/pages/mining.tsx`, `src/styles/mining.css` | Zwei Analysebereiche, Zeitraumbedienung und Layout                                                                                                                                                              |
| `src/test/mining-analysis*`, `e2e/{mining-analysis,pages-mining-analysis}.spec.ts`                                                     | Deterministische Fixtures, Vertrags-, Functions-, UI-, Worker- und Chromium-Prüfungen                                                                                                                           |
| `e2e/fixtures.ts`, `e2e/mining-fundamentals.spec.ts`, `src/test/{mining-ui,difficulty-ui}.test.tsx`                                    | Mock-Routen und Ersatz überholter Platzhaltererwartungen. Die früheren Fundamentals-Screenshotprüfungen schreiben ihre heutigen Ergebnisse in `test-results`, damit die archivierte Phase 2.12 erhalten bleibt. |
| `tsconfig.json`, `tsconfig.functions-tests.json`, `wrangler.jsonc`, `README.md`                                                        | Workers-Typgrenze für die zusätzlichen Tests, zwei umgebungsspezifische Flags und Nutzerdokumentation                                                                                                           |

Der lokale Prüfstand verwendet Node 22.22.2 und npm 10.9.7. Die 925 Unit-/Integrationstests in 38 Dateien und 212 Chromium-/Pages-E2E-Tests umfassen die bestehenden 836 bzw. 207 Prüfungen. Parameter-, Zeit-, Zahlen-, Summen- und Größenfehler, Datums- und Quellentrennung, Monatsdeduplizierung, Sperren, Fehlererholung, Offlinezustände und Cache-Wiederverwendung werden mit kontrollierten Antworten getestet. Für die kompilierte Workerroute blockiert der Test unbekannte Ziele und prüft ausgehende Header. Die allgemeinen Qualitätsprüfungen umfassen ESLint, Prettier, alle vier TypeScript-Konfigurationen, Produktionsbuild, Functions-Build und Git-Whitespace-Prüfung.

Die Screenshots zeigen den lokalen Produktionsbuild mit sichtbar markierten, deterministischen Testdaten. Der Playwright-Test `e2e/mining-analysis.spec.ts` erzeugt sie mit Berliner Ortszeit für den Abrufstempel. Die Beobachtungstage sind UTC. Der Layouttest deckt 320, 390, 768, 1024, 1440 und 1920 px in beiden Themes und bei 100 und 200 Prozent Textgröße ab.

- Desktop mit beiden Analysebereichen. [Dark](screenshots/phase-2.13/mining-1440-100-dark-fixture.png) · [Light](screenshots/phase-2.13/mining-1440-100-light-fixture.png)
- Mobile Gesamtseite. [Dark](screenshots/phase-2.13/mining-390-100-dark-fixture.png) · [Light](screenshots/phase-2.13/mining-390-100-light-fixture.png)
- Schmalste Ansicht mit verdoppelter Textgröße. [Dark](screenshots/phase-2.13/mining-320-200-dark-fixture.png) · [Light](screenshots/phase-2.13/mining-320-200-light-fixture.png)
- Analyse im Detail. [Gesamtverlauf](screenshots/phase-2.13/history-all-fixture.png) · [Zeitcursor und Tooltip](screenshots/phase-2.13/history-tooltip-fixture.png) · [Pool-Woche](screenshots/phase-2.13/pools-week-fixture.png)
- Unabhängige Ressourcenzustände. [Laden](screenshots/phase-2.13/history-loading-fixture.png) · [Fehler](screenshots/phase-2.13/history-error-fixture.png)

### Lokales Prüfergebnis

| Prüfung                                | Ergebnis                                               |
| -------------------------------------- | ------------------------------------------------------ |
| `npm run lint`, `npm run format:check` | Bestanden, ESLint ohne Warnungen                       |
| `npm run typecheck`                    | Frontend, Functions, Functions-Tests und E2E bestanden |
| `npm test`                             | 925 von 925 bestanden                                  |
| `npm run build`, `npm run pages:check` | Vite-Produktionsbuild und Pages-Worker kompiliert      |
| `npm run test:e2e`                     | 212 von 212 bestanden                                  |
| `git diff --check`                     | Bestanden                                              |

Bei der Sichtprüfung waren die unterschiedlichen Datumsangaben im synchronisierten Tooltip lesbar. Desktop zeigt Balken und Zahlen in festen Vergleichsspalten. Auf Mobilgeräten umbrechen lange Poolnamen. Bei 320 px und 200 Prozent Textgröße stehen Anteil und Blockanzahl unter dem Poolnamen. Die sichtbaren Lade- und Fehlerzustände reservieren die Diagrammfläche. Ein Chromium-Test prüft außerdem, dass das Überfahren des Charts seine tatsächliche Canvas-Darstellung verändert.

## Freigabe, Sicherheit und Rollback

Der Browser spricht ausschließlich mit der Same-Origin-API. Der Worker konstruiert URL und Header selbst und folgt keinen Redirects. Access-Cookies, Authorization und Access-JWTs werden nicht an mempool.space weitergeleitet. Die Functions setzen `no-store`, `nosniff`, `no-referrer` und `DENY`. Neue Domain-, Secret-, CSP-, Access-, CI- oder Infrastrukturkonfigurationen sind nicht erforderlich.

1. **Lokal** die gewünschte Funktion mit `MINING_HISTORY_ENABLED=true` bzw. `MINING_POOLS_ENABLED=true` in der ignorierten `.dev.vars` aktivieren und den lokalen Pages-Worker neu starten. Die versionierten Defaults sind für beide Ressourcen in allen drei Konfigurationsblöcken `"false"`.
2. **Preview** nach Freigabe nur die gewünschten Variablen in `env.preview.vars` auf `"true"` setzen und das Ziel kontrolliert bereitstellen. Anonyme Access-Sperre für HTML, Assets und beide APIs je Hostnamen prüfen. Authentifiziert gültige Antworten, Cachezeit und UI testen. [Bestehende Access-Abnahme](cloudflare-pages-verification.md)
3. **Production** benötigt eine eigene Freigabe und Prüfung der effektiven `env.production.vars`. Die bestehenden Markt- und KPI-Flags behalten ihre bisherigen Werte. Branch-Commits beginnen mit `[CF-Pages-Skip]`. Für einen späteren Merge-/Squashcommit muss die zuständige Person die Deploymentkonvention erneut beachten.
4. **Rollback** der einzelnen Ressource über `"false"` im betroffenen Umgebungsblock und ein kontrolliertes Redeployment. Danach authentifiziert 503/`MINING_NOT_RELEASED` auch für zuvor gecachte Zeiträume bestätigen. Das Gate liegt vor der Cacheabfrage. Ein bereits geöffneter Tab kann den letzten gültigen Stand bis zur nächsten Abfrage bzw. danach mit Fehlerhinweis zeigen.

Die lokalen Abrufe belegen die genannten Stichproben. Produktionsverfügbarkeit, reale Access-Policies, globales Rate-Limit und Cachezustände anderer Isolates wurden nicht überprüft. Die visuellen und Tastaturprüfungen liefen in Chromium. Ein manueller Screenreader-Test, physische Touchgeräte, Firefox und Safari stehen aus. Die externe Umgebungsabnahme gehört zur späteren Freigabe.
