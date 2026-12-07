import { useMemo, useRef, useState, type ReactNode } from 'react'
import { serializeReview } from '../engine/reviewJson'
import type { ReviewReport } from '../engine/reviewInvoices'
import './reviewResults.css'

type Invoice = ReviewReport['invoices'][number]
type Position = Invoice['positions'][number]

const currency = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })
const integer = new Intl.NumberFormat('de-DE')
const percent = new Intl.NumberFormat('de-DE', { style: 'unit', unit: 'percent', maximumFractionDigits: 4 })

function euro(cents: number | null) {
  if (cents === null) return '—'
  const fraction = String(Math.abs(cents % 100)).padStart(2, '0')
  return currency.formatToParts(Math.trunc(cents / 100))
    .map((part) => part.type === 'fraction' ? fraction : part.value)
    .join('')
}

function quantity(value: number | null) {
  return value === null ? '—' : integer.format(value)
}

function totalAmount(cents: number | null) {
  return cents === null ? 'Nicht berechenbar' : euro(cents)
}

const termsLabels: Record<Invoice['paymentTermsStatus'], string> = {
  PASSED: 'Konform',
  WORSE: 'Schlechter oder unvollständig',
  UNVERIFIED: 'Teilweise oder vollständig ungeklärt',
}

const positionLabels: Record<Position['status'], string> = {
  APPROVED: 'Freigegeben',
  APPROVED_WITH_TOLERANCE: 'Freigegeben mit Toleranz',
  PARTIALLY_BLOCKED: 'Teilweise gesperrt',
  BLOCKED: 'Gesperrt',
}

const toleranceLabels = {
  RELATIVE: 'relative Grenze (1,0 %)',
  ABSOLUTE: 'absolute Grenze (25,00 €)',
}

const statusLabels: Record<Invoice['status'], string> = {
  FULL_APPROVAL: 'Vollständig freigegeben',
  PARTIAL_APPROVAL: 'Teilweise freigegeben',
  FULL_BLOCK: 'Vollständig gesperrt',
}

function Status({ status }: { status: Invoice['status'] }) {
  return (
    <span className={'review-status status-' + status} aria-label={status + ' – ' + statusLabels[status]}>
      {status}
    </span>
  )
}

function Amounts({ totals, count }: {
  totals: Pick<Invoice, 'billedNetCents' | 'approvedNetCents' | 'blockedNetCents'>
  count?: number
}) {
  return (
    <dl className="review-metrics">
      {count !== undefined && <div><dt>Geprüfte Rechnungen</dt><dd>{quantity(count)}</dd></div>}
      <div><dt>Rechnungsbetrag netto</dt><dd>{totalAmount(totals.billedNetCents)}</dd></div>
      <div><dt>Freigegeben netto</dt><dd>{euro(totals.approvedNetCents)}</dd></div>
      <div><dt>Gesperrt netto</dt><dd>{totalAmount(totals.blockedNetCents)}</dd></div>
    </dl>
  )
}

function ScrollTable({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="review-table-wrap" role="region" aria-label={label} tabIndex={0}>
      <table className="review-table" aria-label={label}>{children}</table>
    </div>
  )
}

function Messages({ messages }: { messages: ReviewReport['messages'] }) {
  return (
    <ul className="review-messages">
      {messages.map(({ code, text, source }, index) => (
        <li key={code + '-' + index}>
          {text}
          {source && <small>{source.file}, Zeile {source.line}</small>}
        </li>
      ))}
    </ul>
  )
}

