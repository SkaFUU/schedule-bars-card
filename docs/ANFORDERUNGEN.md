# Anforderungen

Was die Schedule Bars Card können muss. Jeder Punkt ist prüfbar, die Nummern bleiben fest. Neue Punkte kommen ans Ende ihres Abschnitts. „(Annahme)“ heißt: aus Code oder README abgeleitet, vom Auftraggeber nicht ausdrücklich verlangt.

Das genaue Verhalten samt Grenzen beschreibt die [README](../README.md). Sie gilt ergänzend.

## 1 Pläne anlegen

- **A1.1** Balken lassen sich im Wochenraster durch Ziehen anlegen, verschieben und an den Rändern verlängern oder kürzen. Antippen öffnet die genaue Uhrzeit.
- **A1.2** Ansichten: täglich (ein Balken für alle Tage), Mo–Fr / Sa–So und jeder Tag einzeln.
- **A1.3** Ein Plan schaltet ein oder mehrere Geräte, jedes mit eigener Aktion am Start und am Ende. Rollläden lassen sich auf eine Position fahren.
- **A1.4** Statt eines Zeitraums geht auch ein Zeitpunkt, und ein Balken kann eigene Aktionen haben.
- **A1.5** Die Karte schaltet über die Scheduler Component. Es braucht weder Helfer noch eigene Automationen.
- **A1.6** Manuelles Schalten bleibt möglich. Der Plan greift nur zu seinen Zeiten ein.
- **A1.7** Schaltzeiten liegen mindestens 2 Minuten auseinander, sonst lehnt der Editor das Speichern mit einer Meldung ab.
- **A1.8** Ein Balken kann über Mitternacht gehen (z. B. 21:00 bis 06:00) und gilt als ein Balken: Die Aktion am Start läuft nur zu seinem Beginn, die am Ende nur zu seinem Ende, um Mitternacht passiert nichts. Wird das Gerät vor Mitternacht von Hand ausgeschaltet, bleibt es aus. Auswählen, Verschieben, Aussetzen und Löschen wirken auf den ganzen Balken, in allen Ansichten. Zwei bestehende Balken bis 24:00 und ab 0:00 bleiben unverändert und lassen sich im Editor mit einem Klick verbinden.
- **A1.9** Wird ein Plan während eines laufenden Balkens über Mitternacht in der Karte angelegt, gespeichert, fortgesetzt oder eingeschaltet oder ein Aussetzen zurückgenommen, läuft die Aktion am Start sofort. Das gilt vor und nach Mitternacht, bei gleichen und ungleichen Tagen. Bei Aktionen nach Status zählt der aktuelle Status.
- **A1.10** Der Abstand aus A1.7 gilt auch über die Tagesgrenze, z. B. zwischen einem Ende um 23:59 und einem Beginn um 0:00. Endet ein Balken um 24:00 und beginnt der nächste um 0:00, ist das erlaubt.

## 2 Schalten nach Status und Sensorwert

- **A2.1** Die Aktion am Start, am Ende oder beide können von einem Status abhängen. Je Wert gibt es eine eigene Aktion oder „nichts tun“.
- **A2.2** Mini-Regeln schalten nach einem Sensorwert mit getrennter Ein- und Ausschaltschwelle, auf Wunsch nur in einem Zeitfenster.
- **A2.3** War ein Gerät beim Ausschalten nicht erreichbar, wird das Ausschalten nachgeholt, sobald es wieder da ist. Je Plan abschaltbar.

## 3 Aussetzen

- **A3.1** Ist `allow_skip` eingeschaltet, lässt sich ein Plan für heute oder bis zu einem Datum aussetzen.
- **A3.2** Ein Tipp auf einen Balken in der Übersicht setzt nur diesen Balken einmal aus. Er wird grau, ein zweiter Tipp macht es rückgängig.
- **A3.3** Ein ausgesetzter Balken gilt danach von selbst wieder.

## 4 Karte und Bedienung

