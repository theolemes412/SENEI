import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Edit2, KeyRound, Plus, Search, Trash2, Upload, UserCheck, X } from 'lucide-react';
import { apiRequest } from '../../utils/api';
import { fileToResizedDataUrl } from '../../utils/formatters';
import type { Guardian, Student } from '../../types';
import { SafeImage } from '../SafeImage';

interface GuardiansModuleProps {
  canEdit: boolean;
  canDelete: boolean;
}

const EMPTY_GUARDIAN = {
  full_name: '',
  cpf: '',
  phone: '',
  whatsapp: '',
  email: '',
  address: '',
  photo_url: '/src/assets/images/avatar_guardian_mariana_1796487468096.jpg',
  notes: '',
  initial_student_id: '',
  initial_relationship: 'Mãe',
  portal_login: '',
  portal_password: '',
  portal_status: 'Ativo' as 'Ativo' | 'Inativo',
};

export function GuardiansModule({ canEdit, canDelete }: GuardiansModuleProps) {
  const [guardians, setGuardians] = useState<Guardian[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Guardian | null>(null);
  const [nextGuardianCode, setNextGuardianCode] = useState('');
  const [form, setForm] = useState(EMPTY_GUARDIAN);
  const [saving, setSaving] = useState(false);
  const [pendingStudentLinks, setPendingStudentLinks] = useState<
    Array<{
      student_id: number;
      relationship: string;
      pickup_authorized: boolean;
      is_financial_responsible: boolean;
    }>
  >([]);
  const [draftStudentId, setDraftStudentId] = useState('');
  const [draftRelationship, setDraftRelationship] = useState('Mãe');
  const [draftPickupAuth, setDraftPickupAuth] = useState(true);
  const [draftFinancial, setDraftFinancial] = useState(true);
  const [linkingInModal, setLinkingInModal] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const q = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : '';
      const [gList, sList] = await Promise.all([
        apiRequest<Guardian[]>(`/api/guardians${q}`),
        apiRequest<Student[]>('/api/students'),
      ]);
      setGuardians(gList);
      setStudents(sList);
      if (editing) {
        const refreshed = gList.find((item) => item.id === editing.id);
        if (refreshed) setEditing(refreshed);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar responsáveis.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openCreate() {
    setEditing(null);
    setError('');
    setNextGuardianCode('');
    setPendingStudentLinks([]);
    setDraftStudentId('');
    setDraftRelationship('Mãe');
    setDraftPickupAuth(true);
    setDraftFinancial(true);
    setForm(EMPTY_GUARDIAN);
    setModalOpen(true);
    apiRequest<{ next_student_ra: string; next_guardian_code: string }>('/api/next-codes')
      .then((data) => setNextGuardianCode(data.next_guardian_code))
      .catch(() => {});
  }

  function openEdit(g: Guardian) {
    setEditing(g);
    setError('');
    setPendingStudentLinks([]);
    setDraftStudentId('');
    setDraftRelationship('Responsável Legal');
    setDraftPickupAuth(true);
    setDraftFinancial(true);
    setForm({
      full_name: g.full_name,
      cpf: g.cpf,
      phone: g.phone,
      whatsapp: g.whatsapp,
      email: g.email,
      address: g.address,
      photo_url: g.photo_url || '/src/assets/images/avatar_guardian_mariana_1796487468096.jpg',
      notes: g.notes || '',
      initial_student_id: '',
      initial_relationship: 'Responsável Legal',
      portal_login: g.portal_login || '',
      portal_password: '',
      portal_status: g.portal_status || 'Ativo',
    });
    setModalOpen(true);
  }

  async function handlePhotoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await fileToResizedDataUrl(file);
      setForm((p) => ({ ...p, photo_url: dataUrl }));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao processar foto.');
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (editing) {
        await apiRequest(`/api/guardians/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
      } else {
        const finalLinks = [...pendingStudentLinks];
        if (draftStudentId) {
          const stId = Number(draftStudentId);
          if (!finalLinks.some((l) => l.student_id === stId)) {
            finalLinks.push({
              student_id: stId,
              relationship: draftRelationship.trim() || 'Responsável Legal',
              pickup_authorized: draftPickupAuth,
              is_financial_responsible: draftFinancial,
            });
          }
        }
        const payload: Record<string, unknown> = { ...form };
        if (finalLinks.length > 0) {
          payload.student_links = finalLinks;
        }
        await apiRequest('/api/guardians', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar responsável.');
    } finally {
      setSaving(false);
    }
  }

  async function handleModalAddStudentLink() {
    if (!draftStudentId) return;
    const stId = Number(draftStudentId);
    const rel = draftRelationship.trim() || 'Responsável Legal';
    setError('');
    if (!editing) {
      setPendingStudentLinks((prev) => {
        const filtered = prev.filter((item) => item.student_id !== stId);
        return [
          ...filtered,
          {
            student_id: stId,
            relationship: rel,
            pickup_authorized: draftPickupAuth,
            is_financial_responsible: draftFinancial,
          },
        ];
      });
      setDraftStudentId('');
      return;
    }

    setLinkingInModal(true);
    try {
      await apiRequest(`/api/students/${stId}/guardians`, {
        method: 'POST',
        body: JSON.stringify({
          guardian_id: editing.id,
          relationship: rel,
          pickup_authorized: draftPickupAuth,
          is_financial_responsible: draftFinancial,
        }),
      });
      setDraftStudentId('');
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao vincular aluno.');
    } finally {
      setLinkingInModal(false);
    }
  }

  async function handleModalToggleStudentPickup(
    studentId: number,
    guardianId: number,
    current: number,
    rel: string,
    fin: number
  ) {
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

  async function handleModalRemoveStudentLink(studentId: number, guardianId: number) {
    try {
      await apiRequest(`/api/students/${studentId}/guardians/${guardianId}`, { method: 'DELETE' });
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao remover vínculo.');
    }
  }

  async function handleDelete(g: Guardian) {
    if (!window.confirm(`Confirma a exclusão do responsável ${g.full_name}?`)) return;
    try {
      await apiRequest(`/api/guardians/${g.id}`, { method: 'DELETE' });
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir responsável.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadAll()}
              placeholder="Buscar responsável por nome, CPF ou e-mail..."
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
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-sm font-semibold whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Responsável</span>
          </button>
        )}
      </div>

      {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">{error}</div>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {loading ? (
          <div className="col-span-full p-8 text-center text-sm text-slate-500">Carregando responsáveis...</div>
        ) : guardians.length === 0 ? (
          <div className="col-span-full p-8 text-center text-sm text-slate-500">Nenhum responsável cadastrado.</div>
        ) : (
          guardians.map((g) => (
            <div key={g.id} className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3.5">
                  <SafeImage
                    src={g.photo_url}
                    alt={g.full_name}
                    className="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0"
                  />
                  <div>
                    <h4 className="font-display font-bold text-slate-900">{g.full_name}</h4>
                    <div className="text-xs text-[#0052CC] font-mono font-semibold">
                      Registro do Responsável: {g.guardian_code || '—'}
                    </div>
                    <div className="text-xs text-slate-500 font-mono">CPF: {g.cpf} · Crachá: {g.badge_code}</div>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openEdit(g)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-[#1A2E6C] hover:bg-slate-100"
                      title="Editar"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => handleDelete(g)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50"
                      title="Excluir"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="text-xs text-slate-600 space-y-1">
                <div>
                  Tel: <strong>{g.phone || '—'}</strong> · WhatsApp: <strong>{g.whatsapp || '—'}</strong>
                </div>
                <div>E-mail: {g.email || '—'}</div>
                <div>Endereço: {g.address || '—'}</div>
                <div>
                  Portal dos Pais:{' '}
                  {g.portal_login ? (
                    <span className="font-semibold text-emerald-700">
                      Ativo (login: <span className="font-mono">{g.portal_login}</span>)
                    </span>
                  ) : (
                    <span className="text-amber-700 font-medium">Sem senha definida (clique em editar)</span>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100">
                <div className="text-[11px] font-semibold text-slate-500 mb-1.5">ALUNOS VINCULADOS</div>
                {!g.students || g.students.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Nenhum aluno vinculado ainda (clique em editar para vincular 1 ou mais alunos).
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {g.students.map((st) => (
                      <div key={st.student_id} className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800">
                          {st.student_name}{' '}
                          <span className="font-mono text-[#1A2E6C]">(RA {st.student_ra})</span>{' '}
                          <span className="text-slate-400">· {st.relationship}</span>
                        </span>
                        <span className={st.pickup_authorized === 1 ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                          {st.pickup_authorized === 1 ? 'Retirada Autorizada' : 'Retirada Bloqueada'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden my-8">
            <div className="bg-[#1A2E6C] px-6 py-4 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">
                {editing ? `Editar Responsável: ${editing.full_name}` : 'Cadastrar Responsável'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 rounded hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              {error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">{error}</div>
              )}
              <div className="flex flex-col sm:flex-row gap-5 items-start">
                <div className="flex flex-col items-center gap-2 shrink-0">
                  <SafeImage
                    src={form.photo_url}
                    alt="Foto do responsável"
                    className="w-20 h-20 rounded-xl object-cover border border-slate-200"
                  />
                  <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Foto</span>
                    <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                  </label>
                  <div className="flex gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        setForm((p) => ({
                          ...p,
                          photo_url: '/src/assets/images/avatar_guardian_mariana_1796487468096.jpg',
                        }))
                      }
                      className="text-[#0052CC] hover:underline"
                    >
                      Fem.
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((p) => ({
                          ...p,
                          photo_url: '/src/assets/images/avatar_guardian_carlos_1796487469833.jpg',
                        }))
                      }
                      className="text-[#0052CC] hover:underline"
                    >
                      Masc.
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1 w-full">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Registro Automático do Responsável · anterior + 1
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={editing ? editing.guardian_code || '—' : nextGuardianCode || 'Calculando...'}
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
                    <label className="block text-xs font-semibold text-slate-700 mb-1">CPF *</label>
                    <input
                      type="text"
                      required
                      value={form.cpf}
                      onChange={(e) => setForm({ ...form, cpf: e.target.value })}
                      placeholder="000.000.000-00"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">E-mail</label>
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Telefone</label>
                    <input
                      type="tel"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">WhatsApp</label>
                    <input
                      type="tel"
                      value={form.whatsapp}
                      onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Endereço Completo</label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              {students.length > 0 && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                      <UserCheck className="w-4 h-4 text-[#0052CC]" />
                      <span>Alunos Vinculados (permite 1 ou mais filhos/dependentes)</span>
                    </div>
                    <span className="text-[11px] font-medium text-slate-500">
                      {editing
                        ? `${editing.students?.length || 0} vinculado(s)`
                        : `${pendingStudentLinks.length} selecionado(s)`}
                    </span>
                  </div>

                  {editing ? (
                    editing.students && editing.students.length > 0 ? (
                      <div className="space-y-1.5">
                        {editing.students.map((st) => (
                          <div
                            key={st.student_id}
                            className="px-3 py-2 rounded-lg bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <span className="font-semibold text-slate-900">{st.student_name}</span>{' '}
                              <span className="font-mono text-[11px] text-[#0052CC]">RA {st.student_ra}</span>{' '}
                              <span className="text-slate-500">· {st.relationship}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={!canDelete}
                                onClick={() =>
                                  handleModalToggleStudentPickup(
                                    st.student_id,
                                    editing.id,
                                    st.pickup_authorized,
                                    st.relationship,
                                    st.is_financial_responsible
                                  )
                                }
                                className={`px-2 py-0.5 rounded font-semibold border ${
                                  st.pickup_authorized === 1
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                    : 'bg-red-50 border-red-200 text-red-800'
                                }`}
                              >
                                {st.pickup_authorized === 1 ? 'Retirada OK' : 'Bloqueado'}
                              </button>
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => handleModalRemoveStudentLink(st.student_id, editing.id)}
                                  className="p-1 text-slate-400 hover:text-red-700"
                                  title="Desvincular aluno"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">Nenhum aluno vinculado a este responsável ainda.</p>
                    )
                  ) : pendingStudentLinks.length > 0 ? (
                    <div className="space-y-1.5">
                      {pendingStudentLinks.map((link) => {
                        const sInfo = students.find((st) => st.id === link.student_id);
                        return (
                          <div
                            key={link.student_id}
                            className="px-3 py-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <span className="font-semibold text-slate-900">
                                {sInfo?.full_name || `Aluno #${link.student_id}`}
                              </span>{' '}
                              {sInfo?.ra_code && (
                                <span className="font-mono text-[11px] text-[#0052CC]">RA {sInfo.ra_code}</span>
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
                                setPendingStudentLinks((prev) =>
                                  prev.filter((item) => item.student_id !== link.student_id)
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

                  {(!editing || canDelete) && (
                    <div className="pt-2 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-5">
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          {editing || pendingStudentLinks.length > 0
                            ? 'Adicionar outro aluno'
                            : 'Vincular a um Aluno (opcional)'}
                        </label>
                        <select
                          value={draftStudentId}
                          onChange={(e) => setDraftStudentId(e.target.value)}
                          className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="">Selecionar aluno...</option>
                          {students
                            .filter((st) =>
                              editing
                                ? !editing.students?.some((es) => es.student_id === st.id)
                                : !pendingStudentLinks.some((pl) => pl.student_id === st.id)
                            )
                            .map((st) => (
                              <option key={st.id} value={String(st.id)}>
                                {st.full_name} (RA {st.ra_code})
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
                          disabled={!draftStudentId || linkingInModal}
                          onClick={handleModalAddStudentLink}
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

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Observações</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              {canDelete && (
                <div className="p-4 rounded-xl bg-violet-50/70 border border-violet-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#5B21B6]">
                      <KeyRound className="w-4 h-4" />
                      <span>Acesso ao Portal dos Pais (Login e Senha)</span>
                    </div>
                    {editing?.portal_login ? (
                      <span className="text-[11px] font-semibold text-emerald-700">
                        Conta ativa ({editing.portal_login})
                      </span>
                    ) : (
                      <span className="text-[11px] font-medium text-slate-500">Sem senha configurada</span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Login de Acesso (opcional)
                      </label>
                      <input
                        type="text"
                        value={form.portal_login}
                        onChange={(e) => setForm({ ...form, portal_login: e.target.value })}
                        placeholder={
                          editing?.guardian_code
                            ? `Padrão: ${editing.guardian_code}`
                            : nextGuardianCode
                              ? `Padrão: ${nextGuardianCode}`
                              : 'Ex.: nome.sobrenome ou código'
                        }
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {editing?.portal_login ? 'Nova Senha (deixe vazio p/ manter)' : 'Criar Senha de Acesso'}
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
                    Ao definir a senha, o responsável poderá acessar notas, documentos e mensalidades entrando em{' '}
                    <strong>Sou Pai / Responsável</strong> com o código{' '}
                    <span className="font-mono font-semibold">
                      {editing?.guardian_code || nextGuardianCode || 'gerado no cadastro'}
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
                  className="px-5 py-2 rounded-lg bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-sm font-semibold"
                >
                  {saving ? 'Salvando...' : editing ? 'Salvar Alterações' : 'Cadastrar Responsável'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
