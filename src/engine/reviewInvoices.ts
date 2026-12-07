import type { FileKind, ImportedFile } from './importCsv'

type Row<K extends FileKind> = NonNullable<ImportedFile<K>['rows'][number]['values']>
type Order = Row<'PO'>
type Invoice = Row<'Inv'>

const governance = {
  FULL_APPROVAL: { paymentStatus: 'APPROVED', nextAction: null },
  PARTIAL_APPROVAL: { paymentStatus: 'PARTIALLY_BLOCKED', nextAction: null },
  FULL_BLOCK: { paymentStatus: 'REJECTED', nextAction: 'PROCUREMENT_REVIEW' },
} as const

type InvoiceStatus = keyof typeof governance
type PositionStatus = 'APPROVED' | 'APPROVED_WITH_TOLERANCE' | 'PARTIALLY_BLOCKED' | 'BLOCKED'
type TermsStatus = 'PASSED' | 'WORSE' | 'UNVERIFIED'
type ToleranceCriterion = 'RELATIVE' | 'ABSOLUTE'
type MessageCode =
  | 'ITEM_MISMATCH' | 'GR_ITEM_MISMATCH' | 'PO_LINE_NOT_FOUND' | 'DUPLICATE_LINE'
  | 'DUPLICATE_PO_LINE' | 'MULTIPLE_VENDORS' | 'PAYMENT_TERMS_WORSE'
  | 'NO_GOODS_RECEIPT' | 'INSUFFICIENT_GOODS_RECEIPT' | 'INSUFFICIENT_ORDER_QTY'
  | 'PRICE_WITHIN_TOLERANCE' | 'PRICE_ABOVE_TOLERANCE'
  | 'NO_ELIGIBLE_QUANTITY' | 'ALL_PRICES_ABOVE_TOLERANCE'

interface ReviewMessage {
  code: MessageCode
  text: string
  source?: { file: string; line: number }
}

interface Totals {
  billedNetCents: number
  approvedNetCents: number
  blockedNetCents: number
}

interface PriceReview {
  unitDifferenceCents: number
  lineDifferenceCents: number
  relativeDifferencePercent: number | null
  toleranceCriteria: ToleranceCriterion[]
  exceedsTolerance: boolean
}

interface PositionReview extends Totals {
  poNumber: string
  lineId: string
  itemId: string
  orderedItemId: string | null
  csvLine: number
  status: PositionStatus
  billedQty: number
  eligibleQty: number
  approvedQty: number
  blockedQty: number
  openOrderQty: number | null
  availableReceiptQty: number | null
  orderUnitNetCents: number | null
  billedUnitNetCents: number
  quantityBlockedNetCents: number
  priceBlockedNetCents: number
  invoiceBlockedNetCents: number
  paymentTermsStatus: TermsStatus
  price: PriceReview | null
  messages: ReviewMessage[]
}

interface InvoiceReview extends Totals {
  invoiceNumber: string
  poNumbers: string[]
  vendorIds: string[]
  status: InvoiceStatus
  paymentStatus: (typeof governance)[InvoiceStatus]['paymentStatus']
  nextAction: (typeof governance)[InvoiceStatus]['nextAction']
  paymentTermsStatus: TermsStatus
  positions: PositionReview[]
  messages: ReviewMessage[]
}

export interface ReviewReport {
  summary: Totals & { invoiceCount: number }
  invoices: InvoiceReview[]
  messages: ReviewMessage[]
}

interface OrderPosition {
  order: Order
  duplicate: boolean
  openQty: number
  availableReceiptQty: number
  receiptWarnings: ReviewMessage[]
}

export class ReviewRangeError extends Error {
  constructor() {
    super('Ein Betrag oder eine Menge überschreitet den exakt berechenbaren Zahlenbereich.')
  }
}

function exact(value: number) {
  if (!Number.isSafeInteger(value)) throw new ReviewRangeError()
  return value
}

function positionKey(poNumber: string, lineId: string) {
  return JSON.stringify([poNumber, lineId])
}

function validatedRows<K extends FileKind>(file: ImportedFile<K>) {
  if (file.issues.length) throw new Error('Die Rechnungsprüfung benötigt erfolgreich eingelesene Dateien.')
  return file.rows.map(({ line, values }) => {
    if (!values) throw new Error('Die Rechnungsprüfung benötigt erfolgreich eingelesene Zeilen.')
    return { line, values }
  })
}

