import { jsPDF } from 'jspdf'
import { autoTable } from 'jspdf-autotable'
import { CATEGORY, PRIORITY, STATUS } from './constants'
import { fmtDateTime, fmtDay, isOverdue } from './format'
import type { MaintenanceRequest } from './types'

export type ReportRow = MaintenanceRequest & { employee: string | null }

export interface ReportInfo {
  periodLabel: string
  filtersLabel: string
  generatedBy: string
}

const BRAND: [number, number, number] = [29, 78, 216]
const hours = (a?: string | null, b?: string | null) =>
  a && b ? Math.max(0, (new Date(b).getTime() - new Date(a).getTime()) / 3_600_000) : null
const fmtHours = (h: number | null) => (h === null ? '—' : h < 24 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} d`)

/** Gera o PDF de requisições (todas no filtro) e entregas (concluídas e não executadas). */
export function buildReportPdf(rows: ReportRow[], deliveries: ReportRow[], info: ReportInfo) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const pageW = doc.internal.pageSize.getWidth()
  const lastY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY

  // Cabeçalho
  doc.setFillColor(...BRAND)
  doc.rect(0, 0, pageW, 22, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(15)
  doc.text('GESTÃO DE MANUTENÇÃO', 14, 10)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text('Relatório de requisições e entregas', 14, 16.5)
  doc.text(`Gerado em ${fmtDateTime(new Date().toISOString())} por ${info.generatedBy}`, pageW - 14, 16.5, { align: 'right' })

  doc.setTextColor(30, 41, 59)
  doc.setFontSize(10)
  doc.text(`Período: ${info.periodLabel}`, 14, 30)
  doc.text(`Filtros: ${info.filtersLabel}`, 14, 35.5)

  // Resumo
  const count = (s: string) => rows.filter((r) => r.status === s).length
  const done = deliveries.filter((r) => r.status === 'concluida')
  const durations = done.map((r) => hours(r.assigned_at, r.completed_at)).filter((h): h is number => h !== null)
  const avg = durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : null
  autoTable(doc, {
    startY: 40,
    theme: 'grid',
    head: [['Requisições', 'Aguard. encaminhamento', 'Em execução', 'Não executadas', 'Concluídas', 'Canceladas', 'Atrasadas', 'Entregas no período', 'Tempo médio de execução']],
    body: [[
      rows.length,
      count('aprovada'),
      rows.filter((r) => ['aguardando_funcionario', 'pendente', 'em_andamento', 'aguardando_material'].includes(r.status)).length,
      count('nao_executada'),
      count('concluida'),
      count('rejeitada'),
      rows.filter(isOverdue).length,
      done.length,
      fmtHours(avg),
    ]],
    styles: { fontSize: 9, halign: 'center' },
    headStyles: { fillColor: [241, 245, 249], textColor: [51, 65, 85], fontStyle: 'bold' },
  })

  // Requisições
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.text(`Requisições (${rows.length})`, 14, lastY() + 10)
  autoTable(doc, {
    startY: lastY() + 13,
    head: [['Protocolo', 'Criada em', 'Assunto', 'Local / setor', 'Tipo', 'Prioridade', 'Prazo', 'Funcionário', 'Situação']],
    body: rows.map((r) => [
      r.protocol,
      fmtDateTime(r.created_at),
      r.subject,
      `${r.location}\n${r.department}`,
      CATEGORY[r.category],
      PRIORITY[r.priority ?? r.suggested_priority].label,
      r.due_date ? fmtDay(r.due_date) + (isOverdue(r) ? '\n(atrasada)' : '') : '—',
      r.employee ?? '—',
      STATUS[r.status].label,
    ]),
    styles: { fontSize: 8, cellPadding: 1.8, overflow: 'linebreak' },
    headStyles: { fillColor: BRAND, fontSize: 8 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: { 0: { cellWidth: 28 }, 1: { cellWidth: 26 }, 2: { cellWidth: 55 }, 3: { cellWidth: 40 } },
  })

  // Entregas
  doc.addPage()
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.setTextColor(30, 41, 59)
  doc.text(`Entregas — serviços encerrados pelo funcionário (${deliveries.length})`, 14, 16)
  autoTable(doc, {
    startY: 20,
    head: [['Protocolo', 'Assunto', 'Funcionário', 'Encaminhada', 'Encerrada', 'Tempo', 'Resultado', 'Descrição do funcionário']],
    body: deliveries.map((r) => [
      r.protocol,
      r.subject,
      r.employee ?? '—',
      fmtDateTime(r.assigned_at),
      fmtDateTime(r.completed_at),
      fmtHours(hours(r.assigned_at, r.completed_at)),
      r.status === 'concluida' ? 'Concluída' : 'Não executada',
      r.completion_notes ?? '',
    ]),
    styles: { fontSize: 8, cellPadding: 1.8, overflow: 'linebreak' },
    headStyles: { fillColor: BRAND, fontSize: 8 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: { 0: { cellWidth: 28 }, 1: { cellWidth: 48 }, 6: { cellWidth: 24 }, 7: { cellWidth: 75 } },
    didParseCell: (d) => {
      if (d.section === 'body' && d.column.index === 6) d.cell.styles.textColor = d.cell.raw === 'Concluída' ? [4, 120, 87] : [185, 28, 28]
    },
  })

  // Rodapé com numeração
  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(100, 116, 139)
    doc.text(`Página ${i} de ${pages}`, pageW - 14, doc.internal.pageSize.getHeight() - 6, { align: 'right' })
  }
  return doc
}
