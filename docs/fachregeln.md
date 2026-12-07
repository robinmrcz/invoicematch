# Fachregeln InvoiceMatch

Verbindliche Präzisierung der Prüfregeln aus dem Entwicklungsauftrag (docs/entwicklungsauftrag.pdf).
Mit **Entscheidung** markierte Punkte sind unsere Auslegung, wo der Auftrag nicht eindeutig ist.

## 1. Einlesen und Bereinigen

- Spalten werden am Semikolon getrennt und über den Spaltennamen zugeordnet, nicht über die Position. Leerzeichen am Rand und leere Zeilen werden entfernt.
- Zeichenkodierung UTF-8 (mit oder ohne BOM). Erscheinen Ersatzzeichen, wird die Datei erneut als Windows-1252 gelesen.
- Anführungszeichen: `27"-Monitor 4K` enthält ein einzelnes `"`. Es gilt nicht als Beginn eines zitierten Feldes. Ein Feld gilt nur als zitiert, wenn es mit `"` beginnt und endet.
- Beträge: `€`, `EUR` und alle Leerzeichen (auch geschützte) werden entfernt. Stehen Punkt und Komma beide im Wert, ist das hintere Zeichen der Dezimaltrenner. Steht nur ein Komma, ist es der Dezimaltrenner. Steht nur ein Punkt, ist er Tausendertrenner, wenn genau drei Ziffern folgen oder mehrere Punkte vorkommen; sonst Dezimaltrenner.
  Beispiele: `1.234,50 €` → 123450 Cent · `1,234.50` → 123450 · `380,00 €` → 38000 · `10.24` → 1024 · `1.000` → 100000
- **Entscheidung:** Ein Betrag mit mehr als zwei Nachkommastellen oder unlesbarem Format wird nicht gerundet oder erraten. Die Zeile wird als Formatfehler protokolliert, die betroffene Rechnungsposition gesperrt.
- Prozentsätze (`3,0`, `3.0`, `3,0 %`) werden in Basispunkte umgerechnet (300). Mengen sind ganze Zahlen ≥ 0, Tausenderpunkte erlaubt. Datumswerte `TT.MM.JJJJ` werden als ISO-Datum gespeichert.
- Eine fehlerhafte Zeile wird nie stillschweigend verworfen. Sie erscheint im Protokoll mit Datei, Zeilennummer und Grund.
- **Entscheidung:** Dateiweite Fehler wie fehlende Pflichtspalten oder Anführungszeichen, die Datensatzgrenzen unklar machen, stoppen den Prüflauf. Bei einzelnen Zeilenfehlern läuft die Prüfung weiter. Eine fehlerhafte Bestellposition sperrt die zugehörigen Rechnungspositionen. Eine fehlerhafte Wareneingangszeile liefert keine anrechenbare Menge. Eine fehlerhafte Rechnungszeile bleibt im Positionsaudit und ist gesperrt.
- **Entscheidung:** Sind Menge und Preis einer gesperrten Rechnungsposition lesbar, fließt der Betrag in die Rechnungs- und Sperrsumme ein. Ist der Betrag unbekannt, erhält die betroffene Rechnung `FULL_BLOCK`. Unbekannte Rechnungs- und Sperrsummen sind als nicht berechenbar gekennzeichnet und stehen im JSON als `null`. Der bekannte Freigabebetrag der übrigen Rechnungen bleibt ausgewiesen.
- **Entscheidung:** Eine Zeile ohne sicher erkennbare Rechnungsnummer wird separat als gesperrt ausgewiesen. Sie zählt nicht als Rechnungsvorgang. Ihr Betrag fließt bei bekannten Werten in die Batch-Rechnungs- und -Sperrsumme ein. Auch hier bleiben die Summen bei einem unbekannten Betrag unvollständig.

## 2. Zuordnung

- Ein Rechnungsvorgang besteht aus allen INV-Zeilen mit derselben `Invoice_Number`. Er kann mehrere Bestellungen betreffen.
- Eine Position wird über **PO_Number/PO_Reference + Line_ID** gefunden. Die Reihenfolge der Zeilen spielt keine Rolle.
- `Item_ID` der Rechnung weicht von der Bestellung ab → Position gesperrt (`ITEM_MISMATCH`). `Item_ID` im Wareneingang weicht ab → diese Wareneingangszeile wird nicht angerechnet, mit Hinweis (`GR_ITEM_MISMATCH`).
- Keine passende Bestellposition → Position gesperrt (`PO_LINE_NOT_FOUND`). Dieselbe Position zweimal in einer Rechnung → die zweite Zeile wird gesperrt (`DUPLICATE_LINE`).
- Mehrere Wareneingänge zur selben Position werden addiert. Die `Vendor_ID` kommt aus der Bestellung. Betrifft eine Rechnung mehrere Lieferanten, gibt es einen Hinweis (`MULTIPLE_VENDORS`).

