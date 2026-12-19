import { useEffect, useState } from 'react';
import { FileSpreadsheet, Printer } from 'lucide-react';
import { apiRequest } from '../../utils/api';
import { downloadCsv, formatCurrency } from '../../utils/formatters';

type ReportType =
  | 'students'
  | 'guardians'
  | 'classes'
  | 'tuitions'
  | 'payments'
  | 'overdue'
  | 'access'
  | 'grades'
  | 'documents'
  | 'staff';

const REPORT_OPTIONS: Array<{ id: ReportType; label: string }> = [
  { id: 'students', label: 'Alunos Matriculados' },
  { id: 'guardians', label: 'Responsáveis Vinculados' },
  { id: 'classes', label: 'Turmas e Lotação' },
  { id: 'tuitions', label: 'Mensalidades (Geral)' },
  { id: 'payments', label: 'Pagamentos Recebidos' },
  { id: 'overdue', label: 'Inadimplência / Atrasos' },
  { id: 'access', label: 'Entradas e Saídas' },
  { id: 'grades', label: 'Notas e Desempenho' },
  { id: 'documents', label: 'Documentos da Secretaria' },
  { id: 'staff', label: 'Funcionários' },
];

export function ReportsModule() {
  const [reportType, setReportType] = useState<ReportType>('students');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    apiRequest<Array<Record<string, unknown>>>(`/api/reports/${reportType}`)
      .then(setRows)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Erro ao gerar relatório.'))
      .finally(() => setLoading(false));
  }, [reportType]);

  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

  function formatCell(col: string, val: unknown): string {
    if (val === null || val === undefined || val === '') return '—';
    if (col.endsWith('_cents') && typeof val === 'number') {
      return formatCurrency(val);
    }
    return String(val);
  }

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-4 no-print">
        <div className="flex flex-wrap items-center gap-2">
          {REPORT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setReportType(opt.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                reportType === opt.id
                  ? 'bg-[#1A2E6C] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={rows.length === 0}
            onClick={() => downloadCsv(`senei-relatorio-${reportType}.csv`, rows)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-emerald-600 text-emerald-700 hover:bg-emerald-50 text-xs font-semibold disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Exportar Excel (CSV)</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1A2E6C] text-white text-xs font-semibold"
          >
            <Printer className="w-4 h-4" />
            <span>Imprimir / PDF</span>
          </button>
        </div>
      </div>

      {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">{error}</div>}

      <div className="bg-white rounded-xl border border-slate-200 p-6">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4 mb-4">
          <div className="flex items-center gap-3">
            <img src="/assets/aistudio/Logo_SENEI_64ccf91d.png" alt="SENEI" className="h-10 w-auto" />
            <div>
              <h3 className="font-display font-bold text-slate-900">
                Relatório: {REPORT_OPTIONS.find((o) => o.id === reportType)?.label}
              </h3>
              <p className="text-xs text-slate-500">
                Emitido em {new Date().toLocaleDateString('pt-BR')} · {rows.length} registro(s)
              </p>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Gerando dados do relatório...</div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">Sem registros para este relatório.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                  {columns.map((c) => (
                    <th key={c} className="py-2.5 px-3 whitespace-nowrap">
                      {c.replace(/_cents$/, '').replace(/_/g, ' ').toUpperCase()}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r, i) => (
                  <tr key={i} className="hover:bg-slate-50/70">
                    {columns.map((c) => (
                      <td key={c} className="py-2 px-3 text-slate-700 font-mono tabular-nums whitespace-nowrap">
                        {formatCell(c, r[c])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
