import { useRef, useState } from 'react'
import { importCsv, type FileKind, type ImportIssue } from '../engine/importCsv'
import { reviewInvoices, ReviewRangeError, type ReviewReport } from '../engine/reviewInvoices'
import ReviewResults from './ReviewResults'
import ThemeSwitch from './ThemeSwitch'
import logo from '../../Leuchtendes grünes I mit Swoosh.png'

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
          <div className="brand-name">
            <img className="brand-mark" src={logo} alt="" width="44" height="44" />
            <span>InvoiceMatch</span>
          </div>
          <span className="brand-context">Prüf-Cockpit</span>
          <ThemeSwitch />
        </div>
      </header>

      <main className="shell">
        <section className="intro" aria-labelledby="page-title">
          <div className="intro-copy">
            <h1 id="page-title">Rechnungsprüfung</h1>
            <p>Wareneingänge, Rechnungen und Bestellungen in einem Prüflauf abgleichen. Die Dateien werden lokal im Browser verarbeitet.</p>
          </div>
          <img className="intro-logo" src={logo} alt="" width="320" height="320" />
        </section>

        <form className="upload-panel" aria-label="CSV-Dateien für den Prüflauf" onSubmit={(event) => {
          event.preventDefault()
          void startReview()
        }}>
          <div className="upload-heading">
            <h2>Belege für den Prüflauf</h2>
            <p>Wählen Sie je Belegtyp eine CSV-Datei und klicken Sie auf <strong>Start</strong>.</p>
          </div>

          <div className="file-grid">
            {fields.map(({ kind, title }) => {
              const file = files[kind]
              return (
                <section className="file-card" key={kind} aria-labelledby={'title-' + kind} data-selected={!!file}>
                  <h3 id={'title-' + kind}>{kind}</h3>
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
                    <span className="file-glyph" aria-hidden="true" />
                    <span className="file-picker-copy">
                      <span className="file-button">{file ? 'Datei ändern' : 'Datei auswählen'}</span>
                      <span className="file-name">{file?.name ?? 'Keine Datei ausgewählt'}</span>
                    </span>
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
