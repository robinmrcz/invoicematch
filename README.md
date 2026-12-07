# InvoiceMatch – Three-Way-Matching Prüf-Cockpit

Web-Anwendung zur automatisierten Rechnungsprüfung in der Kreditorenbuchhaltung.
InvoiceMatch gleicht **Bestellungen (PO)**, **Wareneingänge (GR)** und **Eingangsrechnungen (INV)** ab
(Three-Way-Matching), prüft jede Rechnung nach festen Regeln und gibt einen maschinenlesbaren
JSON-Prüfbericht für nachgelagerte ERP-Systeme aus.

Entstanden im Rahmen des Seminars des Lehrstuhls Digitale Transformation und dem „Entwicklungsauftrag #2 – Vibe Coding“. 
Der Code wurde mit OpenAI Codex generiert; die fachliche Steuerung und Prüfung erfolgte durch das Projektteam der Gruppe "Gruppe 1 Productions".

**Live-Version:** https://invoicematch-lac.vercel.app

## Stand des Prototyps

Wählen Sie aus einem Testdatenordner die drei CSV-Dateien für GR, Inv und PO aus und klicken Sie auf **Start**. Die Anwendung liest die Dateien lokal im Browser ein und prüft je Rechnung Zuordnung, Zahlungskonditionen, Mengen und Preise. Bei CSV-Fehlern zeigt der Dialog die betroffene Datei und, sofern verfügbar, die Zeilennummer. Bei Erfolg zeigt die Oberfläche die Zahl der eingelesenen Positionen. Die Prüfergebnisse samt Hinweisen liegen intern vor. Die Batch- und Detailansicht, der JSON-Export und die Überarbeitung des Farbschemas sind für spätere Schritte vorgesehen.

Die folgenden Funktionen und Projektstrukturen beschreiben den geplanten Ausbau der Rechnungsprüfung.

## Funktionen

- Upload von drei CSV-Dateien (PO.csv, GR.csv, INV.csv) im deutschen ERP-Format
- Bereinigung länderspezifischer Formate (Semikolon, Dezimalkomma, Tausenderpunkt, €-Zeichen)
- Positionsgenaue Zuordnung über Bestellnummer + Line_ID, Konsistenzprüfung der Item_ID
- Prüfung je Rechnung: Zahlungskonditionen (K.-o.), Mengenabgleich, Preistoleranz (≤ 1,0 % oder ≤ 25,00 €)
- Gesamtstatus je Rechnung: `FULL_APPROVAL`, `PARTIAL_APPROVAL`, `FULL_BLOCK`
- Batch-Übersicht, Detailansicht mit Positions-Audit-Tabelle, JSON-Inspektor mit Download

## Techstack

| Bereich | Technologie |
| --- | --- |
| Sprache | TypeScript (strict) |
| Oberfläche | React, Tailwind CSS |
| Build | Vite |
| CSV und Validierung | Papa Parse, Zod |
| Tests | Vitest, Testing Library |
| Codequalität | ESLint, Prettier, GitHub Actions |
| Hosting | Vercel (automatische Vorschau je Pull Request) |

Geldbeträge werden intern ausschließlich als ganze Cent berechnet, nie als Kommazahlen.

## Projektstruktur

    docs/                     Entwicklungsauftrag, Fachregeln, Architektur, Projektdokumentation
    testdata/                 Offizielle Testdaten (Hauptdatensatz und Testfälle 1–4)
    src/engine/               Prüflogik (reine Funktionen, unabhängig von der Oberfläche)
    src/ui/                   Benutzeroberfläche
    tests/scenarios/          End-to-End-Tests mit den Testdaten
    AGENTS.md                 Verbindliche Regeln für Codex

## Alternative zu Vercel: Lokal starten

Voraussetzung: [Node.js](https://nodejs.org) (LTS-Version)

    npm install      # einmalig: Abhängigkeiten installieren
    npm run dev      # App starten, Adresse erscheint im Terminal (z. B. http://localhost:5173)
    npm test         # alle Tests ausführen
    npm run build    # Produktionsversion bauen

## Testdaten

Die offiziellen Datensätze liegen unverändert in `testdata/`:

| Ordner | Inhalt |
| --- | --- |
| `00_Hauptdatensatz` | 100 Bestellpositionen, 10 Bestellungen, 5 Lieferanten, 10 Rechnungen |
| `01a_Testfall_Toleranz_10_24` | Toleranz-Grenzfall, erwartet `FULL_APPROVAL` |
| `01b_Testfall_Toleranz_10_26` | Gegenprobe, beide Toleranzgrenzen überschritten |
| `02_Testfall_Teillieferung` | Teillieferung, erwartet `PARTIAL_APPROVAL` |
| `03_Testfall_Konditionen` | Schlechtere Zahlungskonditionen, erwartet `FULL_BLOCK` |
| `04_Testfall_Positionen_Datenformate` | Vertauschte Positionen und gemischte Zahlenformate |

## Dokumentation

- [Entwicklungsauftrag](docs/entwicklungsauftrag.pdf)
- [Fachregeln](docs/fachregeln.md): verbindliche, präzisierte Prüfregeln


## Team

- Robin Marczian
- Nils Fenchel
