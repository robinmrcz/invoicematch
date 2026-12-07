import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { importCsv } from '../src/engine/importCsv'

const testdata = new URL('../testdata/', import.meta.url)
const poHeader = 'PO_Number;Vendor_ID;Line_ID;Item_ID;Item_Description;Ordered_Qty;Unit_Price_Net;Cash_Discount_Days;Cash_Discount_Percent;Net_Payment_Days'

function poRow(amount: string) {
  return 'PO-1;VEND-1;01;ART-1;27"-Monitor 4K;1.200;' + amount + ';14;3,0 %;30'
}

describe('CSV-Import', () => {
  const datasets = readdirSync(testdata, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => name)

  it.each(datasets)('liest alle drei CSV-Dateien aus %s', async (dataset) => {
    for (const [kind, name] of [['GR', 'GR.csv'], ['Inv', 'INV.csv'], ['PO', 'PO.csv']] as const) {
      const fixture = readFileSync(new URL(dataset + '/' + name, testdata))
      const imported = await importCsv(kind, new File([fixture], name))
      expect(imported.issues).toEqual([])
      expect(imported.rows).toHaveLength(fixture.toString().trim().split(/\r?\n/).length - 1)
    }
  })

  it.each([
    ['1.234,50 €', 123450],
    ['1,234.50', 123450],
    ['380,00\u00a0EUR', 38000],
    ['10.24', 1024],
    ['1.000', 100000],
    ['1.000.000', 100000000],
  ])('normalisiert %s ohne Rundung', async (value, cents) => {
    const file = new File(['\uFEFF\n' + poHeader + '\n' + poRow(value)], 'PO.csv')
    const result = await importCsv('PO', file)
    expect(result.issues).toEqual([])
    expect(result.rows[0]).toMatchObject({
      line: 3,
      values: {
        Line_ID: '01',
        Item_Description: '27"-Monitor 4K',
        Ordered_Qty: 1200,
        Unit_Price_Net: cents,
        Cash_Discount_Percent: 300,
      },
    })
  })

  it('protokolliert einen ungültigen Betrag mit der physischen Zeile', async () => {
    const csv = [
      poHeader,
      poRow('10,24').replace('27"-Monitor 4K', '"Mehrzeilig;\nMonitor"'),
      '',
      poRow('12,345'),
    ].join('\n')
    const result = await importCsv('PO', new File([csv], 'Bestellungen.csv'))
    expect(result.issues).toEqual([
      expect.objectContaining({ file: 'Bestellungen.csv', line: 5, reason: expect.stringContaining('Unit_Price_Net') }),
    ])
    expect(result.rows[1]).toMatchObject({ line: 5, raw: { Unit_Price_Net: '12,345' }, values: null })
    expect(result.issues[0].fatal).toBeUndefined()
    expect(result.rows[1].partialValues).toMatchObject({ PO_Number: 'PO-1', Line_ID: '01', Ordered_Qty: 1200 })
    expect(result.rows[1].partialValues?.Unit_Price_Net).toBeUndefined()
  })

  it('stuft offene CSV-Anführungszeichen als Dateifehler ein', async () => {
    const csv = poHeader + '\n' + poRow('10,24').replace('27"-Monitor 4K', '"Mehrzeilig')
    const result = await importCsv('PO', new File([csv], 'Bestellungen.csv'))
    expect(result.issues).toMatchObject([{ file: 'Bestellungen.csv', fatal: true, line: 2 }])
  })

  it('ordnet Spalten anhand ihrer Namen zu und liest Windows-1252', async () => {
    const header = 'Vendor_ID;PO_Number;' + poHeader.split(';').slice(2).join(';')
    const line = poRow('380,00 \x80').replace('PO-1;VEND-1', 'VEND-1;PO-1')
    const file = new File([Buffer.from(header + '\r\n' + line, 'latin1')], 'PO.csv')
    const result = await importCsv('PO', file)
    expect(result.issues).toEqual([])
    expect(result.rows[0].values).toMatchObject({ PO_Number: 'PO-1', Vendor_ID: 'VEND-1', Unit_Price_Net: 38000 })
  })

  it('akzeptiert einen Wareneingangsexport ohne Positionen', async () => {
    const header = 'GR_Number;PO_Reference;Line_ID;Item_ID;Received_Qty;Delivery_Date'
    const result = await importCsv('GR', new File([header], 'GR.csv'))
    expect(result).toMatchObject({ rows: [], issues: [] })
  })
})
