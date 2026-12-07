import Papa from 'papaparse'
import { z } from 'zod'

export type FileKind = 'GR' | 'Inv' | 'PO'

export interface ImportIssue {
  kind: FileKind
  file: string
  line?: number
  reason: string
  fatal?: true
}

function safeInteger(digits: string) {
  const value = Number(digits)
  return Number.isSafeInteger(value) ? value : null
}

function parseAmount(raw: string) {
  const value = raw.replace(/€|EUR|\s/gi, '')
  const lastDot = value.lastIndexOf('.')
  const lastComma = value.lastIndexOf(',')
  const mixed = lastDot >= 0 && lastComma >= 0
  const singleDecimalDot = lastDot >= 0 && lastDot === value.indexOf('.')
    && value.length - lastDot - 1 !== 3
  const decimalIndex = lastComma >= 0
    ? Math.max(lastDot, lastComma)
    : singleDecimalDot ? lastDot : -1

  const whole = decimalIndex < 0 ? value : value.slice(0, decimalIndex)
  const fraction = decimalIndex < 0 ? '00' : value.slice(decimalIndex + 1)
  const groupedWhole = mixed && lastDot > lastComma
    ? /^[+-]?\d{1,3}(?:,\d{3})+$/
    : /^[+-]?\d{1,3}(?:\.\d{3})+$/
  if (!/^[+-]?\d+$/.test(whole) && !groupedWhole.test(whole)) return null
  if (!/^\d{1,2}$/.test(fraction)) return null

  return safeInteger(whole.replace(/[.,]/g, '') + fraction.padEnd(2, '0'))
}

function parseWhole(value: string) {
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(value)) return null
  return safeInteger(value.replace(/\./g, ''))
}

function parsePercent(value: string) {
  const match = /^(\d+)(?:[.,](\d{1,2}))?\s*%?$/.exec(value)
  if (!match) return null
  return safeInteger(match[1] + (match[2] ?? '').padEnd(2, '0'))
}

function parseDate(value: string) {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value)
  if (!match || match[3] === '0000') return null

  const iso = [match[3], match[2], match[1]].join('-')
  const date = new Date(iso)
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(iso)
    ? iso
    : null
}

function normalized<T>(
  convert: (input: string) => T | null,
  reason: string,
) {
  return z.string().transform((input, ctx) => {
    const value = convert(input)
    if (value !== null) return value
    ctx.addIssue({ code: 'custom', message: reason })
    return z.NEVER
  })
}

const required = z.string().min(1, 'Wert fehlt')
const whole = normalized(parseWhole, 'Nichtnegative ganze Zahl erwartet')
const amount = normalized(parseAmount, 'Gültiger Geldbetrag mit höchstens zwei Nachkommastellen erwartet')
const blankAsNull = (value: unknown) => value === '' ? null : value
const days = z.preprocess(blankAsNull, whole.nullable())
const percent = z.preprocess(
  blankAsNull,
  normalized(parsePercent, 'Gültiger Prozentsatz mit höchstens zwei Nachkommastellen erwartet').nullable(),
)

const schemas = {
  GR: z.object({
    GR_Number: required,
    PO_Reference: required,
    Line_ID: required,
    Item_ID: required,
    Received_Qty: whole,
    Delivery_Date: normalized(parseDate, 'Gültiges Datum im Format TT.MM.JJJJ erwartet'),
  }),
  Inv: z.object({
    Invoice_Number: required,
    PO_Reference: required,
    Line_ID: required,
    Item_ID: required,
    Billed_Qty: whole,
    Billed_Price_Net: amount,
    Inv_Cash_Discount_Days: days,
    Inv_Cash_Discount_Percent: percent,
    Inv_Net_Payment_Days: days,
  }),
  PO: z.object({
    PO_Number: required,
    Vendor_ID: required,
    Line_ID: required,
    Item_ID: required,
    Item_Description: z.string(),
    Ordered_Qty: whole,
    Unit_Price_Net: amount,
    Cash_Discount_Days: days,
    Cash_Discount_Percent: percent,
    Net_Payment_Days: days,
  }),
}

