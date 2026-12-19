import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  BookOpen,
  Edit2,
  Eye,
  KeyRound,
  Link2,
  Plus,
  Receipt,
  Search,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { apiRequest } from '../../utils/api';
import { fileToResizedDataUrl, formatCurrency, formatDateBR } from '../../utils/formatters';
import type {
  EnrollmentStatus,
  GradeRecord,
  Guardian,
  SchoolClass,
  SchoolPeriod,
  Student,
  StudentFinancialSummary,
  Tuition,
} from '../../types';
import { SafeImage } from '../SafeImage';
import { QrCodeImg } from '../QrCodeImg';

interface StudentsModuleProps {
  canEdit: boolean;
  canDelete: boolean;
  onOpenBadge?: (studentId: number) => void;
}

const EMPTY_FORM = {
  full_name: '',
  birth_date: '',
  cpf: '',
  photo_url: '/src/assets/images/avatar_student_lucas_1796487467991.jpg',
  address: '',
  class_id: '',
  period: 'Manhã' as SchoolPeriod,
  enrollment_date: new Date().toISOString().slice(0, 10),
  enrollment_status: 'Ativo' as EnrollmentStatus,
  documents_notes: '',
  medical_observations: '',
  emergency_contacts: '',
  authorized_pickups_notes: '',
  guardian_id: '',
  relationship: 'Mãe',
  portal_login: '',
  portal_password: '',
};

