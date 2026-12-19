import { useEffect, useState } from 'react';
import { Printer, RefreshCw, IdCard } from 'lucide-react';
import { apiRequest } from '../../utils/api';
import type { SchoolSettings, Student } from '../../types';
import { SafeImage } from '../SafeImage';
import { QrCodeImg } from '../QrCodeImg';

interface BadgesModuleProps {
  canEdit: boolean;
  initialStudentId?: number | null;
}

type BadgeTheme = 'navy' | 'purple' | 'minimal';

export function BadgesModule({ canEdit, initialStudentId }: BadgesModuleProps) {
  const [students, setStudents] = useState<Student[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(initialStudentId ?? null);
  const [theme, setTheme] = useState<BadgeTheme>('navy');
  const [schoolInfo, setSchoolInfo] = useState<{ school_name: string; legal_name: string; academic_year: string }>({
    school_name: 'SENEI',
    legal_name: 'Serviço Nacional de Educação Infantil',
    academic_year: '2026',
  });
  const [batchPrintMode, setBatchPrintMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');

  async function loadStudents() {
    setLoading(true);
    try {
      const [list, settings] = await Promise.all([
        apiRequest<Student[]>('/api/students'),
        apiRequest<SchoolSettings>('/api/settings').catch(() => null),
      ]);
      setStudents(list);
      if (settings) {
        if (settings.badge_template === 'navy' || settings.badge_template === 'purple' || settings.badge_template === 'minimal') {
          setTheme(settings.badge_template);
        }
        setSchoolInfo({
          school_name: settings.school_name || 'SENEI',
          legal_name: settings.legal_name || 'Serviço Nacional de Educação Infantil',
          academic_year: settings.academic_year || '2026',
        });
      }
      if (!selectedStudentId && list.length > 0) {
        setSelectedStudentId(initialStudentId || list[0].id);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStudents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (initialStudentId) setSelectedStudentId(initialStudentId);
  }, [initialStudentId]);

  async function handleReissueStudent(studentId: number) {
    setFeedback('');
    const res = await apiRequest<{ badge_code: string }>(`/api/students/${studentId}/reissue-badge`, {
      method: 'POST',
    });
    setFeedback(`2ª via do crachá do aluno emitida. Novo código QR: ${res.badge_code}`);
    await loadStudents();
  }

  async function handleReissueGuardian(guardianId: number) {
    setFeedback('');
    const res = await apiRequest<{ badge_code: string }>(`/api/guardians/${guardianId}/reissue-badge`, {
      method: 'POST',
    });
    setFeedback(`2ª via do crachá do responsável emitida. Novo código QR: ${res.badge_code}`);
    await loadStudents();
  }

  const headerClasses =
    theme === 'purple'
      ? 'bg-gradient-to-r from-[#5B21B6] to-[#1A2E6C] text-white'
      : theme === 'minimal'
        ? 'bg-slate-100 text-[#1A2E6C] border-b border-slate-200'
        : 'bg-[#1A2E6C] text-white';

  const selectedStudent = students.find((s) => s.id === selectedStudentId) || students[0] || null;
  const studentsToRender = batchPrintMode ? students.filter((s) => s.enrollment_status === 'Ativo') : selectedStudent ? [selectedStudent] : [];

  return (
    <div className="space-y-6">
      {/* Controls Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-4 no-print">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Selecionar Aluno</label>
            <select
              disabled={batchPrintMode}
              value={selectedStudent?.id ? String(selectedStudent.id) : ''}
              onChange={(e) => setSelectedStudentId(Number(e.target.value))}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white min-w-[240px] disabled:opacity-50"
            >
              {students.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.full_name} ({s.ra_code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Modelo Visual do Crachá</label>
            <select
              value={theme}
              onChange={(e) => setTheme(e.target.value as BadgeTheme)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="navy">Clássico Azul-Marinho</option>
              <option value="purple">Institucional Roxo & Royal</option>
              <option value="minimal">Minimalista Claro</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setBatchPrintMode((v) => !v)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-semibold transition-colors ${
              batchPrintMode
                ? 'bg-[#5B21B6] text-white border-[#5B21B6]'
                : 'border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <IdCard className="w-4 h-4" />
            <span>{batchPrintMode ? 'Modo Individual' : 'Impressão em Lote (Todos Ativos)'}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1A2E6C] hover:bg-[#0052CC] text-white text-sm font-semibold"
          >
            <Printer className="w-4 h-4" />
            <span>Imprimir / Baixar PDF</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm no-print">
          {feedback}
        </div>
      )}

      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500">Gerando crachás com QR Code...</div>
      ) : studentsToRender.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-500">Nenhum aluno disponível para emissão de crachá.</div>
      ) : (
        <div className="space-y-8">
          {studentsToRender.map((student) => {
            const linkedGuardians = student.guardians || [];
            return (
              <div key={student.id} className="bg-white rounded-2xl border border-slate-200 p-6 print-page-break">
                <div className="flex items-center justify-between mb-5 pb-3 border-b border-slate-100 no-print">
                  <div>
                    <h3 className="font-display font-bold text-slate-900">{student.full_name}</h3>
                    <p className="text-xs text-slate-500">
                      {student.ra_code} · {student.class_name || 'Sem turma'} · {linkedGuardians.length} responsável(is) vinculado(s)
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-start">
                  {/* CRACHÁ DO ALUNO */}
                  <div className="space-y-3">
                    <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide no-print">
                      Crachá 01 · Identificação do Aluno
                    </div>

                    <div className="w-full max-w-[340px] mx-auto rounded-2xl border-2 border-slate-300 overflow-hidden bg-white shadow-sm">
                      <div className={`px-4 py-3 flex items-center justify-between ${headerClasses}`}>
                        <div className="flex items-center gap-2">
                          <img
                            src="/assets/aistudio/Logo_SENEI_64ccf91d.png"
                            alt="SENEI"
                            className="h-8 w-8 object-contain bg-white rounded-md p-0.5"
                          />
                          <div>
                            <div className="font-display font-bold text-sm leading-none">{schoolInfo.school_name}</div>
                            <div className="text-[10px] opacity-85">{schoolInfo.legal_name}</div>
                          </div>
                        </div>
                        <span className="text-[10px] font-bold tracking-wider uppercase px-2 py-0.5 rounded bg-white/15">
                          ALUNO
                        </span>
                      </div>

                      <div className="p-5 flex flex-col items-center text-center">
                        <SafeImage
                          src={student.photo_url}
                          alt={student.full_name}
                          className="w-24 h-24 rounded-2xl object-cover border-2 border-[#1A2E6C]/20"
                        />
                        <h4 className="font-display font-bold text-lg text-slate-900 mt-3 leading-snug">
                          {student.full_name}
                        </h4>
                        <div className="text-xs font-semibold text-[#0052CC] mt-1">
                          {student.class_name || 'Sem Turma'} · {student.period}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 mt-0.5">RA {student.ra_code}</div>

                        <div className="mt-4 p-2 rounded-xl border border-slate-200 bg-slate-50">
                          <QrCodeImg value={student.badge_code} size={108} />
                        </div>
                        <div className="mt-2 font-mono text-[11px] font-semibold text-slate-700 tracking-wider">
                          {student.badge_code}
                        </div>
                      </div>

                      <div className="bg-[#1A2E6C] text-white text-[10px] text-center py-1.5 font-medium">
                        Uso obrigatório para identificação escolar · Ano Letivo {schoolInfo.academic_year}
                      </div>
                    </div>

                    {canEdit && !batchPrintMode && (
                      <div className="text-center no-print">
                        <button
                          type="button"
                          onClick={() => handleReissueStudent(student.id)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B21B6] hover:underline"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Emitir 2ª Via (Gerar Novo QR Code do Aluno)</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* CRACHÁ(S) DO RESPONSÁVEL */}
                  <div className="space-y-6">
                    <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide no-print">
                      Crachá 02 · Identificação do Responsável
                    </div>

                    {linkedGuardians.length === 0 ? (
                      <div className="p-6 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
                        Nenhum responsável vinculado a este aluno. Vincule um responsável no módulo Alunos para gerar o crachá correspondente.
                      </div>
                    ) : (
                      linkedGuardians.map((g) => (
                        <div key={g.guardian_id} className="space-y-3">
                          <div className="w-full max-w-[340px] mx-auto rounded-2xl border-2 border-slate-300 overflow-hidden bg-white shadow-sm">
                            <div className={`px-4 py-3 flex items-center justify-between ${headerClasses}`}>
                              <div className="flex items-center gap-2">
                                <img
                                  src="/assets/aistudio/Logo_SENEI_64ccf91d.png"
                                  alt="SENEI"
                                  className="h-8 w-8 object-contain bg-white rounded-md p-0.5"
                                />
                                <div>
                                  <div className="font-display font-bold text-sm leading-none">{schoolInfo.school_name}</div>
                                  <div className="text-[10px] opacity-85">{schoolInfo.legal_name}</div>
                                </div>
                              </div>
                              <span className="text-[10px] font-bold tracking-wider uppercase px-2 py-0.5 rounded bg-white/15">
                                RESPONSÁVEL
                              </span>
                            </div>

                            <div className="p-5 flex flex-col items-center text-center">
                              <SafeImage
                                src={g.guardian_photo_url}
                                alt={g.guardian_name || 'Responsável'}
                                className="w-24 h-24 rounded-2xl object-cover border-2 border-[#5B21B6]/20"
                              />
                              <h4 className="font-display font-bold text-lg text-slate-900 mt-3 leading-snug">
                                {g.guardian_name}
                              </h4>
                              <div className="text-xs text-slate-600 mt-1">
                                Responsável por: <strong className="text-slate-900">{student.full_name}</strong>{' '}
                                <span className="font-mono text-[11px] text-slate-500">(RA {student.ra_code})</span>
                              </div>
                              <div className="text-[11px] font-semibold mt-0.5">
                                {g.relationship}
                                {g.guardian_code ? ` · Cód. ${g.guardian_code}` : ''} ·{' '}
                                <span className={g.pickup_authorized === 1 ? 'text-emerald-700' : 'text-red-700'}>
                                  {g.pickup_authorized === 1 ? 'Retirada Autorizada' : 'Retirada Bloqueada'}
                                </span>
                              </div>

                              <div className="mt-4 p-2 rounded-xl border border-slate-200 bg-slate-50">
                                <QrCodeImg value={g.guardian_badge_code || ''} size={108} />
                              </div>
                              <div className="mt-2 font-mono text-[11px] font-semibold text-slate-700 tracking-wider">
                                {g.guardian_badge_code}
                              </div>
                            </div>

                            <div className="bg-[#5B21B6] text-white text-[10px] text-center py-1.5 font-medium">
                              Sujeito à conferência presencial na portaria {schoolInfo.school_name}
                            </div>
                          </div>

                          {canEdit && !batchPrintMode && (
                            <div className="text-center no-print">
                              <button
                                type="button"
                                onClick={() => handleReissueGuardian(g.guardian_id)}
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B21B6] hover:underline"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                <span>Emitir 2ª Via (Novo QR do Responsável)</span>
                              </button>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