function sumTotals(items: Totals[]): Totals {
  const sums = items.reduce((total, item) => ({
    billedNetCents: total.billedNetCents + BigInt(item.billedNetCents),
    approvedNetCents: total.approvedNetCents + BigInt(item.approvedNetCents),
    blockedNetCents: total.blockedNetCents + BigInt(item.blockedNetCents),
  }), { billedNetCents: 0n, approvedNetCents: 0n, blockedNetCents: 0n })
  return {
    billedNetCents: exact(Number(sums.billedNetCents)),
    approvedNetCents: exact(Number(sums.approvedNetCents)),
    blockedNetCents: exact(Number(sums.blockedNetCents)),
  }
}

function worseTerms(invoice: Invoice, order: Order): string[] {
  const terms = [
    { label: 'Skontofrist', billed: invoice.Inv_Cash_Discount_Days, ordered: order.Cash_Discount_Days },
    { label: 'Skontosatz', billed: invoice.Inv_Cash_Discount_Percent, ordered: order.Cash_Discount_Percent },
    { label: 'Zahlungsziel', billed: invoice.Inv_Net_Payment_Days, ordered: order.Net_Payment_Days },
  ]
  return terms.flatMap(({ label, billed, ordered }) => {
    if (billed === null || ordered === null) return [label + ' fehlt']
    return billed < ordered ? [label + ' niedriger als vereinbart'] : []
  })
}

function reviewPrice(invoice: Invoice, order: Order): PriceReview {
  const unitDifferenceCents = exact(invoice.Billed_Price_Net - order.Unit_Price_Net)
  const lineDifferenceCents = exact(unitDifferenceCents * invoice.Billed_Qty)
  const toleranceCriteria: ToleranceCriterion[] = []
  if (unitDifferenceCents > 0) {
    if (BigInt(unitDifferenceCents) * 100n <= BigInt(order.Unit_Price_Net)) toleranceCriteria.push('RELATIVE')
    if (lineDifferenceCents <= 2500) toleranceCriteria.push('ABSOLUTE')
  }
  return {
    unitDifferenceCents,
    lineDifferenceCents,
    relativeDifferencePercent: order.Unit_Price_Net > 0
      ? unitDifferenceCents / order.Unit_Price_Net * 100
      : null,
    toleranceCriteria,
    exceedsTolerance: unitDifferenceCents > 0 && toleranceCriteria.length === 0,
  }
}