function PositionAudit({ positions, title, label }: { positions: Position[]; title: string; label: string }) {
  return (
    <div className="position-audit">
      <h3>{title}</h3>
      <ScrollTable label={label}>
        <thead>
          <tr>
            <th scope="col">Bestellposition</th>
            <th scope="col">Mengen</th>
            <th scope="col">Stückpreise netto</th>
            <th scope="col">Preisabweichung</th>
            <th scope="col">Positionsbeträge netto</th>
            <th scope="col">Prüfergebnis</th>
          </tr>
        </thead>
        <tbody>
          {positions.map((position) => {
            const price = position.price
            const notes = position.messages.filter(({ code }) => code !== 'PRICE_WITHIN_TOLERANCE')
            return (
              <tr key={position.csvLine}>
                <th scope="row">
                  {[position.poNumber, position.lineId].filter(Boolean).join(' · ') || 'Nicht zugeordnet'}
                  <small>{position.itemId && position.itemId + ' · '}Inv-Zeile {position.csvLine}</small>
                </th>
                <td>
                  <dl className="audit-values">
                    <div><dt>Berechnet</dt><dd>{quantity(position.billedQty)}</dd></div>
                    <div><dt>Wareneingang</dt><dd>{quantity(position.availableReceiptQty)}</dd></div>
                    <div><dt>Bestellung offen</dt><dd>{quantity(position.openOrderQty)}</dd></div>
                    <div><dt>Freigegeben</dt><dd>{quantity(position.approvedQty)}</dd></div>
                    <div><dt>Gesperrt</dt><dd>{quantity(position.blockedQty)}</dd></div>
                  </dl>
                </td>
                <td>
                  <dl className="audit-values">
                    <div><dt>Bestellung</dt><dd>{euro(position.orderUnitNetCents)}</dd></div>
                    <div><dt>Rechnung</dt><dd>{euro(position.billedUnitNetCents)}</dd></div>
                  </dl>
                </td>
                <td>{price ? (
                  <dl className="audit-values">
                    <div><dt>Je Stück</dt><dd>{euro(price.unitDifferenceCents)}</dd></div>
                    <div><dt>Relativ</dt><dd>{price.relativeDifferencePercent === null ? '—' : percent.format(price.relativeDifferencePercent)}</dd></div>
                    <div><dt>Gesamt</dt><dd>{euro(price.lineDifferenceCents)}</dd></div>
                  </dl>
                ) : '—'}</td>
                <td>
                  <dl className="audit-values">
                    <div><dt>Rechnungsbetrag</dt><dd>{totalAmount(position.billedNetCents)}</dd></div>
                    <div><dt>Freigegeben</dt><dd>{euro(position.approvedNetCents)}</dd></div>
                    <div><dt>Gesperrt</dt><dd>{totalAmount(position.blockedNetCents)}</dd></div>
                  </dl>
                </td>
                <td className="audit-notes">
                  <strong>{positionLabels[position.status]}</strong>
                  {!!price?.toleranceCriteria.length && (
                    <small>Toleranz greift nach {price.toleranceCriteria.map((criterion) => toleranceLabels[criterion]).join(' und ')}.</small>
                  )}
                  {!!notes.length && <Messages messages={notes} />}
                </td>
              </tr>
            )
          })}
        </tbody>
      </ScrollTable>
    </div>
  )
}