- **A4.1** Die Karte zeigt auf Wunsch nur bestimmte Geräte, Bereiche (`domains`), Tags oder einen einzelnen Plan. Alle Optionen aus der README sind im visuellen Editor einstellbar.
- **A4.2** Die kompakte Ansicht zeigt je Plan nur die Zeile von heute.
- **A4.3** Alles funktioniert auch für Benutzer ohne Admin-Rechte.
- **A4.4** Am Handy legt senkrechtes Scrollen über das Raster keinen Balken an und verschiebt keinen.
- **A4.5** Am Handy öffnet der erste Tipp auf „Gerät hinzufügen“ nur die Liste und rollt sie ganz ins Bild, erst der zweite Tipp öffnet die Tastatur.
- **A4.6** Aussehen und Bedienung folgen Home Assistant, hell und dunkel. Texte gibt es vollständig auf Deutsch und Englisch.
- **A4.7** Eine zweite Karte „Schedule Bars Plan Card“ steht in der Kartenauswahl und zeigt genau einen Plan, der im visuellen Editor ausgewählt wird. Man kann ihn dort ein- und ausschalten (abschaltbar) und auf Wunsch aussetzen, ganz oder einzelne Balken. Anlegen und Bearbeiten geht nur in der großen Karte. Ohne Schalter und Aussetzen ist sie eine reine Anzeige, in der Antippen nichts ändert. Standard ist die Zeile von heute, auf Wunsch die ganze Woche. Änderungen am Plan erscheinen ohne Neuladen, auch wenn die Karte währenddessen nicht angezeigt war, die Verbindung weg war oder Home Assistant neu gestartet wurde. Solange der Scheduler nach einem Neustart noch nicht antwortet, bleiben die Pläne sichtbar. „Steuern“ meint Ein/Aus und Aussetzen des Plans, nicht das direkte Schalten der Geräte (Annahme).
- **A4.8** Beide Karten zeigen bei jedem Plan den aktuellen Status der gesteuerten Geräte und aktualisieren ihn ohne Neuladen: Schalter Ein/Aus, Rollläden und Ventile mit Position, eingeschaltete Lichter mit Helligkeit, Heizungen mit Solltemperatur, nicht erreichbare Geräte als solche. Szenen, Skripte und Taster haben keinen Status.
- **A4.9** Ein eingeschalteter Plan erscheint in beiden Karten auch in der Minute nach dem Schalten und während eines Neustarts von Home Assistant als eingeschaltet und lässt sich ausschalten.
- **A4.10** Bricht die Verbindung während des Speicherns oder Löschens ab, bleibt der Editor mit einer lesbaren Meldung offen. Ein zweiter Versuch im selben Editor führt zum selben Ergebnis wie ein Speichern oder Löschen ohne Abbruch, egal an welcher Stelle der Abbruch war und ob der letzte Aufruf noch ausgeführt wurde: kein doppelter und kein übriger Zeitplan, genau eine Kennung, der Plan bleibt bearbeitbar, ein ausgeschalteter Plan bleibt ganz aus, und die Ende-Aktion eines laufenden, ausgesetzten Balkens wird nachgeholt.
- **A4.11** Die Anzeige des aktuellen Status (A4.8) lässt sich in beiden Karten abschalten, auch im visuellen Editor. Standard ist eingeschaltet. Abgeschaltet stehen nur die Gerätenamen da.

## 5 Bestehende Pläne und Veröffentlichung

- **A5.1** Pläne aus älteren Versionen laufen nach einem Update unverändert weiter.
- **A5.2** Pläne, die die Karte nicht vollständig abbilden kann, zeigt sie nur lesend und verändert sie nicht.
- **A5.3** Die Karte lässt sich über HACS installieren und aktualisieren, die HACS-Prüfung auf GitHub läuft fehlerfrei.
- **A5.4** Die README beschreibt jede Funktion und ihre bekannten Grenzen.

## Offene Punkte

- **O1** Aufnahme in das Standardverzeichnis von HACS: [hacs/default#17005](https://github.com/hacs/default/pull/17005) ist offen. Bis dahin geht die Installation nur als benutzerdefiniertes Repository.
- **O2** Erledigt am 30.12.2026 mit v0.10.0: Balken über Mitternacht, Neustart von Home Assistant während eines Balkens und Bedienung ohne Admin-Rechte live geprüft. Dabei gefunden: Endet ein Balken um 24:00 und ist der Plan nur bis zum nächsten Tag ausgesetzt, läuft seine Aktion am Ende trotzdem um 00:00 (steht in der README).
- **O3** Bekannte Grenze: Kommt ein Gerät nach bereits ausgeführter Aktion im falschen Zustand zurück, wird das nicht korrigiert.
- **O4** Doppelte Zeitpläne nach einem Abbruch beim Speichern: behoben am 01.01.2027, veröffentlicht mit v0.12.0.
- **O5** Erneutes Löschen nach einem Abbruch: behoben am 01.01.2027, veröffentlicht mit v0.12.0.
- **O6** Mit v0.11.0 am 31.12.2026 live geprüft: Plan-Karte, Gerätestatus, Schaltzeiten, Verbindungsabbruch im Browser und Karteneditor. Noch nicht geprüft: Neustart von Home Assistant, Benutzer ohne Admin-Rechte, echte Handys.
- **O7** Bricht die Verbindung genau beim Aussetzen eines einzelnen Balkens per Antippen in der Übersicht ab, kann der Balken im Plan fehlen, weil dort kein Editor für einen zweiten Versuch offen ist. Betroffen ist nur der Moment zwischen zwei Aufrufen.
- **O8** Fehlende Ende-Aktion bei Plänen mit „Abhängig von“, wenn nach einem Abbruch erst nach dem Balkenende erneut gespeichert wird: behoben am 01.01.2027, veröffentlicht mit v0.12.0. Beim zweiten Versuch läuft die Ende-Aktion jetzt immer, außer es läuft gerade ein anderer Balken des Plans.
- **O9** Balken über Mitternacht (A1.8) und abschaltbarer Status (A4.11): am 01.01.2027 gebaut, Abnahme bestanden, veröffentlicht mit v0.12.0 und am selben Tag live geprüft, dabei O11 gefunden. Ein Balken, der tatsächlich über 0 Uhr läuft, am 02.01.2027 live geprüft.
- **O10** Mindestabstand über die Tagesgrenze (A1.10): behoben am 01.01.2027, Abnahme bestanden, veröffentlicht mit v0.12.1 und live geprüft.
- **O11** Balken über Mitternacht bei ungleichen Tagen schaltete nach 0 Uhr beim Anlegen und beim Zurücknehmen eines Aussetzens nicht ein (A1.9): behoben am 01.01.2027, Abnahme bestanden, veröffentlicht mit v0.12.1 und live geprüft.
- **O12** Gering (Abnahme 01.01.2027): Scheitert beim Speichern nur der direkte Gerätebefehl (A1.9 oder Ende-Aktion beim Aussetzen), ist der Plan gespeichert, der Editor bleibt aber mit einer Fehlermeldung offen. Richtig wäre der Hinweis, dass der Plan gespeichert ist und nur das Gerät nicht geschaltet wurde. Stelle: `savePlan`.
