import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  CreditCard,
  DoorOpen,
  FastForward,
  FileText,
  GraduationCap,
  Home,
  IdCard,
  KeyRound,
  LogOut,
  Plus,
  Printer,
  Receipt,
  X,
} from 'lucide-react';
import { apiRequest } from '../utils/api';
import { formatCurrency, formatDateBR, formatDateTimeBR } from '../utils/formatters';
import type {
  FamilyPortalData,
  PaymentMethod,
  SchoolBook,
  SecretaryDocument,
  StaffUser,
  StudentFinancialSummary,
  Tuition,
} from '../types';
import { SafeImage } from './SafeImage';
import { QrCodeImg } from './QrCodeImg';

interface FamilyPortalProps {
  user: StaffUser;
  initialTab?: string;
  onGoHome: () => void;
  onLogout: () => void;
}

type PortalTab =
  | 'academico'
  | 'notas'
  | 'livros'
  | 'documentos'
  | 'crachas'
  | 'financeiro'
  | 'acessos';

const DOC_TYPES = [
  'Declaração de Matrícula 2026',
  'Declaração de Quitação / Imposto de Renda',
  'Histórico Escolar',
  'Declaração de Frequência Escolar',
  'Solicitação de 2ª Via de Crachá QR',
  'Atualização Cadastral / Autorização de Retirada',
];

function addMonthsYYYYMM(baseYYYYMM: string, offset: number): string {
  if (!/^\d{4}-\d{2}$/.test(baseYYYYMM)) return baseYYYYMM;
  const [y, m] = baseYYYYMM.split('-').map(Number);
  const totalMonths = y * 12 + (m - 1) + offset;
  const nextY = Math.floor(totalMonths / 12);
  const nextM = (totalMonths % 12) + 1;
  return `${nextY}-${String(nextM).padStart(2, '0')}`;
}

