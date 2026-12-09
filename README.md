# InvoiceMatch – Three-Way-Matching Prüf-Cockpit

Web-Anwendung zur Rechnungsprüfung in der Kreditorenbuchhaltung. InvoiceMatch gleicht **Bestellungen (PO)**, **Wareneingänge (GR)** und **Eingangsrechnungen (INV)** ab, prüft jede Rechnung nach festen Regeln und erzeugt einen maschinenlesbaren JSON-Prüfbericht für nachgelagerte ERP-Systeme.

Entwicklungsauftrag #2 im Masterseminar DT IV des Lehrstuhls für Digitale Transformation, TU Dortmund, Wintersemester 2026/27. Den Code hat OpenAI Codex erzeugt; fachliche Steuerung und Prüfung: Gruppe 1 Productions.

**Live-Version:** https://invoicematch-lac.vercel.app

## Bedienung

1. Aus einem Ordner in `testdata/` die drei Dateien PO.csv, GR.csv und INV.csv auswählen.
2. **Start** klicken. Die Prüfung läuft lokal im Browser.
3. In der Batch-Übersicht eine Rechnung wählen, um Positionen und Prüfhinweise zu sehen.
4. Den Bericht im JSON-Inspektor ansehen oder mit **JSON herunterladen** exportieren.

Fehler in einzelnen Zeilen stoppen den Lauf nicht, sondern erscheinen im Prüfprotokoll mit Datei, Zeile und Grund. Fehler, die eine ganze Datei betreffen, öffnen einen Fehlerdialog.

## Funktionen

- Import der drei CSV-Dateien im deutschen ERP-Format (Semikolon, Dezimalkomma, Tausenderpunkt, €-Zeichen)
- Zuordnung über Bestellnummer + Line_ID, Konsistenzprüfung der Item_ID
- Prüfung je Rechnung: Zahlungskonditionen (K.-o.), Mengenabgleich, Preistoleranz (≤ 1,0 % oder ≤ 25,00 €)
- Gesamtstatus je Rechnung: `FULL_APPROVAL`, `PARTIAL_APPROVAL`, `FULL_BLOCK`
- Beträge intern ausschließlich in ganzen Cent (Felder mit Endung `_cents`); unbekannte Beträge als `null`

## Techstack

| Bereich | Technologie |
| --- | --- |
| Sprache | TypeScript |
| Oberfläche | React, CSS |
| Build | Vite |
| CSV und Validierung | Papa Parse, Zod |
| Tests | Vitest |
| Hosting | Vercel (automatisches Deployment bei jedem Commit) |

## Projektstruktur

    docs/           Entwicklungsauftrag und Fachregeln
    testdata/       Offizielle Testdaten (Hauptdatensatz, Testfälle 1–4)
    src/engine/     Prüflogik, unabhängig von der Oberfläche
    src/ui/         Benutzeroberfläche
    tests/          Automatisierte Tests
    AGENTS.md       Verbindliche Regeln für Codex

## Lokal starten

Voraussetzung: [Node.js](https://nodejs.org) (LTS)

    npm install      # Abhängigkeiten installieren
    npm run dev      # App starten (z. B. http://localhost:5173)
    npm test         # Tests ausführen

## Testdaten

| Ordner | Inhalt | Erwartet |
| --- | --- | --- |
| `00_Hauptdatensatz` | 10 Bestellungen, 5 Lieferanten, 10 Rechnungen | – |
| `01a_Testfall_Toleranz_10_24` | Toleranz-Grenzfall | `FULL_APPROVAL` |
| `01b_Testfall_Toleranz_10_26` | Gegenprobe, beide Grenzen überschritten | `FULL_BLOCK` |
| `02_Testfall_Teillieferung` | 12 von 20 Stück geliefert | `PARTIAL_APPROVAL` |
| `03_Testfall_Konditionen` | Schlechtere Zahlungskonditionen | `FULL_BLOCK` |
| `04_Testfall_Positionen_Datenformate` | Vertauschte Positionen, gemischte Formate | `FULL_APPROVAL` |

## Dokumentation

- [Entwicklungsauftrag](docs/entwicklungsauftrag.pdf)
- [Fachregeln](docs/fachregeln.md)

## Team

Gruppe 1 Productions: Robin Marczian, Nils Fenchel
