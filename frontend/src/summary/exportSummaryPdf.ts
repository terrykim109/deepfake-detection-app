import { jsPDF } from 'jspdf'

// Swap characters the PDF font can't draw
function clean(text: string) {
  return text
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-—]/g, '-')
    .replace(/[    ]/g, ' ')
    .replace(/…/g, '...')
    .replace(/[^\x20-\x7E\n -ÿ]/g, '')
}

// "REASONS FOR RESULT" -> "Reasons for result"
function sentenceCase(text: string) {
  const lower = text.trim().toLowerCase()
  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

type RGB = [number, number, number]
const NAVY: RGB = [22, 34, 52]
const ACCENT: RGB = [34, 118, 140]
const TEXT: RGB = [33, 37, 41]
const MUTED: RGB = [100, 110, 122]
const RULE: RGB = [214, 220, 227]
const PANEL: RGB = [241, 244, 247]

export function exportSummaryPdf(
  sections: { heading: string; body: string }[],
  fileName: string,
  level: string,
) {
  const doc = new jsPDF({ unit: 'pt', format: 'letter' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const margin = 56
  const width = pageWidth - margin * 2
  const bottom = pageHeight - 64 // leave room for the footer
  const date = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
  let y = 0

  const color = (rgb: RGB) => doc.setTextColor(...rgb)
  const font = (size: number, style: 'normal' | 'bold' | 'italic' = 'normal') => {
    doc.setFont('helvetica', style)
    doc.setFontSize(size)
  }
  const lines = (text: string, w = width) => doc.splitTextToSize(clean(text), w) as string[]
  const lineHeight = (size: number) => size * 1.45

  const newPage = () => {
    doc.addPage()
    y = margin
  }
  // Start a new page unless `space` points still fit
  const ensure = (space: number) => {
    if (y + space > bottom) newPage()
  }

  // Wrapped paragraph; each line breaks to a new page when needed
  const paragraph = (text: string, size: number, style: 'normal' | 'bold' | 'italic', rgb: RGB, x = margin, w = width) => {
    font(size, style)
    color(rgb)
    for (const line of lines(text, w)) {
      ensure(lineHeight(size))
      doc.text(line, x, y + size)
      y += lineHeight(size)
    }
  }

  y = margin
  doc.setProperties({ title: 'Clarus Result Summary' })
  doc.setFillColor(23, 50, 77)
  doc.roundedRect(margin, y, width, 48, 6, 6, 'F')
  font(22, 'bold')
  doc.setTextColor(255, 255, 255)
  doc.text('Clarus Result Summary', margin + 14, y + 31)
  y += 62

  // ── Details panel ──
  const details: [string, string][] = [
    ['Image', fileName],
    ['Explanation level', sentenceCase(level)],
    ['Generated', date],
  ]
  font(10)
  const valueX = margin + 140
  const valueWidth = width - 156
  const detailRows = details.map(([label, value]) => ({ label, value: lines(value, valueWidth) }))
  const panelHeight = 20 + detailRows.reduce((sum, row) => sum + row.value.length * 15, 0) + (detailRows.length - 1) * 4
  doc.setFillColor(...PANEL)
  doc.roundedRect(margin, y, width, panelHeight, 6, 6, 'F')
  let rowY = y + 14
  for (const { label, value } of detailRows) {
    font(9, 'bold')
    color(MUTED)
    doc.text(label.toUpperCase(), margin + 14, rowY + 9)
    font(10.5)
    color(TEXT)
    value.forEach((line, i) => doc.text(line, valueX, rowY + 9 + i * 15))
    rowY += value.length * 15 + 4
  }
  y += panelHeight + 26

  // ── Summary sections ──
  for (const { heading, body } of sections) {
    if (heading) {
      // Keep a heading with at least two lines of its text
      ensure(24 + lineHeight(11) * 2)
      doc.setFillColor(...ACCENT)
      doc.rect(margin, y + 1, 3, 14, 'F')
      font(12.5, 'bold')
      color(NAVY)
      doc.text(clean(sentenceCase(heading)), margin + 11, y + 12.5)
      y += 22
    }
    if (body) {
      for (const para of body.split(/\n+/).map((p) => p.trim()).filter(Boolean)) {
        const bullet = /^[-*•]\s+/.test(para)
        if (bullet) {
          font(11)
          color(ACCENT)
          ensure(lineHeight(11))
          doc.text('•', margin + 6, y + 11)
          paragraph(para.replace(/^[-*•]\s+/, ''), 11, 'normal', TEXT, margin + 18, width - 18)
        } else {
          paragraph(para, 11, 'normal', TEXT)
        }
        y += 4
      }
    }
    y += 12
  }

  // ── Footer on every page ──
  const pages = doc.getNumberOfPages()
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page)
    doc.setDrawColor(...RULE)
    doc.setLineWidth(0.6)
    doc.line(margin, pageHeight - 44, pageWidth - margin, pageHeight - 44)
    font(8.5)
    color(MUTED)
    doc.text('Clarus  |  A screening aid to support your judgment, not forensic proof.', margin, pageHeight - 30)
    doc.text(`Page ${page} of ${pages}`, pageWidth - margin, pageHeight - 30, { align: 'right' })
  }

  doc.save('summary.pdf')
}