export default function ReviewResults({ report }: { report: ReviewReport }) {
  const [selectedNumber, setSelectedNumber] = useState(report.invoices[0]?.invoiceNumber)
  const [showJson, setShowJson] = useState(false)
  const detail = useRef<HTMLElement>(null)
  const selected = report.invoices.find(({ invoiceNumber }) => invoiceNumber === selectedNumber) ?? report.invoices[0]
  const hasFormatErrors = report.messages.some(({ code }) => code === 'CSV_FORMAT_ERROR')
  const json = useMemo(() => showJson ? serializeReview(report) : '', [showJson, report])

  function downloadReport() {
    const url = URL.createObjectURL(new Blob([json || serializeReview(report)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'invoicematch-pruefbericht.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <section className="review-results" aria-labelledby="review-title">
      <section className="review-panel" aria-labelledby="review-title">
        <div className="review-heading">
          <h2 id="review-title">Batchübersicht</h2>
          <button type="button" className="review-download" onClick={downloadReport}>JSON herunterladen</button>
        </div>
        <Amounts totals={report.summary} count={report.summary.invoiceCount} />
        {hasFormatErrors && (
          <p className="import-note">
            Einzelne CSV-Zeilen enthalten Formatfehler.
            {report.summary.billedNetCents === null && ' Die Rechnungs- und Sperrsummen des Batch sind unvollständig.'}
            {!!report.unassignedInvoicePositions.length && (
              <> <a href="#unassigned-invoice-positions">Rechnungszeilen ohne Zuordnung ansehen</a></>
            )}
          </p>
        )}
        <ScrollTable label="Geprüfte Rechnungen">
          <thead>
            <tr>
              <th scope="col">Rechnung</th>
              <th scope="col">Lieferant</th>
              <th scope="col">Bestellung</th>
              <th scope="col">Freigabestatus</th>
              <th scope="col" className="review-money">Rechnung netto</th>
              <th scope="col" className="review-money">Freigegeben netto</th>
              <th scope="col" className="review-money">Gesperrt netto</th>
            </tr>
          </thead>
          <tbody>
            {report.invoices.map((invoice) => (
              <tr key={invoice.invoiceNumber}>
                <th scope="row">
                  <button
                    className="invoice-select"
                    type="button"
                    aria-pressed={invoice === selected}
                    aria-controls="invoice-detail"
                    onClick={() => {
                      setSelectedNumber(invoice.invoiceNumber)
                      detail.current?.scrollIntoView({ block: 'start' })
                    }}
                  >
                    {invoice.invoiceNumber}
                  </button>
                </th>
                <td>{invoice.vendorIds.join(', ') || 'Nicht zugeordnet'}</td>
                <td>{invoice.poNumbers.join(', ') || 'Nicht zugeordnet'}</td>
                <td><Status status={invoice.status} /></td>
                <td className="review-money">{totalAmount(invoice.billedNetCents)}</td>
                <td className="review-money">{euro(invoice.approvedNetCents)}</td>
                <td className="review-money">{totalAmount(invoice.blockedNetCents)}</td>
              </tr>
            ))}
          </tbody>
        </ScrollTable>
        {!!report.messages.length && (
          <details className="review-disclosure">
            <summary>Dateiübergreifende Prüfhinweise ({report.messages.length})</summary>
            <Messages messages={report.messages} />
          </details>
        )}
      </section>

      {selected && (
        <section ref={detail} className="review-panel" id="invoice-detail" aria-labelledby="invoice-title">
          <div className="review-heading">
            <h2 id="invoice-title">Rechnung {selected.invoiceNumber}</h2>
            <Status status={selected.status} />
          </div>
          <p className="invoice-terms">Zahlungskonditionen <strong>{termsLabels[selected.paymentTermsStatus]}</strong></p>
          <Amounts totals={selected} />
          {selected.nextAction === 'PROCUREMENT_REVIEW' && (
            <p className="procurement-note"><strong>Klärungsauftrag an den Einkauf.</strong> Zahlung gesperrt.</p>
          )}
          {!!selected.messages.length && <Messages messages={selected.messages} />}
          <PositionAudit positions={selected.positions} title="Positionsaudit" label={'Positionsaudit für ' + selected.invoiceNumber} />
        </section>
      )}

      {!!report.unassignedInvoicePositions.length && (
        <section className="review-panel" id="unassigned-invoice-positions" aria-label="Rechnungszeilen ohne Zuordnung">
          <PositionAudit
            positions={report.unassignedInvoicePositions}
            title="Rechnungszeilen ohne Zuordnung"
            label="Positionsaudit für nicht zuordenbare Rechnungszeilen"
          />
        </section>
      )}

      <details className="review-panel review-disclosure json-inspector" onToggle={(event) => setShowJson(event.currentTarget.open)}>
        <summary>JSON-Inspektor</summary>
        {showJson && <pre tabIndex={0} aria-label="JSON-Prüfbericht">{json}</pre>}
      </details>
    </section>
  )
}
