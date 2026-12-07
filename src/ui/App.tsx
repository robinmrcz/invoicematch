import { useRef, useState } from 'react'
import { importCsv, type FileKind, type ImportIssue } from '../engine/importCsv'
import { reviewInvoices, ReviewRangeError, type ReviewReport } from '../engine/reviewInvoices'
import ReviewResults from './ReviewResults'

const fields = [
  { kind: 'GR', title: 'Wareneingänge' },
  { kind: 'Inv', title: 'Eingangsrechnungen' },
  { kind: 'PO', title: 'Bestellungen' },
] as const

type StartedReview = {
  rowCounts: Record<FileKind, number>
  report: ReviewReport
}

export default function App() {
  const [files, setFiles] = useState<Partial<Record<FileKind, File>>>({})
  const [busy, setBusy] = useState(false)
  const [review, setReview] = useState<StartedReview>()
  const [issues, setIssues] = useState<(ImportIssue | { reason: string })[]>([])
  const errorDialog = useRef<HTMLDialogElement>(null)
  const selectedCount = fields.filter(({ kind }) => files[kind]).length

  async function startReview() {
    const { GR, Inv, PO } = files
    if (!GR || !Inv || !PO || busy) return

    setBusy(true)
    setReview(undefined)
    try {
      const [gr, inv, po] = await Promise.all([
        importCsv('GR', GR),
        importCsv('Inv', Inv),
        importCsv('PO', PO),
      ])
      const errors = [...gr.issues, ...inv.issues, ...po.issues]
      setIssues(errors)
      if (errors.some(({ fatal }) => fatal)) {
        errorDialog.current?.showModal()
        return
      }
      setReview({
        rowCounts: { GR: gr.rows.length, Inv: inv.rows.length, PO: po.rows.length },
        report: reviewInvoices({ gr, inv, po }),
      })
    } catch (error) {
      if (!(error instanceof ReviewRangeError)) throw error
      setIssues([{ reason: error.message }])
      errorDialog.current?.showModal()
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <header className="topbar">
        <div className="shell brand">
          <span className="brand-mark" aria-hidden="true">IM</span>
          <span>InvoiceMatch</span>
        </div>
      </header>

      <main className="shell">
        <div className="intro">
          <h1>Rechnungsprüfung</h1>
          <p>Wählen Sie für jeden Belegtyp eine CSV-Datei aus. Mit <strong>Start</strong> beginnt der Prüflauf.</p>
        </div>

        <form aria-label="CSV-Dateien für den Prüflauf" onSubmit={(event) => {
          event.preventDefault()
          void startReview()
        }}>
          <div className="file-grid">
            {fields.map(({ kind, title }) => {
              const file = files[kind]
              return (
                <section className="file-card" key={kind} aria-labelledby={'title-' + kind}>
                  <h2 id={'title-' + kind}>{kind}</h2>
                  <p>{title}</p>
                  <label className="file-picker">
                    <input
                      type="file"
                      accept=".csv,text/csv"
                      aria-label={kind + ' – ' + title + ': CSV-Datei auswählen'}
                      disabled={busy}
                      onChange={(event) => {
                        setFiles({ ...files, [kind]: event.currentTarget.files?.[0] })
                        setReview(undefined)
                      }}
                    />
                    <span className="file-name">{file?.name ?? 'Keine Datei ausgewählt'}</span>
                    <span className="file-button">{file ? 'Datei ändern' : 'Datei auswählen'}</span>
                  </label>
                </section>
              )
            })}
          </div>

          <div className="actions">
            <p role="status">{selectedCount} von 3 Dateien ausgewählt</p>
            <button type="submit" className="primary" disabled={selectedCount !== 3 || busy}>
              {busy ? 'CSV-Dateien werden eingelesen …' : 'Start'}
            </button>
          </div>
        </form>

        <div aria-live="polite">
          {review && (
            <section className="success">
              <strong>Prüflauf abgeschlossen</strong>
              <p>{review.rowCounts.GR} GR-, {review.rowCounts.Inv} Inv- und {review.rowCounts.PO} PO-Zeilen eingelesen.</p>
            </section>
          )}
        </div>
        {review && <ReviewResults report={review.report} />}
      </main>

      <dialog ref={errorDialog} aria-labelledby="error-title">
        <h2 id="error-title">Fehler: CSV Dateien überprüfen</h2>
        <ul className="issues">
          {issues.map((issue, index) => (
            <li key={index}>
              {'kind' in issue && (
                <strong>{issue.kind} · {issue.file}{issue.line !== undefined && ', Zeile ' + issue.line}</strong>
              )}
              <span>{issue.reason}</span>
            </li>
          ))}
        </ul>
        <form method="dialog" className="dialog-actions">
          <button className="primary" autoFocus>Schließen</button>
        </form>
      </dialog>
    </>
  )
}
