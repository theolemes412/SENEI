import { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Clock, AlertTriangle, Users, DoorOpen, FileCheck2, Bell, RefreshCw, Send, X } from 'lucide-react';
import { apiRequest } from '../../utils/api';
import { formatCurrency, formatDateBR } from '../../utils/formatters';
import type { DashboardSummary, EnrollmentNotification, PreEnrollment } from '../../types';
import { SafeImage } from '../SafeImage';

interface DashboardModuleProps {
  onNavigate: (tab: string) => void;
}

export function DashboardModule({ onNavigate }: DashboardModuleProps) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [preEnrollments, setPreEnrollments] = useState<PreEnrollment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const [actionError, setActionError] = useState('');
  const [convertingId, setConvertingId] = useState<number | null>(null);
  const [processingWaitlist, setProcessingWaitlist] = useState(false);
  const [notifyingId, setNotifyingId] = useState<number | null>(null);
  const [notifModalTarget, setNotifModalTarget] = useState<PreEnrollment | null>(null);
  const [notifList, setNotifList] = useState<EnrollmentNotification[]>([]);
  const [notifLoading, setNotifLoading] = useState(false);

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [dash, pre] = await Promise.all([
        apiRequest<DashboardSummary>('/api/dashboard'),
        apiRequest<PreEnrollment[]>('/api/pre-enrollments').catch(() => [] as PreEnrollment[]),
      ]);
      setSummary(dash);
      setPreEnrollments(pre);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar indicadores.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function updatePreStatus(id: number, status: PreEnrollment['status']) {
    setActionError('');
    setActionMsg('');
    try {
      const res = await apiRequest<{ ok: boolean; waitlist_notified?: number }>(`/api/pre-enrollments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (res.waitlist_notified && res.waitlist_notified > 0) {
        setActionMsg(`Status atualizado. ${res.waitlist_notified} família(s) da fila foram notificadas automaticamente!`);
      }
      await loadData();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Erro ao atualizar status.');
    }
  }

  async function handleProcessWaitlist() {
    setProcessingWaitlist(true);
    setActionError('');
    setActionMsg('');
    try {
      const res = await apiRequest<{ notified_count: number; items?: Array<{ protocol_code?: string; student_name?: string; class_name?: string }> }>(
        '/api/pre-enrollments/process-waitlist',
        { method: 'POST' }
      );
      if (res.notified_count > 0) {
        setActionMsg(`${res.notified_count} solicitação(ões) da fila receberam vaga e notificação automática.`);
      } else {
        setActionMsg('Fila verificada: nenhuma nova vaga disponível para liberar no momento.');
      }
      await loadData();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Erro ao verificar fila de espera.');
    } finally {
      setProcessingWaitlist(false);
    }
  }

  async function handleNotifyVacancy(pe: PreEnrollment) {
    setNotifyingId(pe.id);
    setActionError('');
    setActionMsg('');
    try {
      const res = await apiRequest<{ ok: boolean; assigned_class_name: string; reserved_fee_cents: number }>(
        `/api/pre-enrollments/${pe.id}/notify`,
        { method: 'POST' }
      );
      setActionMsg(
        `Vaga liberada para ${pe.student_name} (${res.assigned_class_name} · ${formatCurrency(res.reserved_fee_cents)}). Responsável notificado!`
      );
      await loadData();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Não foi possível liberar vaga e notificar.');
    } finally {
      setNotifyingId(null);
    }
  }

  async function openNotificationsModal(pe: PreEnrollment) {
    setNotifModalTarget(pe);
    setNotifLoading(true);
    setNotifList([]);
    try {
      const list = await apiRequest<EnrollmentNotification[]>(`/api/pre-enrollments/${pe.id}/notifications`);
      setNotifList(list);
    } catch {
      setNotifList([]);
    } finally {
      setNotifLoading(false);
    }
  }

  async function convertPreEnrollment(pe: PreEnrollment) {
    if (!window.confirm(`Efetivar matrícula de ${pe.student_name} e criar ficha de aluno e responsável?`)) return;
    setConvertingId(pe.id);
    setActionMsg('');
    setActionError('');
    try {
      const res = await apiRequest<{ raCode: string; guardianCode: string }>(`/api/pre-enrollments/${pe.id}/convert`, {
        method: 'POST',
      });
      setActionMsg(
        `Matrícula efetivada para ${pe.student_name}: Aluno RA ${res.raCode} vinculado ao Responsável Cód. ${res.guardianCode}.`
      );
      await loadData();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Erro ao efetivar pré-matrícula.');
    } finally {
      setConvertingId(null);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-slate-100 border border-slate-200" />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-slate-100 border border-slate-200" />
      </div>
    );
  }

  if (error || !summary) {
    return (
      <div className="p-6 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">
        {error || 'Não foi possível carregar o painel.'}
      </div>
    );
  }

  const maxMonthly = Math.max(
    1,
    ...summary.monthly_revenue.map((m) => m.received_cents + m.pending_cents + m.overdue_cents)
  );

  return (
    <div className="space-y-6">
      {/* Top KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>ALUNOS MATRICULADOS</span>
            <Users className="w-4 h-4 text-[#0052CC]" />
          </div>
          <div className="mt-2 flex items-baseline gap-3">
            <span className="text-3xl font-display font-bold text-slate-900 tabular-nums">
              {summary.students.total}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {summary.students.active} ativos · {summary.students.inactive} inativos
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('students')}
            className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#0052CC] hover:text-[#1A2E6C]"
          >
            <span>Gerenciar alunos</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>MENSALIDADES RECEBIDAS</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-display font-bold text-emerald-700 tabular-nums">
            {formatCurrency(summary.tuitions.received_cents)}
          </div>
          <div className="mt-3 text-xs text-slate-500 tabular-nums">
            {summary.tuitions.received_count} parcelas quitadas no período
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>PENDENTES E ATRASADAS</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-display font-bold text-slate-900 tabular-nums">
              {formatCurrency(summary.tuitions.pending_cents + summary.tuitions.overdue_cents)}
            </span>
          </div>
          <div className="mt-3 flex items-center gap-3 text-xs tabular-nums">
            <span className="text-amber-700 font-medium inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              {summary.tuitions.pending_count} pendentes
            </span>
            <span className="text-red-700 font-semibold">
              {summary.tuitions.overdue_count} atrasadas ({formatCurrency(summary.tuitions.overdue_cents)})
            </span>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>PORTARIA E ACESSOS HOJE</span>
            <DoorOpen className="w-4 h-4 text-[#5B21B6]" />
          </div>
          <div className="mt-2 flex items-baseline gap-3">
            <span className="text-3xl font-display font-bold text-slate-900 tabular-nums">
              {summary.access_today.entries + summary.access_today.exits}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {summary.access_today.entries} entradas · {summary.access_today.exits} saídas
            </span>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs">
            <span className={summary.access_today.denied > 0 ? 'text-red-700 font-semibold' : 'text-slate-500'}>
              {summary.access_today.denied} bloqueios hoje
            </span>
            <button
              type="button"
              onClick={() => onNavigate('access')}
              className="font-semibold text-[#5B21B6] hover:underline"
            >
              Abrir portaria
            </button>
          </div>
        </div>
      </div>

      {/* Financial Chart + Class Capacity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
            <div>
              <h3 className="font-display font-bold text-slate-900 text-base">Fluxo Financeiro por Competência</h3>
              <p className="text-xs text-slate-500">Comparativo mensal entre valores recebidos, a vencer e atrasados</p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#0052CC]" /> Recebido
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-400" /> Pendente
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-red-500" /> Atrasado
              </span>
            </div>
          </div>

          {summary.monthly_revenue.length === 0 ? (
            <div className="h-48 flex items-center justify-center text-sm text-slate-500">
              Sem lançamentos financeiros registrados.
            </div>
          ) : (
            <div className="space-y-4">
              {summary.monthly_revenue.map((m) => {
                const total = m.received_cents + m.pending_cents + m.overdue_cents;
                const recPct = (m.received_cents / maxMonthly) * 100;
                const penPct = (m.pending_cents / maxMonthly) * 100;
                const ovdPct = (m.overdue_cents / maxMonthly) * 100;
                return (
                  <div key={m.month} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-slate-700">{m.month}</span>
                      <span className="font-mono text-slate-600 tabular-nums">
                        Recebido: {formatCurrency(m.received_cents)} · Total: {formatCurrency(total)}
                      </span>
                    </div>
                    <div className="h-5 w-full bg-slate-100 rounded-md overflow-hidden flex">
                      {recPct > 0 && (
                        <div
                          style={{ width: `${recPct}%` }}
                          className="bg-[#0052CC] h-full transition-all"
                          title={`Recebido: ${formatCurrency(m.received_cents)}`}
                        />
                      )}
                      {penPct > 0 && (
                        <div
                          style={{ width: `${penPct}%` }}
                          className="bg-amber-400 h-full transition-all"
                          title={`Pendente: ${formatCurrency(m.pending_cents)}`}
                        />
                      )}
                      {ovdPct > 0 && (
                        <div
                          style={{ width: `${ovdPct}%` }}
                          className="bg-red-500 h-full transition-all"
                          title={`Atrasado: ${formatCurrency(m.overdue_cents)}`}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display font-bold text-slate-900 text-base">Ocupação das Turmas</h3>
              <p className="text-xs text-slate-500">{summary.total_classes} turmas ativas no ano letivo</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('classes')}
              className="text-xs font-semibold text-[#0052CC] hover:underline"
            >
              Ver turmas
            </button>
          </div>
          <div className="space-y-3">
            {summary.class_distribution.map((cls) => {
              const pct = Math.min(100, Math.round((cls.count / Math.max(1, cls.capacity)) * 100));
              return (
                <div key={cls.name} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 truncate pr-2">{cls.name}</span>
                    <span className="font-mono text-slate-500 tabular-nums shrink-0">
                      {cls.count}/{cls.capacity}
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      style={{ width: `${pct}%` }}
                      className="h-full bg-[#1A2E6C] rounded-full"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Recent Students & Digital Secretary Pre-Enrollments */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display font-bold text-slate-900 text-base">Últimos Alunos Cadastrados</h3>
            <button
              type="button"
              onClick={() => onNavigate('students')}
              className="text-xs font-semibold text-[#0052CC] hover:underline"
            >
              Ver todos
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 pr-3">Aluno</th>
                  <th className="py-2.5 px-3">RA</th>
                  <th className="py-2.5 px-3">Turma</th>
                  <th className="py-2.5 pl-3 text-right">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {summary.recent_students.map((st) => (
                  <tr key={st.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2.5">
                        <SafeImage
                          src={st.photo_url}
                          alt={st.full_name}
                          className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                        />
                        <span className="font-medium text-slate-900 truncate max-w-[180px]">{st.full_name}</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs text-slate-600 tabular-nums">{st.ra_code}</td>
                    <td className="py-2.5 px-3 text-xs text-slate-600">{st.class_name || 'Sem turma'}</td>
                    <td className="py-2.5 pl-3 text-right text-xs font-semibold">
                      <span className={st.enrollment_status === 'Ativo' ? 'text-emerald-700' : 'text-slate-500'}>
                        {st.enrollment_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-[#5B21B6]" />
              <h3 className="font-display font-bold text-slate-900 text-base">Solicitações — Secretaria Digital</h3>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {summary.pending_pre_enrollments} ativas
              </span>
              <button
                type="button"
                onClick={handleProcessWaitlist}
                disabled={processingWaitlist}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 disabled:opacity-60"
                title="Verificar vagas livres e notificar a fila de espera automaticamente"
              >
                <RefreshCw className={`w-3 h-3 ${processingWaitlist ? 'animate-spin' : ''}`} />
                <span>{processingWaitlist ? 'Verificando...' : 'Verificar Fila'}</span>
              </button>
            </div>
          </div>

          {actionMsg && (
            <div className="mb-3 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
              {actionMsg}
            </div>
          )}

          {actionError && (
            <div className="mb-3 p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">
              {actionError}
            </div>
          )}

          {preEnrollments.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">Nenhuma solicitação recebida até o momento.</p>
          ) : (
            <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
              {preEnrollments.map((pe) => {
                const statusAccent =
                  pe.status === 'Vaga Disponível'
                    ? 'border-emerald-200 bg-emerald-50/40'
                    : pe.status === 'Aguardando Vaga'
                      ? 'border-amber-200 bg-amber-50/40'
                      : pe.status === 'Convertido'
                        ? 'border-blue-200 bg-blue-50/30'
                        : 'border-slate-200 bg-slate-50/50';
                return (
                  <div key={pe.id} className={`p-3.5 rounded-lg border space-y-2 ${statusAccent}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-sm text-slate-900 truncate">{pe.student_name}</span>
                          {pe.protocol_code && (
                            <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                              {pe.protocol_code}
                            </span>
                          )}
                          {pe.status === 'Aguardando Vaga' && pe.waitlist_position ? (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                              Fila #{pe.waitlist_position}
                            </span>
                          ) : null}
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          {pe.intended_stage} · {pe.intended_period} · Nasc. {formatDateBR(pe.birth_date)}
                        </div>
                      </div>
                      <select
                        value={pe.status}
                        onChange={(e) => updatePreStatus(pe.id, e.target.value as PreEnrollment['status'])}
                        className="text-xs px-2 py-1 rounded border border-slate-300 bg-white font-medium text-slate-700 shrink-0"
                      >
                        <option value="Pendente">Pendente</option>
                        <option value="Aguardando Vaga">Aguardando Vaga</option>
                        <option value="Vaga Disponível">Vaga Disponível</option>
                        <option value="Em Análise">Em Análise</option>
                        <option value="Convertido">Convertido</option>
                        <option value="Arquivado">Arquivado</option>
                      </select>
                    </div>

                    {pe.assigned_class_name && (
                      <div className="text-[11px] text-slate-700">
                        Turma: <span className="font-semibold">{pe.assigned_class_name}</span>
                        {pe.reserved_fee_cents ? (
                          <span className="ml-1.5 font-mono text-slate-500">
                            · {formatCurrency(pe.reserved_fee_cents)}
                          </span>
                        ) : null}
                      </div>
                    )}

                    {pe.status === 'Convertido' && (pe.student_ra || pe.guardian_code || pe.receipt_number) && (
                      <div className="text-[11px] font-mono text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2 py-1">
                        {pe.student_ra ? `RA ${pe.student_ra}` : ''}
                        {pe.guardian_code ? ` · Resp. ${pe.guardian_code}` : ''}
                        {pe.receipt_number ? ` · Recibo ${pe.receipt_number}` : ''}
                      </div>
                    )}

                    <div className="text-xs text-slate-500">
                      Resp.: {pe.guardian_name} ({pe.guardian_phone}) · {pe.guardian_email}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => openNotificationsModal(pe)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700"
                      >
                        <Bell className="w-3 h-3" />
                        <span>Notificações ({pe.notification_count ?? 0})</span>
                      </button>

                      {pe.status !== 'Convertido' && pe.status !== 'Arquivado' && pe.status !== 'Vaga Disponível' && (
                        <button
                          type="button"
                          disabled={notifyingId === pe.id}
                          onClick={() => handleNotifyVacancy(pe)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold disabled:opacity-60"
                        >
                          <Send className="w-3 h-3" />
                          <span>{notifyingId === pe.id ? 'Notificando...' : 'Notificar Vaga'}</span>
                        </button>
                      )}

                      {pe.status !== 'Convertido' && pe.status !== 'Arquivado' && (
                        <button
                          type="button"
                          disabled={convertingId === pe.id}
                          onClick={() => convertPreEnrollment(pe)}
                          className="px-2.5 py-1 rounded bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-[11px] font-semibold disabled:opacity-60"
                        >
                          {convertingId === pe.id ? 'Matriculando...' : 'Efetivar Matrícula'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Modal de Histórico de Notificações */}
      {notifModalTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setNotifModalTarget(null)}
        >
          <div
            className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h4 className="font-display font-bold text-slate-900 text-sm">
                  Notificações — {notifModalTarget.student_name}
                </h4>
                <p className="text-xs text-slate-500 font-mono">
                  {notifModalTarget.protocol_code || `#${notifModalTarget.id}`} · {notifModalTarget.guardian_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNotifModalTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 max-h-96 overflow-y-auto space-y-3">
              {notifLoading ? (
                <p className="text-sm text-slate-500 text-center py-6">Carregando notificações...</p>
              ) : notifList.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-6">Nenhuma notificação registrada.</p>
              ) : (
                notifList.map((n) => (
                  <div key={n.id} className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/60 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-xs text-slate-900">{n.title}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                        {n.channel}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed">{n.message}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 pt-1">
                      <span>
                        {n.recipient_email} · {n.recipient_phone}
                      </span>
                      <span>
                        {new Date(n.created_at.replace(' ', 'T') + (n.created_at.includes('Z') ? '' : 'Z')).toLocaleString('pt-BR')}
                        {n.read_at ? ' · Lida' : ' · Não lida'}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setNotifModalTarget(null)}
                className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