function reviewPosition(
  invoice: Invoice,
  source: NonNullable<ReviewMessage['source']>,
  stock: OrderPosition | undefined,
  duplicateInvoiceLine: boolean,
): PositionReview {
  const messages = [...(stock?.receiptWarnings ?? [])]
  const note = (code: MessageCode, text: string) => messages.push({ code, text, source })
  const matchingStock = stock?.duplicate ? undefined : stock
  const order = matchingStock?.order

  if (!stock) note('PO_LINE_NOT_FOUND', 'Keine passende Bestellposition gefunden.')
  if (stock?.duplicate) note('DUPLICATE_PO_LINE', 'Die Bestellposition ist mehrfach vorhanden. Bitte prüfen.')
  if (duplicateInvoiceLine) note('DUPLICATE_LINE', 'Diese Bestellposition wurde in der Rechnung bereits aufgeführt.')

  const itemMismatch = order !== undefined && order.Item_ID !== invoice.Item_ID
  if (itemMismatch) {
    note('ITEM_MISMATCH', 'Artikelnummer in Rechnung (' + invoice.Item_ID
      + ') und Bestellung (' + order.Item_ID + ') weichen ab. Bitte prüfen.')
  }

  const termIssues = order ? worseTerms(invoice, order) : []
  if (termIssues.length) note('PAYMENT_TERMS_WORSE', termIssues.join(', ') + '.')
  const paymentTermsStatus: TermsStatus = order ? (termIssues.length ? 'WORSE' : 'PASSED') : 'UNVERIFIED'

  let eligibleQty = 0
  let price: PriceReview | null = null
  const canMatch = matchingStock && !itemMismatch && !duplicateInvoiceLine
  if (canMatch) {
    eligibleQty = Math.min(invoice.Billed_Qty, matchingStock.availableReceiptQty, matchingStock.openQty)
    if (matchingStock.availableReceiptQty === 0 && invoice.Billed_Qty > 0) {
      note('NO_GOODS_RECEIPT', 'Kein anrechenbarer Wareneingang verfügbar.')
    } else if (matchingStock.availableReceiptQty < invoice.Billed_Qty) {
      note('INSUFFICIENT_GOODS_RECEIPT', 'Rechnungsmenge übersteigt den verfügbaren Wareneingang.')
    }
    if (matchingStock.openQty < invoice.Billed_Qty) {
      note('INSUFFICIENT_ORDER_QTY', 'Rechnungsmenge übersteigt die offene Bestellmenge.')
    }
  }

  if (order && !itemMismatch) {
    price = reviewPrice(invoice, order)
    if (price.exceedsTolerance) {
      note('PRICE_ABOVE_TOLERANCE', 'Die Preiserhöhung überschreitet beide Toleranzgrenzen.')
    } else if (price.toleranceCriteria.length) {
      note('PRICE_WITHIN_TOLERANCE', 'Die Preiserhöhung liegt innerhalb der Toleranz.')
    }
  }

  const billedNetCents = exact(invoice.Billed_Qty * invoice.Billed_Price_Net)
  const quantityBlockedNetCents = exact((invoice.Billed_Qty - eligibleQty) * invoice.Billed_Price_Net)
  const priceBlockedNetCents = price?.exceedsTolerance ? exact(eligibleQty * price.unitDifferenceCents) : 0
  const blockedNetCents = exact(quantityBlockedNetCents + priceBlockedNetCents)
  let status: PositionStatus = 'APPROVED'
  if (!canMatch || (eligibleQty === 0 && invoice.Billed_Qty > 0)) status = 'BLOCKED'
  else if (eligibleQty < invoice.Billed_Qty || price?.exceedsTolerance) status = 'PARTIALLY_BLOCKED'
  else if (price?.toleranceCriteria.length) status = 'APPROVED_WITH_TOLERANCE'

  return {
    poNumber: invoice.PO_Reference,
    lineId: invoice.Line_ID,
    itemId: invoice.Item_ID,
    orderedItemId: order?.Item_ID ?? null,
    csvLine: source.line,
    status,
    billedQty: invoice.Billed_Qty,
    eligibleQty,
    approvedQty: eligibleQty,
    blockedQty: invoice.Billed_Qty - eligibleQty,
    openOrderQty: matchingStock?.openQty ?? null,
    availableReceiptQty: matchingStock?.availableReceiptQty ?? null,
    orderUnitNetCents: order?.Unit_Price_Net ?? null,
    billedUnitNetCents: invoice.Billed_Price_Net,
    billedNetCents,
    approvedNetCents: exact(billedNetCents - blockedNetCents),
    blockedNetCents,
    quantityBlockedNetCents,
    priceBlockedNetCents,
    invoiceBlockedNetCents: 0,
    paymentTermsStatus,
    price,
    messages,
  }
}

function requiresFullBlock(
  positions: PositionReview[],
  paymentTermsStatus: TermsStatus,
  messages: ReviewMessage[],
) {
  const noQuantity = positions.every((position) => position.eligibleQty === 0)
  const allPricesAbove = positions.every((position) => position.price?.exceedsTolerance)
  const worseConditions = paymentTermsStatus === 'WORSE'
  if (noQuantity) messages.push({ code: 'NO_ELIGIBLE_QUANTITY', text: 'Keine Position hat eine freigabefähige Menge.' })
  if (allPricesAbove) messages.push({ code: 'ALL_PRICES_ABOVE_TOLERANCE', text: 'Alle Positionen überschreiten die Preistoleranz.' })
  if (worseConditions) messages.push({ code: 'PAYMENT_TERMS_WORSE', text: 'Mindestens eine Position hat schlechtere oder fehlende Zahlungskonditionen.' })
  return noQuantity || allPricesAbove || worseConditions
}