export function StudentsModule({ canEdit, canDelete, onOpenBadge }: StudentsModuleProps) {
  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [guardians, setGuardians] = useState<Guardian[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('Todos');
  const [classFilter, setClassFilter] = useState('Todas');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [nextStudentRa, setNextStudentRa] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [pendingGuardianLinks, setPendingGuardianLinks] = useState<
    Array<{
      guardian_id: number;
      relationship: string;
      pickup_authorized: boolean;
      is_financial_responsible: boolean;
    }>
  >([]);
  const [draftGuardianId, setDraftGuardianId] = useState('');
  const [draftRelationship, setDraftRelationship] = useState('Mãe');
  const [draftPickupAuth, setDraftPickupAuth] = useState(true);
  const [draftFinancial, setDraftFinancial] = useState(true);
  const [linkingInModal, setLinkingInModal] = useState(false);

  const [detailStudent, setDetailStudent] = useState<Student | null>(null);
  const [detailTuitions, setDetailTuitions] = useState<Tuition[]>([]);
  const [detailGrades, setDetailGrades] = useState<GradeRecord[]>([]);
  const [detailFinancialSummary, setDetailFinancialSummary] = useState<StudentFinancialSummary | null>(null);
  const [linkGuardianId, setLinkGuardianId] = useState('');
  const [linkRelationship, setLinkRelationship] = useState('Mãe');
  const [linkPickupAuth, setLinkPickupAuth] = useState(true);
  const [linkFinancial, setLinkFinancial] = useState(true);

  useEffect(() => {
    if (!detailStudent) {
      setDetailTuitions([]);
      setDetailGrades([]);
      setDetailFinancialSummary(null);
      return;
    }
    Promise.all([
      apiRequest<Tuition[]>(`/api/tuitions?student_id=${detailStudent.id}`).catch(() => [] as Tuition[]),
      apiRequest<GradeRecord[]>(`/api/grades?student_id=${detailStudent.id}`).catch(() => [] as GradeRecord[]),
      apiRequest<{ current_date: string; summaries: StudentFinancialSummary[] }>(
        `/api/tuitions/summaries?student_id=${detailStudent.id}`
      ).catch(() => ({ current_date: '', summaries: [] as StudentFinancialSummary[] })),
    ]).then(([tList, gList, sumResp]) => {
      setDetailTuitions(tList);
      setDetailGrades(gList);
      setDetailFinancialSummary(sumResp.summaries[0] || null);
    });
  }, [detailStudent?.id]);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('q', search.trim());
      if (statusFilter !== 'Todos') params.set('status', statusFilter);
      if (classFilter !== 'Todas') params.set('class_id', classFilter);
      const [stList, clsList, gList] = await Promise.all([
        apiRequest<Student[]>(`/api/students?${params.toString()}`),
        apiRequest<SchoolClass[]>('/api/classes'),
        apiRequest<Guardian[]>('/api/guardians'),
      ]);
      setStudents(stList);
      setClasses(clsList);
      setGuardians(gList);
      if (detailStudent) {
        const refreshed = stList.find((s) => s.id === detailStudent.id) || null;
        setDetailStudent(refreshed);
      }
      if (editingStudent) {
        const refreshedEdit = stList.find((s) => s.id === editingStudent.id) || null;
        if (refreshedEdit) setEditingStudent(refreshedEdit);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar alunos.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, classFilter]);

  function openCreate() {
    setEditingStudent(null);
    setError('');
    setNextStudentRa('');
    setPendingGuardianLinks([]);
    setDraftGuardianId('');
    setDraftRelationship('Mãe');
    setDraftPickupAuth(true);
    setDraftFinancial(true);
    setForm({
      ...EMPTY_FORM,
      class_id: classes[0]?.id ? String(classes[0].id) : '',
    });
    setModalOpen(true);
    apiRequest<{ next_student_ra: string; next_guardian_code: string }>('/api/next-codes')
      .then((data) => setNextStudentRa(data.next_student_ra))
      .catch(() => {});
  }

  function openEdit(st: Student) {
    setEditingStudent(st);
    setError('');
    setPendingGuardianLinks([]);
    setDraftGuardianId('');
    setDraftRelationship('Pai');
    setDraftPickupAuth(true);
    setDraftFinancial(true);
    setForm({
      full_name: st.full_name,
      birth_date: st.birth_date,
      cpf: st.cpf || '',
      photo_url: st.photo_url || '/src/assets/images/avatar_student_lucas_1796487467991.jpg',
      address: st.address || '',
      class_id: st.class_id ? String(st.class_id) : '',
      period: st.period,
      enrollment_date: st.enrollment_date,
      enrollment_status: st.enrollment_status,
      documents_notes: st.documents_notes || '',
      medical_observations: st.medical_observations || '',
      emergency_contacts: st.emergency_contacts || '',
      authorized_pickups_notes: st.authorized_pickups_notes || '',
      guardian_id: '',
      relationship: 'Mãe',
      portal_login: st.portal_login || '',
      portal_password: '',
    });
    setModalOpen(true);
  }

  async function handlePhotoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await fileToResizedDataUrl(file);
      setForm((prev) => ({ ...prev, photo_url: dataUrl }));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao processar foto.');
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (editingStudent) {
        await apiRequest(`/api/students/${editingStudent.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
      } else {
        const finalLinks = [...pendingGuardianLinks];
        if (draftGuardianId) {
          const gId = Number(draftGuardianId);
          if (!finalLinks.some((l) => l.guardian_id === gId)) {
            finalLinks.push({
              guardian_id: gId,
              relationship: draftRelationship.trim() || 'Responsável Legal',
              pickup_authorized: draftPickupAuth,
              is_financial_responsible: draftFinancial,
            });
          }
        }
        await apiRequest('/api/students', {
          method: 'POST',
          body: JSON.stringify({
            ...form,
            guardian_links: finalLinks,
          }),
        });
      }
      setModalOpen(false);
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar aluno.');
    } finally {
      setSaving(false);
    }
  }

  async function handleModalAddGuardianLink() {
    if (!draftGuardianId) return;
    const gId = Number(draftGuardianId);
    const rel = draftRelationship.trim() || 'Responsável Legal';
    setError('');
    if (!editingStudent) {
      setPendingGuardianLinks((prev) => {
        const filtered = prev.filter((item) => item.guardian_id !== gId);
        return [
          ...filtered,
          {
            guardian_id: gId,
            relationship: rel,
            pickup_authorized: draftPickupAuth,
            is_financial_responsible: draftFinancial,
          },
        ];
      });
      setDraftGuardianId('');
      return;
    }

    setLinkingInModal(true);
    try {
      await apiRequest(`/api/students/${editingStudent.id}/guardians`, {
        method: 'POST',
        body: JSON.stringify({
          guardian_id: gId,
          relationship: rel,
          pickup_authorized: draftPickupAuth,
          is_financial_responsible: draftFinancial,
        }),
      });
      setDraftGuardianId('');
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao vincular responsável.');
    } finally {
      setLinkingInModal(false);
    }
  }

  async function handleDelete(st: Student) {
    if (!window.confirm(`Confirma a exclusão do registro do aluno ${st.full_name} (${st.ra_code})?`)) return;
    try {
      await apiRequest(`/api/students/${st.id}`, { method: 'DELETE' });
      if (detailStudent?.id === st.id) setDetailStudent(null);
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir aluno.');
    }
  }

  async function handleLinkGuardian(e: FormEvent) {
    e.preventDefault();
    if (!detailStudent || !linkGuardianId) return;
    try {
      await apiRequest(`/api/students/${detailStudent.id}/guardians`, {
        method: 'POST',
        body: JSON.stringify({
          guardian_id: Number(linkGuardianId),
          relationship: linkRelationship,
          pickup_authorized: linkPickupAuth,
          is_financial_responsible: linkFinancial,
        }),
      });
      setLinkGuardianId('');
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao vincular responsável.');
    }
  }

  async function handleTogglePickupAuth(studentId: number, guardianId: number, current: number, rel: string, fin: number) {
    try {
      await apiRequest(`/api/students/${studentId}/guardians`, {
        method: 'POST',
        body: JSON.stringify({
          guardian_id: guardianId,
          relationship: rel,
          pickup_authorized: current === 1 ? false : true,
          is_financial_responsible: fin === 1,
        }),
      });
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao alterar autorização.');
    }
  }

  async function handleUnlinkGuardian(studentId: number, guardianId: number) {
    try {
      await apiRequest(`/api/students/${studentId}/guardians/${guardianId}`, { method: 'DELETE' });
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao remover vínculo.');
    }
  }

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadAll()}
              placeholder="Buscar por nome, RA ou CPF..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0052CC]"
            />
          </div>
          <button
            type="button"
            onClick={loadAll}
            className="px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Buscar
          </button>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="Todos">Situação: Todas</option>
            <option value="Ativo">Ativo</option>
            <option value="Inativo">Inativo</option>
            <option value="Transferido">Transferido</option>
            <option value="Trancado">Trancado</option>
          </select>

          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="Todas">Turma: Todas</option>
            {classes.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Aluno</span>
          </button>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">{error}</div>
      )}

      {/* Students Data Grid */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Carregando registros de alunos...</div>
        ) : students.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-600">Nenhum aluno encontrado com os filtros selecionados.</p>
            {canEdit && (
              <button
                type="button"
                onClick={openCreate}
                className="px-4 py-2 rounded-lg bg-[#0052CC] text-white text-sm font-semibold"
              >
                Cadastrar Primeiro Aluno
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Aluno</th>
                  <th className="py-3 px-3">RA / Matrícula</th>
                  <th className="py-3 px-3">Turma / Período</th>
                  <th className="py-3 px-3">Nascimento</th>
                  <th className="py-3 px-3">Responsáveis</th>
                  <th className="py-3 px-3">Situação</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {students.map((st) => (
                  <tr key={st.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <SafeImage
                          src={st.photo_url}
                          alt={st.full_name}
                          className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                        />
                        <div>
                          <div className="font-semibold text-slate-900">{st.full_name}</div>
                          <div className="text-xs text-slate-500">{st.cpf || 'CPF não informado'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-slate-700 tabular-nums">
                      <div>{st.ra_code}</div>
                      <div className="text-[10px] font-sans">
                        {st.portal_login ? (
                          <span className="text-emerald-700 font-medium">Portal: {st.portal_login}</span>
                        ) : (
                          <span className="text-slate-400">Sem senha portal</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-xs">
                      <div className="font-medium text-slate-800">{st.class_name || 'Sem turma'}</div>
                      <div className="text-slate-500">{st.period}</div>
                    </td>
                    <td className="py-3 px-3 text-xs font-mono text-slate-600 tabular-nums">
                      {formatDateBR(st.birth_date)}
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-600">
                      {st.guardians && st.guardians.length > 0
                        ? st.guardians
                            .map((g) => `${g.guardian_name?.split(' ')[0]}${g.guardian_code ? ` (${g.guardian_code})` : ''}`)
                            .join(', ')
                        : 'Sem vínculo'}
                    </td>
                    <td className="py-3 px-3 text-xs font-semibold">
                      <span
                        className={
                          st.enrollment_status === 'Ativo'
                            ? 'text-emerald-700'
                            : st.enrollment_status === 'Inativo'
                              ? 'text-red-700'
                              : 'text-amber-700'
                        }
                      >
                        {st.enrollment_status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setDetailStudent(st)}
                          className="p-1.5 rounded-lg text-slate-600 hover:text-[#0052CC] hover:bg-slate-100"
                          title="Visualizar ficha completa"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEdit(st)}
                            className="p-1.5 rounded-lg text-slate-600 hover:text-[#1A2E6C] hover:bg-slate-100"
                            title="Editar cadastro"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDelete(st)}
                            className="p-1.5 rounded-lg text-slate-600 hover:text-red-700 hover:bg-red-50"
                            title="Excluir aluno"
                          >
                            <Trash2 className="w-4 h-4" />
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

      {/* Create/Edit Student Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden my-8">
            <div className="bg-[#1A2E6C] px-6 py-4 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">
                {editingStudent ? `Editar Ficha: ${editingStudent.full_name}` : 'Cadastrar Novo Aluno'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 rounded hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
              {error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">{error}</div>
              )}
              {/* Photo + Core Fields */}
              <div className="flex flex-col sm:flex-row gap-5 items-start">
                <div className="flex flex-col items-center gap-2 shrink-0">
                  <SafeImage
                    src={form.photo_url}
                    alt="Foto do aluno"
                    className="w-24 h-24 rounded-xl object-cover border border-slate-200"
                  />
                  <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Enviar Foto</span>
                    <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                  </label>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setForm((p) => ({
                          ...p,
                          photo_url: '/src/assets/images/avatar_student_lucas_1796487467991.jpg',
                        }))
                      }
                      className="text-[11px] text-[#0052CC] hover:underline"
                    >
                      Modelo 1
                    </button>
                    <span className="text-slate-300">·</span>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((p) => ({
                          ...p,
                          photo_url: '/src/assets/images/avatar_student_sofia_1796487467842.jpg',
                        }))
                      }
                      className="text-[11px] text-[#0052CC] hover:underline"
                    >
                      Modelo 2
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1 w-full">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Matrícula (RA) Automática · anterior + 1
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={editingStudent ? editingStudent.ra_code : nextStudentRa || 'Calculando...'}
                      className="w-full px-3 py-2 text-sm font-mono font-semibold text-[#0052CC] bg-slate-50 border border-slate-200 rounded-lg cursor-default"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Nome Completo *</label>
                    <input
                      type="text"
                      required
                      value={form.full_name}
                      onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Data de Nascimento *</label>
                    <input
                      type="date"
                      required
                      value={form.birth_date}
                      onChange={(e) => setForm({ ...form, birth_date: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">CPF (quando aplicável)</label>
                    <input
                      type="text"
                      value={form.cpf}
                      onChange={(e) => setForm({ ...form, cpf: e.target.value })}
                      placeholder="000.000.000-00"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Turma</label>
                    <select
                      value={form.class_id}
                      onChange={(e) => setForm({ ...form, class_id: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Sem turma definida</option>
                      {classes.map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {c.name} ({c.period})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Período</label>
                    <select
                      value={form.period}
                      onChange={(e) => setForm({ ...form, period: e.target.value as SchoolPeriod })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="Manhã">Manhã</option>
                      <option value="Tarde">Tarde</option>
                      <option value="Integral">Integral</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Data da Matrícula</label>
                    <input
                      type="date"
                      value={form.enrollment_date}
                      onChange={(e) => setForm({ ...form, enrollment_date: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Situação da Matrícula</label>
                    <select
                      value={form.enrollment_status}
                      onChange={(e) => setForm({ ...form, enrollment_status: e.target.value as EnrollmentStatus })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="Ativo">Ativo</option>
                      <option value="Inativo">Inativo</option>
                      <option value="Transferido">Transferido</option>
                      <option value="Trancado">Trancado</option>
                    </select>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Endereço Residencial</label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              {guardians.length > 0 && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                      <UserCheck className="w-4 h-4 text-[#0052CC]" />
                      <span>Responsáveis Vinculados (permite 1 ou mais por aluno)</span>
                    </div>
                    <span className="text-[11px] font-medium text-slate-500">
                      {editingStudent
                        ? `${editingStudent.guardians?.length || 0} vinculado(s)`
                        : `${pendingGuardianLinks.length} selecionado(s)`}
                    </span>
                  </div>

                  {/* List existing or pending links */}
                  {editingStudent ? (
                    editingStudent.guardians && editingStudent.guardians.length > 0 ? (
                      <div className="space-y-1.5">
                        {editingStudent.guardians.map((g) => (
                          <div
                            key={g.guardian_id}
                            className="px-3 py-2 rounded-lg bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <span className="font-semibold text-slate-900">{g.guardian_name}</span>{' '}
                              {g.guardian_code && (
                                <span className="font-mono text-[11px] text-[#0052CC]">Cód. {g.guardian_code}</span>
                              )}{' '}
                              <span className="text-slate-500">· {g.relationship}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={!canDelete}
                                onClick={() =>
                                  handleTogglePickupAuth(
                                    editingStudent.id,
                                    g.guardian_id,
                                    g.pickup_authorized,
                                    g.relationship,
                                    g.is_financial_responsible
                                  )
                                }
                                className={`px-2 py-0.5 rounded font-semibold border ${
                                  g.pickup_authorized === 1
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                    : 'bg-red-50 border-red-200 text-red-800'
                                }`}
                              >
                                {g.pickup_authorized === 1 ? 'Retirada OK' : 'Bloqueado'}
                              </button>
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => handleUnlinkGuardian(editingStudent.id, g.guardian_id)}
                                  className="p-1 text-slate-400 hover:text-red-700"
                                  title="Remover vínculo"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">Nenhum responsável vinculado a este aluno ainda.</p>
                    )
                  ) : pendingGuardianLinks.length > 0 ? (
                    <div className="space-y-1.5">
                      {pendingGuardianLinks.map((link) => {
                        const gInfo = guardians.find((g) => g.id === link.guardian_id);
                        return (
                          <div
                            key={link.guardian_id}
                            className="px-3 py-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <span className="font-semibold text-slate-900">
                                {gInfo?.full_name || `Responsável #${link.guardian_id}`}
                              </span>{' '}
                              {gInfo?.guardian_code && (
                                <span className="font-mono text-[11px] text-[#0052CC]">Cód. {gInfo.guardian_code}</span>
                              )}{' '}
                              <span className="text-slate-500">· {link.relationship}</span>
                              <span className="ml-2 text-[11px] text-emerald-700">
                                {link.pickup_authorized ? 'Retirada OK' : 'Sem retirada'}
                                {link.is_financial_responsible ? ' · Financeiro' : ''}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setPendingGuardianLinks((prev) =>
                                  prev.filter((item) => item.guardian_id !== link.guardian_id)
                                )
                              }
                              className="p-1 text-slate-400 hover:text-red-700"
                              title="Remover da lista"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}

                  {/* Add guardian row */}
                  {(!editingStudent || canDelete) && (
                    <div className="pt-2 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-5">
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          {editingStudent || pendingGuardianLinks.length > 0
                            ? 'Adicionar outro responsável'
                            : 'Vincular Responsável (opcional)'}
                        </label>
                        <select
                          value={draftGuardianId}
                          onChange={(e) => setDraftGuardianId(e.target.value)}
                          className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="">Selecionar responsável...</option>
                          {guardians
                            .filter((g) =>
                              editingStudent
                                ? !editingStudent.guardians?.some((eg) => eg.guardian_id === g.id)
                                : !pendingGuardianLinks.some((pl) => pl.guardian_id === g.id)
                            )
                            .map((g) => (
                              <option key={g.id} value={String(g.id)}>
                                {g.full_name} ({g.guardian_code || g.cpf})
                              </option>
                            ))}
                        </select>
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Parentesco</label>
                        <input
                          type="text"
                          value={draftRelationship}
                          onChange={(e) => setDraftRelationship(e.target.value)}
                          placeholder="Mãe, Pai, Avó..."
                          className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                      <div className="sm:col-span-4 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-col gap-1 text-[11px] text-slate-700">
                          <label className="inline-flex items-center gap-1">
                            <input
                              type="checkbox"
                              checked={draftPickupAuth}
                              onChange={(e) => setDraftPickupAuth(e.target.checked)}
                            />
                            <span>Retirada</span>
                          </label>
                          <label className="inline-flex items-center gap-1">
                            <input
                              type="checkbox"
                              checked={draftFinancial}
                              onChange={(e) => setDraftFinancial(e.target.checked)}
                            />
                            <span>Financeiro</span>
                          </label>
                        </div>
                        <button
                          type="button"
                          disabled={!draftGuardianId || linkingInModal}
                          onClick={handleModalAddGuardianLink}
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-xs font-semibold disabled:opacity-50"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{linkingInModal ? 'Vinculando...' : 'Adicionar'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Documentos Entregues</label>
                  <textarea
                    rows={2}
                    value={form.documents_notes}
                    onChange={(e) => setForm({ ...form, documents_notes: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Observações Médicas / Pedagógicas</label>
                  <textarea
                    rows={2}
                    value={form.medical_observations}
                    onChange={(e) => setForm({ ...form, medical_observations: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Contatos de Emergência</label>
                  <textarea
                    rows={2}
                    value={form.emergency_contacts}
                    onChange={(e) => setForm({ ...form, emergency_contacts: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Pessoas Autorizadas a Buscar</label>
                  <textarea
                    rows={2}
                    value={form.authorized_pickups_notes}
                    onChange={(e) => setForm({ ...form, authorized_pickups_notes: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {canDelete && (
                <div className="p-4 rounded-xl bg-sky-50/70 border border-sky-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#0052CC]">
                      <KeyRound className="w-4 h-4" />
                      <span>Acesso ao Portal do Aluno (Login e Senha)</span>
                    </div>
                    {editingStudent?.portal_login ? (
                      <span className="text-[11px] font-semibold text-emerald-700">
                        Conta ativa ({editingStudent.portal_login})
                      </span>
                    ) : (
                      <span className="text-[11px] font-medium text-slate-500">Sem senha configurada</span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Login do Aluno (opcional)
                      </label>
                      <input
                        type="text"
                        value={form.portal_login}
                        onChange={(e) => setForm({ ...form, portal_login: e.target.value })}
                        placeholder={
                          editingStudent?.ra_code
                            ? `Padrão: ${editingStudent.ra_code}`
                            : nextStudentRa
                              ? `Padrão: ${nextStudentRa}`
                              : 'Ex.: nome.sobrenome ou RA'
                        }
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {editingStudent?.portal_login ? 'Nova Senha (deixe vazio p/ manter)' : 'Criar Senha de Acesso'}
                      </label>
                      <input
                        type="password"
                        minLength={6}
                        value={form.portal_password}
                        onChange={(e) => setForm({ ...form, portal_password: e.target.value })}
                        placeholder="Mínimo 6 caracteres"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-600">
                    Ao definir a senha, o estudante poderá acessar os livros da biblioteca e boletim entrando em{' '}
                    <strong>Sou Aluno</strong> com o RA{' '}
                    <span className="font-mono font-semibold">
                      {editingStudent?.ra_code || nextStudentRa || 'gerado na matrícula'}
                    </span>{' '}
                    ou o login acima.
                  </p>
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-sm font-semibold disabled:opacity-60"
                >
                  {saving ? 'Salvando...' : editingStudent ? 'Salvar Alterações' : 'Confirmar Matrícula'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detailed Student Profile Modal */}
      {detailStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden my-8">
            <div className="bg-[#1A2E6C] px-6 py-4 text-white flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-base">Ficha Cadastral do Aluno</h3>
                <p className="text-xs text-sky-200 font-mono">{detailStudent.ra_code}</p>
              </div>
              <button type="button" onClick={() => setDetailStudent(null)} className="p-1 rounded hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-6 max-h-[80vh] overflow-y-auto">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
                <div className="flex items-center gap-4">
                  <SafeImage
                    src={detailStudent.photo_url}
                    alt={detailStudent.full_name}
                    className="w-20 h-20 rounded-xl object-cover border border-slate-200"
                  />
                  <div>
                    <h4 className="font-display text-xl font-bold text-slate-900">{detailStudent.full_name}</h4>
                    <div className="text-xs text-slate-600 mt-1 space-y-0.5">
                      <div>
                        Turma: <strong>{detailStudent.class_name || 'Sem turma'}</strong> · Período:{' '}
                        <strong>{detailStudent.period}</strong>
                      </div>
                      <div>
                        Nascimento: {formatDateBR(detailStudent.birth_date)} · Matrícula:{' '}
                        {formatDateBR(detailStudent.enrollment_date)} · Situação:{' '}
                        <strong>{detailStudent.enrollment_status}</strong>
                      </div>
                      <div>Endereço: {detailStudent.address || 'Não informado'}</div>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <QrCodeImg value={detailStudent.badge_code} size={74} />
                  {onOpenBadge && (
                    <button
                      type="button"
                      onClick={() => {
                        const id = detailStudent.id;
                        setDetailStudent(null);
                        onOpenBadge(id);
                      }}
                      className="px-3 py-2 rounded-lg bg-[#1A2E6C] text-white text-xs font-semibold hover:bg-[#0052CC]"
                    >
                      Ver Crachás
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="font-semibold text-slate-900 mb-1">Documentos</div>
                  <p className="text-slate-600">{detailStudent.documents_notes || 'Sem anotações.'}</p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="font-semibold text-slate-900 mb-1">Observações Médicas</div>
                  <p className="text-slate-600">{detailStudent.medical_observations || 'Sem restrições.'}</p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="font-semibold text-slate-900 mb-1">Contatos de Emergência</div>
                  <p className="text-slate-600">{detailStudent.emergency_contacts || 'Não informado.'}</p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="font-semibold text-slate-900 mb-1">Observações de Retirada</div>
                  <p className="text-slate-600">{detailStudent.authorized_pickups_notes || 'Conforme vínculos abaixo.'}</p>
                </div>
              </div>

              {/* Linked Guardians */}
              <div className="space-y-3">
                <h5 className="font-display font-bold text-sm text-slate-900 flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-[#0052CC]" />
                  <span>Responsáveis Vinculados e Autorização de Retirada</span>
                </h5>

                {(!detailStudent.guardians || detailStudent.guardians.length === 0) ? (
                  <p className="text-xs text-slate-500">Nenhum responsável vinculado.</p>
                ) : (
                  <div className="space-y-2">
                    {detailStudent.guardians.map((g) => (
                      <div
                        key={g.guardian_id}
                        className="p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-center gap-3">
                          <SafeImage
                            src={g.guardian_photo_url}
                            alt={g.guardian_name || ''}
                            className="w-9 h-9 rounded-full object-cover border border-slate-200"
                          />
                          <div>
                            <div className="font-semibold text-slate-900">
                              {g.guardian_name} · <span className="text-slate-500 font-normal">{g.relationship}</span>
                              {g.guardian_code && (
                                <span className="ml-1.5 font-mono text-[11px] text-[#0052CC]">Cód. {g.guardian_code}</span>
                              )}
                            </div>
                            <div className="text-slate-500 font-mono">
                              {g.guardian_phone} · QR: {g.guardian_badge_code}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() =>
                              handleTogglePickupAuth(
                                detailStudent.id,
                                g.guardian_id,
                                g.pickup_authorized,
                                g.relationship,
                                g.is_financial_responsible
                              )
                            }
                            className={`px-2.5 py-1 rounded-md font-semibold border ${
                              g.pickup_authorized === 1
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-red-50 border-red-200 text-red-800'
                            }`}
                          >
                            {g.pickup_authorized === 1 ? 'Retirada Autorizada' : 'Retirada Bloqueada'}
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => handleUnlinkGuardian(detailStudent.id, g.guardian_id)}
                              className="p-1.5 rounded text-slate-400 hover:text-red-600"
                              title="Desvincular responsável"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {canEdit && guardians.length > 0 && (
                  <form onSubmit={handleLinkGuardian} className="pt-3 border-t border-slate-100 flex flex-wrap items-end gap-3">
                    <div className="flex-1 min-w-[180px]">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Vincular Responsável</label>
                      <select
                        value={linkGuardianId}
                        onChange={(e) => setLinkGuardianId(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="">Selecione...</option>
                        {guardians.map((g) => (
                          <option key={g.id} value={String(g.id)}>
                            {g.full_name} ({g.cpf})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="w-32">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Parentesco</label>
                      <input
                        type="text"
                        value={linkRelationship}
                        onChange={(e) => setLinkRelationship(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                    <label className="flex items-center gap-1.5 text-xs text-slate-700 pb-1.5">
                      <input
                        type="checkbox"
                        checked={linkPickupAuth}
                        onChange={(e) => setLinkPickupAuth(e.target.checked)}
                      />
                      <span>Autorizado a buscar</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-xs text-slate-700 pb-1.5">
                      <input
                        type="checkbox"
                        checked={linkFinancial}
                        onChange={(e) => setLinkFinancial(e.target.checked)}
                      />
                      <span>Financeiro</span>
                    </label>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0052CC] text-white text-xs font-semibold"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Vincular</span>
                    </button>
                  </form>
                )}
              </div>

              {/* Individual Financial History */}
              {(detailTuitions.length > 0 || detailFinancialSummary) && (
                <div className="space-y-3 pt-2 border-t border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h5 className="font-display font-bold text-sm text-slate-900 flex items-center gap-2">
                      <Receipt className="w-4 h-4 text-[#0052CC]" />
                      <span>Histórico Financeiro Individual</span>
                    </h5>
                    {detailFinancialSummary && (
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-bold border ${
                          detailFinancialSummary.overdue_count > 0
                            ? 'bg-red-50 border-red-200 text-red-700'
                            : detailFinancialSummary.had_debt_ever
                              ? 'bg-amber-50 border-amber-200 text-amber-800'
                              : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        }`}
                      >
                        {detailFinancialSummary.debt_status_label}
                      </span>
                    )}
                  </div>

                  {detailFinancialSummary && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[11px] text-slate-500">Matrícula → Hoje</div>
                        <div className="font-mono font-semibold text-slate-900">
                          {formatDateBR(detailFinancialSummary.enrollment_date)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          até {formatDateBR(detailFinancialSummary.current_date)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[11px] text-slate-500">Parcelas Esperadas</div>
                        <div className="font-mono font-bold text-sm text-[#1A2E6C]">
                          {detailFinancialSummary.expected_installments_since_enrollment}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {detailFinancialSummary.generated_count} lançada(s)
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200">
                        <div className="text-[11px] text-emerald-800">Pagas</div>
                        <div className="font-mono font-bold text-sm text-emerald-700">
                          {detailFinancialSummary.paid_count}
                        </div>
                        <div className="text-[11px] text-emerald-700">
                          {detailFinancialSummary.advance_paid_count > 0
                            ? `${detailFinancialSummary.advance_paid_count} adiantada(s)`
                            : formatCurrency(detailFinancialSummary.total_paid_cents)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[11px] text-slate-500">Em Atraso / Aberto</div>
                        <div
                          className={`font-mono font-bold text-sm ${
                            detailFinancialSummary.overdue_count > 0 ? 'text-red-700' : 'text-slate-800'
                          }`}
                        >
                          {detailFinancialSummary.overdue_count} / {detailFinancialSummary.pending_count}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {detailFinancialSummary.paid_late_count > 0
                            ? `${detailFinancialSummary.paid_late_count} paga(s) c/ atraso`
                            : 'Sem atrasos pagos'}
                        </div>
                      </div>
                    </div>
                  )}

                  {detailTuitions.length > 0 && (
                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                            <th className="py-2 px-3">Competência</th>
                            <th className="py-2 px-3">Vencimento</th>
                            <th className="py-2 px-3 text-right">Valor</th>
                            <th className="py-2 px-3">Situação</th>
                            <th className="py-2 px-3 text-right">Recibo</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detailTuitions.slice(0, 6).map((t) => (
                            <tr key={t.id}>
                              <td className="py-2 px-3 font-mono">{t.reference_month}</td>
                              <td className="py-2 px-3 font-mono tabular-nums">{formatDateBR(t.due_date)}</td>
                              <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums">
                                {formatCurrency(t.total_amount_cents)}
                              </td>
                              <td className="py-2 px-3 font-semibold">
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
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-slate-500">
                                {t.receipt_number || '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Academic Summary */}
              {detailGrades.length > 0 && (
                <div className="space-y-2.5 pt-2 border-t border-slate-200">
                  <h5 className="font-display font-bold text-sm text-slate-900 flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-[#5B21B6]" />
                    <span>Notas e Desempenho Recente</span>
                  </h5>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {detailGrades.slice(0, 6).map((gr) => (
                      <div key={gr.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                        <div>
                          <div className="font-semibold text-slate-900">{gr.subject}</div>
                          <div className="text-[11px] text-slate-500">{gr.bimester} · Freq. {gr.attendance_percent}%</div>
                        </div>
                        <div className="font-mono font-bold text-sm text-[#1A2E6C] tabular-nums">
                          {gr.score.toFixed(1)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
