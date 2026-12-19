import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import jsQR from 'jsqr';
import {
  AlertOctagon,
  Camera,
  CameraOff,
  CheckCircle2,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../../utils/api';
import { formatDateTimeBR } from '../../utils/formatters';
import type { AccessLog, Guardian, Student } from '../../types';
import { SafeImage } from '../SafeImage';

interface AccessControlModuleProps {
  canRegister: boolean;
}

interface LookupStudentResult {
  type: 'student';
  code: string;
  student: Student;
  guardians: Array<{
    guardian_id: number;
    guardian_code?: string;
    guardian_name: string;
    guardian_cpf: string;
    guardian_phone: string;
    guardian_photo_url: string;
    guardian_badge_code: string;
    relationship: string;
    pickup_authorized: number;
    authorization_notes: string;
  }>;
}

interface LookupGuardianResult {
  type: 'guardian';
  code: string;
  guardian: Guardian;
  linked_students: Array<{
    student_id: number;
    student_name: string;
    student_ra: string;
    student_photo_url: string;
    student_status: string;
    student_class_name: string;
    relationship: string;
    pickup_authorized: number;
    authorization_notes: string;
  }>;
}

type LookupResult = LookupStudentResult | LookupGuardianResult;

export function AccessControlModule({ canRegister }: AccessControlModuleProps) {
  const [qrInput, setQrInput] = useState('');
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [lookupError, setLookupError] = useState('');
  const [selectedGuardianId, setSelectedGuardianId] = useState<string>('');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [eventType, setEventType] = useState<'Entrada' | 'Saída'>('Saída');
  const [identityConfirmed, setIdentityConfirmed] = useState(false);
  const [notes, setNotes] = useState('');
  const [actionResult, setActionResult] = useState<{ ok: boolean; text: string } | null>(null);

  const [logs, setLogs] = useState<AccessLog[]>([]);
  const [sampleStudents, setSampleStudents] = useState<Student[]>([]);
  const [cameraActive, setCameraActive] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  async function loadLogsAndSamples() {
    try {
      const [logList, stList] = await Promise.all([
        apiRequest<AccessLog[]>('/api/access/logs'),
        apiRequest<Student[]>('/api/students'),
      ]);
      setLogs(logList);
      setSampleStudents(stList);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadLogsAndSamples();
    return () => stopCamera();
  }, []);

  function stopCamera() {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }

  async function startCamera() {
    setLookupError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play();
          scanLoop();
        }
      }, 100);
    } catch {
      setLookupError('Não foi possível acessar a câmera neste dispositivo. Utilize o leitor USB, upload de imagem ou busca pelo código.');
    }
  }

  function scanLoop() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !streamRef.current) return;
    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imgData.data, imgData.width, imgData.height);
        if (code && code.data) {
          stopCamera();
          setQrInput(code.data);
          performLookup(code.data);
          return;
        }
      }
    }
    rafRef.current = requestAnimationFrame(scanLoop);
  }

  async function handleImageQrUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setLookupError('');
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imgData.data, imgData.width, imgData.height);
        if (code?.data) {
          setQrInput(code.data);
          performLookup(code.data);
        } else {
          setLookupError('Nenhum QR Code legível foi detectado na imagem enviada.');
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  async function performLookup(codeToLookup: string) {
    const clean = codeToLookup.trim();
    if (!clean) return;
    setLookupError('');
    setActionResult(null);
    setIdentityConfirmed(false);
    try {
      const data = await apiRequest<LookupResult>(`/api/access/lookup?code=${encodeURIComponent(clean)}`);
      setLookup(data);
      if (data.type === 'student') {
        setSelectedStudentId(String(data.student.id));
        const firstAuth = data.guardians.find((g) => g.pickup_authorized === 1) || data.guardians[0];
        setSelectedGuardianId(firstAuth ? String(firstAuth.guardian_id) : '');
      } else {
        setSelectedGuardianId(String(data.guardian.id));
        setSelectedStudentId(data.linked_students[0] ? String(data.linked_students[0].student_id) : '');
      }
    } catch (err: unknown) {
      setLookup(null);
      setLookupError(err instanceof Error ? err.message : 'Código não localizado.');
    }
  }

  async function handleSubmitAccess(forceDeny = false) {
    if (!lookup) return;
    setActionResult(null);
    try {
      const res = await apiRequest<{ authorization_status: string; message: string }>('/api/access/register', {
        method: 'POST',
        body: JSON.stringify({
          student_id: Number(selectedStudentId),
          guardian_id: selectedGuardianId ? Number(selectedGuardianId) : null,
          event_type: eventType,
          qr_scanned: lookup.code,
          identity_confirmed: identityConfirmed,
          force_deny: forceDeny,
          verification_notes: notes,
        }),
      });
      setActionResult({ ok: res.authorization_status === 'Autorizado', text: res.message });
      setIdentityConfirmed(false);
      setNotes('');
      await loadLogsAndSamples();
    } catch (err: unknown) {
      setActionResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro ao registrar movimentação.',
      });
      await loadLogsAndSamples();
    }
  }

  // Determine current authorization preview
  let currentAuthorized = false;
  let currentAuthNote = '';
  if (lookup?.type === 'student') {
    const g = lookup.guardians.find((x) => String(x.guardian_id) === selectedGuardianId);
    if (lookup.student.enrollment_status !== 'Ativo') {
      currentAuthorized = false;
      currentAuthNote = `Matrícula do aluno está ${lookup.student.enrollment_status}.`;
    } else if (eventType === 'Entrada') {
      currentAuthorized = true;
      currentAuthNote = 'Aluno ativo para registro de entrada.';
    } else if (!g) {
      currentAuthorized = false;
      currentAuthNote = 'Selecione um responsável vinculado para autorizar a saída.';
    } else if (g.pickup_authorized !== 1) {
      currentAuthorized = false;
      currentAuthNote = g.authorization_notes || 'Responsável selecionado NÃO possui autorização para retirada.';
    } else {
      currentAuthorized = true;
      currentAuthNote = 'Vínculo verificado e autorizado para retirada mediante conferência presencial.';
    }
  } else if (lookup?.type === 'guardian') {
    const st = lookup.linked_students.find((x) => String(x.student_id) === selectedStudentId);
    if (!st) {
      currentAuthorized = false;
      currentAuthNote = 'Nenhum aluno vinculado selecionado.';
    } else if (st.student_status !== 'Ativo') {
      currentAuthorized = false;
      currentAuthNote = `Matrícula do aluno está ${st.student_status}.`;
    } else if (eventType === 'Saída' && st.pickup_authorized !== 1) {
      currentAuthorized = false;
      currentAuthNote = st.authorization_notes || 'Retirada BLOQUEADA para este responsável.';
    } else {
      currentAuthorized = true;
      currentAuthNote = 'Vínculo ativo. Obrigatório confirmar identidade presencialmente antes de liberar.';
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Scanner & Verification Panel */}
        <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-6 space-y-5">
          <div>
            <h3 className="font-display font-bold text-slate-900 text-lg flex items-center gap-2">
              <QrCode className="w-5 h-5 text-[#0052CC]" />
              <span>Leitura e Validação de Crachá QR Code</span>
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              A leitura do QR Code identifica os vínculos, mas a retirada exige conferência presencial obrigatória pelo funcionário.
            </p>
          </div>

          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              performLookup(qrInput);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              placeholder="Leia o QR Code ou digite RA/Código (ex.: 23445, 492812 ou SENEI-ALU-...)..."
              className="flex-1 px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0052CC]"
            />
            <button
              type="submit"
              className="px-4 py-2.5 rounded-lg bg-[#1A2E6C] hover:bg-[#0052CC] text-white text-sm font-semibold whitespace-nowrap"
            >
              Validar
            </button>
          </form>

          {/* Camera & Upload triggers */}
          <div className="flex flex-wrap items-center gap-2">
            {!cameraActive ? (
              <button
                type="button"
                onClick={startCamera}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Camera className="w-3.5 h-3.5 text-[#0052CC]" />
                <span>Ler com Câmera</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopCamera}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-300 bg-red-50 text-xs font-semibold text-red-700"
              >
                <CameraOff className="w-3.5 h-3.5" />
                <span>Desligar Câmera</span>
              </button>
            )}

            <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              <Upload className="w-3.5 h-3.5 text-[#5B21B6]" />
              <span>Ler de Imagem</span>
              <input type="file" accept="image/*" onChange={handleImageQrUpload} className="hidden" />
            </label>
          </div>

          {/* Quick test codes from existing records */}
          {sampleStudents.length > 0 && (() => {
            const blockedGuardian = sampleStudents
              .flatMap((s) => s.guardians || [])
              .find((g) => g.pickup_authorized === 0 && g.guardian_badge_code);
            const firstAuthorizedGuardian = sampleStudents
              .flatMap((s) => s.guardians || [])
              .find((g) => g.pickup_authorized === 1 && g.guardian_badge_code);
            return (
              <div className="text-xs text-slate-500">
                <span className="font-semibold text-slate-600">Leitura rápida de crachás cadastrados: </span>
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {sampleStudents.slice(0, 3).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setQrInput(s.badge_code);
                        performLookup(s.badge_code);
                      }}
                      className="px-2 py-1 rounded bg-slate-100 hover:bg-sky-50 border border-slate-200 font-mono text-[11px] text-slate-700"
                    >
                      {s.badge_code} ({s.full_name.split(' ')[0]} · RA {s.ra_code})
                    </button>
                  ))}
                  {firstAuthorizedGuardian?.guardian_badge_code && (
                    <button
                      type="button"
                      onClick={() => {
                        const code = firstAuthorizedGuardian.guardian_badge_code!;
                        setQrInput(code);
                        performLookup(code);
                      }}
                      className="px-2 py-1 rounded bg-sky-50 hover:bg-sky-100 border border-sky-200 font-mono text-[11px] text-[#1A2E6C]"
                    >
                      {firstAuthorizedGuardian.guardian_badge_code} ({firstAuthorizedGuardian.guardian_name?.split(' ')[0]})
                    </button>
                  )}
                  {blockedGuardian?.guardian_badge_code && (
                    <button
                      type="button"
                      onClick={() => {
                        const code = blockedGuardian.guardian_badge_code!;
                        setQrInput(code);
                        performLookup(code);
                      }}
                      className="px-2 py-1 rounded bg-red-50 hover:bg-red-100 border border-red-200 font-mono text-[11px] text-red-800"
                    >
                      {blockedGuardian.guardian_badge_code} ({blockedGuardian.guardian_name?.split(' ')[0]} — Bloqueado)
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

          {cameraActive && (
            <div className="rounded-xl overflow-hidden border border-slate-300 bg-black">
              <video ref={videoRef} className="w-full max-h-60 object-cover" muted playsInline />
              <canvas ref={canvasRef} className="hidden" />
            </div>
          )}

          {lookupError && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">{lookupError}</div>
          )}

          {actionResult && (
            <div
              className={`p-3.5 rounded-xl border text-sm flex items-center gap-2 ${
                actionResult.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {actionResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertOctagon className="w-4 h-4 shrink-0" />}
              <span>{actionResult.text}</span>
            </div>
          )}

          {/* Verification Result Card */}
          {lookup && (
            <div className="p-5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#1A2E6C]">
                  <span>{lookup.type === 'student' ? 'Crachá do Aluno' : 'Crachá do Responsável'}</span>
                  <span>·</span>
                  <span className="font-mono">{lookup.code}</span>
                </div>

                <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
                  {(['Entrada', 'Saída'] as const).map((ev) => (
                    <button
                      key={ev}
                      type="button"
                      onClick={() => setEventType(ev)}
                      className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                        eventType === ev ? 'bg-[#1A2E6C] text-white' : 'text-slate-600'
                      }`}
                    >
                      {ev}
                    </button>
                  ))}
                </div>
              </div>

              {lookup.type === 'student' ? (
                <div className="space-y-4">
                  <div className="flex items-center gap-3.5">
                    <SafeImage
                      src={lookup.student.photo_url}
                      alt={lookup.student.full_name}
                      className="w-16 h-16 rounded-xl object-cover border border-slate-200"
                    />
                    <div>
                      <div className="font-display font-bold text-slate-900">{lookup.student.full_name}</div>
                      <div className="text-xs text-slate-600">
                        {lookup.student.ra_code} · {lookup.student.class_name || 'Sem turma'} · Situação:{' '}
                        <strong>{lookup.student.enrollment_status}</strong>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Responsável Presente na Portaria
                    </label>
                    <select
                      value={selectedGuardianId}
                      onChange={(e) => setSelectedGuardianId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Sem acompanhante selecionado</option>
                      {lookup.guardians.map((g) => (
                        <option key={g.guardian_id} value={String(g.guardian_id)}>
                          {g.guardian_name} ({g.relationship}) —{' '}
                          {g.pickup_authorized === 1 ? 'AUTORIZADO' : 'NÃO AUTORIZADO'}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center gap-3.5">
                    <SafeImage
                      src={lookup.guardian.photo_url}
                      alt={lookup.guardian.full_name}
                      className="w-16 h-16 rounded-xl object-cover border border-slate-200"
                    />
                    <div>
                      <div className="font-display font-bold text-slate-900">{lookup.guardian.full_name}</div>
                      <div className="text-xs text-slate-600">
                        {lookup.guardian.guardian_code ? `Cód. ${lookup.guardian.guardian_code} · ` : ''}
                        CPF: {lookup.guardian.cpf} · Tel: {lookup.guardian.phone}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Aluno a ser retirado / entregue</label>
                    <select
                      value={selectedStudentId}
                      onChange={(e) => setSelectedStudentId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {lookup.linked_students.map((st) => (
                        <option key={st.student_id} value={String(st.student_id)}>
                          {st.student_name} ({st.student_class_name}) —{' '}
                          {st.pickup_authorized === 1 ? 'AUTORIZADO' : 'RETIRADA BLOQUEADA'}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* Authorization Status Alert */}
              <div
                className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                  currentAuthorized
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                {currentAuthorized ? (
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
                ) : (
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                )}
                <div>
                  <div className="font-bold">
                    {currentAuthorized ? 'Vínculo Apto para Conferência' : 'Atenção: Acesso/Retirada Não Autorizada'}
                  </div>
                  <div className="mt-0.5">{currentAuthNote}</div>
                </div>
              </div>

              {canRegister && (
                <div className="space-y-3 pt-1">
                  {eventType === 'Saída' && currentAuthorized && (
                    <label className="flex items-start gap-2 text-xs text-slate-800 bg-white p-3 rounded-lg border border-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={identityConfirmed}
                        onChange={(e) => setIdentityConfirmed(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span>
                        <strong>Conferência Presencial Obrigatória:</strong> Confirmo que verifiquei visualmente o rosto/documento do responsável autorizado antes de liberar a criança.
                      </span>
                    </label>
                  )}

                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Observações da portaria (opcional)..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  />

                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => handleSubmitAccess(true)}
                      className="px-3.5 py-2 rounded-lg border border-red-300 text-red-700 hover:bg-red-50 text-xs font-semibold"
                    >
                      Registrar Bloqueio / Negado
                    </button>
                    {currentAuthorized && (
                      <button
                        type="button"
                        onClick={() => handleSubmitAccess(false)}
                        className="px-4 py-2 rounded-lg bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-xs font-semibold"
                      >
                        Confirmar e Registrar {eventType}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Access Log Feed */}
        <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-6">
          <h3 className="font-display font-bold text-slate-900 text-base mb-4">
            Histórico de Entradas, Saídas e Bloqueios
          </h3>
          <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 pr-3">Data / Hora</th>
                  <th className="py-2.5 px-3">Aluno / Responsável</th>
                  <th className="py-2.5 px-3">Evento</th>
                  <th className="py-2.5 pl-3 text-right">Status / Porteiro</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDateTimeBR(log.recorded_at)}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{log.student_name}</div>
                      <div className="text-slate-500">
                        {log.guardian_name ? `Resp.: ${log.guardian_name}` : 'Sem acompanhante'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-slate-800">{log.event_type}</td>
                    <td className="py-2.5 pl-3 text-right">
                      <div
                        className={
                          log.authorization_status === 'Autorizado'
                            ? 'text-emerald-700 font-bold'
                            : 'text-red-700 font-bold'
                        }
                      >
                        {log.authorization_status}
                      </div>
                      <div className="text-[11px] text-slate-500">{log.verified_by_staff_name}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