export function reviewInvoices(input: {
  po: ImportedFile<'PO'>
  gr: ImportedFile<'GR'>
  inv: ImportedFile<'Inv'>
}): ReviewReport {
  const inventory = new Map<string, OrderPosition>()
  const messages: ReviewMessage[] = []

  for (const { line, values: order } of validatedRows(input.po)) {
    const key = positionKey(order.PO_Number, order.Line_ID)
    const previous = inventory.get(key)
    if (previous) {
      previous.duplicate = true
      messages.push({
        code: 'DUPLICATE_PO_LINE',
        text: 'Bestellposition ' + order.PO_Number + ' / ' + order.Line_ID + ' ist mehrfach vorhanden. Bitte prüfen.',
        source: { file: input.po.file, line },
      })
    } else {
      inventory.set(key, { order, duplicate: false, openQty: order.Ordered_Qty, availableReceiptQty: 0, receiptWarnings: [] })
    }
  }

  for (const { line, values: receipt } of validatedRows(input.gr)) {
    const stock = inventory.get(positionKey(receipt.PO_Reference, receipt.Line_ID))
    if (!stock || stock.duplicate) continue
    if (receipt.Item_ID === stock.order.Item_ID) {
      stock.availableReceiptQty = exact(stock.availableReceiptQty + receipt.Received_Qty)
    } else {
      const warning: ReviewMessage = {
        code: 'GR_ITEM_MISMATCH',
        text: 'Artikelnummer im Wareneingang ' + receipt.GR_Number + ' (' + receipt.Item_ID
          + ') und in der Bestellung (' + stock.order.Item_ID + ') weichen ab. Bitte prüfen.',
        source: { file: input.gr.file, line },
      }
      stock.receiptWarnings.push(warning)
      messages.push(warning)
    }
  }

  const invoiceRows = validatedRows(input.inv)
  const groups = new Map<string, typeof invoiceRows>()
  for (const row of invoiceRows) {
    const invoiceNumber = row.values.Invoice_Number
    const group = groups.get(invoiceNumber)
    if (group) group.push(row)
    else groups.set(invoiceNumber, [row])
  }

  const invoices: InvoiceReview[] = []
  for (const invoiceNumber of [...groups.keys()].sort()) {
    const rows = groups.get(invoiceNumber)!
    const seen = new Set<string>()
    const vendorIds = new Set<string>()
    const poNumbers = new Set<string>()
    const notes: ReviewMessage[] = []
    const positions = rows.map(({ line, values }) => {
      const key = positionKey(values.PO_Reference, values.Line_ID)
      const stock = inventory.get(key)
      poNumbers.add(values.PO_Reference)
      if (stock && !stock.duplicate) vendorIds.add(stock.order.Vendor_ID)
      const position = reviewPosition(values, { file: input.inv.file, line }, stock, seen.has(key))
      seen.add(key)
      return position
    })

    if (vendorIds.size > 1) notes.push({ code: 'MULTIPLE_VENDORS', text: 'Die Rechnung betrifft mehrere Lieferanten. Bitte prüfen.' })
    const paymentTermsStatus = positions.some((position) => position.paymentTermsStatus === 'WORSE')
      ? 'WORSE'
      : positions.every((position) => position.paymentTermsStatus === 'PASSED') ? 'PASSED' : 'UNVERIFIED'
    const fullBlock = requiresFullBlock(positions, paymentTermsStatus, notes)

    for (const position of positions) {
      if (fullBlock) {
        position.status = 'BLOCKED'
        position.invoiceBlockedNetCents = position.approvedNetCents
        position.approvedNetCents = 0
        position.blockedNetCents = position.billedNetCents
        position.approvedQty = 0
        position.blockedQty = position.billedQty
      } else if (position.approvedQty > 0) {
        const stock = inventory.get(positionKey(position.poNumber, position.lineId))!
        stock.openQty -= position.approvedQty
        stock.availableReceiptQty -= position.approvedQty
      }
    }

    const allPositionsApproved = positions.every(({ status }) =>
      status === 'APPROVED' || status === 'APPROVED_WITH_TOLERANCE',
    )
    let status: InvoiceStatus = 'PARTIAL_APPROVAL'
    if (fullBlock) status = 'FULL_BLOCK'
    else if (paymentTermsStatus === 'PASSED' && allPositionsApproved) status = 'FULL_APPROVAL'

    invoices.push({
      invoiceNumber,
      poNumbers: [...poNumbers].sort(),
      vendorIds: [...vendorIds].sort(),
      status,
      ...governance[status],
      paymentTermsStatus,
      positions,
      messages: notes,
      ...sumTotals(positions),
    })
  }

  return { summary: { invoiceCount: invoices.length, ...sumTotals(invoices) }, invoices, messages }
}
