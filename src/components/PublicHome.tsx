import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Bell,
  BookOpen,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  GraduationCap,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Phone,
  PlayCircle,
  Search,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../utils/api';
import { formatCurrency, formatDateBR, formatDateTimeBR } from '../utils/formatters';
import type { EnrollmentNotification, PreEnrollment, SchoolPeriod, StaffUser } from '../types';
import type { AuthRoleHint } from './AuthModal';
import { SafeImage } from './SafeImage';
import { QrCodeImg } from './QrCodeImg';

type PortalKey = 'educacional' | 'financeiro' | 'secretaria' | 'online';
type InfoModalKey = 'fale' | 'trabalhe' | 'ouvidoria' | 'privacidade' | 'lgpd' | null;

interface PublicClassSummary {
  id: number;
  name: string;
  stage: string;
  age_range: string;
  period: SchoolPeriod;
  monthly_fee_cents: number;
  capacity: number;
  student_count: number;
  reserved_count?: number;
  available_seats?: number;
}

interface PublicInfo {
  school_name: string;
  legal_name: string;
  phone: string;
  email: string;
  address: string;
  academic_year: string;
  lgpd_dpo_name: string;
  lgpd_dpo_email: string;
  classes: PublicClassSummary[];
}

interface TrackedEnrollmentPayload {
  enrollment: PreEnrollment & {
    assigned_class_stage?: string | null;
    assigned_class_period?: string | null;
    student_badge_code?: string | null;
    guardian_badge_code?: string | null;
  };
  notifications: EnrollmentNotification[];
  enrollment_token: string;
  guardianAccountCreated?: boolean;
}

interface PublicHomeProps {
  currentUser: StaffUser | null;
  onOpenAuth: (role?: AuthRoleHint, desiredFamilyTab?: string) => void;
  onEnterAdmin: (initialTab?: string) => void;
}

const ONLINE_MODULES = [
  {
    id: 'alfabetizacao',
    age: '4 a 6 anos · Educação Infantil e 1º Ano',
    title: 'Oficina de Leitura e Letramento Lúdico',
    duration: '12 atividades interativas',
    summary: 'Jogos fonéticos, contação de histórias ilustradas e reconhecimento de sílabas para os primeiros anos.',
    activityPrompt: 'Desafio do dia: Quantas sílabas tem a palavra "ESCOLA"?',
    options: ['2 sílabas', '3 sílabas (ES-CO-LA)', '4 sílabas'],
    correctIndex: 1,
  },
  {
    id: 'matematica',
    age: '7 a 8 anos · 2º e 3º Ano Fundamental',
    title: 'Matemática Visual e Raciocínio Lógico',
    duration: '16 desafios guiados',
    summary: 'Operações com material dourado digital, sequências numéricas, geometria básica e resolução de problemas.',
    activityPrompt: 'Se uma turma tem 18 alunos e 5 estão na biblioteca, quantos permaneceram na sala?',
    options: ['12 alunos', '13 alunos', '14 alunos'],
    correctIndex: 1,
  },
  {
    id: 'ciencias',
    age: '9 a 10 anos · 4º e 5º Ano Fundamental',
    title: 'Laboratório de Ciências e Meio Ambiente',
    duration: '10 roteiros práticos',
    summary: 'Ciclo da água, ecossistemas brasileiros, energia limpa e experimentação científica segura em sala.',
    activityPrompt: 'Qual etapa transforma o vapor de água das nuvens em chuva?',
    options: ['Evaporação', 'Condensação e Precipitação', 'Filtração'],
    correctIndex: 1,
  },
];

