import { useEffect, useState, type FormEvent } from 'react';
import { Edit2, Plus, Shield, Trash2, Users, X } from 'lucide-react';
import { apiRequest } from '../../utils/api';
import type { Guardian, PortalAccount, StaffAccessLevel, StaffUser, Student } from '../../types';

interface StaffModuleProps {
  canEdit: boolean;
  currentUserId: number;
}

type UserCategory = StaffAccessLevel | 'responsavel' | 'aluno';

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrador / Direção',
  secretaria: 'Secretaria Escolar',
  financeiro: 'Setor Financeiro',
  portaria: 'Portaria e Segurança',
  pedagogico: 'Equipe Pedagógica / Docente',
  responsavel: 'Pai / Responsável',
  aluno: 'Aluno',
};

const DEFAULT_TITLES: Record<StaffAccessLevel, string> = {
  admin: 'Administrador Geral',
  secretaria: 'Secretaria Escolar',
  financeiro: 'Analista Financeiro',
  portaria: 'Portaria e Segurança',
  pedagogico: 'Coordenação / Docente',
};

export function StaffModule({ canEdit, currentUserId }: StaffModuleProps) {
  const [activeTab, setActiveTab] = useState<'staff' | 'portal'>('staff');
  const [staffList, setStaffList] = useState<StaffUser[]>([]);
  const [portalAccounts, setPortalAccounts] = useState<PortalAccount[]>([]);
  const [guardians, setGuardians] = useState<Guardian[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Unified Create / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffUser | null>(null);
  const [editingPortal, setEditingPortal] = useState<PortalAccount | null>(null);

  const [category, setCategory] = useState<UserCategory>('secretaria');
  const [fullName, setFullName] = useState('');
  const [cpf, setCpf] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [roleTitle, setRoleTitle] = useState('Secretaria Escolar');
  const [guardianId, setGuardianId] = useState('');
  const [studentId, setStudentId] = useState('');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<'Ativo' | 'Inativo'>('Ativo');
  const [saving, setSaving] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [sList, accList, gList, stList] = await Promise.all([
        apiRequest<StaffUser[]>('/api/staff'),
        apiRequest<PortalAccount[]>('/api/accounts'),
        apiRequest<Guardian[]>('/api/guardians'),
        apiRequest<Student[]>('/api/students'),
      ]);
      setStaffList(sList);
      setPortalAccounts(accList);
      setGuardians(gList);
      setStudents(stList);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar usuários.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function openCreate(defaultCat?: UserCategory) {
    const initialCat = defaultCat || (activeTab === 'portal' ? 'responsavel' : 'financeiro');
    setEditingStaff(null);
    setEditingPortal(null);
    setCategory(initialCat);
    setFullName('');
    setCpf('');
    setEmail('');
    setPhone('');
    setRoleTitle(
      initialCat !== 'responsavel' && initialCat !== 'aluno'
        ? DEFAULT_TITLES[initialCat as StaffAccessLevel]
        : ''
    );
    setGuardianId(guardians[0]?.id ? String(guardians[0].id) : '');
    setStudentId(students[0]?.id ? String(students[0].id) : '');
    setLogin('');
    setPassword('');
    setStatus('Ativo');
    setModalOpen(true);
  }

  function openEditStaff(s: StaffUser) {
    setEditingStaff(s);
    setEditingPortal(null);
    setCategory(s.access_level);
    setFullName(s.full_name);
    setCpf(s.cpf || '');
    setEmail(s.email || '');
    setPhone(s.phone || '');
    setRoleTitle(s.role_title);
    setLogin(s.login);
    setPassword('');
    setStatus(s.status);
    setModalOpen(true);
  }

  function openEditPortal(acc: PortalAccount) {
    setEditingStaff(null);
    setEditingPortal(acc);
    setCategory(acc.account_type);
    setFullName(acc.full_name);
    setLogin(acc.login);
    setPassword('');
    setStatus(acc.status);
    setModalOpen(true);
  }

  function handleCategoryChange(nextCat: UserCategory) {
    setCategory(nextCat);
    if (nextCat !== 'responsavel' && nextCat !== 'aluno') {
      setRoleTitle(DEFAULT_TITLES[nextCat]);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      if (editingStaff) {
        await apiRequest(`/api/staff/${editingStaff.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            full_name: fullName,
            cpf,
            email,
            phone,
            role_title: roleTitle,
            access_level: category,
            status,
            password,
          }),
        });
        setFeedback(`Usuário "${editingStaff.login}" atualizado.`);
      } else if (editingPortal) {
        await apiRequest(`/api/accounts/${editingPortal.id}`, {
          method: 'PUT',
          body: JSON.stringify({ status, password }),
        });
        setFeedback(`Conta "${editingPortal.login}" atualizada.`);
      } else if (category === 'responsavel' || category === 'aluno') {
        await apiRequest('/api/accounts', {
          method: 'POST',
          body: JSON.stringify({
            account_type: category,
            guardian_id: category === 'responsavel' ? Number(guardianId) : null,
            student_id: category === 'aluno' ? Number(studentId) : null,
            login,
            password,
            status,
          }),
        });
        setActiveTab('portal');
        setFeedback(`Acesso de ${ROLE_LABELS[category]} ("${login.toLowerCase()}") criado com sucesso.`);
      } else {
        await apiRequest('/api/staff', {
          method: 'POST',
          body: JSON.stringify({
            full_name: fullName,
            cpf,
            email,
            phone,
            role_title: roleTitle,
            access_level: category,
            login,
            password,
            status,
          }),
        });
        setActiveTab('staff');
        setFeedback(`Usuário "${login.toLowerCase()}" (${ROLE_LABELS[category]}) criado com sucesso.`);
      }

      setModalOpen(false);
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar usuário.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteStaff(s: StaffUser) {
    if (!window.confirm(`Deseja excluir o acesso de ${s.full_name} (${s.login})?`)) return;
    try {
      await apiRequest(`/api/staff/${s.id}`, { method: 'DELETE' });
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir funcionário.');
    }
  }

  async function handleDeletePortal(acc: PortalAccount) {
    if (!window.confirm(`Deseja excluir o login "${acc.login}" de ${acc.full_name}?`)) return;
    try {
      await apiRequest(`/api/accounts/${acc.id}`, { method: 'DELETE' });
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir conta.');
    }
  }

  const isPortalCategory = category === 'responsavel' || category === 'aluno';

  return (
    <div className="space-y-6">
      {/* Header & Actions */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="font-display font-bold text-slate-900">
            Gestão de Usuários, Permissões e Acessos
          </h3>
          <p className="text-xs text-slate-500">
            Crie contas de Administradores, Financeiro, Secretaria, Portaria, Docentes, Pais/Responsáveis e Alunos.
          </p>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={() => openCreate()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-sm font-semibold whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Usuário</span>
          </button>
        )}
      </div>

      {/* Segmented Tabs */}
      <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl">
        <button
          type="button"
          onClick={() => setActiveTab('staff')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
            activeTab === 'staff' ? 'bg-[#1A2E6C] text-white' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Shield className="w-4 h-4" />
          <span>Administradores e Equipe ({staffList.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('portal')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
            activeTab === 'portal' ? 'bg-[#1A2E6C] text-white' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Pais e Alunos ({portalAccounts.length})</span>
        </button>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {feedback}
        </div>
      )}
      {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">{error}</div>}

      {/* Tab 1: Staff & Admins */}
      {activeTab === 'staff' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Carregando equipe...</div>
          ) : staffList.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 space-y-3">
              <p>Nenhum usuário de equipe cadastrado no banco ainda.</p>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => openCreate('financeiro')}
                  className="px-4 py-2 rounded-lg bg-[#0052CC] text-white text-xs font-semibold"
                >
                  Criar Primeiro Usuário
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                    <th className="py-3 px-4">Nome</th>
                    <th className="py-3 px-3">Cargo</th>
                    <th className="py-3 px-3">Login</th>
                    <th className="py-3 px-3">Perfil de Acesso</th>
                    <th className="py-3 px-3">Situação</th>
                    {canEdit && <th className="py-3 px-4 text-right">Ações</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {staffList.map((st) => (
                    <tr key={st.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{st.full_name}</div>
                        <div className="text-xs text-slate-500">
                          {st.email || 'Sem e-mail'} · {st.phone || 'Sem telefone'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700">{st.role_title}</td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-700">{st.login}</td>
                      <td className="py-3 px-3 text-xs font-medium text-[#1A2E6C]">
                        {ROLE_LABELS[st.access_level] || st.access_level}
                      </td>
                      <td className="py-3 px-3 text-xs font-semibold">
                        <span className={st.status === 'Ativo' ? 'text-emerald-700' : 'text-red-700'}>{st.status}</span>
                      </td>
                      {canEdit && (
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditStaff(st)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-[#1A2E6C] hover:bg-slate-100"
                              title="Editar ou redefinir senha"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            {st.id !== currentUserId && (
                              <button
                                type="button"
                                onClick={() => handleDeleteStaff(st)}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50"
                                title="Excluir"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Parents & Students Accounts */}
      {activeTab === 'portal' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Carregando contas...</div>
          ) : portalAccounts.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 space-y-3">
              <p>Nenhuma conta de acesso para Pais/Responsáveis ou Alunos foi criada ainda.</p>
              {canEdit && (
                <div className="flex justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => openCreate('responsavel')}
                    className="px-4 py-2 rounded-lg bg-[#0052CC] text-white text-xs font-semibold"
                  >
                    Criar Acesso de Pai / Responsável
                  </button>
                  <button
                    type="button"
                    onClick={() => openCreate('aluno')}
                    className="px-4 py-2 rounded-lg border border-[#1A2E6C] text-[#1A2E6C] text-xs font-semibold"
                  >
                    Criar Acesso de Aluno
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                    <th className="py-3 px-4">Pessoa Vinculada</th>
                    <th className="py-3 px-3">Tipo de Conta</th>
                    <th className="py-3 px-3">Login de Acesso</th>
                    <th className="py-3 px-3">Identificação</th>
                    <th className="py-3 px-3">Situação</th>
                    {canEdit && <th className="py-3 px-4 text-right">Ações</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {portalAccounts.map((acc) => (
                    <tr key={acc.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-900">{acc.full_name}</td>
                      <td className="py-3 px-3 text-xs font-medium text-[#5B21B6]">
                        {ROLE_LABELS[acc.account_type]}
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-800">{acc.login}</td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-500">{acc.subtitle}</td>
                      <td className="py-3 px-3 text-xs font-semibold">
                        <span className={acc.status === 'Ativo' ? 'text-emerald-700' : 'text-red-700'}>
                          {acc.status}
                        </span>
                      </td>
                      {canEdit && (
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditPortal(acc)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-[#1A2E6C] hover:bg-slate-100"
                              title="Editar status ou redefinir senha"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePortal(acc)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50"
                              title="Excluir acesso"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Unified Create / Edit User Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden my-8">
            <div className="bg-[#1A2E6C] px-6 py-4 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">
                {editingStaff
                  ? `Editar Usuário: ${editingStaff.full_name}`
                  : editingPortal
                    ? `Editar Acesso: ${editingPortal.full_name}`
                    : 'Criar Novo Usuário no Sistema'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 rounded hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              {!editingStaff && !editingPortal && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tipo de Usuário / Perfil *</label>
                  <select
                    value={category}
                    onChange={(e) => handleCategoryChange(e.target.value as UserCategory)}
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white font-medium"
                  >
                    <optgroup label="Administração e Equipe Escolar">
                      <option value="admin">Administrador / Direção (Acesso Total)</option>
                      <option value="financeiro">Setor Financeiro</option>
                      <option value="secretaria">Secretaria Escolar</option>
                      <option value="portaria">Portaria e Segurança (Controle QR)</option>
                      <option value="pedagogico">Equipe Pedagógica / Docente</option>
                    </optgroup>
                    <optgroup label="Famílias e Estudantes">
                      <option value="responsavel">Pai / Responsável</option>
                      <option value="aluno">Aluno</option>
                    </optgroup>
                  </select>
                </div>
              )}

              {/* Guardian or Student Selector when creating Portal Account */}
              {!editingStaff && !editingPortal && category === 'responsavel' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Vincular ao Pai / Responsável Cadastrado *
                  </label>
                  <select
                    required
                    value={guardianId}
                    onChange={(e) => {
                      setGuardianId(e.target.value);
                      const found = guardians.find((g) => String(g.id) === e.target.value);
                      if (found && !login) {
                        const suggested = found.full_name
                          .toLowerCase()
                          .normalize('NFD')
                          .replace(/[\u0300-\u036f]/g, '')
                          .split(' ')
                          .slice(0, 2)
                          .join('.');
                        setLogin(suggested);
                      }
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Selecione um responsável...</option>
                    {guardians.map((g) => (
                      <option key={g.id} value={String(g.id)}>
                        {g.full_name} (Cód. {g.guardian_code} · CPF {g.cpf})
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-500">
                    O responsável poderá entrar usando este login ou diretamente o código de registro ({guardians.find((g) => String(g.id) === guardianId)?.guardian_code || 'ex.: 492812'}).
                  </p>
                </div>
              )}

              {!editingStaff && !editingPortal && category === 'aluno' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Vincular ao Aluno Cadastrado *
                  </label>
                  <select
                    required
                    value={studentId}
                    onChange={(e) => {
                      setStudentId(e.target.value);
                      const found = students.find((s) => String(s.id) === e.target.value);
                      if (found && !login) {
                        const suggested = found.full_name
                          .toLowerCase()
                          .normalize('NFD')
                          .replace(/[\u0300-\u036f]/g, '')
                          .split(' ')
                          .slice(0, 2)
                          .join('.');
                        setLogin(suggested);
                      }
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Selecione um aluno...</option>
                    {students.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.full_name} (RA {s.ra_code})
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-500">
                    O aluno poderá entrar usando este login ou diretamente o RA ({students.find((s) => String(s.id) === studentId)?.ra_code || 'ex.: 23445'}).
                  </p>
                </div>
              )}

              {/* Staff profile fields */}
              {!isPortalCategory && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Nome Completo *</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Cargo / Função *</label>
                    <input
                      type="text"
                      required
                      value={roleTitle}
                      onChange={(e) => setRoleTitle(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">CPF</label>
                    <input
                      type="text"
                      value={cpf}
                      onChange={(e) => setCpf(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">E-mail</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Telefone</label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  {editingStaff && (
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Nível de Acesso</label>
                      <select
                        value={category}
                        onChange={(e) => handleCategoryChange(e.target.value as StaffAccessLevel)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="admin">Administrador (Total)</option>
                        <option value="financeiro">Setor Financeiro</option>
                        <option value="secretaria">Secretaria Escolar</option>
                        <option value="portaria">Portaria e Segurança</option>
                        <option value="pedagogico">Pedagógico / Docente</option>
                      </select>
                    </div>
                  )}
                </div>
              )}

              {/* Credentials & Status */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Login de Acesso *</label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editingStaff || editingPortal)}
                    value={login}
                    onChange={(e) => setLogin(e.target.value)}
                    placeholder="Ex.: financeiro.joao"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Situação da Conta</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'Ativo' | 'Inativo')}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Ativo">Ativo</option>
                    <option value="Inativo">Inativo</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {editingStaff || editingPortal ? 'Nova Senha (deixe em branco para manter a atual)' : 'Senha de Acesso *'}
                  </label>
                  <input
                    type="password"
                    required={!editingStaff && !editingPortal}
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-semibold bg-[#0052CC] hover:bg-[#1A2E6C] text-white rounded-lg"
                >
                  {saving ? 'Salvando...' : editingStaff || editingPortal ? 'Salvar Alterações' : 'Criar Usuário'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
