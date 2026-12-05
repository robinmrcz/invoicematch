InvoiceMatch – Datensätze für Entwicklungsauftrag #2

00_Hauptdatensatz
- 100 Bestellpositionen
- 10 Bestellungen mit jeweils 10 Positionen
- 5 Lieferanten mit jeweils zwei Bestellungen
- 10 Rechnungsvorgänge (Invoice_Number)
- mehrere Wareneingänge
- Line_ID beginnt je Bestellung erneut bei 1
- Zeilenreihenfolgen sind nicht als Matching-Schlüssel geeignet
- jeder Rechnungsvorgang ist separat zu prüfen und zu klassifizieren

01a_Testfall_Toleranz_10_24
- isolierter Grenzfall der Preis-Toleranz: 10,24 € statt 10,00 €

01b_Testfall_Toleranz_10_26
- Gegenprobe: 10,26 € statt 10,00 €

02_Testfall_Teillieferung
- isolierter Test einer Teillieferung

03_Testfall_Konditionen
- isolierter Test einer Schlechterstellung bei den Zahlungskonditionen

04_Testfall_Positionen_Datenformate
- drei Artikel
- vertauschte Rechnungspositionen
- unterschiedliche Schreibweisen der Geldwerte

Technisches Format
- Semikolon als Spaltentrenner
- deutsche Dezimal- und Tausendertrennzeichen
- Währungskennzeichen in Preisfeldern
- UTF-8-Kodierung
