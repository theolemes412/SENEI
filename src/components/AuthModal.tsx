import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, BookOpen, GraduationCap, Lock, ShieldCheck, Users, X } from 'lucide-react';
import { apiRequest, setAuthToken } from '../utils/api';
import type { StaffUser } from '../types';

export type AuthRoleHint = 'aluno' | 'responsavel' | 'staff';

interface AuthModalProps {
  isOpen: boolean;
  initialized: boolean;
  initialRole?: AuthRoleHint;
  onClose: () => void;
  onSuccess: (user: StaffUser) => void;
}

const ROLE_CONFIG: Record<
  AuthRoleHint,
  {
    tabLabel: string;
    title: string;
    subtitle: string;
    loginLabel: string;
    placeholder: string;
    helper: string;
  }
> = {
  aluno: {
    tabLabel: 'Sou Aluno',
    title: 'Portal do Aluno SENEI',
    subtitle: 'Acesse os livros da escola, atividades, notas e crachá digital',
    loginLabel: 'Registro de Matrícula (RA) ou Login',
    placeholder: 'Ex.: 23445 ou lucas.silva',
    helper: 'Use o número do seu RA de matrícula ou o login cadastrado pela Secretaria.',
  },
  responsavel: {
    tabLabel: 'Sou Pai / Responsável',
    title: 'Portal dos Pais e Responsáveis',
    subtitle: 'Veja notas, desempenhos, documentos da secretaria e mensalidades',
    loginLabel: 'Código de Responsável ou Login',
    placeholder: 'Ex.: 492812 ou mariana.silva',
    helper: 'Use seu número de Registro de Responsável vinculado ao aluno ou seu login.',
  },
  staff: {
    tabLabel: 'Equipe / Admin',
    title: 'Acesso Administrativo SENEI',
    subtitle: 'Direção, Secretaria, Financeiro, Docentes e Portaria',
    loginLabel: 'Usuário / Login da Equipe',
    placeholder: 'admin',
    helper: 'Acesso exclusivo para funcionários e administradores autorizados.',
  },
};