## 3. Prüfschritte je Rechnung (in dieser Reihenfolge)

**Schritt 1 – Zahlungskonditionen (K.-o.-Prüfung).** Jede Rechnungszeile wird mit ihrer Bestellposition verglichen. Schlechter ist: weniger Skontotage, ein niedrigerer Skontosatz oder weniger Tage bis zum Zahlungsziel. Gleich oder besser ist zulässig. Eine fehlende Angabe gilt als schlechter, weil sie nicht prüfbar ist. Ist eine einzige Zeile schlechter gestellt, ist die ganze Rechnung `FULL_BLOCK`. Die Positionsprüfung läuft trotzdem durch, damit die Audit-Tabelle vollständig bleibt.

**Schritt 2 – Menge.** Freigabefähig ist das Minimum aus abgerechneter Menge, verfügbarer Wareneingangsmenge und offener Bestellmenge. Ohne Wareneingang ist die freigabefähige Menge 0, die Position ist blockiert (`NO_GOODS_RECEIPT`). Mengensperre = (abgerechnete − freigabefähige Menge) × Rechnungspreis.

**Entscheidung:** Rechnungen eines Uploads verbrauchen Wareneingangs- und Bestellmengen nacheinander, sortiert nach `Invoice_Number`. Rechnen zwei Rechnungen dieselbe Lieferung ab, wird sie nur einmal bezahlt.

**Schritt 3 – Preis.** Abweichung je Stück = Rechnungspreis − Bestellpreis, in Cent.
- Abweichung ≤ 0: in Ordnung, der Rechnungspreis wird gezahlt.
- Abweichung > 0: Die Toleranz greift, wenn die relative Abweichung ≤ 1,0 % ist **oder** die absolute Differenz ≤ 25,00 €. Beide Grenzen inklusive. Der Bericht nennt, welches Kriterium gegriffen hat (`RELATIVE`, `ABSOLUTE` oder beide).
- **Entscheidung:** Die absolute Differenz bezieht sich auf die ganze Position: Abweichung je Stück × abgerechnete Menge (Testfall 1: 0,24 € × 100 = 24,00 €).
- Prüfung nur mit ganzen Zahlen. Relativ: Abweichung × 100 ≤ Bestellpreis. Absolut: Abweichung × Menge ≤ 2500.
- Greift die Toleranz nicht, wird die Preisdifferenz für die freigabefähige Menge gesperrt. Freigegeben wird freigabefähige Menge × Bestellpreis.

**Schritt 4 – Positionsergebnis.** Rechnungsbetrag = abgerechnete Menge × Rechnungspreis. Für jede Position gilt: **freigegeben + gesperrt = Rechnungsbetrag**, auf den Cent genau. Dieselbe Gleichung gilt je Rechnung und für den ganzen Batch. Status je Position: `APPROVED`, `APPROVED_WITH_TOLERANCE`, `PARTIALLY_BLOCKED`, `BLOCKED`.

## 4. Gesamtstatus je Rechnung

| Status | Bedingung | payment_status | Beträge |
| --- | --- | --- | --- |
| `FULL_BLOCK` | Konditionen schlechter gestellt, oder keine Position hat eine freigabefähige Menge > 0, oder jede Position hat eine unzulässige Preiserhöhung | `REJECTED` | freigegeben 0, gesperrt = Rechnungssumme |
| `FULL_APPROVAL` | Konforme Zahlungskonditionen und alle Positionen vollständig freigegeben | `APPROVED` | freigegeben = Rechnungssumme |
| `PARTIAL_APPROVAL` | Alle übrigen Fälle | `PARTIALLY_BLOCKED` | aus den Positionen summiert |

**Entscheidung:** Bei der Gegenprobe von Testfall 1 (10,26 €) ist die einzige Position unzulässig erhöht, also sind alle Positionen betroffen: `FULL_BLOCK`, 1.026,00 € gesperrt. Alternative Lesart wäre `PARTIAL_APPROVAL` mit 1.000,00 € frei und 26,00 € gesperrt. Wir folgen der Statustabelle des Auftrags wörtlich.

Rundungen kommen nicht vor, weil Mengen ganzzahlig sind und Preise ganze Cent. Wird später doch gerundet, dann kaufmännisch (ab 0,5 Cent aufrunden) und nur an einer einzigen Stelle im Code.

Auch bei einer Position mit 0 Cent weist der Status auf eine fehlende Menge hin. Bei `FULL_BLOCK` enthält das Prüfergebnis den Klärungsauftrag `PROCUREMENT_REVIEW` für den Einkauf.
