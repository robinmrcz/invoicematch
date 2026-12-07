import type { ReviewReport } from './reviewInvoices'

type Invoice = ReviewReport['invoices'][number]
type Position = Invoice['positions'][number]

function amounts(result: Pick<Invoice, 'billedNetCents' | 'approvedNetCents' | 'blockedNetCents'>) {
  return {
    billed_net_cents: result.billedNetCents,
    approved_net_cents: result.approvedNetCents,
    blocked_net_cents: result.blockedNetCents,
  }
}

function exportPosition(position: Position) {
  const price = position.price
  return {
    po_number: position.poNumber,
    line_id: position.lineId,
    item_id: position.itemId,
    ordered_item_id: position.orderedItemId,
    csv_line: position.csvLine,
    status: position.status,
    payment_terms_status: position.paymentTermsStatus,
    billed_qty: position.billedQty,
    eligible_qty: position.eligibleQty,
    approved_qty: position.approvedQty,
    blocked_qty: position.blockedQty,
    open_order_qty: position.openOrderQty,
    available_receipt_qty: position.availableReceiptQty,
    order_unit_net_cents: position.orderUnitNetCents,
    billed_unit_net_cents: position.billedUnitNetCents,
    ...amounts(position),
    quantity_blocked_net_cents: position.quantityBlockedNetCents,
    price_blocked_net_cents: position.priceBlockedNetCents,
    invoice_blocked_net_cents: position.invoiceBlockedNetCents,
    price: price && {
      unit_difference_cents: price.unitDifferenceCents,
      line_difference_cents: price.lineDifferenceCents,
      relative_difference_percent: price.relativeDifferencePercent,
      tolerance_criteria: price.toleranceCriteria,
      exceeds_tolerance: price.exceedsTolerance,
    },
    messages: position.messages,
  }
}

export function serializeReview(report: ReviewReport) {
  const document = {
    schema_version: 2,
    currency: 'EUR',
    summary: { invoice_count: report.summary.invoiceCount, ...amounts(report.summary) },
    invoices: report.invoices.map((invoice) => ({
      invoice_number: invoice.invoiceNumber,
      vendor_ids: invoice.vendorIds,
      po_numbers: invoice.poNumbers,
      status: invoice.status,
      payment_status: invoice.paymentStatus,
      payment_terms_status: invoice.paymentTermsStatus,
      next_action: invoice.nextAction,
      ...amounts(invoice),
      positions: invoice.positions.map(exportPosition),
      messages: invoice.messages,
    })),
    unassigned_invoice_positions: report.unassignedInvoicePositions.map(exportPosition),
    messages: report.messages,
  }
  return JSON.stringify(document, null, 2) + '\n'
}