export function FamilyPortal({ user, initialTab, onGoHome, onLogout }: FamilyPortalProps) {
  const isGuardian = user.access_level === 'responsavel';
  const defaultTab: PortalTab = isGuardian ? 'notas' : 'livros';

  const resolvedInitial: PortalTab = useMemo(() => {
    const validTabs: PortalTab[] = isGuardian
      ? ['academico', 'notas', 'livros', 'documentos', 'crachas', 'financeiro', 'acessos']
      : ['academico', 'notas', 'livros', 'crachas', 'acessos'];
    if (initialTab && validTabs.includes(initialTab as PortalTab)) {
      return initialTab as PortalTab;
    }
    return defaultTab;
  }, [initialTab, isGuardian, defaultTab]);

  const [data, setData] = useState<FamilyPortalData | null>(null);
  const [activeTab, setActiveTab] = useState<PortalTab>(resolvedInitial);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Grades filter
  const [selectedStudentId, setSelectedStudentId] = useState<string>('all');
  const [selectedBimester, setSelectedBimester] = useState<string>('all');

  // Book reader state
  const [bookStageFilter, setBookStageFilter] = useState<string>('Todos');
  const [activeBook, setActiveBook] = useState<SchoolBook | null>(null);
  const [activeChapterIndex, setActiveChapterIndex] = useState(0);

  // Secretary document request & print
  const [docStudentId, setDocStudentId] = useState<string>('');
  const [docType, setDocType] = useState<string>(DOC_TYPES[0]);
  const [docNotes, setDocNotes] = useState('');
  const [submittingDoc, setSubmittingDoc] = useState(false);
  const [printDoc, setPrintDoc] = useState<SecretaryDocument | null>(null);

  // Receipt modal
  const [receiptTarget, setReceiptTarget] = useState<Tuition | null>(null);

  // Parent payment & advance payment modals
  const [payModal, setPayModal] = useState<{
    mode: 'selected' | 'all_overdue' | 'all_open';
    tuition?: Tuition;
    studentId?: number;
    title: string;
    subtitle: string;
    totalCents: number;
    count: number;
  } | null>(null);
  const [payMethod, setPayMethod] = useState<Extract<PaymentMethod, 'PIX' | 'Cartão' | 'Boleto'>>('PIX');
  const [payingTuition, setPayingTuition] = useState(false);

  const [advanceModalOpen, setAdvanceModalOpen] = useState(false);
  const [advanceStudentId, setAdvanceStudentId] = useState<string>('');
  const [advanceMonthsCount, setAdvanceMonthsCount] = useState<number>(1);
  const [advanceMethod, setAdvanceMethod] = useState<Extract<PaymentMethod, 'PIX' | 'Cartão' | 'Boleto'>>('PIX');
  const [payingAdvance, setPayingAdvance] = useState(false);

  // Self-service password change modal
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  async function loadPortalData() {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<FamilyPortalData>('/api/portal/me-data');
      setData(res);
      if (res.students.length > 0 && !docStudentId) {
        setDocStudentId(String(res.students[0].id));
      }
      if (res.students.length > 0 && !advanceStudentId) {
        const firstActive = res.students.find((s) => s.enrollment_status === 'Ativo') || res.students[0];
        setAdvanceStudentId(String(firstActive.id));
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar dados do portal.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPortalData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setActiveTab(resolvedInitial);
  }, [resolvedInitial]);

  async function handleRequestDocument(e: FormEvent) {
    e.preventDefault();
    if (!docStudentId) return;
    setSubmittingDoc(true);
    setError('');
    setFeedback('');
    try {
      await apiRequest('/api/portal/documents', {
        method: 'POST',
        body: JSON.stringify({
          student_id: Number(docStudentId),
          doc_type: docType,
          notes: docNotes,
        }),
      });
      setDocNotes('');
      setFeedback('Solicitação enviada à Secretaria Escolar! Acompanhe o protocolo abaixo.');
      await loadPortalData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao solicitar documento.');
    } finally {
      setSubmittingDoc(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setPasswordError('');
    if (!currentPassword) {
      setPasswordError('Informe sua senha atual.');
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError('A nova senha deve ter pelo menos 6 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('A confirmação da nova senha não confere.');
      return;
    }
    setSavingPassword(true);
    try {
      await apiRequest('/api/portal/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      setPasswordModalOpen(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFeedback('Sua senha de acesso ao portal foi alterada com sucesso!');
    } catch (err: unknown) {
      setPasswordError(err instanceof Error ? err.message : 'Erro ao alterar senha.');
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleConfirmPortalPay(e: FormEvent) {
    e.preventDefault();
    if (!payModal) return;
    setPayingTuition(true);
    setError('');
    setFeedback('');
    try {
      const payload =
        payModal.mode === 'selected' && payModal.tuition
          ? { mode: 'selected', tuition_ids: [payModal.tuition.id], payment_method: payMethod }
          : { mode: payModal.mode, student_id: payModal.studentId ?? undefined, payment_method: payMethod };

      const res = await apiRequest<{
        paid_count: number;
        total_paid_cents: number;
        receipt_numbers: string[];
      }>('/api/portal/tuitions/pay', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setPayModal(null);
      setFeedback(
        `Pagamento confirmado via ${payMethod}: ${res.paid_count} parcela(s) quitada(s) (${formatCurrency(res.total_paid_cents)}). Recibo(s): ${res.receipt_numbers.join(', ')}.`
      );
      await loadPortalData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao confirmar pagamento.');
    } finally {
      setPayingTuition(false);
    }
  }

  async function handleConfirmAdvancePay(e: FormEvent) {
    e.preventDefault();
    if (!advanceStudentId) return;
    setPayingAdvance(true);
    setError('');
    setFeedback('');
    try {
      const res = await apiRequest<{
        created_count: number;
        total_paid_cents: number;
        months: string[];
        receipt_numbers: string[];
      }>('/api/portal/tuitions/advance-pay', {
        method: 'POST',
        body: JSON.stringify({
          student_id: Number(advanceStudentId),
          months_count: advanceMonthsCount,
          payment_method: advanceMethod,
        }),
      });
      setAdvanceModalOpen(false);
      setFeedback(
        `Pagamento adiantado confirmado via ${advanceMethod}: ${res.created_count} mensalidade(s) (${res.months.join(', ')}) — Total ${formatCurrency(res.total_paid_cents)}. Recibo(s): ${res.receipt_numbers.join(', ')}.`
      );
      await loadPortalData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao realizar pagamento adiantado.');
    } finally {
      setPayingAdvance(false);
    }
  }

  const filteredGrades = useMemo(() => {
    if (!data) return [];
    return data.grades.filter((gr) => {
      if (selectedStudentId !== 'all' && String(gr.student_id) !== selectedStudentId) return false;
      if (selectedBimester !== 'all' && gr.bimester !== selectedBimester) return false;
      return true;
    });
  }, [data, selectedStudentId, selectedBimester]);

  const gradeStats = useMemo(() => {
    if (filteredGrades.length === 0) return { avgScore: 0, avgAttendance: 0 };
    const totalScore = filteredGrades.reduce((acc, g) => acc + g.score, 0);
    const totalAtt = filteredGrades.reduce((acc, g) => acc + g.attendance_percent, 0);
    return {
      avgScore: totalScore / filteredGrades.length,
      avgAttendance: totalAtt / filteredGrades.length,
    };
  }, [filteredGrades]);

  const filteredBooks = useMemo(() => {
    if (!data) return [];
    if (bookStageFilter === 'Todos') return data.books;
    return data.books.filter((b) => b.stage === bookStageFilter || b.stage === 'Todos');
  }, [data, bookStageFilter]);

  const financialSummaries: StudentFinancialSummary[] = useMemo(() => {
    return data?.financial_summaries ?? [];
  }, [data]);

  const financialTotals = useMemo(() => {
    const overdue = data?.tuitions.filter((t) => t.status === 'Atrasado') ?? [];
    const open = data?.tuitions.filter((t) => t.status === 'Pendente' || t.status === 'Atrasado') ?? [];
    return {
      overdueCount: overdue.length,
      overdueCents: overdue.reduce((acc, t) => acc + t.total_amount_cents, 0),
      openCount: open.length,
      openCents: open.reduce((acc, t) => acc + t.total_amount_cents, 0),
    };
  }, [data]);

  const selectedAdvanceSummary = useMemo(() => {
    return financialSummaries.find((s) => String(s.student_id) === advanceStudentId) || financialSummaries[0] || null;
  }, [financialSummaries, advanceStudentId]);

  const advancePreviewMonths = useMemo(() => {
    if (!selectedAdvanceSummary) return [];
    const months: string[] = [];
    for (let i = 0; i < advanceMonthsCount; i++) {
      months.push(addMonthsYYYYMM(selectedAdvanceSummary.next_advance_month, i));
    }
    return months;
  }, [selectedAdvanceSummary, advanceMonthsCount]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-200 no-print">
        <div className="max-w-7xl mx-auto px-6 py-3.5 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
            <img src="/assets/aistudio/Logo_SENEI_64ccf91d.png" alt="SENEI" className="h-10 w-auto object-contain" />
            <div className="hidden sm:block border-l border-slate-200 pl-3">
              <div className="text-xs font-bold text-[#1A2E6C]">
                {isGuardian ? 'Portal dos Pais e Responsáveis' : 'Portal do Aluno SENEI'}
              </div>
              <div className="text-xs text-slate-500">
                {user.full_name} · <span className="font-mono">{user.role_title}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setPasswordError('');
                setCurrentPassword('');
                setNewPassword('');
                setConfirmPassword('');
                setPasswordModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#5B21B6]" />
              <span>Alterar Senha</span>
            </button>
            <button
              type="button"
              onClick={onGoHome}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Home className="w-3.5 h-3.5" />
              <span>Início</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1A2E6C] text-white text-xs font-semibold hover:bg-[#0052CC]"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sair</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8 space-y-6">
        {/* Intertwined Registration Link Banner */}
        {!loading && data && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 no-print">
            <div>
              <div className="text-xs font-semibold text-[#5B21B6] tracking-wide">
                {isGuardian ? 'VÍNCULO FAMILIAR VERIFICADO' : 'MATRÍCULA ESCOLAR ATIVA'}
              </div>
              <h1 className="font-display font-bold text-xl text-slate-900 mt-0.5">
                Olá, {user.full_name}
              </h1>
              <p className="text-xs text-slate-600 mt-1">
                {isGuardian
                  ? 'Acompanhe notas, desempenhos, documentos da secretaria, mensalidades e crachás dos alunos vinculados.'
                  : 'Acesse os livros digitais da escola, consulte suas notas, turma e crachá de identificação.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs shrink-0 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
              {isGuardian && data.guardian && (
                <div>
                  <div className="text-slate-500">Registro de Responsável</div>
                  <div className="font-mono font-bold text-sm text-[#5B21B6] tabular-nums">
                    {data.guardian.guardian_code || '—'}
                  </div>
                </div>
              )}
              {isGuardian && data.guardian && <div className="h-8 w-px bg-slate-200" />}
              <div>
                <div className="text-slate-500">{isGuardian ? 'Aluno(s) Vinculado(s)' : 'Seu Registro (RA)'}</div>
                <div className="font-mono font-bold text-sm text-[#0052CC] tabular-nums">
                  {data.students.map((s) => `${s.full_name.split(' ')[0]} (RA ${s.ra_code})`).join(' · ')}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl no-print">
          {!isGuardian && (
            <button
              type="button"
              onClick={() => setActiveTab('livros')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold ${
                activeTab === 'livros' ? 'bg-[#0052CC] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BookOpen className="w-4 h-4" />
              <span>Livros da Escola</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('notas')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold ${
              activeTab === 'notas' ? 'bg-[#1A2E6C] text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Award className="w-4 h-4" />
            <span>Notas e Desempenho</span>
          </button>
          {isGuardian && (
            <button
              type="button"
              onClick={() => setActiveTab('documentos')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold ${
                activeTab === 'documentos' ? 'bg-[#1A2E6C] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-4 h-4" />
              <span>Documentos e Secretaria</span>
            </button>
          )}
          {isGuardian && (
            <button
              type="button"
              onClick={() => setActiveTab('livros')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold ${
                activeTab === 'livros' ? 'bg-[#1A2E6C] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BookOpen className="w-4 h-4" />
              <span>Biblioteca Escolar</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('academico')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold ${
              activeTab === 'academico' ? 'bg-[#1A2E6C] text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <GraduationCap className="w-4 h-4" />
            <span>Ficha Escolar</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('crachas')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold ${
              activeTab === 'crachas' ? 'bg-[#1A2E6C] text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <IdCard className="w-4 h-4" />
            <span>Crachás QR</span>
          </button>
          {isGuardian && (
            <button
              type="button"
              onClick={() => setActiveTab('financeiro')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold ${
                activeTab === 'financeiro' ? 'bg-[#1A2E6C] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CreditCard className="w-4 h-4" />
              <span>Mensalidades</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('acessos')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold ${
              activeTab === 'acessos' ? 'bg-[#1A2E6C] text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <DoorOpen className="w-4 h-4" />
            <span>Entradas e Saídas</span>
          </button>
        </div>

        {loading && <div className="p-8 text-center text-sm text-slate-500">Carregando seus dados...</div>}
        {error && <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">{error}</div>}
        {feedback && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback}</span>
          </div>
        )}

        {!loading && data && (
          <>
            {/* TAB: NOTAS E DESEMPENHO */}
            {activeTab === 'notas' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="bg-white rounded-xl border border-slate-200 p-4">
                    <div className="text-xs font-medium text-slate-500">Média Geral no Período</div>
                    <div className="font-display font-bold text-2xl text-[#1A2E6C] tabular-nums mt-1">
                      {gradeStats.avgScore.toFixed(1)} <span className="text-xs font-normal text-slate-400">/ 10,0</span>
                    </div>
                  </div>
                  <div className="bg-white rounded-xl border border-slate-200 p-4">
                    <div className="text-xs font-medium text-slate-500">Frequência Média</div>
                    <div className="font-display font-bold text-2xl text-emerald-700 tabular-nums mt-1">
                      {gradeStats.avgAttendance.toFixed(0)}%
                    </div>
                  </div>
                  <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between">
                    <div>
                      <div className="text-xs font-medium text-slate-500">Avaliações Registradas</div>
                      <div className="font-display font-bold text-2xl text-slate-900 tabular-nums mt-1">
                        {filteredGrades.length}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 no-print"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Boletim PDF</span>
                    </button>
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center gap-3 no-print">
                  {data.students.length > 1 && (
                    <select
                      value={selectedStudentId}
                      onChange={(e) => setSelectedStudentId(e.target.value)}
                      className="px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="all">Todos os alunos vinculados</option>
                      {data.students.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.full_name} (RA {s.ra_code})
                        </option>
                      ))}
                    </select>
                  )}
                  <select
                    value={selectedBimester}
                    onChange={(e) => setSelectedBimester(e.target.value)}
                    className="px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="all">Todos os bimestres</option>
                    <option value="1º Bimestre">1º Bimestre</option>
                    <option value="2º Bimestre">2º Bimestre</option>
                    <option value="3º Bimestre">3º Bimestre</option>
                    <option value="4º Bimestre">4º Bimestre</option>
                  </select>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                  {filteredGrades.length === 0 ? (
                    <div className="p-8 text-center text-sm text-slate-500">
                      Nenhuma nota lançada para este filtro ainda.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                            <th className="py-3 px-4">Aluno (RA)</th>
                            <th className="py-3 px-3">Bimestre</th>
                            <th className="py-3 px-3">Disciplina</th>
                            <th className="py-3 px-3 text-right">Nota</th>
                            <th className="py-3 px-3 text-right">Frequência</th>
                            <th className="py-3 px-4">Observação do Professor</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredGrades.map((gr) => (
                            <tr key={gr.id}>
                              <td className="py-3 px-4">
                                <div className="font-semibold text-slate-900">{gr.student_name}</div>
                                <div className="text-xs font-mono text-slate-500">
                                  RA {gr.student_ra} · {gr.class_name}
                                </div>
                              </td>
                              <td className="py-3 px-3 text-xs font-medium text-slate-700">{gr.bimester}</td>
                              <td className="py-3 px-3 text-xs font-semibold text-[#1A2E6C]">{gr.subject}</td>
                              <td className="py-3 px-3 text-right font-mono font-bold tabular-nums">
                                <span
                                  className={
                                    gr.score >= 7
                                      ? 'text-emerald-700'
                                      : gr.score >= 5
                                        ? 'text-amber-700'
                                        : 'text-red-700'
                                  }
                                >
                                  {gr.score.toFixed(1)}
                                </span>
                              </td>
                              <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-700">
                                {gr.attendance_percent}%
                              </td>
                              <td className="py-3 px-4 text-xs text-slate-600">{gr.teacher_comment || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB: LIVROS DA ESCOLA */}
            {activeTab === 'livros' && (
              <div className="space-y-6">
                <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display font-bold text-lg text-slate-900">
                      Biblioteca Digital Escolar SENEI
                    </h2>
                    <p className="text-xs text-slate-500">
                      Livros paradidáticos, literatura infantil e guias de apoio liberados para leitura online.
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs font-semibold">
                    {['Todos', 'Educação Infantil', 'Ensino Fundamental I'].map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setBookStageFilter(st)}
                        className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap ${
                          bookStageFilter === st ? 'bg-[#0052CC] text-white' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {filteredBooks.map((book) => (
                    <div
                      key={book.id}
                      className="bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col justify-between hover:border-[#0052CC] transition-colors"
                    >
                      <div>
                        <div className="h-3 w-full" style={{ backgroundColor: book.cover_color }} />
                        <div className="p-5 space-y-2.5">
                          <div className="text-[11px] font-semibold text-[#5B21B6]">
                            {book.category} · {book.age_range}
                          </div>
                          <h3 className="font-display font-bold text-lg text-slate-900 leading-snug">{book.title}</h3>
                          <div className="text-xs font-medium text-slate-500">
                            {book.author} · {book.stage}
                          </div>
                          <p className="text-xs text-slate-600 leading-relaxed">{book.summary}</p>
                        </div>
                      </div>
                      <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/60 flex items-center justify-between">
                        <span className="text-xs font-mono text-slate-500">
                          {book.chapters.length} capítulo(s)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveBook(book);
                            setActiveChapterIndex(0);
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-xs font-semibold"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>Ler Livro</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB: DOCUMENTOS E SECRETARIA (PARENTS ONLY) */}
            {activeTab === 'documentos' && isGuardian && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 space-y-4 h-fit">
                  <div>
                    <p className="text-xs font-semibold text-[#5B21B6]">SECRETARIA DIGITAL DA FAMÍLIA</p>
                    <h2 className="font-display font-bold text-lg text-slate-900 mt-0.5">
                      Solicitar Documento ou Serviço
                    </h2>
                    <p className="text-xs text-slate-600 mt-1">
                      Peça declarações, histórico escolar, comprovantes de IR ou atualização cadastral sem precisar ir presencialmente.
                    </p>
                  </div>

                  <form onSubmit={handleRequestDocument} className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Aluno Vinculado *</label>
                      <select
                        required
                        value={docStudentId}
                        onChange={(e) => setDocStudentId(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        {data.students.map((st) => (
                          <option key={st.id} value={String(st.id)}>
                            {st.full_name} (RA {st.ra_code})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Tipo de Documento / Serviço *</label>
                      <select
                        value={docType}
                        onChange={(e) => setDocType(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        {DOC_TYPES.map((dt) => (
                          <option key={dt} value={dt}>
                            {dt}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Observações (opcional)</label>
                      <textarea
                        rows={3}
                        value={docNotes}
                        onChange={(e) => setDocNotes(e.target.value)}
                        placeholder="Ex.: Finalidade, CPF para constar na declaração ou horário de retirada..."
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={submittingDoc}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-sm font-semibold disabled:opacity-60"
                    >
                      <Plus className="w-4 h-4" />
                      <span>{submittingDoc ? 'Enviando...' : 'Enviar Solicitação à Secretaria'}</span>
                    </button>
                  </form>
                </div>

                <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200">
                    <h3 className="font-display font-bold text-base text-slate-900">
                      Documentos Emitidos e Solicitações
                    </h3>
                  </div>

                  {data.documents.length === 0 ? (
                    <div className="p-8 text-center text-sm text-slate-500">
                      Nenhuma solicitação de documento registrada até o momento.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {data.documents.map((doc) => (
                        <div key={doc.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-bold text-[#1A2E6C]">{doc.issued_code}</span>
                              <span className="font-semibold text-slate-900 text-sm">{doc.doc_type}</span>
                              <span
                                className={`text-xs font-bold ${
                                  doc.status === 'Disponível'
                                    ? 'text-emerald-700'
                                    : doc.status === 'Em Preparo'
                                      ? 'text-amber-700'
                                      : 'text-[#0052CC]'
                                }`}
                              >
                                · {doc.status}
                              </span>
                            </div>
                            <div className="text-xs text-slate-500">
                              Aluno: {doc.student_name} (RA {doc.student_ra}) · Solicitado em {formatDateTimeBR(doc.created_at)}
                            </div>
                            {doc.notes && <p className="text-xs text-slate-600 mt-1">{doc.notes}</p>}
                          </div>

                          {doc.status === 'Disponível' && (
                            <button
                              type="button"
                              onClick={() => setPrintDoc(doc)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>Visualizar / Imprimir</span>
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB: FICHA ESCOLAR */}
            {activeTab === 'academico' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {data.students.map((st) => (
                  <div key={st.id} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                    <div className="flex items-center gap-4">
                      <SafeImage
                        src={st.photo_url}
                        alt={st.full_name}
                        className="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0"
                      />
                      <div>
                        <h3 className="font-display font-bold text-lg text-slate-900">{st.full_name}</h3>
                        <div className="text-xs font-mono font-semibold text-[#0052CC]">RA {st.ra_code}</div>
                        <div className="text-xs font-semibold text-emerald-700 mt-0.5">
                          Matrícula {st.enrollment_status}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100 text-xs">
                      <div>
                        <div className="text-slate-500">Turma</div>
                        <div className="font-semibold text-slate-900">{st.class_name || 'Sem turma'}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">Período</div>
                        <div className="font-semibold text-slate-900">{st.period}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">Docente Regente</div>
                        <div className="font-semibold text-slate-900">{st.teacher_name || '—'}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">Sala / Nascimento</div>
                        <div className="font-semibold text-slate-900">
                          {st.room || '—'} · {formatDateBR(st.birth_date)}
                        </div>
                      </div>
                    </div>

                    {st.documents_notes && (
                      <div className="pt-3 border-t border-slate-100 text-xs">
                        <div className="text-slate-500 font-semibold">Documentação Registrada</div>
                        <p className="text-slate-700 mt-0.5">{st.documents_notes}</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* TAB: CRACHÁS */}
            {activeTab === 'crachas' && (
              <div className="space-y-6">
                <div className="flex justify-end no-print">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1A2E6C] text-white text-xs font-semibold"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Imprimir Crachás / Salvar PDF</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {data.students.map((st) => (
                    <div
                      key={st.id}
                      className="w-full max-w-[340px] mx-auto rounded-2xl border-2 border-slate-300 overflow-hidden bg-white shadow-sm"
                    >
                      <div className="bg-[#1A2E6C] text-white px-4 py-3 flex items-center justify-between">
                        <span className="font-display font-bold text-sm">SENEI</span>
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-white/15">ALUNO</span>
                      </div>
                      <div className="p-5 flex flex-col items-center text-center">
                        <SafeImage
                          src={st.photo_url}
                          alt={st.full_name}
                          className="w-24 h-24 rounded-2xl object-cover border border-slate-200"
                        />
                        <h4 className="font-display font-bold text-lg text-slate-900 mt-3">{st.full_name}</h4>
                        <div className="text-xs font-semibold text-[#0052CC]">
                          {st.class_name} · {st.period}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 mt-0.5">RA {st.ra_code}</div>
                        <div className="mt-4 p-2 rounded-xl border border-slate-200 bg-slate-50">
                          <QrCodeImg value={st.badge_code} size={108} />
                        </div>
                        <div className="mt-2 font-mono text-[11px] font-semibold text-slate-700">{st.badge_code}</div>
                      </div>
                    </div>
                  ))}

                  {data.guardian && (
                    <div className="w-full max-w-[340px] mx-auto rounded-2xl border-2 border-slate-300 overflow-hidden bg-white shadow-sm">
                      <div className="bg-[#5B21B6] text-white px-4 py-3 flex items-center justify-between">
                        <span className="font-display font-bold text-sm">SENEI</span>
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-white/15">
                          RESPONSÁVEL
                        </span>
                      </div>
                      <div className="p-5 flex flex-col items-center text-center">
                        <SafeImage
                          src={data.guardian.photo_url}
                          alt={data.guardian.full_name}
                          className="w-24 h-24 rounded-2xl object-cover border border-slate-200"
                        />
                        <h4 className="font-display font-bold text-lg text-slate-900 mt-3">{data.guardian.full_name}</h4>
                        <div className="text-[11px] font-mono font-semibold text-[#5B21B6]">
                          Cód. Responsável: {data.guardian.guardian_code}
                        </div>
                        <div className="text-xs text-slate-600 mt-1">
                          Responsável por: {data.students.map((s) => `${s.full_name.split(' ')[0]} (RA ${s.ra_code})`).join(', ')}
                        </div>
                        <div className="mt-4 p-2 rounded-xl border border-slate-200 bg-slate-50">
                          <QrCodeImg value={data.guardian.badge_code} size={108} />
                        </div>
                        <div className="mt-2 font-mono text-[11px] font-semibold text-slate-700">
                          {data.guardian.badge_code}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB: MENSALIDADES */}
            {activeTab === 'financeiro' && isGuardian && (
              <div className="space-y-6">
                {/* Action Toolbar */}
                <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <h3 className="font-display font-bold text-base text-slate-900">
                      Resumo Financeiro, Histórico de Matrícula e Pagamentos
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Data de referência atual:{' '}
                      <strong className="font-mono">{formatDateBR(data.current_date || new Date().toISOString().slice(0, 10))}</strong>
                      {' · '}Consulte parcelas desde a matrícula, histórico de dívidas, quite pendências ou pague meses adiantados.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {financialTotals.overdueCount > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPayModal({
                            mode: 'all_overdue',
                            title: 'Quitar Toda a Dívida em Atraso',
                            subtitle: `${financialTotals.overdueCount} parcela(s) vencida(s) de todos os alunos vinculados`,
                            totalCents: financialTotals.overdueCents,
                            count: financialTotals.overdueCount,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                      >
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Quitar Dívida ({formatCurrency(financialTotals.overdueCents)})</span>
                      </button>
                    )}
                    {financialTotals.openCount > financialTotals.overdueCount && (
                      <button
                        type="button"
                        onClick={() =>
                          setPayModal({
                            mode: 'all_open',
                            title: 'Quitar Todas as Parcelas em Aberto',
                            subtitle: `${financialTotals.openCount} parcela(s) pendente(s)/atrasada(s)`,
                            totalCents: financialTotals.openCents,
                            count: financialTotals.openCount,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Quitar Tudo ({formatCurrency(financialTotals.openCents)})</span>
                      </button>
                    )}
                    {data.students.some((s) => s.enrollment_status === 'Ativo') && (
                      <button
                        type="button"
                        onClick={() => {
                          const firstActive = data.students.find((s) => s.enrollment_status === 'Ativo') || data.students[0];
                          if (firstActive) setAdvanceStudentId(String(firstActive.id));
                          setAdvanceMonthsCount(1);
                          setAdvanceModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-xs font-semibold"
                      >
                        <FastForward className="w-3.5 h-3.5" />
                        <span>Pagar Adiantado</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Enrollment vs Current Date Summaries per Student */}
                {financialSummaries.length > 0 && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {financialSummaries.map((sum) => (
                      <div key={sum.student_id} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="font-display font-bold text-base text-slate-900">{sum.student_name}</div>
                            <div className="text-xs text-slate-500">
                              RA <span className="font-mono">{sum.student_ra}</span> · {sum.class_name || 'Sem turma'} · Mensalidade:{' '}
                              <span className="font-mono font-semibold text-slate-700">
                                {formatCurrency(sum.monthly_fee_cents)}
                              </span>
                            </div>
                          </div>
                          <span
                            className={`px-2.5 py-1 rounded-md text-[11px] font-bold border ${
                              sum.overdue_count > 0
                                ? 'bg-red-50 border-red-200 text-red-700'
                                : sum.had_debt_ever
                                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                                  : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            }`}
                          >
                            {sum.debt_status_label}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                            <div className="text-[11px] text-slate-500 flex items-center gap-1">
                              <Calendar className="w-3 h-3" />
                              <span>Matrícula → Hoje</span>
                            </div>
                            <div className="font-mono font-semibold text-slate-900 mt-0.5 text-[11px]">
                              {formatDateBR(sum.enrollment_date)}
                            </div>
                            <div className="font-mono text-slate-500 text-[11px]">
                              até {formatDateBR(sum.current_date)}
                            </div>
                          </div>

                          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                            <div className="text-[11px] text-slate-500">Parcelas no Período</div>
                            <div className="font-mono font-bold text-base text-[#1A2E6C] mt-0.5 tabular-nums">
                              {sum.expected_installments_since_enrollment}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {sum.generated_count} lançada(s) no total
                            </div>
                          </div>

                          <div className="p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200">
                            <div className="text-[11px] text-emerald-800">Pagas</div>
                            <div className="font-mono font-bold text-base text-emerald-700 mt-0.5 tabular-nums">
                              {sum.paid_count}
                            </div>
                            <div className="text-[11px] text-emerald-700">
                              {sum.advance_paid_count > 0
                                ? `${sum.advance_paid_count} adiantada(s)`
                                : formatCurrency(sum.total_paid_cents)}
                            </div>
                          </div>

                          <div
                            className={`p-2.5 rounded-lg border ${
                              sum.overdue_count > 0
                                ? 'bg-red-50/80 border-red-200'
                                : 'bg-slate-50 border-slate-200'
                            }`}
                          >
                            <div className={`text-[11px] ${sum.overdue_count > 0 ? 'text-red-800' : 'text-slate-500'}`}>
                              Em Atraso / Aberto
                            </div>
                            <div
                              className={`font-mono font-bold text-base mt-0.5 tabular-nums ${
                                sum.overdue_count > 0 ? 'text-red-700' : 'text-slate-800'
                              }`}
                            >
                              {sum.overdue_count} / {sum.pending_count}
                            </div>
                            <div className={`text-[11px] font-mono ${sum.overdue_count > 0 ? 'text-red-700' : 'text-slate-500'}`}>
                              {formatCurrency(sum.overdue_cents + sum.pending_cents)}
                            </div>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="text-slate-600">
                            {sum.had_debt_ever ? (
                              sum.overdue_count > 0 ? (
                                <span className="text-red-700 font-medium">
                                  Consta dívida ativa de {formatCurrency(sum.overdue_cents)} ({sum.overdue_count} parcela(s)).
                                </span>
                              ) : (
                                <span className="text-amber-800 font-medium">
                                  Já houve atraso em {sum.paid_late_count} parcela(s), todas atualmente quitadas.
                                </span>
                              )
                            ) : (
                              <span className="text-emerald-700 font-medium">
                                Nenhuma dívida ou atraso registrado desde a matrícula.
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            {sum.overdue_count > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPayModal({
                                    mode: 'all_overdue',
                                    studentId: sum.student_id,
                                    title: `Quitar Dívida — ${sum.student_name}`,
                                    subtitle: `${sum.overdue_count} parcela(s) vencida(s)`,
                                    totalCents: sum.overdue_cents,
                                    count: sum.overdue_count,
                                  })
                                }
                                className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white font-semibold text-[11px]"
                              >
                                Quitar Dívida
                              </button>
                            )}
                            {sum.enrollment_status === 'Ativo' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setAdvanceStudentId(String(sum.student_id));
                                  setAdvanceMonthsCount(1);
                                  setAdvanceModalOpen(true);
                                }}
                                className="px-2.5 py-1 rounded-md border border-[#0052CC] text-[#0052CC] hover:bg-sky-50 font-semibold text-[11px]"
                              >
                                Adiantar Meses
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Tuitions Table */}
                <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                        <th className="py-3 px-4">Aluno</th>
                        <th className="py-3 px-3">Competência / Descrição</th>
                        <th className="py-3 px-3">Vencimento</th>
                        <th className="py-3 px-3 text-right">Valor</th>
                        <th className="py-3 px-3">Situação</th>
                        <th className="py-3 px-4 text-right">Ações / Recibo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.tuitions.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-slate-500 text-sm">
                            Nenhuma mensalidade lançada até o momento.
                          </td>
                        </tr>
                      ) : (
                        data.tuitions.map((t) => {
                          const currentYM = (data.current_date || new Date().toISOString().slice(0, 10)).slice(0, 7);
                          const isAdvance = t.status === 'Pago' && t.reference_month > currentYM;
                          const wasPaidLate =
                            t.status === 'Pago' &&
                            ((t.paid_at && t.paid_at.slice(0, 10) > t.due_date) ||
                              t.fine_cents > 0 ||
                              t.interest_cents > 0);
                          return (
                            <tr key={t.id}>
                              <td className="py-3 px-4 font-medium text-slate-900">{t.student_name}</td>
                              <td className="py-3 px-3 text-xs text-slate-600">
                                <div className="font-medium text-slate-800">{t.description}</div>
                                <div className="font-mono text-[11px] text-slate-400">{t.reference_month}</div>
                              </td>
                              <td className="py-3 px-3 font-mono text-xs tabular-nums">{formatDateBR(t.due_date)}</td>
                              <td className="py-3 px-3 text-right font-mono font-bold tabular-nums">
                                <div>{formatCurrency(t.total_amount_cents)}</div>
                                {t.fine_cents + t.interest_cents > 0 && (
                                  <div className="text-[11px] font-normal text-red-600">
                                    +{formatCurrency(t.fine_cents + t.interest_cents)} enc.
                                  </div>
                                )}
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
                                {isAdvance && (
                                  <div className="text-[10px] font-semibold text-[#0052CC]">Adiantada</div>
                                )}
                                {!isAdvance && wasPaidLate && (
                                  <div className="text-[10px] font-normal text-amber-700">Quitada c/ atraso</div>
                                )}
                              </td>
                              <td className="py-3 px-4 text-right">
                                {t.status === 'Pago' && (
                                  <button
                                    type="button"
                                    onClick={() => setReceiptTarget(t)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 text-xs font-semibold hover:bg-slate-50"
                                  >
                                    <Receipt className="w-3.5 h-3.5" />
                                    <span>Ver Recibo</span>
                                  </button>
                                )}
                                {(t.status === 'Pendente' || t.status === 'Atrasado') && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPayModal({
                                        mode: 'selected',
                                        tuition: t,
                                        title: `Quitar Mensalidade (${t.reference_month})`,
                                        subtitle: `${t.student_name} · ${t.description} · Venc. ${formatDateBR(t.due_date)}`,
                                        totalCents: t.total_amount_cents,
                                        count: 1,
                                      })
                                    }
                                    className={`inline-flex items-center gap-1 px-3 py-1 rounded-md text-white text-xs font-semibold ${
                                      t.status === 'Atrasado'
                                        ? 'bg-red-600 hover:bg-red-700'
                                        : 'bg-emerald-600 hover:bg-emerald-700'
                                    }`}
                                  >
                                    <CreditCard className="w-3.5 h-3.5" />
                                    <span>Quitar</span>
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB: ENTRADAS E SAÍDAS */}
            {activeTab === 'acessos' && (
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-500">
                      <th className="py-3 px-4">Data / Hora</th>
                      <th className="py-3 px-3">Aluno</th>
                      <th className="py-3 px-3">Evento</th>
                      <th className="py-3 px-3">Acompanhante</th>
                      <th className="py-3 px-4 text-right">Status / Portaria</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.access_logs.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-slate-500">
                          Nenhum registro de entrada ou saída ainda.
                        </td>
                      </tr>
                    ) : (
                      data.access_logs.map((log) => (
                        <tr key={log.id}>
                          <td className="py-3 px-4 font-mono tabular-nums">{formatDateTimeBR(log.recorded_at)}</td>
                          <td className="py-3 px-3 font-semibold text-slate-900">{log.student_name}</td>
                          <td className="py-3 px-3 font-medium">{log.event_type}</td>
                          <td className="py-3 px-3 text-slate-600">{log.guardian_name || '—'}</td>
                          <td className="py-3 px-4 text-right">
                            <span
                              className={
                                log.authorization_status === 'Autorizado'
                                  ? 'text-emerald-700 font-bold'
                                  : 'text-red-700 font-bold'
                              }
                            >
                              {log.authorization_status}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </main>

      {/* INTERACTIVE BOOK READER MODAL */}
      {activeBook && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden my-8">
            <div
              className="px-6 py-4 text-white flex items-center justify-between"
              style={{ backgroundColor: activeBook.cover_color }}
            >
              <div>
                <h3 className="font-display font-bold text-base sm:text-lg">{activeBook.title}</h3>
                <p className="text-xs text-white/85">
                  {activeBook.author} · {activeBook.category} ({activeBook.age_range})
                </p>
              </div>
              <button type="button" onClick={() => setActiveBook(null)} className="p-1.5 rounded-lg hover:bg-white/15">
                <X className="w-5 h-5" />
              </button>
            </div>

            {activeBook.chapters.length > 0 ? (
              <div className="p-6 space-y-5">
                <div className="flex flex-wrap items-center gap-1.5 pb-3 border-b border-slate-100">
                  {activeBook.chapters.map((ch, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setActiveChapterIndex(idx)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        activeChapterIndex === idx
                          ? 'bg-[#1A2E6C] text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      Cap. {idx + 1}
                    </button>
                  ))}
                </div>

                <div className="space-y-3 min-h-[180px]">
                  <h4 className="font-display font-bold text-lg text-slate-900">
                    {activeBook.chapters[activeChapterIndex]?.title}
                  </h4>
                  <p className="text-base text-slate-700 leading-relaxed">
                    {activeBook.chapters[activeChapterIndex]?.text}
                  </p>
                </div>

                <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs">
                  <button
                    type="button"
                    disabled={activeChapterIndex === 0}
                    onClick={() => setActiveChapterIndex((i) => Math.max(0, i - 1))}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 font-semibold disabled:opacity-40"
                  >
                    Capítulo Anterior
                  </button>
                  <span className="font-mono text-slate-500">
                    {activeChapterIndex + 1} / {activeBook.chapters.length}
                  </span>
                  <button
                    type="button"
                    disabled={activeChapterIndex >= activeBook.chapters.length - 1}
                    onClick={() =>
                      setActiveChapterIndex((i) => Math.min(activeBook.chapters.length - 1, i + 1))
                    }
                    className="px-3.5 py-2 rounded-lg bg-[#0052CC] text-white font-semibold disabled:opacity-40"
                  >
                    Próximo Capítulo
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-8 text-center text-sm text-slate-500">
                Este livro ainda não possui capítulos digitais publicados.
              </div>
            )}
          </div>
        </div>
      )}

      {/* OFFICIAL SECRETARY DOCUMENT PRINT MODAL */}
      {printDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2.5">
                <img src="/assets/aistudio/Logo_SENEI_64ccf91d.png" alt="SENEI" className="h-8 w-auto" />
                <div>
                  <div className="font-display font-bold text-sm text-[#1A2E6C]">SENEI — Secretaria Escolar</div>
                  <div className="text-[11px] font-mono text-slate-500">Protocolo {printDoc.issued_code}</div>
                </div>
              </div>
              <button type="button" onClick={() => setPrintDoc(null)} className="no-print">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-sm text-slate-700 leading-relaxed">
              <h4 className="font-display font-bold text-base text-slate-900">{printDoc.doc_type}</h4>
              <p>
                Declaramos para os devidos fins que o(a) aluno(a) <strong>{printDoc.student_name}</strong> (Registro de Matrícula{' '}
                <strong className="font-mono">{printDoc.student_ra}</strong>), regularmente matriculado(a) na turma{' '}
                <strong>{printDoc.class_name || 'SENEI 2026'}</strong>, encontra-se com situação regular junto à Secretaria Escolar do SENEI (Serviço Nacional de Educação Infantil).
              </p>
              {printDoc.notes && (
                <p className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">{printDoc.notes}</p>
              )}
              <div className="pt-3 text-xs text-slate-500">
                Documento emitido digitalmente em {formatDateTimeBR(printDoc.updated_at)} · Código de verificação{' '}
                <span className="font-mono font-semibold">{printDoc.issued_code}</span>
              </div>
            </div>

            <div className="flex justify-end gap-2 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1A2E6C] text-white text-xs font-semibold"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Imprimir / Salvar PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RECEIPT MODAL */}
      {receiptTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="font-display font-bold text-slate-900">Recibo {receiptTarget.receipt_number}</div>
              <button type="button" onClick={() => setReceiptTarget(null)} className="no-print">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-700">
              Pagamento confirmado de <strong>{formatCurrency(receiptTarget.total_amount_cents)}</strong> referente a{' '}
              <strong>{receiptTarget.description}</strong> ({receiptTarget.student_name}) em{' '}
              {formatDateTimeBR(receiptTarget.paid_at)} via {receiptTarget.payment_method}.
            </p>
            <div className="flex justify-end gap-2 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 rounded-lg bg-[#1A2E6C] text-white text-xs font-semibold"
              >
                Imprimir PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CHANGE PASSWORD MODAL */}
      {passwordModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="bg-[#1A2E6C] px-6 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-sky-200" />
                <h3 className="font-display font-bold text-base">Alterar Minha Senha</h3>
              </div>
              <button
                type="button"
                onClick={() => setPasswordModalOpen(false)}
                className="p-1 rounded hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleChangePassword} className="p-6 space-y-4">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                Conta: <strong className="text-slate-900">{user.full_name}</strong> · Login:{' '}
                <span className="font-mono font-semibold text-[#5B21B6]">{user.login}</span>
              </div>

              {passwordError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">
                  {passwordError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Senha Atual *</label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nova Senha *</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  placeholder="Mínimo 6 caracteres"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Confirmar Nova Senha *</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPasswordModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingPassword}
                  className="px-4 py-2 rounded-lg bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-xs font-semibold disabled:opacity-60"
                >
                  {savingPassword ? 'Salvando...' : 'Atualizar Senha'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PORTAL DEBT PAYOFF MODAL */}
      {payModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="bg-[#1A2E6C] px-6 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-sky-200" />
                <h3 className="font-display font-bold text-base">{payModal.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setPayModal(null)}
                className="p-1 rounded hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmPortalPay} className="p-6 space-y-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1 text-sm">
                <div className="text-xs text-slate-600">{payModal.subtitle}</div>
                <div className="text-xs text-slate-500">Parcelas incluídas: {payModal.count}</div>
                <div className="text-xl font-mono font-bold text-[#1A2E6C] pt-1 tabular-nums">
                  Total: {formatCurrency(payModal.totalCents)}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Forma de Pagamento</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as 'PIX' | 'Cartão' | 'Boleto')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="PIX">PIX (Baixa imediata)</option>
                  <option value="Cartão">Cartão de Crédito / Débito</option>
                  <option value="Boleto">Boleto Bancário</option>
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPayModal(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={payingTuition}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-60"
                >
                  {payingTuition ? 'Processando...' : 'Confirmar Quitação'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PORTAL ADVANCE PAYMENT MODAL */}
      {advanceModalOpen && data && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="bg-[#0052CC] px-6 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FastForward className="w-4 h-4 text-sky-100" />
                <h3 className="font-display font-bold text-base">Pagar Mensalidades Adiantadas</h3>
              </div>
              <button
                type="button"
                onClick={() => setAdvanceModalOpen(false)}
                className="p-1 rounded hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmAdvancePay} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Aluno</label>
                <select
                  value={advanceStudentId}
                  onChange={(e) => setAdvanceStudentId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {data.students
                    .filter((s) => s.enrollment_status === 'Ativo')
                    .map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.full_name} (RA {s.ra_code})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Quantidade de Meses Adiantados
                </label>
                <div className="grid grid-cols-5 gap-2">
                  {[1, 2, 3, 6, 12].map((qty) => (
                    <button
                      key={qty}
                      type="button"
                      onClick={() => setAdvanceMonthsCount(qty)}
                      className={`py-2 rounded-lg border text-xs font-bold transition-colors ${
                        advanceMonthsCount === qty
                          ? 'bg-[#0052CC] border-[#0052CC] text-white'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {qty} {qty === 1 ? 'mês' : 'meses'}
                    </button>
                  ))}
                </div>
              </div>

              {selectedAdvanceSummary && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Valor da mensalidade da turma:</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {formatCurrency(selectedAdvanceSummary.monthly_fee_cents)}
                    </span>
                  </div>
                  <div className="text-slate-600">
                    Competências a quitar:{' '}
                    <span className="font-mono font-semibold text-[#1A2E6C]">
                      {advancePreviewMonths.join(', ')}
                    </span>
                  </div>
                  <div className="pt-1.5 border-t border-slate-200 flex items-center justify-between text-sm font-bold text-[#1A2E6C]">
                    <span>Total do Adiantamento:</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(selectedAdvanceSummary.monthly_fee_cents * advanceMonthsCount)}
                    </span>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Forma de Pagamento</label>
                <select
                  value={advanceMethod}
                  onChange={(e) => setAdvanceMethod(e.target.value as 'PIX' | 'Cartão' | 'Boleto')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="PIX">PIX (Baixa imediata)</option>
                  <option value="Cartão">Cartão de Crédito / Débito</option>
                  <option value="Boleto">Boleto Bancário</option>
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAdvanceModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={payingAdvance || !selectedAdvanceSummary}
                  className="px-4 py-2 rounded-lg bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-xs font-semibold disabled:opacity-60"
                >
                  {payingAdvance ? 'Confirmando...' : 'Confirmar Adiantamento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
