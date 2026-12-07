import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { importCsv } from '../src/engine/importCsv'
import { reviewInvoices, ReviewRangeError } from '../src/engine/reviewInvoices'
import { serializeReview } from '../src/engine/reviewJson'

async function review(po: File, gr: File, inv: File) {
  const report = reviewInvoices({
    po: await importCsv('PO', po),
    gr: await importCsv('GR', gr),
    inv: await importCsv('Inv', inv),
  })
  for (const result of [report.summary, ...report.invoices, ...report.invoices.flatMap((invoice) => invoice.positions)]) {
    if (result.blockedNetCents === null) expect(result.billedNetCents).toBeNull()
    else expect(result.approvedNetCents + result.blockedNetCents).toBe(result.billedNetCents)
  }
  return report
}

const poHeader = 'PO_Number;Vendor_ID;Line_ID;Item_ID;Item_Description;Ordered_Qty;Unit_Price_Net;Cash_Discount_Days;Cash_Discount_Percent;Net_Payment_Days'
const grHeader = 'GR_Number;PO_Reference;Line_ID;Item_ID;Received_Qty;Delivery_Date'
const invHeader = 'Invoice_Number;PO_Reference;Line_ID;Item_ID;Billed_Qty;Billed_Price_Net;Inv_Cash_Discount_Days;Inv_Cash_Discount_Percent;Inv_Net_Payment_Days'

function scenario(po: string[], gr: string[], inv: string[]) {
  return review(
    new File([[poHeader, ...po].join('\n')], 'PO.csv'),
    new File([[grHeader, ...gr].join('\n')], 'GR.csv'),
    new File([[invHeader, ...inv].join('\n')], 'INV.csv'),
  )
}

