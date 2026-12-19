import { useEffect, useState, type FormEvent } from 'react';
import { Edit2, Plus, Trash2, Users, X } from 'lucide-react';
import { apiRequest } from '../../utils/api';
import { formatCurrency } from '../../utils/formatters';
import type { SchoolClass, SchoolPeriod, Student } from '../../types';

interface ClassesModuleProps {
  canEdit: boolean;
  canDelete: boolean;
}

const EMPTY_CLASS = {
  name: '',
  stage: 'Educação Infantil' as 'Educação Infantil' | 'Ensino Fundamental I',
  age_range: '4 a 5 anos',
  period: 'Manhã' as SchoolPeriod,
  teacher_name: '',
  room: '',
  capacity: 20,
  monthly_fee_reais: '1150.00',
  academic_year: 2026,
  status: 'Ativa' as 'Ativa' | 'Inativa',
};

export function ClassesModule({ canEdit, canDelete }: ClassesModuleProps) {
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [selectedClass, setSelectedClass] = useState<SchoolClass | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SchoolClass | null>(null);
  const [form, setForm] = useState(EMPTY_CLASS);
  const [saving, setSaving] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [clsList, stList] = await Promise.all([
        apiRequest<SchoolClass[]>('/api/classes'),
        apiRequest<Student[]>('/api/students'),
      ]);
      setClasses(clsList);
      setStudents(stList);
      if (selectedClass) {
        setSelectedClass(clsList.find((c) => c.id === selectedClass.id) || null);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar turmas.');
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
    setForm(EMPTY_CLASS);
    setModalOpen(true);
  }

  function openEdit(c: SchoolClass) {
    setEditing(c);
    setForm({
      name: c.name,
      stage: c.stage,
      age_range: c.age_range,
      period: c.period,
      teacher_name: c.teacher_name,
      room: c.room,
      capacity: c.capacity,
      monthly_fee_reais: (c.monthly_fee_cents / 100).toFixed(2),
      academic_year: c.academic_year,
      status: c.status,
    });
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        ...form,
        monthly_fee_cents: Math.round(parseFloat(form.monthly_fee_reais.replace(',', '.')) * 100) || 115000,
      };
      if (editing) {
        await apiRequest(`/api/classes/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiRequest('/api/classes', { method: 'POST', body: JSON.stringify(payload) });
      }
      setModalOpen(false);
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar turma.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(c: SchoolClass) {
    if (!window.confirm(`Deseja remover a turma "${c.name}"?`)) return;
    try {
      await apiRequest(`/api/classes/${c.id}`, { method: 'DELETE' });
      if (selectedClass?.id === c.id) setSelectedClass(null);
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao remover turma.');
    }
  }

  const classStudents = selectedClass ? students.filter((s) => s.class_id === selectedClass.id) : [];

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between gap-4">
        <div>
          <h3 className="font-display font-bold text-slate-900">Gestão de Turmas e Períodos</h3>
          <p className="text-xs text-slate-500">Clique em uma turma para consultar a lista de alunos matriculados</p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-sm font-semibold whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Nova Turma</span>
          </button>
        )}
      </div>

      {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {loading ? (
            <div className="col-span-full p-8 text-center text-sm text-slate-500">Carregando turmas...</div>
          ) : (
            classes.map((cls) => {
              const count = cls.student_count ?? 0;
              const isSelected = selectedClass?.id === cls.id;
              return (
                <div
                  key={cls.id}
                  onClick={() => setSelectedClass(cls)}
                  className={`cursor-pointer bg-white rounded-xl border p-5 transition-colors ${
                    isSelected ? 'border-[#0052CC] ring-1 ring-[#0052CC]' : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-[#5B21B6]">{cls.stage}</div>
                      <h4 className="font-display font-bold text-slate-900 text-base mt-0.5">{cls.name}</h4>
                    </div>
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openEdit(cls)}
                          className="p-1 rounded text-slate-500 hover:text-[#1A2E6C] hover:bg-slate-100"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDelete(cls)}
                          className="p-1 rounded text-slate-500 hover:text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 text-xs text-slate-600 space-y-1">
                    <div>
                      Período: <strong>{cls.period}</strong> · {cls.room} · {cls.age_range}
                    </div>
                    <div>Regente: {cls.teacher_name}</div>
                    <div className="font-mono text-[#1A2E6C] font-semibold">
                      Mensalidade base: {formatCurrency(cls.monthly_fee_cents)}
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 tabular-nums">
                      <Users className="w-3.5 h-3.5 text-[#0052CC]" />
                      {count} / {cls.capacity} alunos
                    </span>
                    <span className={cls.status === 'Ativa' ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                      {cls.status}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Roster panel */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-6 h-fit">
          {!selectedClass ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Selecione uma turma ao lado para visualizar os alunos matriculados.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="pb-4 border-b border-slate-100">
                <div className="text-xs font-semibold text-[#0052CC]">{selectedClass.stage}</div>
                <h4 className="font-display font-bold text-lg text-slate-900">{selectedClass.name}</h4>
                <p className="text-xs text-slate-500 mt-1">
                  {selectedClass.teacher_name} · {selectedClass.period} · {selectedClass.room}
                </p>
              </div>

              {classStudents.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">Nenhum aluno alocado nesta turma.</p>
              ) : (
                <ul className="divide-y divide-slate-100 text-sm">
                  {classStudents.map((st) => (
                    <li key={st.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-medium text-slate-900">{st.full_name}</div>
                        <div className="text-xs font-mono text-slate-500">{st.ra_code}</div>
                      </div>
                      <span className={st.enrollment_status === 'Ativo' ? 'text-xs font-semibold text-emerald-700' : 'text-xs text-slate-400'}>
                        {st.enrollment_status}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="bg-[#1A2E6C] px-6 py-4 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">{editing ? 'Editar Turma' : 'Nova Turma'}</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 rounded hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nome da Turma *</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Ex.: 1º Ano Fundamental - B"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Etapa</label>
                  <select
                    value={form.stage}
                    onChange={(e) =>
                      setForm({ ...form, stage: e.target.value as 'Educação Infantil' | 'Ensino Fundamental I' })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Educação Infantil">Educação Infantil</option>
                    <option value="Ensino Fundamental I">Ensino Fundamental I</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Faixa Etária</label>
                  <input
                    type="text"
                    value={form.age_range}
                    onChange={(e) => setForm({ ...form, age_range: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Sala</label>
                  <input
                    type="text"
                    value={form.room}
                    onChange={(e) => setForm({ ...form, room: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Professor(a) Regente</label>
                  <input
                    type="text"
                    value={form.teacher_name}
                    onChange={(e) => setForm({ ...form, teacher_name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Capacidade (Vagas)</label>
                  <input
                    type="number"
                    min={1}
                    value={form.capacity}
                    onChange={(e) => setForm({ ...form, capacity: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Mensalidade Base (R$)</label>
                  <input
                    type="text"
                    value={form.monthly_fee_reais}
                    onChange={(e) => setForm({ ...form, monthly_fee_reais: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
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
                  className="px-5 py-2 rounded-lg bg-[#0052CC] text-white text-sm font-semibold"
                >
                  {saving ? 'Salvando...' : 'Salvar Turma'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
