import { useEffect, useState, type FormEvent } from 'react';
import { Ban, CalendarClock, CheckCircle2, Edit2, Layers, Plus, Printer, Receipt, RefreshCw, X } from 'lucide-react';
import { apiRequest } from '../../utils/api';
import { formatCurrency, formatDateBR, formatDateTimeBR } from '../../utils/formatters';
import type { PaymentMethod, SchoolClass, Student, StudentFinancialSummary, Tuition } from '../../types';

interface FinanceModuleProps {
  canEdit: boolean;
}

export function FinanceModule({ canEdit }: FinanceModuleProps) {
  const [tuitions, setTuitions] = useState<Tuition[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [summaries, setSummaries] = useState<StudentFinancialSummary[]>([]);
  const [currentDate, setCurrentDate] = useState('');
  const [viewTab, setViewTab] = useState<'tuitions' | 'enrollment'>('tuitions');
  const [syncing, setSyncing] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState('');
  const [statusFilter, setStatusFilter] = useState('Todos');
  const [monthFilter, setMonthFilter] = useState('Todos');
  const [studentFilter, setStudentFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Single tuition modal
  const [singleOpen, setSingleOpen] = useState(false);
  const [sStudentId, setSStudentId] = useState('');
  const [sMonth, setSMonth] = useState('2026-12');
  const [sDueDate, setSDueDate] = useState('2026-12-10');
  const [sAmountReais, setSAmountReais] = useState('1180.00');
  const [sDiscountReais, setSDiscountReais] = useState('0.00');
  const [sScholarship, setSScholarship] = useState('');

  // Batch modal
  const [batchOpen, setBatchOpen] = useState(false);
  const [bMonth, setBMonth] = useState('2027-01');
  const [bDueDate, setBDueDate] = useState('2027-01-10');
  const [bClassId, setBClassId] = useState('Todas');
  const [bDiscountPct, setBDiscountPct] = useState('0');
  const [batchFeedback, setBatchFeedback] = useState('');

  // Pay modal
  const [payTarget, setPayTarget] = useState<Tuition | null>(null);
  const [payMethod, setPayMethod] = useState<PaymentMethod>('PIX');
  const [payNotes, setPayNotes] = useState('');

  // Edit modal
  const [editTarget, setEditTarget] = useState<Tuition | null>(null);
  const [eDueDate, setEDueDate] = useState('');
  const [eDiscountReais, setEDiscountReais] = useState('0.00');
  const [eScholarship, setEScholarship] = useState('');
  const [eNotes, setENotes] = useState('');

  // Receipt modal
  const [receiptTarget, setReceiptTarget] = useState<Tuition | null>(null);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'Todos') params.set('status', statusFilter);
      if (monthFilter !== 'Todos') params.set('month', monthFilter);
      if (studentFilter) params.set('student_id', studentFilter);
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);

      const [tList, sList, cList, sumResp] = await Promise.all([
        apiRequest<Tuition[]>(`/api/tuitions?${params.toString()}`),
        apiRequest<Student[]>('/api/students'),
        apiRequest<SchoolClass[]>('/api/classes'),
        apiRequest<{ current_date: string; summaries: StudentFinancialSummary[] }>('/api/tuitions/summaries'),
      ]);
      setTuitions(tList);
      setStudents(sList);
      setClasses(cList);
      setCurrentDate(sumResp.current_date);
      setSummaries(sumResp.summaries);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar mensalidades.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSyncFromEnrollment(studentId?: number) {
    setSyncing(true);
    setError('');
    setSyncFeedback('');
    try {
      const res = await apiRequest<{ created: number }>('/api/tuitions/sync-from-enrollment', {
        method: 'POST',
        body: JSON.stringify(studentId ? { student_id: studentId } : {}),
      });
      setSyncFeedback(
        res.created > 0
          ? `${res.created} parcela(s) em aberto gerada(s) com base na data de matrícula até hoje.`
          : 'Todas as parcelas desde a data de matrícula já estavam lançadas.'
      );
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao sincronizar parcelas desde a matrícula.');
    } finally {
      setSyncing(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, monthFilter, studentFilter, fromDate, toDate]);

  async function handleCreateSingle(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const baseCents = Math.round(parseFloat(sAmountReais.replace(',', '.')) * 100) || 0;
      const discCents = Math.round(parseFloat(sDiscountReais.replace(',', '.')) * 100) || 0;
      await apiRequest('/api/tuitions', {
        method: 'POST',
        body: JSON.stringify({
          student_id: Number(sStudentId),
          reference_month: sMonth,
          due_date: sDueDate,
          base_amount_cents: baseCents,
          discount_cents: discCents,
          scholarship_label: sScholarship,
        }),
      });
      setSingleOpen(false);
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar mensalidade.');
    }
  }

  async function handleGenerateBatch(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBatchFeedback('');
    try {
      const res = await apiRequest<{ created: number }>('/api/tuitions/generate-batch', {
        method: 'POST',
        body: JSON.stringify({
          reference_month: bMonth,
          due_date: bDueDate,
          class_id: bClassId,
          discount_percent: Number(bDiscountPct) || 0,
        }),
      });
      setBatchFeedback(`${res.created} mensalidade(s) gerada(s) para ${bMonth}.`);
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro na geração em lote.');
    }
  }

  async function handleConfirmPay(e: FormEvent) {
    e.preventDefault();
    if (!payTarget) return;
    try {
      const updated = await apiRequest<Tuition>(`/api/tuitions/${payTarget.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({ payment_method: payMethod, notes: payNotes }),
      });
      setPayTarget(null);
      setPayNotes('');
      await loadAll();
      setReceiptTarget({ ...payTarget, ...updated });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar pagamento.');
    }
  }

  function openEditModal(t: Tuition) {
    setEditTarget(t);
    setEDueDate(t.due_date);
    setEDiscountReais((t.discount_cents / 100).toFixed(2));
    setEScholarship(t.scholarship_label || '');
    setENotes(t.notes || '');
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    setError('');
    try {
      const discCents = Math.max(0, Math.round(parseFloat(eDiscountReais.replace(',', '.')) * 100) || 0);
      await apiRequest(`/api/tuitions/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          due_date: eDueDate,
          discount_cents: discCents,
          scholarship_label: eScholarship,
          notes: eNotes,
        }),
      });
      setEditTarget(null);
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar mensalidade.');
    }
  }

  async function handleCancelTuition(t: Tuition) {
    if (!window.confirm(`Confirma o cancelamento da mensalidade ${t.reference_month} de ${t.student_name}?`)) return;
    setError('');
    try {
      await apiRequest(`/api/tuitions/${t.id}/cancel`, { method: 'POST' });
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao cancelar mensalidade.');
    }
  }

  const uniqueMonths = Array.from(new Set(tuitions.map((t) => t.reference_month))).sort().reverse();
  const sumPaid = tuitions.filter((t) => t.status === 'Pago').reduce((a, b) => a + b.total_amount_cents, 0);
  const sumOpen = tuitions
    .filter((t) => t.status === 'Pendente' || t.status === 'Atrasado')
    .reduce((a, b) => a + b.total_amount_cents, 0);

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 no-print">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-semibold text-slate-500">TOTAL RECEBIDO (FILTRO ATUAL)</div>
          <div className="text-2xl font-display font-bold text-emerald-700 mt-1 tabular-nums">
            {formatCurrency(sumPaid)}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-semibold text-slate-500">TOTAL EM ABERTO / ATRASO</div>
          <div className="text-2xl font-display font-bold text-amber-700 mt-1 tabular-nums">
            {formatCurrency(sumOpen)}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-semibold text-slate-500">PARCELAS LISTADAS</div>
          <div className="text-2xl font-display font-bold text-slate-900 mt-1 tabular-nums">{tuitions.length}</div>
        </div>
      </div>

      {/* View Toggle & Sync Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="inline-flex rounded-lg border border-slate-300 bg-white p-1">
          <button
            type="button"
            onClick={() => setViewTab('tuitions')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              viewTab === 'tuitions' ? 'bg-[#1A2E6C] text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Lançamentos ({tuitions.length})
          </button>
          <button
            type="button"
            onClick={() => setViewTab('enrollment')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              viewTab === 'enrollment' ? 'bg-[#1A2E6C] text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CalendarClock className="w-3.5 h-3.5" />
            <span>Matrícula × Dívidas ({summaries.length})</span>
          </button>
        </div>

        {canEdit && summaries.some((s) => s.enrollment_status === 'Ativo' && s.missing_months_count > 0) && (
          <button
            type="button"
            disabled={syncing}
            onClick={() => handleSyncFromEnrollment()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Sincronizando...' : 'Gerar Parcelas Faltantes desde Matrícula'}</span>
          </button>
        )}
      </div>

      {syncFeedback && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm no-print">
          {syncFeedback}
        </div>
      )}

      {/* Filters & Actions */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="Todos">Status: Todos</option>
            <option value="Pendente">Pendente</option>
            <option value="Atrasado">Atrasado</option>
            <option value="Pago">Pago</option>
            <option value="Cancelado">Cancelado</option>
          </select>

          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="Todos">Mês: Todos</option>
            {uniqueMonths.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <select
            value={studentFilter}
            onChange={(e) => setStudentFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white max-w-[220px]"
          >
            <option value="">Aluno: Todos</option>
            {students.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.full_name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5 text-xs text-slate-600">
            <span>De:</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              title="Vencimento inicial"
            />
            <span>Até:</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              title="Vencimento final"
            />
            {(fromDate || toDate) && (
              <button
                type="button"
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                }}
                className="px-2 py-1 text-xs text-[#0052CC] hover:underline"
              >
                Limpar
              </button>
            )}
          </div>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setBatchFeedback('');
                setBatchOpen(true);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#1A2E6C] text-[#1A2E6C] hover:bg-slate-50 text-sm font-semibold whitespace-nowrap"
            >
              <Layers className="w-4 h-4" />
              <span>Gerar em Lote</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSStudentId(students[0]?.id ? String(students[0].id) : '');
                setSingleOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-sm font-semibold whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Nova Mensalidade</span>
            </button>
          </div>
        )}
      </div>

      {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">{error}</div>}

      {/* Enrollment vs Current Date Financial Summary View */}
      {viewTab === 'enrollment' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden no-print">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display font-bold text-sm text-slate-900">
                Análise Financeira desde a Data de Matrícula (Base: {formatDateBR(currentDate || new Date().toISOString().slice(0, 10))})
              </h3>
              <p className="text-xs text-slate-500">
                Compara a data de matrícula com a data atual para apurar parcelas esperadas, adiantamentos e histórico de dívidas.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-semibold">
                  <th className="py-3 px-4">Aluno / Turma</th>
                  <th className="py-3 px-3">Matrícula → Hoje</th>
                  <th className="py-3 px-3 text-center">Esperadas / Lançadas</th>
                  <th className="py-3 px-3 text-center">Pagas / Adiant.</th>
                  <th className="py-3 px-3 text-right">Em Atraso / Aberto</th>
                  <th className="py-3 px-3">Histórico de Dívida</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {summaries.map((sum) => (
                  <tr key={sum.student_id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{sum.student_name}</div>
                      <div className="text-xs text-slate-500 font-mono">
                        {sum.student_ra} · {sum.class_name || 'Sem turma'}
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-slate-700">
                      <div>{formatDateBR(sum.enrollment_date)}</div>
                      <div className="text-slate-400">até {formatDateBR(sum.current_date)}</div>
                    </td>
                    <td className="py-3 px-3 text-center font-mono text-xs tabular-nums">
                      <span className="font-bold text-[#1A2E6C]">{sum.expected_installments_since_enrollment}</span>
                      {' / '}
                      <span>{sum.generated_count}</span>
                      {sum.missing_months_count > 0 && (
                        <div className="text-[11px] text-amber-700 font-sans">
                          {sum.missing_months_count} sem lançamento
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center font-mono text-xs tabular-nums">
                      <span className="font-bold text-emerald-700">{sum.paid_count}</span>
                      {sum.advance_paid_count > 0 && (
                        <div className="text-[11px] text-[#0052CC] font-sans">
                          {sum.advance_paid_count} adiantada(s)
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                      <div className={sum.overdue_count > 0 ? 'font-bold text-red-700' : 'text-slate-600'}>
                        {sum.overdue_count} atraso · {sum.pending_count} pend.
                      </div>
                      <div className="text-slate-500">{formatCurrency(sum.overdue_cents + sum.pending_cents)}</div>
                    </td>
                    <td className="py-3 px-3 text-xs">
                      <span
                        className={`inline-block px-2 py-0.5 rounded font-semibold border ${
                          sum.overdue_count > 0
                            ? 'bg-red-50 border-red-200 text-red-700'
                            : sum.had_debt_ever
                              ? 'bg-amber-50 border-amber-200 text-amber-800'
                              : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        }`}
                      >
                        {sum.debt_status_label}
                      </span>
                      {sum.paid_late_count > 0 && (
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {sum.paid_late_count} paga(s) c/ atraso
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {canEdit && sum.enrollment_status === 'Ativo' && sum.missing_months_count > 0 && (
                          <button
                            type="button"
                            disabled={syncing}
                            onClick={() => handleSyncFromEnrollment(sum.student_id)}
                            className="px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                          >
                            Gerar ({sum.missing_months_count})
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setStudentFilter(String(sum.student_id));
                            setViewTab('tuitions');
                          }}
                          className="px-2.5 py-1 rounded-md border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Ver Parcelas
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tuitions Table */}
      {viewTab === 'tuitions' && (
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden no-print">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Carregando lançamentos financeiros...</div>
        ) : tuitions.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">Nenhuma mensalidade encontrada para este filtro.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Aluno / Turma</th>
                  <th className="py-3 px-3">Competência</th>
                  <th className="py-3 px-3">Vencimento</th>
                  <th className="py-3 px-3 text-right">Base / Desc.</th>
                  <th className="py-3 px-3 text-right">Multa/Juros</th>
                  <th className="py-3 px-3 text-right">Total</th>
                  <th className="py-3 px-3">Situação</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {tuitions.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{t.student_name}</div>
                      <div className="text-xs text-slate-500">
                        {t.class_name || '—'} · Resp.: {t.guardian_name || 'Não definido'}
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-slate-700">{t.reference_month}</td>
                    <td className="py-3 px-3 font-mono text-xs text-slate-700 tabular-nums">
                      {formatDateBR(t.due_date)}
                    </td>
                    <td className="py-3 px-3 text-right text-xs font-mono tabular-nums">
                      <div>{formatCurrency(t.base_amount_cents)}</div>
                      {t.discount_cents > 0 && (
                        <div className="text-emerald-700">-{formatCurrency(t.discount_cents)}</div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right text-xs font-mono tabular-nums text-red-700">
                      {t.fine_cents + t.interest_cents > 0 ? formatCurrency(t.fine_cents + t.interest_cents) : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                      {formatCurrency(t.total_amount_cents)}
                    </td>
                    <td className="py-3 px-3 text-xs font-semibold">
                      <span
                        className={
                          t.status === 'Pago'
                            ? 'text-emerald-700'
                            : t.status === 'Atrasado'
                              ? 'text-red-700'
                              : t.status === 'Cancelado'
                                ? 'text-slate-400'
                                : 'text-amber-700'
                        }
                      >
                        {t.status}
                      </span>
                      {t.payment_method && (
                        <div className="text-[11px] font-normal text-slate-500">{t.payment_method}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {canEdit && (t.status === 'Pendente' || t.status === 'Atrasado') && (
                          <>
                            <button
                              type="button"
                              onClick={() => setPayTarget(t)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Baixar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(t)}
                              className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:text-[#1A2E6C] hover:bg-slate-50"
                              title="Editar desconto ou vencimento"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCancelTuition(t)}
                              className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:text-red-700 hover:bg-red-50"
                              title="Cancelar parcela"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        {t.status === 'Pago' && (
                          <button
                            type="button"
                            onClick={() => setReceiptTarget(t)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                            <span>Recibo</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      )}

      {/* Single Tuition Modal */}
      {singleOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="bg-[#1A2E6C] px-6 py-4 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Lançar Mensalidade Individual</h3>
              <button type="button" onClick={() => setSingleOpen(false)} className="p-1 rounded hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateSingle} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Aluno *</label>
                <select
                  required
                  value={sStudentId}
                  onChange={(e) => setSStudentId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {students.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.full_name} ({s.ra_code})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Competência (AAAA-MM)</label>
                  <input
                    type="month"
                    required
                    value={sMonth}
                    onChange={(e) => setSMonth(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Vencimento</label>
                  <input
                    type="date"
                    required
                    value={sDueDate}
                    onChange={(e) => setSDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Valor Base (R$)</label>
                  <input
                    type="text"
                    required
                    value={sAmountReais}
                    onChange={(e) => setSAmountReais(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Desconto / Bolsa (R$)</label>
                  <input
                    type="text"
                    value={sDiscountReais}
                    onChange={(e) => setSDiscountReais(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Descrição da Bolsa (opcional)</label>
                <input
                  type="text"
                  value={sScholarship}
                  onChange={(e) => setSScholarship(e.target.value)}
                  placeholder="Ex.: Desconto Irmãos 10%"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setSingleOpen(false)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg">
                  Cancelar
                </button>
                <button type="submit" className="px-5 py-2 text-sm font-semibold bg-[#0052CC] text-white rounded-lg">
                  Lançar Cobrança
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Batch Tuition Modal */}
      {batchOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="bg-[#1A2E6C] px-6 py-4 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Gerar Mensalidades em Lote</h3>
              <button type="button" onClick={() => setBatchOpen(false)} className="p-1 rounded hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleGenerateBatch} className="p-6 space-y-4">
              {batchFeedback && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
                  {batchFeedback}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Competência</label>
                  <input
                    type="month"
                    required
                    value={bMonth}
                    onChange={(e) => setBMonth(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Vencimento</label>
                  <input
                    type="date"
                    required
                    value={bDueDate}
                    onChange={(e) => setBDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Turma Alvo</label>
                <select
                  value={bClassId}
                  onChange={(e) => setBClassId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Todas">Todas as Turmas (Alunos Ativos)</option>
                  {classes.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.name} ({formatCurrency(c.monthly_fee_cents)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Desconto padrão (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={bDiscountPct}
                  onChange={(e) => setBDiscountPct(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setBatchOpen(false)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg">
                  Fechar
                </button>
                <button type="submit" className="px-5 py-2 text-sm font-semibold bg-[#0052CC] text-white rounded-lg">
                  Gerar Lote
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pay Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="bg-[#1A2E6C] px-6 py-4 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Registrar Pagamento</h3>
              <button type="button" onClick={() => setPayTarget(null)} className="p-1 rounded hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmPay} className="p-6 space-y-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm space-y-1">
                <div className="font-bold text-slate-900">{payTarget.student_name}</div>
                <div className="text-xs text-slate-600">{payTarget.description} · Venc. {formatDateBR(payTarget.due_date)}</div>
                <div className="text-lg font-mono font-bold text-[#1A2E6C] pt-1 tabular-nums">
                  Valor a receber: {formatCurrency(payTarget.total_amount_cents)}
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Forma de Pagamento</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="PIX">PIX</option>
                  <option value="Boleto">Boleto Bancário</option>
                  <option value="Cartão">Cartão de Crédito / Débito</option>
                  <option value="Transferência">Transferência Bancária</option>
                  <option value="Dinheiro">Dinheiro (Secretaria)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Observação do Recebimento</label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="Comprovante ou observação..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setPayTarget(null)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg">
                  Cancelar
                </button>
                <button type="submit" className="px-5 py-2 text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg">
                  Confirmar Recebimento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Discount / Due Date Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="bg-[#1A2E6C] px-6 py-4 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Editar Desconto / Vencimento</h3>
              <button type="button" onClick={() => setEditTarget(null)} className="p-1 rounded hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-6 space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                <div className="font-bold text-slate-900">{editTarget.student_name}</div>
                <div className="text-slate-600">
                  {editTarget.description} · Valor Base: <span className="font-mono">{formatCurrency(editTarget.base_amount_cents)}</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Novo Vencimento</label>
                  <input
                    type="date"
                    required
                    value={eDueDate}
                    onChange={(e) => setEDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Desconto / Bolsa (R$)</label>
                  <input
                    type="text"
                    value={eDiscountReais}
                    onChange={(e) => setEDiscountReais(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Motivo da Bolsa / Desconto</label>
                <input
                  type="text"
                  value={eScholarship}
                  onChange={(e) => setEScholarship(e.target.value)}
                  placeholder="Ex.: Bolsa Irmãos 15%"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Observações</label>
                <input
                  type="text"
                  value={eNotes}
                  onChange={(e) => setENotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setEditTarget(null)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg">
                  Cancelar
                </button>
                <button type="submit" className="px-5 py-2 text-sm font-semibold bg-[#0052CC] text-white rounded-lg">
                  Salvar Alterações
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Official Receipt Modal */}
      {receiptTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="p-8 space-y-5">
              <div className="flex items-center justify-between border-b border-slate-200 pb-4">
                <img src="/assets/aistudio/Logo_SENEI_64ccf91d.png" alt="SENEI" className="h-12 w-auto" />
                <div className="text-right">
                  <div className="text-xs font-semibold text-slate-500">RECIBO DE PAGAMENTO</div>
                  <div className="font-mono font-bold text-base text-[#1A2E6C]">{receiptTarget.receipt_number}</div>
                </div>
              </div>

              <div className="space-y-2 text-sm text-slate-700 leading-relaxed">
                <p>
                  Recebemos de <strong>{receiptTarget.guardian_name || 'Responsável Financeiro'}</strong> a importância de{' '}
                  <strong className="font-mono text-slate-950">{formatCurrency(receiptTarget.total_amount_cents)}</strong>, referente à{' '}
                  <strong>{receiptTarget.description}</strong> do(a) aluno(a) <strong>{receiptTarget.student_name}</strong> ({receiptTarget.student_ra}).
                </p>
                <div className="grid grid-cols-2 gap-2 pt-3 text-xs bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                  <div>Forma de Pagamento: <strong>{receiptTarget.payment_method}</strong></div>
                  <div>Data do Pagamento: <strong>{formatDateTimeBR(receiptTarget.paid_at)}</strong></div>
                  <div>Valor Base: <span className="font-mono">{formatCurrency(receiptTarget.base_amount_cents)}</span></div>
                  <div>Desconto: <span className="font-mono">{formatCurrency(receiptTarget.discount_cents)}</span></div>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 text-xs text-slate-500 flex items-center justify-between">
                <span>SENEI — Serviço Nacional de Educação Infantil</span>
                <span>Documento emitido eletronicamente</span>
              </div>
            </div>

            <div className="bg-slate-50 px-6 py-4 flex justify-end gap-3 border-t border-slate-200 no-print">
              <button
                type="button"
                onClick={() => setReceiptTarget(null)}
                className="px-4 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                Fechar
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-[#1A2E6C] text-white rounded-lg"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir / Salvar PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