describe('Rechnungsprüfung', () => {
  it.each([
    ['01a_Testfall_Toleranz_10_24', 'FULL_APPROVAL', 102400, 0],
    ['01b_Testfall_Toleranz_10_26', 'FULL_BLOCK', 0, 102600],
    ['02_Testfall_Teillieferung', 'PARTIAL_APPROVAL', 456000, 304000],
    ['03_Testfall_Konditionen', 'FULL_BLOCK', 0, 90000],
    ['04_Testfall_Positionen_Datenformate', 'FULL_APPROVAL', 306000, 0],
  ] as const)('prüft den bereitgestellten Testordner %s', async (folder, status, approved, blocked) => {
    const file = (name: string) => new File([
      readFileSync(new URL('../testdata/' + folder + '/' + name, import.meta.url)),
    ], name)
    const result = await review(file('PO.csv'), file('GR.csv'), file('INV.csv'))
    expect(result.invoices).toHaveLength(1)
    expect(result.invoices[0]).toMatchObject({ status, approvedNetCents: approved, blockedNetCents: blocked })
    const report = JSON.parse(serializeReview(result))
    expect(report.invoices[0]).toMatchObject({
      status,
      payment_status: { FULL_APPROVAL: 'APPROVED', PARTIAL_APPROVAL: 'PARTIALLY_BLOCKED', FULL_BLOCK: 'REJECTED' }[status],
      next_action: status === 'FULL_BLOCK' ? 'PROCUREMENT_REVIEW' : null,
      approved_net_cents: approved,
      blocked_net_cents: blocked,
    })
    if (folder.startsWith('01a')) {
      expect(result.invoices[0].positions[0].price).toMatchObject({ toleranceCriteria: ['ABSOLUTE'], lineDifferenceCents: 2400 })
    }
  })

  it('gruppiert den Hauptdatensatz in zehn getrennte Rechnungen', async () => {
    const file = (name: string) => new File([
      readFileSync(new URL('../testdata/00_Hauptdatensatz/' + name, import.meta.url)),
    ], name)
    const result = await review(file('PO.csv'), file('GR.csv'), file('INV.csv'))
    expect(result.summary.invoiceCount).toBe(10)
    expect(result.invoices.flatMap((invoice) => invoice.positions)).toHaveLength(100)
  })

  it('verknüpft gleiche Line_IDs über verschiedene Bestellungen und meldet abweichende Artikel', async () => {
    const result = await scenario([
      'PO-A;V1;1;ART-A;Artikel A;10;20;14;3;30',
      'PO-B;V2;1;ART-B;Artikel B;10;30;14;3;30',
    ], [
      'GR-1;PO-A;1;ART-B;10;01.10.2026',
      'GR-2;PO-A;1;ART-A;2;01.10.2026',
      'GR-3;PO-A;1;ART-A;3;01.10.2026',
      'GR-4;PO-B;1;ART-B;10;01.10.2026',
    ], [
      'INV-1;PO-B;1;ART-A;5;30;14;3;30',
      'INV-1;PO-A;1;ART-A;8;20;14;3;30',
    ])
    const invoice = result.invoices[0]
    expect(invoice).toMatchObject({
      status: 'PARTIAL_APPROVAL', approvedNetCents: 10000, blockedNetCents: 21000,
      poNumbers: ['PO-A', 'PO-B'], vendorIds: ['V1', 'V2'],
    })
    expect(invoice.positions[0]).toMatchObject({ poNumber: 'PO-B', orderedItemId: 'ART-B', approvedQty: 0 })
    expect(invoice.positions[0].messages).toContainEqual(expect.objectContaining({ code: 'ITEM_MISMATCH', text: expect.stringContaining('Bitte prüfen') }))
    expect(invoice.positions[1]).toMatchObject({ poNumber: 'PO-A', availableReceiptQty: 5, approvedQty: 5, blockedQty: 3 })
    expect(result.messages).toContainEqual(expect.objectContaining({ code: 'GR_ITEM_MISMATCH', source: { file: 'GR.csv', line: 2 } }))
    expect(invoice.messages).toContainEqual(expect.objectContaining({ code: 'MULTIPLE_VENDORS' }))
  })

  it('verbraucht Mengen in Rechnungsreihenfolge nur für tatsächlich freigegebene Positionen', async () => {
    const result = await scenario([
      'PO-A;V1;1;ART-A;Artikel A;7;20;14;3;30',
      'PO-A;V1;2;ART-B;Artikel B;7;20;14;3;30',
    ], [
      'GR-1;PO-A;1;ART-A;8;01.10.2026',
      'GR-2;PO-A;2;ART-B;5;01.10.2026',
    ], [
      'INV-C;PO-A;1;ART-A;10;20;14;3;30',
      'INV-B;PO-A;1;ART-A;4;20;15;4;45',
      'INV-A;PO-A;1;ART-A;7;20;14;3;30',
      'INV-A;PO-A;2;ART-B;5;20;14;3;',
    ])
    expect(result.invoices.map((item) => [item.invoiceNumber, item.status, item.approvedNetCents])).toEqual([
      ['INV-A', 'FULL_BLOCK', 0],
      ['INV-B', 'FULL_APPROVAL', 8000],
      ['INV-C', 'PARTIAL_APPROVAL', 6000],
    ])
    expect(result.invoices[0].positions[0]).toMatchObject({ eligibleQty: 7, approvedQty: 0, blockedQty: 7 })
    expect(result.invoices[0].positions[1].messages).toContainEqual(expect.objectContaining({ code: 'PAYMENT_TERMS_WORSE', text: 'Zahlungsziel fehlt.' }))
    expect(result.invoices[2].positions[0]).toMatchObject({ openOrderQty: 3, availableReceiptQty: 4, approvedQty: 3 })
  })

  it('wertet beide inklusiven Grenzen und sperrt Preis- und Mengendifferenzen getrennt', async () => {
    const result = await scenario(
      ['1', '2', '3', '4'].map((line) => 'PO-A;V1;' + line + ';ART-A;Artikel;100;100;14;3;30'),
      ['1', '2', '3', '4'].map((line) => 'GR-1;PO-A;' + line + ';ART-A;25;01.10.2026'),
      [
        'INV-A;PO-A;1;ART-A;100;101;14;3;30',
        'INV-A;PO-A;2;ART-A;10;102,50;14;3;30',
        'INV-A;PO-A;3;ART-A;25;101;14;3;30',
        'INV-A;PO-A;4;ART-A;26;101,01;14;3;30',
      ],
    )
    const invoice = result.invoices[0]
    expect(invoice.status).toBe('PARTIAL_APPROVAL')
    expect(invoice.positions.map((item) => item.price?.toleranceCriteria)).toEqual([
      ['RELATIVE'], ['ABSOLUTE'], ['RELATIVE', 'ABSOLUTE'], [],
    ])
    expect(invoice.positions[3]).toMatchObject({
      approvedQty: 25, approvedNetCents: 250000, quantityBlockedNetCents: 10101,
      priceBlockedNetCents: 2525, blockedNetCents: 12626,
      price: { lineDifferenceCents: 2626, exceedsTolerance: true },
    })
  })

  it('sperrt fehlende Bestellungen, doppelte Rechnungspositionen und fehlende Wareneingänge positionsweise', async () => {
    const result = await scenario([
      'PO-A;V1;1;ART-A;Artikel A;10;20;14;3;30',
      'PO-A;V1;2;ART-B;Artikel B;10;20;14;3;30',
    ], [
      'GR-1;PO-A;1;ART-A;10;01.10.2026',
    ], [
      'INV-A;PO-A;1;ART-A;5;20;14;3;30',
      'INV-A;PO-A;1;ART-A;5;20;14;3;30',
      'INV-A;PO-A;2;ART-B;5;20;14;3;30',
      'INV-A;PO-X;1;ART-A;5;20;14;3;30',
    ])
    expect(result.invoices[0]).toMatchObject({ status: 'PARTIAL_APPROVAL', approvedNetCents: 10000, blockedNetCents: 30000 })
    expect(result.invoices[0].positions.map((position) => position.messages.map((item) => item.code))).toEqual([
      [], ['DUPLICATE_LINE'], ['NO_GOODS_RECEIPT'], ['PO_LINE_NOT_FOUND'],
    ])
  })

  it('weist einen nicht exakt darstellbaren Gesamtbetrag zurück', async () => {
    await expect(scenario(
      ['PO-A;V1;1;ART-A;Artikel;100;90071992547409,91;14;3;30'],
      ['GR-1;PO-A;1;ART-A;100;01.10.2026'],
      ['INV-A;PO-A;1;ART-A;100;90071992547409,91;14;3;30'],
    )).rejects.toBeInstanceOf(ReviewRangeError)
  })

  it('stuft eine teilweise fehlende Gratismenge als Teilfreigabe ein', async () => {
    const result = await scenario([
      'PO-A;V1;1;ART-A;Artikel A;10;20;14;3;30',
      'PO-A;V1;2;ART-B;Artikel B;10;0;14;3;30',
    ], [
      'GR-1;PO-A;1;ART-A;10;01.10.2026',
    ], [
      'INV-A;PO-A;1;ART-A;10;20;14;3;30',
      'INV-A;PO-A;2;ART-B;10;0;14;3;30',
    ])
    expect(result.invoices[0]).toMatchObject({
      status: 'PARTIAL_APPROVAL', paymentStatus: 'PARTIALLY_BLOCKED',
      billedNetCents: 20000, approvedNetCents: 20000, blockedNetCents: 0,
    })
    expect(result.invoices[0].positions[1]).toMatchObject({ approvedQty: 0, blockedQty: 10 })
  })

  it('weist fehlenden Wareneingang als Zahlungsstopp mit Klärungsauftrag aus', async () => {
    const result = await scenario(
      ['PO-A;V1;1;ART-A;Artikel;10;20;14;3;30'],
      [],
      ['INV-A;PO-A;1;ART-A;10;20;14;3;30'],
    )
    expect(result.invoices[0]).toMatchObject({
      status: 'FULL_BLOCK', paymentStatus: 'REJECTED', nextAction: 'PROCUREMENT_REVIEW',
      approvedNetCents: 0, blockedNetCents: 20000,
    })
  })

  it('serialisiert Batch, Positionen, Toleranzwerte und Quellen deterministisch', async () => {
    const run = () => scenario(
      ['PO-A;V1;1;ART-A;Artikel;100;10;14;3;30'],
      ['GR-1;PO-A;1;ART-A;100;01.10.2026', 'GR-2;PO-A;1;ART-B;100;01.10.2026'],
      ['INV-A;PO-A;1;ART-A;100;10,24;14;3;30'],
    )
    const json = serializeReview(await run())
    expect(json).toBe(serializeReview(await run()))
    const report = JSON.parse(json)
    expect(report).toMatchObject({
      schema_version: 2, currency: 'EUR',
      summary: { invoice_count: 1, billed_net_cents: 102400, approved_net_cents: 102400, blocked_net_cents: 0 },
      invoices: [{
        invoice_number: 'INV-A', vendor_ids: ['V1'], po_numbers: ['PO-A'], status: 'FULL_APPROVAL',
        payment_terms_status: 'PASSED', payment_status: 'APPROVED',
        positions: [{
          line_id: '1', item_id: 'ART-A', approved_qty: 100, blocked_qty: 0, status: 'APPROVED_WITH_TOLERANCE',
          price: { unit_difference_cents: 24, line_difference_cents: 2400, tolerance_criteria: ['ABSOLUTE'] },
          messages: [expect.objectContaining({ code: 'GR_ITEM_MISMATCH', source: { file: 'GR.csv', line: 3 } }), expect.anything()],
        }],
      }],
    })
    expect(report.invoices[0].positions[0].price.relative_difference_percent).toBeCloseTo(2.4)
  })

  it('sperrt die Rechnung bei unlesbarem Einzelpreis und lässt ihre Mengen für andere Rechnungen verfügbar', async () => {
    const report = await scenario([
      'PO-A;V1;1;ART-A;Artikel A;10;20;14;3;30',
      'PO-A;V1;2;ART-B;Artikel B;10;20;14;3;30',
    ], [
      'GR-1;PO-A;1;ART-A;10;01.10.2026',
      'GR-2;PO-A;2;ART-B;10;01.10.2026',
    ], [
      'INV-A;PO-A;1;ART-A;10;20;14;3;30',
      'INV-A;PO-A;2;ART-B;10;20,123;14;3;30',
      'INV-B;PO-A;1;ART-A;10;20;14;3;30',
    ])
    expect(report.invoices[0]).toMatchObject({
      status: 'FULL_BLOCK', paymentStatus: 'REJECTED',
      billedNetCents: null, blockedNetCents: null, approvedNetCents: 0,
      positions: [
        { billedNetCents: 20000, blockedNetCents: 20000, approvedQty: 0 },
        { billedQty: 10, blockedQty: 10, billedUnitNetCents: null, billedNetCents: null, status: 'BLOCKED' },
      ],
    })
    expect(report.invoices[1]).toMatchObject({ status: 'FULL_APPROVAL', approvedNetCents: 20000 })
    expect(report.invoices[0].positions[1].messages).toContainEqual(expect.objectContaining({
      code: 'CSV_FORMAT_ERROR', text: expect.stringContaining('Billed_Price_Net'), source: { file: 'INV.csv', line: 3 },
    }))
    expect(JSON.parse(serializeReview(report)).summary).toEqual({
      invoice_count: 2, billed_net_cents: null, approved_net_cents: 20000, blocked_net_cents: null,
    })
  })

  it('blockiert zuordenbare fehlerhafte Positionen und rechnet nur gültige Wareneingänge an', async () => {
    const report = await scenario([
      'PO-A;V1;1;ART-A;Artikel A;10;20;14;3;30',
      'PO-A;V1;2;ART-B;Artikel B;10;unlesbar;14;3;30',
      'PO-A;V1;2;ART-B;Artikel B;10;10;14;3;30',
      'PO-A;V1;3;ART-C;Artikel C;10;20;14;3;30',
    ], [
      'GR-1;PO-A;1;ART-A;3;01.10.2026',
      'GR-2;PO-A;1;ART-A;7;unlesbar',
      'GR-3;PO-A;2;ART-B;10;01.10.2026',
      'GR-4;PO-A;3;ART-C;10;01.10.2026',
    ], [
      'INV-A;PO-A;1;ART-A;4;20;14;3;30',
      'INV-A;PO-A;2;ART-B;1;10;14;3;30',
      'INV-A;PO-A;3;;2;20;14;3;30',
    ])
    expect(report.invoices[0]).toMatchObject({
      status: 'PARTIAL_APPROVAL', approvedNetCents: 6000, blockedNetCents: 7000,
      positions: [
        { availableReceiptQty: 3, approvedQty: 3 },
        { status: 'BLOCKED', billedNetCents: 1000, orderUnitNetCents: null },
        { status: 'BLOCKED', billedNetCents: 4000 },
      ],
    })
    expect(report.invoices[0].positions.map(({ messages }) => messages.find(({ code }) => code === 'CSV_FORMAT_ERROR')?.source))
      .toEqual([{ file: 'GR.csv', line: 3 }, { file: 'PO.csv', line: 3 }, { file: 'INV.csv', line: 4 }])
  })

  it('weist Rechnungszeilen ohne Rechnungsnummer gesperrt aus und zählt bekannte Sperrbeträge zum Batch', async () => {
    const report = await scenario(
      ['PO-A;V1;1;ART-A;Artikel A;10;20;14;3;30'],
      ['GR-1;PO-A;1;ART-A;10;01.10.2026'],
      ['INV-A;PO-A;1;ART-A;2;20;14;3;30', ';PO-A;1;ART-A;3;20;14;3;30'],
    )
    expect(report.summary).toEqual({ invoiceCount: 1, billedNetCents: 10000, approvedNetCents: 4000, blockedNetCents: 6000 })
    const exported = JSON.parse(serializeReview(report))
    expect(exported.unassigned_invoice_positions).toMatchObject([{
      csv_line: 3, status: 'BLOCKED', billed_net_cents: 6000, blocked_net_cents: 6000, approved_qty: 0,
    }])
  })

  it('verwendet bei falscher Spaltenzahl keine möglicherweise verschobenen Beträge', async () => {
    const report = await scenario(
      ['PO-A;V1;1;ART-A;Artikel A;10;20;14;3;30'],
      ['GR-1;PO-A;1;ART-A;10;01.10.2026'],
      ['INV-A;PO-A;1;ART-A;2;20;14;3;30', 'INV-A;PO-A;1;ART-A;2;20;14;30'],
    )
    expect(report.invoices[0]).toMatchObject({ status: 'FULL_BLOCK', billedNetCents: null })
    expect(report.invoices[0].positions[1]).toMatchObject({ billedUnitNetCents: null, billedQty: null })
  })
})