export function PublicHome({ currentUser, onOpenAuth, onEnterAdmin }: PublicHomeProps) {
  const [info, setInfo] = useState<PublicInfo | null>(null);
  const [activePortal, setActivePortal] = useState<PortalKey>('educacional');
  const [activeInfoModal, setActiveInfoModal] = useState<InfoModalKey>(null);

  // Online activity interactive state
  const [selectedModuleId, setSelectedModuleId] = useState<string>('alfabetizacao');
  const [selectedAnswer, setSelectedAnswer] = useState<number | null>(null);

  // Pre-enrollment form state
  const [secretaryTab, setSecretaryTab] = useState<'new' | 'track'>('new');
  const [studentName, setStudentName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [intendedStage, setIntendedStage] = useState('Educação Infantil (4 a 5 anos)');
  const [intendedPeriod, setIntendedPeriod] = useState<SchoolPeriod>('Manhã');
  const [preferredClassId, setPreferredClassId] = useState<string>('');
  const [guardianName, setGuardianName] = useState('');
  const [guardianCpf, setGuardianCpf] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [guardianEmail, setGuardianEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [preSubmitting, setPreSubmitting] = useState(false);
  const [preResult, setPreResult] = useState<{
    ok: boolean;
    text: string;
    protocol_code?: string;
    email?: string;
    has_vacancy?: boolean;
  } | null>(null);

  // Tracking & payment state
  const [trackProtocol, setTrackProtocol] = useState('');
  const [trackEmail, setTrackEmail] = useState('');
  const [tracking, setTracking] = useState(false);
  const [trackError, setTrackError] = useState('');
  const [tracked, setTracked] = useState<TrackedEnrollmentPayload | null>(null);
  const [payMethod, setPayMethod] = useState<'PIX' | 'Cartão' | 'Boleto'>('PIX');
  const [portalPassword, setPortalPassword] = useState('');
  const [portalPasswordConfirm, setPortalPasswordConfirm] = useState('');
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState('');
  const [paySuccessNote, setPaySuccessNote] = useState('');

  function refreshPublicInfo() {
    apiRequest<PublicInfo>('/api/public/info')
      .then(setInfo)
      .catch(() => {
        // Silent fallback handled in UI
      });
  }

  useEffect(() => {
    refreshPublicInfo();
  }, []);

  function openPortal(portal: PortalKey) {
    setActivePortal(portal);
    const el = document.getElementById('portal-detail-panel');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  async function lookupEnrollment(protocolCode: string, email: string) {
    setTracking(true);
    setTrackError('');
    setPayError('');
    setPaySuccessNote('');
    try {
      const res = await apiRequest<TrackedEnrollmentPayload>('/api/public/pre-enrollments/lookup', {
        method: 'POST',
        body: JSON.stringify({
          protocol_code: protocolCode.trim(),
          guardian_email: email.trim(),
        }),
      });
      setTracked(res);
    } catch (err: unknown) {
      setTracked(null);
      setTrackError(err instanceof Error ? err.message : 'Erro ao consultar solicitação.');
    } finally {
      setTracking(false);
    }
  }

  async function handlePreEnroll(e: FormEvent) {
    e.preventDefault();
    setPreSubmitting(true);
    setPreResult(null);
    const submittedEmail = guardianEmail.trim();
    try {
      const res = await apiRequest<{
        id: number;
        protocol_code: string;
        status: string;
        has_vacancy: boolean;
        message: string;
      }>('/api/public/pre-enrollments', {
        method: 'POST',
        body: JSON.stringify({
          student_name: studentName,
          birth_date: birthDate,
          intended_stage: intendedStage,
          intended_period: intendedPeriod,
          preferred_class_id: preferredClassId ? Number(preferredClassId) : null,
          guardian_name: guardianName,
          guardian_cpf: guardianCpf,
          guardian_phone: guardianPhone,
          guardian_email: submittedEmail,
          notes,
        }),
      });
      setPreResult({
        ok: true,
        text: `Protocolo ${res.protocol_code} — ${res.message}`,
        protocol_code: res.protocol_code,
        email: submittedEmail,
        has_vacancy: res.has_vacancy,
      });
      setTrackProtocol(res.protocol_code);
      setTrackEmail(submittedEmail);
      setStudentName('');
      setBirthDate('');
      setGuardianName('');
      setGuardianCpf('');
      setGuardianPhone('');
      setGuardianEmail('');
      setPreferredClassId('');
      setNotes('');
      refreshPublicInfo();
    } catch (err: unknown) {
      setPreResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro ao enviar solicitação.',
      });
    } finally {
      setPreSubmitting(false);
    }
  }

  async function handleTrackSubmit(e: FormEvent) {
    e.preventDefault();
    await lookupEnrollment(trackProtocol, trackEmail);
  }

  async function handleConfirmEnrollmentPayment(e: FormEvent) {
    e.preventDefault();
    if (!tracked) return;
    setPayError('');
    if (portalPassword.length < 6) {
      setPayError('Crie uma senha de acesso com pelo menos 6 caracteres.');
      return;
    }
    if (portalPassword !== portalPasswordConfirm) {
      setPayError('A confirmação da senha não confere.');
      return;
    }
    setPaying(true);
    try {
      const res = await apiRequest<{
        enrollment: TrackedEnrollmentPayload['enrollment'];
        notifications: EnrollmentNotification[];
        guardianAccountCreated: boolean;
        receiptNumber: string;
      }>('/api/public/pre-enrollments/pay', {
        method: 'POST',
        body: JSON.stringify({
          enrollment_token: tracked.enrollment_token,
          protocol_code: tracked.enrollment.protocol_code,
          guardian_email: tracked.enrollment.guardian_email,
          payment_method: payMethod,
          portal_password: portalPassword,
        }),
      });
      setTracked({
        enrollment: res.enrollment,
        notifications: res.notifications,
        enrollment_token: tracked.enrollment_token,
        guardianAccountCreated: res.guardianAccountCreated,
      });
      setPortalPassword('');
      setPortalPasswordConfirm('');
      setPaySuccessNote(
        res.guardianAccountCreated
          ? `Pagamento confirmado (${res.receiptNumber})! Guarde o RA do aluno e o código do responsável abaixo para acessar os portais com a senha que você criou.`
          : `Pagamento confirmado (${res.receiptNumber})! O aluno recebeu o RA abaixo com a senha criada; seu acesso de responsável continua com sua senha anterior.`
      );
      refreshPublicInfo();
    } catch (err: unknown) {
      setPayError(err instanceof Error ? err.message : 'Erro ao confirmar pagamento.');
    } finally {
      setPaying(false);
    }
  }

  const activeLesson = ONLINE_MODULES.find((m) => m.id === selectedModuleId) || ONLINE_MODULES[0];

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 py-3.5 flex items-center justify-between gap-8">
          <a href="#top" className="flex items-center gap-3 whitespace-nowrap shrink-0">
            <img
              src="/assets/aistudio/Logo_SENEI_64ccf91d.png"
              alt="Logotipo oficial SENEI"
              className="h-10 w-auto object-contain"
            />
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a
              href="#portais"
              className="hover:text-[#1A2E6C] transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:border-[#1A2E6C]"
            >
              Portais
            </a>
            <a
              href="#ensino"
              className="hover:text-[#1A2E6C] transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:border-[#1A2E6C]"
            >
              Ensino
            </a>
            <button
              type="button"
              onClick={() => openPortal('secretaria')}
              className="hover:text-[#1A2E6C] transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:border-[#1A2E6C]"
            >
              Secretaria
            </button>
            <button
              type="button"
              onClick={() => setActiveInfoModal('lgpd')}
              className="hover:text-[#1A2E6C] transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:border-[#1A2E6C]"
            >
              LGPD
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {currentUser ? (
              <button
                type="button"
                onClick={() => onEnterAdmin('dashboard')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1A2E6C] hover:bg-[#0052CC] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <span>
                  {currentUser.user_type === 'guardian' || currentUser.user_type === 'student'
                    ? 'Meu Portal'
                    : 'Painel Gestor'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onOpenAuth('aluno', 'livros')}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#0052CC] text-[#0052CC] hover:bg-sky-50 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  <BookOpen className="w-4 h-4" />
                  <span>Sou Aluno</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('responsavel', 'notas')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  <Users className="w-4 h-4" />
                  <span>Sou Pai / Responsável</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('staff')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1A2E6C] hover:bg-[#0052CC] text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span className="hidden lg:inline">Equipe</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero / Reference Portal Hub ("SOU ALUNO SENEI") */}
      <main id="top" className="flex-1">
        <section id="portais" className="bg-gradient-to-b from-slate-50/70 via-white to-white pt-10 pb-14 border-b border-slate-100">
          <div className="max-w-7xl mx-auto px-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
              <div>
                <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight">
                  <span className="text-[#1A2E6C]">SOU ALUNO </span>
                  <span className="text-slate-950">SENEI</span>
                </h1>
                <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-2xl">
                  Serviço Nacional de Educação Infantil — Ensino Infantil e Fundamental I para crianças de 4 a 10 anos. Selecione um dos portais abaixo para acessar serviços acadêmicos, financeiros e digitais.
                </p>
              </div>
              <div className="text-xs font-medium text-slate-500 whitespace-nowrap shrink-0">
                Ano Letivo {info?.academic_year || '2026'} · Atendimento Integral e Regular
              </div>
            </div>

            {/* 4 Portal Cards matching the reference layout */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {/* 1. Portal Educacional */}
              <button
                type="button"
                onClick={() => openPortal('educacional')}
                className={`group text-center bg-white rounded-2xl px-6 py-9 border transition-all duration-200 flex flex-col items-center cursor-pointer ${
                  activePortal === 'educacional'
                    ? 'border-[#0052CC] shadow-[0_12px_32px_rgba(26,46,108,0.12)] -translate-y-0.5'
                    : 'border-slate-200/80 shadow-[0_4px_20px_rgba(15,23,42,0.05)] hover:border-[#1A2E6C]/40 hover:shadow-[0_10px_28px_rgba(26,46,108,0.10)] hover:-translate-y-0.5'
                }`}
              >
                <div className="w-24 h-24 rounded-full bg-white shadow-[0_4px_18px_rgba(15,23,42,0.08)] border border-slate-100 flex items-center justify-center mb-6 group-hover:scale-105 transition-transform">
                  <svg viewBox="0 0 64 64" className="w-12 h-12" fill="none" aria-hidden="true">
                    <rect x="11" y="15" width="42" height="27" rx="3" stroke="#1E293B" strokeWidth="2.4" fill="#F8FAFC" />
                    <path d="M7 44H57L53 49H11L7 44Z" fill="#1A2E6C" stroke="#1E293B" strokeWidth="2" strokeLinejoin="round" />
                    <path d="M32 21L41 25L32 29L23 25L32 21Z" fill="#0052CC" stroke="#1E293B" strokeWidth="1.6" />
                    <circle cx="32" cy="33" r="3.5" fill="#CBD5E1" stroke="#1E293B" strokeWidth="1.6" />
                    <path d="M26 39C26 36.8 28.7 35.5 32 35.5C35.3 35.5 38 36.8 38 39" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                </div>
                <h2 className="font-display text-base font-extrabold tracking-wide text-slate-900 leading-snug">
                  PORTAL
                  <br />
                  EDUCACIONAL
                </h2>
                <div className="w-12 h-[3px] bg-[#1A2E6C] mt-6 rounded-full transition-all group-hover:w-16 group-hover:bg-[#0052CC]" />
              </button>

              {/* 2. Portal Financeiro */}
              <button
                type="button"
                onClick={() => openPortal('financeiro')}
                className={`group text-center bg-white rounded-2xl px-6 py-9 border transition-all duration-200 flex flex-col items-center cursor-pointer ${
                  activePortal === 'financeiro'
                    ? 'border-[#0052CC] shadow-[0_12px_32px_rgba(26,46,108,0.12)] -translate-y-0.5'
                    : 'border-slate-200/80 shadow-[0_4px_20px_rgba(15,23,42,0.05)] hover:border-[#1A2E6C]/40 hover:shadow-[0_10px_28px_rgba(26,46,108,0.10)] hover:-translate-y-0.5'
                }`}
              >
                <div className="w-24 h-24 rounded-full bg-white shadow-[0_4px_18px_rgba(15,23,42,0.08)] border border-slate-100 flex items-center justify-center mb-6 group-hover:scale-105 transition-transform">
                  <svg viewBox="0 0 64 64" className="w-12 h-12" fill="none" aria-hidden="true">
                    <rect x="13" y="21" width="38" height="23" rx="2.5" fill="#CBD5E1" stroke="#1E293B" strokeWidth="2.3" />
                    <path d="M26 44V49M38 44V49M21 49H43" stroke="#1E293B" strokeWidth="2.3" strokeLinecap="round" />
                    <circle cx="32" cy="21" r="9.5" fill="#1A2E6C" stroke="#1E293B" strokeWidth="2" />
                    <text x="32" y="25" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="700" fontFamily="sans-serif">
                      $
                    </text>
                  </svg>
                </div>
                <h2 className="font-display text-base font-extrabold tracking-wide text-slate-900 leading-snug">
                  PORTAL
                  <br />
                  FINANCEIRO
                </h2>
                <div className="w-12 h-[3px] bg-[#1A2E6C] mt-6 rounded-full transition-all group-hover:w-16 group-hover:bg-[#0052CC]" />
              </button>

              {/* 3. Secretaria Digital */}
              <button
                type="button"
                onClick={() => openPortal('secretaria')}
                className={`group text-center bg-white rounded-2xl px-6 py-9 border transition-all duration-200 flex flex-col items-center cursor-pointer ${
                  activePortal === 'secretaria'
                    ? 'border-[#0052CC] shadow-[0_12px_32px_rgba(26,46,108,0.12)] -translate-y-0.5'
                    : 'border-slate-200/80 shadow-[0_4px_20px_rgba(15,23,42,0.05)] hover:border-[#1A2E6C]/40 hover:shadow-[0_10px_28px_rgba(26,46,108,0.10)] hover:-translate-y-0.5'
                }`}
              >
                <div className="w-24 h-24 rounded-full bg-white shadow-[0_4px_18px_rgba(15,23,42,0.08)] border border-slate-100 flex items-center justify-center mb-6 group-hover:scale-105 transition-transform">
                  <svg viewBox="0 0 64 64" className="w-12 h-12" fill="none" aria-hidden="true">
                    <rect x="16" y="13" width="18" height="12" rx="2" fill="#1A2E6C" stroke="#1E293B" strokeWidth="1.8" />
                    <rect x="30" y="19" width="18" height="12" rx="2" fill="#F8FAFC" stroke="#1E293B" strokeWidth="1.8" />
                    <path d="M34 24H44M34 27H41" stroke="#5B21B6" strokeWidth="1.8" strokeLinecap="round" />
                    <circle cx="21" cy="39" r="4" fill="#1A2E6C" stroke="#1E293B" strokeWidth="1.8" />
                    <path d="M14 49C14 45.7 17.1 44 21 44C24.9 44 28 45.7 28 49" fill="#CBD5E1" stroke="#1E293B" strokeWidth="1.8" />
                    <circle cx="43" cy="39" r="4" fill="#0052CC" stroke="#1E293B" strokeWidth="1.8" />
                    <path d="M36 49C36 45.7 39.1 44 43 44C46.9 44 50 45.7 50 49" fill="#CBD5E1" stroke="#1E293B" strokeWidth="1.8" />
                  </svg>
                </div>
                <h2 className="font-display text-base font-extrabold tracking-wide text-slate-900 leading-snug">
                  SECRETARIA
                  <br />
                  DIGITAL
                </h2>
                <div className="w-12 h-[3px] bg-[#1A2E6C] mt-6 rounded-full transition-all group-hover:w-16 group-hover:bg-[#0052CC]" />
              </button>

              {/* 4. Portal Educação Online */}
              <button
                type="button"
                onClick={() => openPortal('online')}
                className={`group text-center bg-white rounded-2xl px-6 py-9 border transition-all duration-200 flex flex-col items-center cursor-pointer ${
                  activePortal === 'online'
                    ? 'border-[#0052CC] shadow-[0_12px_32px_rgba(26,46,108,0.12)] -translate-y-0.5'
                    : 'border-slate-200/80 shadow-[0_4px_20px_rgba(15,23,42,0.05)] hover:border-[#1A2E6C]/40 hover:shadow-[0_10px_28px_rgba(26,46,108,0.10)] hover:-translate-y-0.5'
                }`}
              >
                <div className="w-24 h-24 rounded-full bg-white shadow-[0_4px_18px_rgba(15,23,42,0.08)] border border-slate-100 flex items-center justify-center mb-6 group-hover:scale-105 transition-transform">
                  <svg viewBox="0 0 64 64" className="w-12 h-12" fill="none" aria-hidden="true">
                    <rect x="13" y="15" width="38" height="27" rx="3" fill="#FFFFFF" stroke="#1E293B" strokeWidth="2.2" />
                    <path d="M13 21H51" stroke="#1E293B" strokeWidth="2" />
                    <circle cx="24" cy="30" r="4" fill="#CBD5E1" stroke="#1E293B" strokeWidth="1.8" />
                    <path d="M18 39C18 36.2 20.7 35 24 35C27.3 35 30 36.2 30 39" stroke="#1E293B" strokeWidth="1.8" />
                    <rect x="33" y="25" width="13" height="12" rx="1.5" fill="#E0F2FE" stroke="#1A2E6C" strokeWidth="1.8" />
                    <path d="M38 28.5L43 31L38 33.5V28.5Z" fill="#5B21B6" />
                    <path d="M16 48H48" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" />
                    <circle cx="24" cy="48" r="3" fill="#0052CC" stroke="#1E293B" strokeWidth="1.6" />
                  </svg>
                </div>
                <h2 className="font-display text-base font-extrabold tracking-wide text-slate-900 leading-snug">
                  PORTAL
                  <br />
                  EDUCAÇÃO
                  <br />
                  ONLINE
                </h2>
                <div className="w-12 h-[3px] bg-[#1A2E6C] mt-4 rounded-full transition-all group-hover:w-16 group-hover:bg-[#0052CC]" />
              </button>
            </div>

            {/* Interactive Role-Based Login Selection */}
            <div className="mt-10 pt-8 border-t border-slate-200/80">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-5">
                <div>
                  <p className="text-xs font-semibold text-[#5B21B6] tracking-wide">ACESSO DIRETO POR PERFIL</p>
                  <h2 className="font-display text-xl font-bold text-slate-900">
                    Clique no seu perfil para abrir a tela de login correspondente
                  </h2>
                </div>
                <span className="text-xs text-slate-500">
                  Entre com seu código numérico vinculado (RA ou Registro de Responsável) ou login
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <button
                  type="button"
                  onClick={() =>
                    currentUser?.user_type === 'student'
                      ? onEnterAdmin('livros')
                      : onOpenAuth('aluno', 'livros')
                  }
                  className="group text-left bg-white rounded-2xl border border-slate-200 hover:border-[#0052CC] p-5 transition-all hover:shadow-[0_10px_24px_rgba(0,82,204,0.10)] flex flex-col justify-between gap-4 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="w-11 h-11 rounded-xl bg-sky-50 text-[#0052CC] flex items-center justify-center shrink-0">
                      <BookOpen className="w-5 h-5" />
                    </div>
                    <span className="text-xs font-mono font-semibold text-[#0052CC]">Login com RA</span>
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-base text-slate-900 group-hover:text-[#0052CC] transition-colors">
                      Sou Aluno SENEI
                    </h3>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      Acesse a Biblioteca Digital com os livros da escola, suas notas, turma e crachá com QR Code.
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0052CC]">
                    <span>Entrar como Aluno</span>
                    <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    currentUser?.user_type === 'guardian'
                      ? onEnterAdmin('notas')
                      : onOpenAuth('responsavel', 'notas')
                  }
                  className="group text-left bg-white rounded-2xl border border-slate-200 hover:border-[#5B21B6] p-5 transition-all hover:shadow-[0_10px_24px_rgba(91,33,182,0.10)] flex flex-col justify-between gap-4 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="w-11 h-11 rounded-xl bg-violet-50 text-[#5B21B6] flex items-center justify-center shrink-0">
                      <Users className="w-5 h-5" />
                    </div>
                    <span className="text-xs font-mono font-semibold text-[#5B21B6]">Código do Responsável</span>
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-base text-slate-900 group-hover:text-[#5B21B6] transition-colors">
                      Sou Pai / Responsável
                    </h3>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      Consulte notas, desempenhos, solicitações da secretaria, documentos, crachás e mensalidades do aluno vinculado.
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#5B21B6]">
                    <span>Entrar como Pai / Responsável</span>
                    <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    currentUser && currentUser.user_type === 'staff'
                      ? onEnterAdmin('dashboard')
                      : onOpenAuth('staff')
                  }
                  className="group text-left bg-white rounded-2xl border border-slate-200 hover:border-[#1A2E6C] p-5 transition-all hover:shadow-[0_10px_24px_rgba(26,46,108,0.10)] flex flex-col justify-between gap-4 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="w-11 h-11 rounded-xl bg-slate-100 text-[#1A2E6C] flex items-center justify-center shrink-0">
                      <Shield className="w-5 h-5" />
                    </div>
                    <span className="text-xs font-mono font-semibold text-[#1A2E6C]">Gestão Interna</span>
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-base text-slate-900 group-hover:text-[#1A2E6C] transition-colors">
                      Equipe e Administração
                    </h3>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      Direção, Secretaria, Financeiro, Docentes e Portaria QR com controle de usuários e permissões.
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1A2E6C]">
                    <span>Entrar como Equipe</span>
                    <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Interactive Portal Detail Workspace */}
        <section id="portal-detail-panel" className="py-12 bg-slate-50/60 border-b border-slate-200/80">
          <div className="max-w-7xl mx-auto px-6">
            {/* Portal Selector Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl">
                {(
                  [
                    { id: 'educacional', label: 'Portal Educacional' },
                    { id: 'financeiro', label: 'Portal Financeiro' },
                    { id: 'secretaria', label: 'Secretaria Digital' },
                    { id: 'online', label: 'Educação Online' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActivePortal(tab.id)}
                    className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                      activePortal === tab.id
                        ? 'bg-[#1A2E6C] text-white'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activePortal === 'online' ? (
                  <button
                    type="button"
                    onClick={() =>
                      currentUser ? onEnterAdmin('livros') : onOpenAuth('aluno', 'livros')
                    }
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0052CC] text-white hover:bg-[#1A2E6C] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    <BookOpen className="w-4 h-4" />
                    <span>Entrar como Aluno (Livros da Escola)</span>
                  </button>
                ) : activePortal === 'secretaria' ? (
                  <button
                    type="button"
                    onClick={() =>
                      currentUser ? onEnterAdmin('documentos') : onOpenAuth('responsavel', 'documentos')
                    }
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#5B21B6] text-white hover:bg-[#4C1D95] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    <FileText className="w-4 h-4" />
                    <span>Sou Pai: Documentos e Secretaria</span>
                  </button>
                ) : activePortal === 'financeiro' ? (
                  <button
                    type="button"
                    onClick={() =>
                      currentUser ? onEnterAdmin('financeiro') : onOpenAuth('responsavel', 'financeiro')
                    }
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#5B21B6] text-white hover:bg-[#4C1D95] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>Sou Pai: Mensalidades e Recibos</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      currentUser ? onEnterAdmin('notas') : onOpenAuth('responsavel', 'notas')
                    }
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#5B21B6] text-white hover:bg-[#4C1D95] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    <GraduationCap className="w-4 h-4" />
                    <span>Sou Pai: Ver Notas e Desempenho</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    currentUser
                      ? onEnterAdmin(
                          activePortal === 'financeiro'
                            ? 'finance'
                            : activePortal === 'secretaria'
                              ? 'students'
                              : 'dashboard'
                        )
                      : onOpenAuth('staff')
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#1A2E6C] text-[#1A2E6C] hover:bg-[#1A2E6C] hover:text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  <span>
                    {currentUser ? 'Abrir Meu Painel' : 'Acesso Equipe / Admin'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* 1. Portal Educacional */}
            {activePortal === 'educacional' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-slate-100">
                  <div>
                    <p className="text-xs font-semibold text-[#5B21B6] tracking-wide">PORTAL EDUCACIONAL SENEI</p>
                    <h3 className="text-2xl font-display font-bold text-slate-900 mt-1">
                      Turmas e Organização Pedagógica (4 a 10 anos)
                    </h3>
                    <p className="text-sm text-slate-600 mt-1">
                      Acompanhamento de turmas da Educação Infantil e Ensino Fundamental I com professores regentes e controle de vagas em tempo real.
                    </p>
                  </div>
                  <div className="flex items-center gap-6 text-sm shrink-0">
                    <div>
                      <div className="text-xs text-slate-500">Etapas Atendidas</div>
                      <div className="font-display font-bold text-slate-900">Infantil e Fundamental I</div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Turmas Ativas</div>
                      <div className="font-display font-bold text-[#0052CC] tabular-nums">
                        {info?.classes.length ?? 7} turmas
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-6 overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                        <th className="py-3 pr-4">Turma</th>
                        <th className="py-3 px-4">Etapa de Ensino</th>
                        <th className="py-3 px-4">Faixa Etária</th>
                        <th className="py-3 px-4">Período</th>
                        <th className="py-3 pl-4 text-right">Ocupação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {(info?.classes || []).map((cls) => {
                        const avail =
                          cls.available_seats !== undefined
                            ? cls.available_seats
                            : Math.max(0, cls.capacity - cls.student_count - (cls.reserved_count || 0));
                        return (
                          <tr key={cls.id} className="hover:bg-slate-50/70">
                            <td className="py-3 pr-4 font-semibold text-slate-900">{cls.name}</td>
                            <td className="py-3 px-4 text-slate-600">{cls.stage}</td>
                            <td className="py-3 px-4 text-slate-600">{cls.age_range}</td>
                            <td className="py-3 px-4 text-slate-600">{cls.period}</td>
                            <td className="py-3 pl-4 text-right font-mono text-xs tabular-nums">
                              <span className={avail > 0 ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                                {avail > 0 ? `${avail} livre(s)` : 'Lista de espera'}
                              </span>
                              <span className="text-slate-400"> · {cls.student_count + (cls.reserved_count || 0)}/{cls.capacity}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 2. Portal Financeiro */}
            {activePortal === 'financeiro' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8">
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                  <div className="lg:col-span-2">
                    <p className="text-xs font-semibold text-[#0052CC]">PORTAL FINANCEIRO SENEI</p>
                    <h3 className="text-2xl font-display font-bold text-slate-900 mt-1">
                      Mensalidades, Bolsas e Meios de Pagamento
                    </h3>
                    <p className="text-sm text-slate-600 mt-2">
                      Consulte os valores vigentes por turma e turno. Funcionários do setor financeiro realizam baixa de pagamentos, emissão de recibos e gestão de descontos diretamente no sistema administrativo.
                    </p>

                    <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {(info?.classes || []).slice(0, 4).map((cls) => (
                        <div
                          key={cls.id}
                          className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex items-center justify-between gap-4"
                        >
                          <div>
                            <div className="font-semibold text-slate-900 text-sm">{cls.name}</div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              {cls.stage} · {cls.period}
                            </div>
                          </div>
                          <div className="text-right font-mono font-semibold text-[#1A2E6C] tabular-nums">
                            {formatCurrency(cls.monthly_fee_cents)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="p-6 rounded-xl bg-[#1A2E6C] text-white flex flex-col justify-between">
                    <div>
                      <CreditCard className="w-8 h-8 text-sky-300 mb-4" />
                      <h4 className="font-display text-lg font-bold">Gestão Financeira Completa</h4>
                      <ul className="mt-4 space-y-2.5 text-sm text-sky-100">
                        <li>• Pagamento via PIX, Boleto Bancário e Cartão</li>
                        <li>• Desconto progressivo de 10% para irmãos</li>
                        <li>• Recibos numerados e histórico por aluno</li>
                        <li>• Cálculo automático de multa e juros</li>
                      </ul>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        currentUser
                          ? onEnterAdmin(currentUser.user_type === 'staff' ? 'finance' : 'financeiro')
                          : onOpenAuth('responsavel', 'financeiro')
                      }
                      className="mt-6 w-full py-2.5 px-4 rounded-lg bg-white text-[#1A2E6C] hover:bg-sky-50 text-sm font-bold transition-colors"
                    >
                      {currentUser ? 'Acessar Portal Financeiro' : 'Entrar como Responsável / Financeiro'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* 3. Secretaria Digital */}
            {activePortal === 'secretaria' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <p className="text-xs font-semibold text-[#5B21B6]">SECRETARIA DIGITAL</p>
                    <h3 className="text-2xl font-display font-bold text-slate-900 mt-1">
                      Matrícula Online, Lista de Espera e Pagamento
                    </h3>
                  </div>
                  <div className="inline-flex rounded-lg border border-slate-300 bg-slate-50 p-1 self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setSecretaryTab('new')}
                      className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                        secretaryTab === 'new' ? 'bg-[#1A2E6C] text-white' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Nova Matrícula
                    </button>
                    <button
                      type="button"
                      onClick={() => setSecretaryTab('track')}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                        secretaryTab === 'track' ? 'bg-[#1A2E6C] text-white' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Bell className="w-3.5 h-3.5" />
                      <span>Acompanhar / Pagar</span>
                    </button>
                  </div>
                </div>

                {secretaryTab === 'new' ? (
                  <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
                    <div className="lg:col-span-2 space-y-5">
                      <p className="text-sm text-slate-600 leading-relaxed">
                        Qualquer família pode enviar a matrícula online. O sistema verifica imediatamente se há vaga disponível: havendo vaga, o responsável recebe a notificação para efetuar o pagamento e tanto a criança quanto o responsável ganham seus registros automáticos na hora.
                      </p>

                      <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2 text-xs text-slate-700">
                        <div className="font-semibold text-slate-900 flex items-center gap-2">
                          <FileText className="w-4 h-4 text-[#0052CC]" />
                          <span>Como funciona o fluxo</span>
                        </div>
                        <ol className="list-decimal list-inside space-y-1 text-slate-600">
                          <li>Envie os dados da criança e do responsável.</li>
                          <li>Se houver vaga (ou quando abrir), você é notificado.</li>
                          <li>Efetue o pagamento e crie a senha dos portais.</li>
                          <li>Pronto: RA da criança e código do responsável gerados automaticamente!</li>
                        </ol>
                      </div>

                      <div className="text-xs text-slate-500 leading-relaxed">
                        Caso as turmas estejam cheias, sua inscrição entra automaticamente na lista de espera e é notificada por ordem de chegada assim que uma vaga abrir.
                      </div>
                    </div>

                    <form onSubmit={handlePreEnroll} className="lg:col-span-3 space-y-4">
                      {preResult && (
                        <div
                          className={`p-4 rounded-xl border text-sm space-y-2.5 ${
                            preResult.ok
                              ? preResult.has_vacancy
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                                : 'bg-amber-50 border-amber-200 text-amber-950'
                              : 'bg-red-50 border-red-200 text-red-800'
                          }`}
                        >
                          <div className="flex items-start gap-2.5">
                            {preResult.ok && preResult.has_vacancy ? (
                              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-emerald-600" />
                            ) : preResult.ok ? (
                              <Clock className="w-5 h-5 shrink-0 mt-0.5 text-amber-600" />
                            ) : (
                              <X className="w-5 h-5 shrink-0 mt-0.5 text-red-600" />
                            )}
                            <span>{preResult.text}</span>
                          </div>
                          {preResult.ok && preResult.protocol_code && preResult.email && (
                            <button
                              type="button"
                              onClick={() => {
                                setSecretaryTab('track');
                                lookupEnrollment(preResult.protocol_code!, preResult.email!);
                              }}
                              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs font-semibold ${
                                preResult.has_vacancy
                                  ? 'bg-emerald-700 hover:bg-emerald-800'
                                  : 'bg-amber-700 hover:bg-amber-800'
                              }`}
                            >
                              {preResult.has_vacancy ? (
                                <>
                                  <CreditCard className="w-3.5 h-3.5" />
                                  <span>Ver Notificação e Pagar Matrícula</span>
                                </>
                              ) : (
                                <>
                                  <Bell className="w-3.5 h-3.5" />
                                  <span>Acompanhar Posição na Fila</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">Nome completo da criança *</label>
                          <input
                            type="text"
                            required
                            value={studentName}
                            onChange={(e) => setStudentName(e.target.value)}
                            placeholder="Ex.: Arthur Pereira Santos"
                            className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0052CC]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">Data de nascimento *</label>
                          <input
                            type="date"
                            required
                            value={birthDate}
                            onChange={(e) => setBirthDate(e.target.value)}
                            className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0052CC]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">Etapa pretendida</label>
                          <select
                            value={intendedStage}
                            onChange={(e) => setIntendedStage(e.target.value)}
                            className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0052CC]"
                          >
                            <option>Educação Infantil (4 a 5 anos)</option>
                            <option>Ensino Fundamental I — 1º ao 3º Ano (6 a 8 anos)</option>
                            <option>Ensino Fundamental I — 4º e 5º Ano (9 a 10 anos)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">Período desejado</label>
                          <select
                            value={intendedPeriod}
                            onChange={(e) => setIntendedPeriod(e.target.value as SchoolPeriod)}
                            className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0052CC]"
                          >
                            <option value="Manhã">Manhã</option>
                            <option value="Tarde">Tarde</option>
                            <option value="Integral">Integral</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Turma específica (opcional — exibe vagas em tempo real)
                        </label>
                        <select
                          value={preferredClassId}
                          onChange={(e) => setPreferredClassId(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0052CC]"
                        >
                          <option value="">Alocação automática conforme etapa e período</option>
                          {(info?.classes || []).map((cls) => {
                            const avail =
                              cls.available_seats !== undefined
                                ? cls.available_seats
                                : Math.max(0, cls.capacity - cls.student_count - (cls.reserved_count || 0));
                            return (
                              <option key={cls.id} value={String(cls.id)}>
                                {cls.name} ({cls.period}) — {formatCurrency(cls.monthly_fee_cents)} ·{' '}
                                {avail > 0 ? `${avail} vaga(s) aberta(s)` : 'Lotada (lista de espera)'}
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">Nome do responsável *</label>
                          <input
                            type="text"
                            required
                            value={guardianName}
                            onChange={(e) => setGuardianName(e.target.value)}
                            placeholder="Nome completo"
                            className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0052CC]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">CPF do responsável (opcional)</label>
                          <input
                            type="text"
                            value={guardianCpf}
                            onChange={(e) => setGuardianCpf(e.target.value)}
                            placeholder="000.000.000-00"
                            className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0052CC]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">Telefone / WhatsApp *</label>
                          <input
                            type="tel"
                            required
                            value={guardianPhone}
                            onChange={(e) => setGuardianPhone(e.target.value)}
                            placeholder="(11) 99999-9999"
                            className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0052CC]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">E-mail do responsável *</label>
                          <input
                            type="email"
                            required
                            value={guardianEmail}
                            onChange={(e) => setGuardianEmail(e.target.value)}
                            placeholder="responsavel@email.com.br"
                            className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0052CC]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Observações ou necessidades especiais</label>
                        <textarea
                          rows={2}
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="Alergias, interesse em visita guiada ou bolsa para irmãos..."
                          className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0052CC]"
                        />
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={preSubmitting}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-sm font-semibold transition-colors disabled:opacity-60"
                        >
                          <span>{preSubmitting ? 'Verificando vaga...' : 'Enviar Matrícula e Verificar Vaga'}</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </form>
                  </div>
                ) : (
                  <div className="space-y-6">
                    <form onSubmit={handleTrackSubmit} className="grid grid-cols-1 md:grid-cols-7 gap-3 items-end bg-slate-50 p-4 rounded-xl border border-slate-200">
                      <div className="md:col-span-2">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Protocolo *</label>
                        <input
                          type="text"
                          required
                          value={trackProtocol}
                          onChange={(e) => setTrackProtocol(e.target.value)}
                          placeholder="Ex.: MAT-2026-0002"
                          className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                      <div className="md:col-span-3">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">E-mail do responsável *</label>
                        <input
                          type="email"
                          required
                          value={trackEmail}
                          onChange={(e) => setTrackEmail(e.target.value)}
                          placeholder="responsavel@email.com.br"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <button
                          type="submit"
                          disabled={tracking}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#1A2E6C] hover:bg-[#0052CC] text-white text-sm font-semibold disabled:opacity-60"
                        >
                          <Search className="w-4 h-4" />
                          <span>{tracking ? 'Consultando...' : 'Consultar'}</span>
                        </button>
                      </div>
                    </form>

                    {trackError && (
                      <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">
                        {trackError}
                      </div>
                    )}

                    {tracked && (
                      <div className="space-y-5">
                        {/* Step Tracker */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                          {[
                            { label: '1. Recebida', done: true },
                            {
                              label:
                                tracked.enrollment.status === 'Aguardando Vaga'
                                  ? `2. Fila de Espera (#${tracked.enrollment.waitlist_position || 1})`
                                  : '2. Vaga Confirmada',
                              done:
                                tracked.enrollment.status === 'Vaga Disponível' ||
                                tracked.enrollment.status === 'Convertido',
                            },
                            {
                              label: '3. Pagamento',
                              done: tracked.enrollment.status === 'Convertido',
                            },
                            {
                              label: '4. RA & Resp. Gerados',
                              done: tracked.enrollment.status === 'Convertido',
                            },
                          ].map((st, idx) => (
                            <div
                              key={idx}
                              className={`p-2.5 rounded-lg border font-semibold text-center ${
                                st.done
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  : 'bg-slate-50 border-slate-200 text-slate-500'
                              }`}
                            >
                              {st.label}
                            </div>
                          ))}
                        </div>

                        {/* Status Summary */}
                        <div className="p-4 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-bold text-[#1A2E6C]">
                                {tracked.enrollment.protocol_code}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded text-[11px] font-bold border ${
                                  tracked.enrollment.status === 'Convertido'
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                    : tracked.enrollment.status === 'Vaga Disponível'
                                      ? 'bg-sky-50 border-sky-200 text-[#0052CC]'
                                      : tracked.enrollment.status === 'Aguardando Vaga'
                                        ? 'bg-amber-50 border-amber-200 text-amber-800'
                                        : 'bg-slate-50 border-slate-200 text-slate-700'
                                }`}
                              >
                                {tracked.enrollment.status}
                              </span>
                            </div>
                            <h4 className="font-display font-bold text-lg text-slate-900 mt-1">
                              {tracked.enrollment.student_name}
                            </h4>
                            <p className="text-xs text-slate-600">
                              Resp.: {tracked.enrollment.guardian_name} · Nasc. {formatDateBR(tracked.enrollment.birth_date)} ·{' '}
                              {tracked.enrollment.assigned_class_name
                                ? `Turma: ${tracked.enrollment.assigned_class_name}`
                                : `${tracked.enrollment.intended_stage} (${tracked.enrollment.intended_period})`}
                            </p>
                          </div>

                          {tracked.enrollment.reserved_fee_cents ? (
                            <div className="text-right">
                              <div className="text-[11px] text-slate-500">Valor da Matrícula / 1ª Mensalidade</div>
                              <div className="font-mono font-bold text-xl text-[#1A2E6C] tabular-nums">
                                {formatCurrency(tracked.enrollment.reserved_fee_cents)}
                              </div>
                            </div>
                          ) : null}
                        </div>

                        {/* Payment Panel when vacancy is available */}
                        {tracked.enrollment.status === 'Vaga Disponível' && (
                          <form
                            onSubmit={handleConfirmEnrollmentPayment}
                            className="p-5 rounded-xl bg-sky-50/70 border border-sky-200 space-y-4"
                          >
                            <div className="flex items-center gap-2 text-[#1A2E6C]">
                              <CreditCard className="w-5 h-5 text-[#0052CC]" />
                              <h5 className="font-display font-bold text-base">
                                Efetuar Pagamento e Ativar Registros
                              </h5>
                            </div>
                            <p className="text-xs text-slate-700">
                              Ao confirmar o pagamento, o sistema gera automaticamente o <strong>Registro de Matrícula (RA)</strong> da criança, o <strong>Registro do Responsável</strong>, os crachás com QR Code e ativa o acesso aos portais com a senha abaixo.
                            </p>

                            {payError && (
                              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">
                                {payError}
                              </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                  Forma de Pagamento
                                </label>
                                <select
                                  value={payMethod}
                                  onChange={(e) => setPayMethod(e.target.value as 'PIX' | 'Cartão' | 'Boleto')}
                                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                                >
                                  <option value="PIX">PIX (Confirmação imediata)</option>
                                  <option value="Cartão">Cartão de Crédito / Débito</option>
                                  <option value="Boleto">Boleto Bancário</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                  Criar Senha de Acesso *
                                </label>
                                <input
                                  type="password"
                                  required
                                  minLength={6}
                                  value={portalPassword}
                                  onChange={(e) => setPortalPassword(e.target.value)}
                                  placeholder="Mínimo 6 caracteres"
                                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                  Confirmar Senha *
                                </label>
                                <input
                                  type="password"
                                  required
                                  minLength={6}
                                  value={portalPasswordConfirm}
                                  onChange={(e) => setPortalPasswordConfirm(e.target.value)}
                                  placeholder="Repita a senha"
                                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                                />
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                              <span className="text-xs text-slate-600 inline-flex items-center gap-1.5">
                                <KeyRound className="w-3.5 h-3.5 text-[#5B21B6]" />
                                <span>O aluno e o responsável usarão essa senha (você poderá alterar depois no portal).</span>
                              </span>
                              <button
                                type="submit"
                                disabled={paying}
                                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-60"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                                <span>
                                  {paying
                                    ? 'Processando...'
                                    : `Pagar ${formatCurrency(tracked.enrollment.reserved_fee_cents || 0)} e Concluir`}
                                </span>
                              </button>
                            </div>
                          </form>
                        )}

                        {/* Completed Enrollment Card */}
                        {tracked.enrollment.status === 'Convertido' && (
                          <div className="p-5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-4">
                            <div className="flex items-start gap-2.5 text-emerald-950">
                              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-emerald-600" />
                              <div>
                                <div className="font-display font-bold text-base">
                                  Matrícula Confirmada e Registros Criados!
                                </div>
                                <p className="text-xs text-emerald-800 mt-0.5">
                                  {paySuccessNote ||
                                    `Recibo ${tracked.enrollment.receipt_number || 'emitido'} · Pagamento via ${tracked.enrollment.payment_method || 'confirmado'}.`}
                                </p>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div className="p-4 rounded-xl bg-white border border-emerald-200 flex items-center justify-between gap-3">
                                <div>
                                  <div className="text-[11px] font-bold text-[#0052CC] uppercase">Registro do Aluno</div>
                                  <div className="font-mono text-2xl font-bold text-slate-900">
                                    {tracked.enrollment.student_ra || '—'}
                                  </div>
                                  <div className="text-xs text-slate-600">{tracked.enrollment.student_name}</div>
                                  {tracked.enrollment.student_badge_code && (
                                    <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                                      Crachá: {tracked.enrollment.student_badge_code}
                                    </div>
                                  )}
                                </div>
                                {tracked.enrollment.student_badge_code && (
                                  <QrCodeImg value={tracked.enrollment.student_badge_code} size={72} />
                                )}
                              </div>

                              <div className="p-4 rounded-xl bg-white border border-emerald-200 flex items-center justify-between gap-3">
                                <div>
                                  <div className="text-[11px] font-bold text-[#5B21B6] uppercase">Registro do Responsável</div>
                                  <div className="font-mono text-2xl font-bold text-slate-900">
                                    {tracked.enrollment.guardian_code || '—'}
                                  </div>
                                  <div className="text-xs text-slate-600">{tracked.enrollment.guardian_name}</div>
                                  {tracked.enrollment.guardian_badge_code && (
                                    <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                                      Crachá: {tracked.enrollment.guardian_badge_code}
                                    </div>
                                  )}
                                </div>
                                {tracked.enrollment.guardian_badge_code && (
                                  <QrCodeImg value={tracked.enrollment.guardian_badge_code} size={72} />
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => onOpenAuth('responsavel')}
                                className="px-4 py-2 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-semibold"
                              >
                                Entrar como Responsável ({tracked.enrollment.guardian_code})
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenAuth('aluno', 'livros')}
                                className="px-4 py-2 rounded-lg bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-xs font-semibold"
                              >
                                Entrar como Aluno ({tracked.enrollment.student_ra})
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Notifications Feed */}
                        <div className="space-y-2.5">
                          <h5 className="font-display font-bold text-sm text-slate-900 flex items-center gap-2">
                            <Bell className="w-4 h-4 text-[#0052CC]" />
                            <span>Notificações Enviadas ao Responsável ({tracked.notifications.length})</span>
                          </h5>
                          {tracked.notifications.length === 0 ? (
                            <p className="text-xs text-slate-500">Nenhuma notificação registrada ainda.</p>
                          ) : (
                            <div className="space-y-2">
                              {tracked.notifications.map((n) => (
                                <div
                                  key={n.id}
                                  className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                                    n.notification_type === 'VAGA_DISPONIVEL'
                                      ? 'bg-sky-50 border-sky-200'
                                      : n.notification_type === 'MATRICULA_CONFIRMADA'
                                        ? 'bg-emerald-50 border-emerald-200'
                                        : 'bg-slate-50 border-slate-200'
                                  }`}
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-bold text-slate-900">{n.title}</span>
                                    <span className="font-mono text-[11px] text-slate-500">
                                      {formatDateTimeBR(n.created_at)}
                                    </span>
                                  </div>
                                  <p className="text-slate-700 leading-relaxed">{n.message}</p>
                                  <div className="text-[11px] text-slate-500">
                                    Canal: {n.channel} · {n.recipient_email} · {n.recipient_phone}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 4. Portal Educação Online */}
            {activePortal === 'online' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-slate-100">
                  <div>
                    <p className="text-xs font-semibold text-[#5B21B6]">PORTAL EDUCAÇÃO ONLINE</p>
                    <h3 className="text-2xl font-display font-bold text-slate-900 mt-1">
                      Trilhas Digitais de Aprendizagem (4 a 10 anos)
                    </h3>
                    <p className="text-sm text-slate-600 mt-1">
                      Atividades complementares para reforço em casa com acompanhamento da família.
                    </p>
                  </div>
                </div>

                <div className="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
                  <div className="space-y-3">
                    {ONLINE_MODULES.map((mod) => (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => {
                          setSelectedModuleId(mod.id);
                          setSelectedAnswer(null);
                        }}
                        className={`w-full text-left p-4 rounded-xl border transition-colors ${
                          selectedModuleId === mod.id
                            ? 'border-[#0052CC] bg-sky-50/70'
                            : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <div className="text-xs font-medium text-[#5B21B6]">{mod.age}</div>
                        <div className="font-display font-bold text-slate-900 mt-1">{mod.title}</div>
                        <div className="text-xs text-slate-500 mt-1">{mod.duration}</div>
                      </button>
                    ))}
                  </div>

                  <div className="lg:col-span-2 p-6 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#1A2E6C]">
                        <PlayCircle className="w-4 h-4" />
                        <span>Atividade Interativa Demonstrativa</span>
                      </div>
                      <h4 className="font-display text-xl font-bold text-slate-900 mt-2">{activeLesson.title}</h4>
                      <p className="text-sm text-slate-600 mt-2">{activeLesson.summary}</p>

                      <div className="mt-6 p-5 rounded-xl bg-white border border-slate-200">
                        <div className="font-semibold text-slate-900 text-sm mb-3">{activeLesson.activityPrompt}</div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          {activeLesson.options.map((opt, idx) => {
                            const isPicked = selectedAnswer === idx;
                            const isCorrect = idx === activeLesson.correctIndex;
                            let btnClass = 'border-slate-200 bg-white text-slate-800 hover:border-[#0052CC]';
                            if (selectedAnswer !== null) {
                              if (isCorrect) {
                                btnClass = 'border-emerald-500 bg-emerald-50 text-emerald-900 font-semibold';
                              } else if (isPicked) {
                                btnClass = 'border-red-400 bg-red-50 text-red-800';
                              }
                            }
                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => setSelectedAnswer(idx)}
                                className={`px-3.5 py-2.5 rounded-lg border text-sm text-left transition-colors ${btnClass}`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                        {selectedAnswer !== null && (
                          <p className="mt-3 text-xs font-medium text-slate-700">
                            {selectedAnswer === activeLesson.correctIndex
                              ? 'Resposta correta! Parabéns pelo raciocínio.'
                              : 'Tente novamente observando as pistas da pergunta.'}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Institutional Overview & Campus Showcase */}
        <section id="ensino" className="py-16 bg-white">
          <div className="max-w-7xl mx-auto px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-between space-y-6">
                <div>
                  <p className="text-xs font-semibold text-[#0052CC] tracking-wide">
                    EDUCAÇÃO INFANTIL E ENSINO FUNDAMENTAL I
                  </p>
                  <h2 className="font-display text-3xl font-bold text-slate-900 mt-2 leading-tight">
                    Formação integral para crianças de 4 a 10 anos com segurança escolar auditada
                  </h2>
                  <p className="text-slate-600 text-base leading-relaxed mt-4">
                    O SENEI integra pedagogia acolhedora, acompanhamento individualizado das famílias e gestão escolar transparente. Cada aluno e responsável autorizado recebe crachá com QR Code exclusivo, garantindo controle rigoroso de entrada e saída.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-4 border-t border-slate-200">
                  <div>
                    <div className="flex items-center gap-2 text-[#1A2E6C] font-display font-bold text-lg">
                      <GraduationCap className="w-5 h-5 shrink-0" />
                      <span>4 a 10 anos</span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">Do Infantil I ao 5º Ano do Fundamental</p>
                  </div>
                  <div>
                    <div className="flex items-center gap-2 text-[#5B21B6] font-display font-bold text-lg">
                      <Shield className="w-5 h-5 shrink-0" />
                      <span>Portaria QR</span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">Dupla validação para retirada segura</p>
                  </div>
                  <div>
                    <div className="flex items-center gap-2 text-[#0052CC] font-display font-bold text-lg">
                      <Users className="w-5 h-5 shrink-0" />
                      <span>Turmas Reduzidas</span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">Máximo de 18 a 25 alunos por sala</p>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="h-full min-h-[300px] rounded-2xl overflow-hidden border border-slate-200">
                  <SafeImage
                    src="/src/assets/images/hero_campus_senei_1796487468264.jpg"
                    alt="Ambiente pedagógico iluminado do SENEI com mesas de madeira e área verde"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Institutional Footer matching reference */}
      <footer className="mt-auto">
        <div className="bg-[#E9ECEF] border-t border-slate-200 py-3.5 px-6">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-center gap-x-8 gap-y-2 text-xs font-semibold tracking-wide text-slate-700">
            <button
              type="button"
              onClick={() => setActiveInfoModal('fale')}
              className="hover:text-[#1A2E6C] transition-colors whitespace-nowrap"
            >
              FALE CONOSCO
            </button>
            <button
              type="button"
              onClick={() => setActiveInfoModal('trabalhe')}
              className="hover:text-[#1A2E6C] transition-colors whitespace-nowrap"
            >
              TRABALHE CONOSCO
            </button>
            <button
              type="button"
              onClick={() => setActiveInfoModal('ouvidoria')}
              className="hover:text-[#1A2E6C] transition-colors whitespace-nowrap"
            >
              OUVIDORIA
            </button>
            <button
              type="button"
              onClick={() => setActiveInfoModal('privacidade')}
              className="hover:text-[#1A2E6C] transition-colors whitespace-nowrap"
            >
              POLÍTICA DE PRIVACIDADE
            </button>
            <button
              type="button"
              onClick={() => setActiveInfoModal('lgpd')}
              className="hover:text-[#1A2E6C] transition-colors whitespace-nowrap"
            >
              A LGPD NO SENEI
            </button>
          </div>
        </div>

        <div className="bg-[#1A2E6C] text-white py-5 px-6">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-sky-100">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-5 gap-y-1">
              <span className="font-semibold text-white">SENEI — Serviço Nacional de Educação Infantil</span>
              <span className="inline-flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5" />
                {info?.phone || '(11) 3482-9100'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5" />
                {info?.email || 'secretaria@senei.edu.br'}
              </span>
            </div>
            <div className="text-sky-200 text-center sm:text-right">
              © {new Date().getFullYear()} SENEI · Todos os direitos reservados
            </div>
          </div>
        </div>
      </footer>

      {/* Institutional Info / LGPD Modal */}
      {activeInfoModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="bg-[#1A2E6C] px-6 py-4 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">
                {activeInfoModal === 'fale' && 'Fale Conosco — SENEI'}
                {activeInfoModal === 'trabalhe' && 'Trabalhe Conosco — SENEI'}
                {activeInfoModal === 'ouvidoria' && 'Ouvidoria Institucional'}
                {activeInfoModal === 'privacidade' && 'Política de Privacidade'}
                {activeInfoModal === 'lgpd' && 'A LGPD no SENEI — Proteção de Dados Infantis'}
              </h3>
              <button
                type="button"
                onClick={() => setActiveInfoModal(null)}
                className="p-1.5 rounded-lg hover:bg-white/10"
                aria-label="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 text-sm text-slate-700 space-y-3 leading-relaxed">
              {activeInfoModal === 'fale' && (
                <>
                  <p className="flex items-start gap-2">
                    <MapPin className="w-4 h-4 text-[#0052CC] shrink-0 mt-1" />
                    <span>{info?.address || 'Av. das Nações Educacionais, 420 — São Paulo - SP'}</span>
                  </p>
                  <p className="flex items-center gap-2">
                    <Phone className="w-4 h-4 text-[#0052CC] shrink-0" />
                    <span>Secretaria: {info?.phone || '(11) 3482-9100'} (Seg. a Sex., 07h30 às 18h00)</span>
                  </p>
                  <p className="flex items-center gap-2">
                    <Mail className="w-4 h-4 text-[#0052CC] shrink-0" />
                    <span>{info?.email || 'secretaria@senei.edu.br'}</span>
                  </p>
                </>
              )}
              {activeInfoModal === 'trabalhe' && (
                <p>
                  Pedagogos, professores de Educação Infantil e Fundamental I e profissionais de apoio escolar podem encaminhar currículo para{' '}
                  <strong>rh@senei.edu.br</strong> informando a área de interesse.
                </p>
              )}
              {activeInfoModal === 'ouvidoria' && (
                <p>
                  Nossa Ouvidoria atende famílias e colaboradores com registro protocolado pelo e-mail{' '}
                  <strong>ouvidoria@senei.edu.br</strong> ou presencialmente na Direção Geral.
                </p>
              )}
              {activeInfoModal === 'privacidade' && (
                <p>
                  O SENEI coleta apenas dados estritamente necessários para a execução do contrato educacional, segurança na portaria escolar (identificação por crachá com QR Code) e cumprimento de obrigações legais junto aos órgãos de ensino.
                </p>
              )}
              {activeInfoModal === 'lgpd' && (
                <>
                  <p>
                    Em atendimento ao <strong>Art. 14 da Lei Geral de Proteção de Dados (Lei nº 13.709/2018)</strong>, o tratamento de dados pessoais e fotografias de crianças no SENEI ocorre exclusivamente no melhor interesse do menor e mediante consentimento expresso de ao menos um dos pais ou responsável legal.
                  </p>
                  <p>
                    O acesso às fichas cadastrais, fotografias e registros de entrada/saída é restrito a funcionários autenticados com trilha de auditoria.
                  </p>
                  <p className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                    <strong>Encarregado de Dados (DPO):</strong> {info?.lgpd_dpo_name || 'Dra. Helena Vasconcelos'} ·{' '}
                    {info?.lgpd_dpo_email || 'lgpd@senei.edu.br'}
                  </p>
                </>
              )}
              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => setActiveInfoModal(null)}
                  className="px-4 py-2 rounded-lg bg-[#1A2E6C] text-white text-xs font-semibold"
                >
                  Entendido
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
