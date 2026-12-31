# Schedule Bars Card

Karte für Home Assistant, mit der man Zeitpläne durch Ziehen von Balken anlegt. Reines JavaScript ohne Build, die ganze Karte ist `schedule-bars-card.js`. Geschaltet wird über die Scheduler Component.

- Anforderungen und offene Punkte: `docs/ANFORDERUNGEN.md`
- Verhalten, Grenzen und Speicherformat: `README.md`

## Befehle

- `node test/model.test.js`: Modelltests
- `node test/ui-check.mjs [Ausgabeordner]`: Oberfläche im unsichtbaren Browser gegen `test/preview.html`. Mit `PART=1`, `2`, `3` oder `4` in der Umgebung läuft nur ein Teil, die Teile können gleichzeitig laufen. Bei ausgelastetem Rechner scheitern einzelne Schritte an der Zeit, dann allein wiederholen.

## Projektregeln

- Mit dem Nutzer Deutsch, Code, Commits und README Englisch, Oberfläche immer Deutsch und Englisch.
- Das Repository ist öffentlich: keine echten Gerätenamen, Pläne, Adressen oder Tokens, auch nicht in Tests und Bildern.
- Bestehende Pläne im Home Assistant des Nutzers nie ändern oder löschen. Tests dort nur mit einem eigenen Testplan und einem eigenen Testschalter, beides danach entfernen.
- Pläne aus älteren Versionen müssen ohne Neuspeichern weiterlaufen.
- Bei einer Veröffentlichung `VERSION` in `schedule-bars-card.js` erhöhen, HACS richtet sich nach dem GitHub-Release.
- Keine eigene Integration bauen, die Scheduler Component bleibt die Basis.

## Arbeitsweise

Eine Session plant und entwickelt. Die Abnahme macht immer der Subagent `abnahme`.

1. **Planen:** Bei größeren Aufgaben zuerst die Anforderungen ergänzen und einen kurzen Plan nennen, dann direkt loslegen. Nachfragen nur, wenn eine Entscheidung schwer rückgängig zu machen ist oder die Anforderung zwei Deutungen zulässt.
2. **Entwickeln:** In kleinen Schritten, mit Tests. Vor der Abnahme müssen Modelltests und Oberflächentest durchlaufen.
3. **Abnehmen:** Nach jeder fertigen Funktion und vor jeder Veröffentlichung `abnahme` starten.
   - Zusammengehörige Schritte als ein Paket abnehmen lassen, nicht jeden Commit einzeln.
   - Kleine, eindeutige Korrekturen (höchstens 2 Dateien und etwa 30 Zeilen, keine neue Funktion, nichts an Bedienablauf, Datenformat, Schaltverhalten oder Sicherheit) sammeln und spätestens vor der Veröffentlichung gemeinsam abnehmen lassen. Reine Textänderungen brauchen keine Abnahme.
   - Im Auftrag stehen nur: was abzunehmen ist, die Nummern der Anforderungen und der Stand in git. Keine Einschätzung, keine Begründung, kein Hinweis auf bekannte Schwächen des Tests.
   - Jede Abnahme ist ein neuer Subagent, nie ein fortgesetzter.
4. **Nachbessern:** Blockierende und wichtige Mängel beheben, dann neu abnehmen lassen: die behobenen Mängel und was die Korrektur berührt. Nach drei erfolglosen Runden anhalten und den Stand berichten.
5. **Berichten:** Das Ergebnis der Abnahme unverändert weitergeben, auch "nicht geprüft". Hältst du einen Mangel für falsch, sag es dazu, statt ihn wegzulassen.
6. **Abschließen:** Nach einem fertigen Paket offene Punkte in `docs/ANFORDERUNGEN.md` eintragen und dem Nutzer sagen, dass er `/clear` ausführen kann.

Nur mit ausdrücklichem Okay des Nutzers: Push, Veröffentlichung, Änderungen am Pull Request bei HACS, jede Änderung im Home Assistant des Nutzers. Der Subagent testet nie dort, sondern nur mit `test/preview.html`. Tests im echten Home Assistant macht diese Session und berichtet sie getrennt.

Skills:

- Vor größeren Aufgaben kurz prüfen, ob ein installierter Skill passt, und ihn dann verwenden. In einem Satz sagen, welcher. Passt keiner, ohne Kommentar weitermachen.
- Einen fehlenden Skill nur bei echtem Bedarf vorschlagen, höchstens einmal: Name, Quelle, Nutzen. Fremde Skills nie ohne Zustimmung installieren, vorher Inhalt und Skripte lesen.
- Wiederholt sich ein Ablauf immer wieder, einen eigenen Skill dafür vorschlagen.

Anforderungen und diese Datei:

- Anforderungen konkret und prüfbar schreiben. Nicht "schnell", sondern "lädt in unter 2 Sekunden". Ist etwas schwammig, nachfragen oder als Annahme kennzeichnen.
- Anforderungen werden nicht abgeschwächt, damit eine Abnahme besteht. Das entscheidet der Nutzer.
- Diese Datei kurz halten: nur Regeln, die in jeder Session gelten. Veraltetes nach Rückfrage entfernen.