export function AuthModal({ isOpen, initialized, initialRole = 'responsavel', onClose, onSuccess }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'setup'>(initialized ? 'login' : 'setup');
  const [selectedRole, setSelectedRole] = useState<AuthRoleHint>(initialRole);
  const [fullName, setFullName] = useState('Direção SENEI');
  const [email, setEmail] = useState('direcao@senei.edu.br');
  const [login, setLogin] = useState(initialized ? '' : 'admin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSelectedRole(initialRole);
      setMode(initialized ? 'login' : 'setup');
      setError('');
      setPassword('');
      setConfirmPassword('');
      if (!initialized) {
        setLogin('admin');
      } else if (initialRole === 'staff') {
        setLogin('admin');
      } else {
        setLogin('');
      }
    }
  }, [isOpen, initialRole, initialized]);

  if (!isOpen) return null;

  const activeMode = !initialized ? 'setup' : mode;
  const roleInfo = ROLE_CONFIG[selectedRole];

  function handleRoleSwitch(nextRole: AuthRoleHint) {
    setSelectedRole(nextRole);
    setError('');
    if (nextRole === 'staff') {
      if (!login) setLogin('admin');
    } else if (login === 'admin') {
      setLogin('');
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (activeMode === 'setup') {
        if (password.length < 6) {
          throw new Error('A senha deve ter pelo menos 6 caracteres.');
        }
        if (password !== confirmPassword) {
          throw new Error('As senhas digitadas não coincidem.');
        }
        const res = await apiRequest<{ token: string; user: StaffUser }>('/api/auth/setup-admin', {
          method: 'POST',
          body: JSON.stringify({
            full_name: fullName,
            email,
            login,
            password,
          }),
        });
        setAuthToken(res.token);
        onSuccess(res.user);
      } else {
        const res = await apiRequest<{ token: string; user: StaffUser }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            login,
            password,
            portal_role: selectedRole,
          }),
        });
        setAuthToken(res.token);
        onSuccess(res.user);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Não foi possível autenticar.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <div
          className={`px-6 py-5 text-white flex items-center justify-between ${
            activeMode === 'setup' || selectedRole === 'staff'
              ? 'bg-[#1A2E6C]'
              : selectedRole === 'responsavel'
                ? 'bg-[#5B21B6]'
                : 'bg-[#0052CC]'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              {activeMode === 'setup' ? (
                <ShieldCheck className="w-5 h-5" />
              ) : selectedRole === 'aluno' ? (
                <BookOpen className="w-5 h-5" />
              ) : selectedRole === 'responsavel' ? (
                <Users className="w-5 h-5" />
              ) : (
                <Lock className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 id="auth-modal-title" className="text-lg font-display font-bold leading-tight">
                {activeMode === 'setup' ? 'Primeiro Acesso — Administrador' : roleInfo.title}
              </h2>
              <p className="text-xs text-white/85">
                {activeMode === 'setup' ? 'Defina a senha da direção para liberar o sistema' : roleInfo.subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Fechar janela de acesso"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {activeMode === 'login' && (
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => handleRoleSwitch('aluno')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
                  selectedRole === 'aluno'
                    ? 'bg-[#0052CC] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <GraduationCap className="w-3.5 h-3.5 shrink-0" />
                <span>Aluno</span>
              </button>
              <button
                type="button"
                onClick={() => handleRoleSwitch('responsavel')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
                  selectedRole === 'responsavel'
                    ? 'bg-[#5B21B6] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span>Pai / Resp.</span>
              </button>
              <button
                type="button"
                onClick={() => handleRoleSwitch('staff')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
                  selectedRole === 'staff'
                    ? 'bg-[#1A2E6C] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Equipe</span>
              </button>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
              {error}
            </div>
          )}

          {activeMode === 'setup' && (
            <>
              <div className="p-3 rounded-lg bg-sky-50 border border-sky-200 text-slate-700 text-xs leading-relaxed">
                Esta instalação ainda não possui uma senha de administrador definida. Crie a conta principal abaixo; ela ficará protegida no servidor com criptografia scrypt.
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nome do Administrador</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0052CC]"
                  placeholder="Ex.: Maria Helena Direção"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">E-mail Institucional</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0052CC]"
                  placeholder="direcao@senei.edu.br"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {activeMode === 'setup' ? 'Usuário / Login' : roleInfo.loginLabel}
            </label>
            <input
              type="text"
              required
              autoComplete="username"
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0052CC]"
              placeholder={activeMode === 'setup' ? 'admin' : roleInfo.placeholder}
            />
            {activeMode === 'login' && (
              <p className="mt-1 text-[11px] text-slate-500">{roleInfo.helper}</p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Senha</label>
            <input
              type="password"
              required
              autoComplete={activeMode === 'setup' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0052CC]"
              placeholder="Mínimo 6 caracteres"
            />
          </div>

          {activeMode === 'setup' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Confirmar Senha</label>
              <input
                type="password"
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0052CC]"
                placeholder="Repita a senha"
              />
            </div>
          )}

          <div className="pt-2 flex items-center justify-between gap-3">
            {initialized && (
              <span className="text-xs text-slate-500">
                {selectedRole === 'staff' ? 'Solicite acesso à Direção' : 'Cadastro na Secretaria'}
              </span>
            )}
            <button
              type="submit"
              disabled={loading}
              className={`ml-auto inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-white text-sm font-semibold transition-colors disabled:opacity-60 whitespace-nowrap ${
                selectedRole === 'responsavel' && activeMode === 'login'
                  ? 'bg-[#5B21B6] hover:bg-[#4C1D95]'
                  : 'bg-[#0052CC] hover:bg-[#1A2E6C]'
              }`}
            >
              <span>{loading ? 'Validando...' : activeMode === 'setup' ? 'Criar Acesso e Entrar' : 'Entrar'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