// Die Preise stehen in Cent, die Skontosätze in Basispunkten.
// Bei fehlerhaften Zeilen bleiben einzeln validierte Felder für die Zuordnung erhalten.
interface ImportedRow<T> {
  line: number
  raw: Record<string, string>
  values: T | null
  partialValues?: Partial<T>
}

export interface ImportedFile<K extends FileKind> {
  file: string
  rows: ImportedRow<z.output<(typeof schemas)[K]>>[]
  issues: ImportIssue[]
}

export function importCsv<K extends FileKind>(kind: K, source: File): Promise<ImportedFile<K>>
export async function importCsv(kind: FileKind, source: File): Promise<ImportedFile<FileKind>> {
  const result: ImportedFile<FileKind> = { file: source.name, rows: [], issues: [] }
  const addIssue = (reason: string, line?: number, fatal = false) => {
    result.issues.push({ kind, file: source.name, line, reason, ...(fatal && { fatal: true }) })
  }

  if (!/\.csv$/i.test(source.name)) {
    addIssue('Eine Datei mit der Endung .csv ist erforderlich.', undefined, true)
    return result
  }

  let content: string
  try {
    const bytes = await source.arrayBuffer()
    content = new TextDecoder('utf-8').decode(bytes)
    if (content.includes('\uFFFD')) content = new TextDecoder('windows-1252').decode(bytes)
  } catch {
    addIssue('Die Datei konnte nicht gelesen werden.', undefined, true)
    return result
  }

  // Papa Parse entfernt die BOM selbst. Hier muss der Cursor zur selben Zeichenkette passen.
  content = content.replace(/^\uFEFF/, '')
  const schema = schemas[kind]
  let header: string[] | undefined
  let cursor = 0
  let line = 1

  Papa.parse<string[]>(content, {
    delimiter: ';',
    fastMode: false,
    step({ data, errors, meta }, parser) {
      const rowLine = line
      line += content.slice(cursor, meta.cursor).match(/\r\n|\r|\n/g)?.length ?? 0
      cursor = meta.cursor
      const cells = data.map((cell) => cell.trim())

      if (cells.length === 1 && cells[0] === '' && !errors.length) return

      if (!header) {
        if (errors.length) {
          addIssue('Ungültige CSV-Anführungszeichen in der Kopfzeile.', rowLine, true)
          parser.abort()
          return
        }
        header = cells
        const missing = Object.keys(schema.shape).filter((name) => !cells.includes(name))
        if (missing.length) addIssue('Fehlende Spalten: ' + missing.join(', '), rowLine, true)
        if (new Set(cells).size !== cells.length || cells.includes('')) {
          addIssue('Leere oder mehrdeutige Spaltennamen.', rowLine, true)
        }
        if (result.issues.length) parser.abort()
        return
      }

      const raw = Object.fromEntries(header.map((name, index) => [name, cells[index] ?? '']))
      if (errors.length) {
        addIssue('Ungültige CSV-Anführungszeichen. Die Datensatzgrenzen sind nicht sicher erkennbar.', rowLine, true)
        parser.abort()
        return
      }
      if (cells.length !== header.length) {
        addIssue('Die Anzahl der Felder stimmt nicht mit der Kopfzeile überein.', rowLine)
        const partialValues = kind === 'Inv' && header[0] === 'Invoice_Number' && cells[0]
          ? { Invoice_Number: cells[0] }
          : undefined
        result.rows.push({ line: rowLine, raw, values: null, partialValues })
        return
      }

      const parsed = schema.safeParse(raw)
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          addIssue(issue.path.join('.') + ': ' + issue.message, rowLine)
        }
        const partialValues = Object.fromEntries(Object.entries(schema.shape).flatMap(([name, field]) => {
          const parsedField = field.safeParse(raw[name])
          return parsedField.success ? [[name, parsedField.data]] : []
        }))
        result.rows.push({ line: rowLine, raw, values: null, partialValues })
      } else {
        result.rows.push({ line: rowLine, raw, values: parsed.data })
      }
    },
  })

  if (!header && !result.issues.length) addIssue('Die CSV-Kopfzeile fehlt.', undefined, true)
  if (header && kind !== 'GR' && !result.rows.length && !result.issues.length) {
    addIssue('Die Datei enthält keine Belegpositionen.', undefined, true)
  }
  return result
}
