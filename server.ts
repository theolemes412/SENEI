import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { db, hashPassword, initDatabase, verifyPassword } from './src/db/database.ts';
import type { AccessLevel, StaffUser, UserType } from './src/types.ts';

dotenv.config();
initDatabase();

const PORT = 3000;
const SESSION_SECRET = process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const ENV_ADMIN_PASSCODE = process.env.SENEI_ADMIN_PASSCODE?.trim() || '';

interface AuthPayload {
  staffId: number;
  userType: UserType;
  login: string;
  accessLevel: AccessLevel;
  fullName: string;
  exp: number;
}

interface AuthedRequest extends Request {
  staffUser?: StaffUser;
}

function signToken(payload: AuthPayload): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token: string): AuthPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  if (!data || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as AuthPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

interface EnrollmentTokenPayload {
  scope: 'pre_enrollment';
  preEnrollmentId: number;
  email: string;
  exp: number;
}

function signEnrollmentToken(preEnrollmentId: number, email: string): string {
  const payload: EnrollmentTokenPayload = {
    scope: 'pre_enrollment',
    preEnrollmentId,
    email: email.trim().toLowerCase(),
    exp: Date.now() + 2 * 60 * 60 * 1000,
  };
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyEnrollmentToken(token: string): EnrollmentTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  if (!data || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as EnrollmentTokenPayload;
    if (parsed.scope !== 'pre_enrollment' || !parsed.preEnrollmentId || !parsed.email) return null;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function matchesIntendedStage(cls: { name: string; stage: string }, intendedStage: string): boolean {
  const norm = (intendedStage || '').toLowerCase();
  if (norm.includes('infantil')) return cls.stage === 'Educação Infantil';
  if (norm.includes('1º ao 3º') || norm.includes('6 a 8')) {
    return cls.stage === 'Ensino Fundamental I' && /1º|2º|3º/.test(cls.name);
  }
  if (norm.includes('4º e 5º') || norm.includes('9 a 10')) {
    return cls.stage === 'Ensino Fundamental I' && /4º|5º/.test(cls.name);
  }
  if (norm.includes('fundamental')) return cls.stage === 'Ensino Fundamental I';
  return true;
}

interface ClassVacancyRow {
  id: number;
  name: string;
  stage: string;
  age_range: string;
  period: string;
  capacity: number;
  monthly_fee_cents: number;
  active_count: number;
  reserved_count: number;
  available_seats: number;
}

function listActiveClassesWithVacancy(excludePreEnrollmentId?: number): ClassVacancyRow[] {
  const excludeId = excludePreEnrollmentId ?? -1;
  const rows = db
    .prepare(
      `SELECT c.id, c.name, c.stage, c.age_range, c.period, c.capacity, c.monthly_fee_cents,
              (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.enrollment_status = 'Ativo') as active_count,
              (SELECT COUNT(*) FROM pre_enrollments p WHERE p.assigned_class_id = c.id AND p.status = 'Vaga Disponível' AND p.id != ?) as reserved_count
       FROM classes c
       WHERE c.status = 'Ativa'
       ORDER BY c.id ASC`
    )
    .all(excludeId) as Array<{
    id: number;
    name: string;
    stage: string;
    age_range: string;
    period: string;
    capacity: number;
    monthly_fee_cents: number;
    active_count: number;
    reserved_count: number;
  }>;
  return rows.map((r) => ({
    ...r,
    available_seats: Math.max(0, r.capacity - r.active_count - r.reserved_count),
  }));
}

function findAvailableClassForEnrollment(
  intendedStage: string,
  intendedPeriod: string,
  preferredClassId?: number | null,
  excludePreEnrollmentId?: number
): ClassVacancyRow | null {
  const classes = listActiveClassesWithVacancy(excludePreEnrollmentId);
  if (preferredClassId) {
    const exact = classes.find((c) => c.id === preferredClassId);
    if (exact) {
      return exact.available_seats > 0 ? exact : null;
    }
  }
  const matchingStage = classes.filter((c) => matchesIntendedStage(c, intendedStage));
  const candidates = matchingStage.length > 0 ? matchingStage : [];
  const exactPeriod = candidates.find((c) => c.period === intendedPeriod && c.available_seats > 0);
  if (exactPeriod) return exactPeriod;
  const anyPeriod = candidates.find((c) => c.available_seats > 0);
  return anyPeriod || null;
}

function createEnrollmentNotification(opts: {
  preEnrollmentId: number;
  recipientName: string;
  recipientEmail: string;
  recipientPhone: string;
  title: string;
  message: string;
  notificationType: 'RECEBIDA' | 'FILA_ESPERA' | 'VAGA_DISPONIVEL' | 'MATRICULA_CONFIRMADA';
}): void {
  db.prepare(
    `INSERT INTO enrollment_notifications (
      pre_enrollment_id, channel, recipient_name, recipient_email, recipient_phone,
      title, message, notification_type
    ) VALUES (?, 'Portal / E-mail / WhatsApp', ?, ?, ?, ?, ?, ?)`
  ).run(
    opts.preEnrollmentId,
    opts.recipientName,
    opts.recipientEmail,
    opts.recipientPhone,
    opts.title,
    opts.message,
    opts.notificationType
  );
}

function processWaitlistForVacancies(actor?: StaffUser | null): {
  notified_count: number;
  notified_protocols: string[];
} {
  const waiting = db
    .prepare(
      `SELECT id, protocol_code, student_name, intended_stage, intended_period,
              guardian_name, guardian_phone, guardian_email, assigned_class_id
       FROM pre_enrollments
       WHERE status = 'Aguardando Vaga'
       ORDER BY created_at ASC, id ASC`
    )
    .all() as Array<{
    id: number;
    protocol_code: string;
    student_name: string;
    intended_stage: string;
    intended_period: string;
    guardian_name: string;
    guardian_phone: string;
    guardian_email: string;
    assigned_class_id: number | null;
  }>;

  const { defaultFeeCents } = getDefaultTuitionSettings();
  let notifiedCount = 0;
  const notifiedProtocols: string[] = [];

  const tx = db.transaction(() => {
    for (const pe of waiting) {
      const matched = findAvailableClassForEnrollment(
        pe.intended_stage,
        pe.intended_period,
        pe.assigned_class_id,
        pe.id
      );
      if (!matched) continue;
      const feeCents = matched.monthly_fee_cents || defaultFeeCents;
      db.prepare(
        `UPDATE pre_enrollments
         SET status = 'Vaga Disponível',
             assigned_class_id = ?,
             reserved_fee_cents = ?,
             notified_at = datetime('now')
         WHERE id = ?`
      ).run(matched.id, feeCents, pe.id);

      const feeLabel = `R$ ${(feeCents / 100).toFixed(2).replace('.', ',')}`;
      createEnrollmentNotification({
        preEnrollmentId: pe.id,
        recipientName: pe.guardian_name,
        recipientEmail: pe.guardian_email,
        recipientPhone: pe.guardian_phone,
        title: `Vaga liberada para ${pe.student_name}!`,
        message: `Ótima notícia! Surgiu uma vaga na turma ${matched.name} (${matched.period}). Use o protocolo ${pe.protocol_code} para efetuar o pagamento da matrícula (${feeLabel}) e gerar imediatamente os registros oficiais da criança e do responsável.`,
        notificationType: 'VAGA_DISPONIVEL',
      });

      writeAudit(
        actor ?? null,
        'NOTIFY',
        'PRE_ENROLLMENT',
        pe.id,
        `Notificou ${pe.guardian_name} sobre vaga disponível (${matched.name}) para ${pe.student_name} (${pe.protocol_code}).`
      );
      notifiedCount++;
      notifiedProtocols.push(pe.protocol_code);
    }
  });
  tx();

  return { notified_count: notifiedCount, notified_protocols: notifiedProtocols };
}

function getWaitlistPosition(peId: number): number | null {
  const row = db.prepare(`SELECT created_at, id, status FROM pre_enrollments WHERE id = ?`).get(peId) as
    | { created_at: string; id: number; status: string }
    | undefined;
  if (!row || row.status !== 'Aguardando Vaga') return null;
  const pos = db
    .prepare(
      `SELECT COUNT(*) as c FROM pre_enrollments
       WHERE status = 'Aguardando Vaga' AND (created_at < ? OR (created_at = ? AND id <= ?))`
    )
    .get(row.created_at, row.created_at, row.id) as { c: number };
  return pos.c;
}

function buildEnrollmentLookupResponse(peId: number) {
  const row = db
    .prepare(
      `SELECT p.*,
              c.name as assigned_class_name, c.stage as assigned_class_stage, c.period as assigned_class_period,
              s.ra_code as student_ra, s.badge_code as student_badge_code,
              g.guardian_code as guardian_code, g.badge_code as guardian_badge_code
       FROM pre_enrollments p
       LEFT JOIN classes c ON p.assigned_class_id = c.id
       LEFT JOIN students s ON p.student_id = s.id
       LEFT JOIN guardians g ON p.guardian_id = g.id
       WHERE p.id = ?`
    )
    .get(peId) as Record<string, unknown> | undefined;
  if (!row) return null;

  const notifications = db
    .prepare(
      `SELECT id, pre_enrollment_id, channel, recipient_name, recipient_email, recipient_phone,
              title, message, notification_type, read_at, created_at
       FROM enrollment_notifications
       WHERE pre_enrollment_id = ?
       ORDER BY created_at DESC, id DESC`
    )
    .all(peId);

  return {
    enrollment: {
      ...row,
      waitlist_position: getWaitlistPosition(peId),
    },
    notifications,
  };
}

function sanitizePhotoUrl(input: unknown): string {
  if (typeof input !== 'string') return '';
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/src/assets/images/') || trimmed.startsWith('/assets/aistudio/')) {
    return trimmed;
  }
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed;
  }
  return '';
}

function writeAudit(
  actor: StaffUser | null,
  action: string,
  entityType: string,
  entityId: string | number,
  summary: string
): void {
  db.prepare(
    `INSERT INTO audit_logs (actor_staff_id, actor_name, action, entity_type, entity_id, summary) VALUES (?, ?, ?, ?, ?, ?)`
  ).run(actor?.id ?? null, actor?.full_name ?? 'Sistema SENEI', action, entityType, String(entityId), summary);
}

function getStaffById(id: number): StaffUser | undefined {
  const row = db
    .prepare(
      `SELECT id, full_name, cpf, email, phone, role_title, access_level, login, status, created_at FROM staff WHERE id = ?`
    )
    .get(id) as StaffUser | undefined;
  if (!row) return undefined;
  return { ...row, user_type: 'staff' };
}

function getPortalUserByAccountId(accountId: number): StaffUser | undefined {
  const acc = db
    .prepare(`SELECT * FROM portal_accounts WHERE id = ?`)
    .get(accountId) as
    | {
        id: number;
        account_type: 'responsavel' | 'aluno';
        guardian_id: number | null;
        student_id: number | null;
        login: string;
        status: 'Ativo' | 'Inativo';
        created_at: string;
      }
    | undefined;
  if (!acc) return undefined;

  if (acc.account_type === 'responsavel' && acc.guardian_id) {
    const g = db.prepare(`SELECT * FROM guardians WHERE id = ?`).get(acc.guardian_id) as
      | { full_name: string; cpf: string; email: string; phone: string; guardian_code: string | null }
      | undefined;
    if (!g) return undefined;
    return {
      id: acc.id,
      full_name: g.full_name,
      cpf: g.cpf,
      email: g.email,
      phone: g.phone,
      role_title: g.guardian_code ? `Responsável (Cód. ${g.guardian_code})` : 'Pai / Responsável',
      access_level: 'responsavel',
      user_type: 'guardian',
      guardian_id: acc.guardian_id,
      student_id: null,
      login: acc.login,
      status: acc.status,
      created_at: acc.created_at,
    };
  }

  if (acc.account_type === 'aluno' && acc.student_id) {
    const s = db.prepare(`SELECT * FROM students WHERE id = ?`).get(acc.student_id) as
      | { full_name: string; cpf: string; ra_code: string; enrollment_status: string }
      | undefined;
    if (!s) return undefined;
    return {
      id: acc.id,
      full_name: s.full_name,
      cpf: s.cpf || s.ra_code,
      email: '',
      phone: '',
      role_title: `Aluno (RA ${s.ra_code})`,
      access_level: 'aluno',
      user_type: 'student',
      guardian_id: null,
      student_id: acc.student_id,
      login: acc.login,
      status: acc.status,
      created_at: acc.created_at,
    };
  }

  return undefined;
}

function resolveUserFromPayload(payload: AuthPayload): StaffUser | undefined {
  if (payload.userType === 'guardian' || payload.userType === 'student') {
    return getPortalUserByAccountId(payload.staffId);
  }
  return getStaffById(payload.staffId);
}

function isSystemInitialized(): boolean {
  if (ENV_ADMIN_PASSCODE.length > 0) return true;
  const row = db
    .prepare(
      `SELECT COUNT(*) as c FROM staff WHERE access_level = 'admin' AND status = 'Ativo' AND password_hash != ''`
    )
    .get() as { c: number };
  return row.c > 0;
}

function refreshOverdueTuitions(): void {
  const today = new Date().toISOString().slice(0, 10);
  const fineRow = db.prepare(`SELECT value FROM school_settings WHERE key = 'late_fine_percent'`).get() as
    | { value: string }
    | undefined;
  const interestRow = db.prepare(`SELECT value FROM school_settings WHERE key = 'daily_interest_percent'`).get() as
    | { value: string }
    | undefined;
  const finePct = parseFloat(fineRow?.value || '2.0') / 100;
  const dailyInterestPct = parseFloat(interestRow?.value || '0.033') / 100;

  const overdueRows = db
    .prepare(
      `SELECT id, base_amount_cents, discount_cents, due_date, status FROM tuitions WHERE status IN ('Pendente', 'Atrasado') AND due_date < ?`
    )
    .all(today) as Array<{
    id: number;
    base_amount_cents: number;
    discount_cents: number;
    due_date: string;
    status: string;
  }>;

  if (overdueRows.length === 0) return;
  const updateStmt = db.prepare(
    `UPDATE tuitions SET status = 'Atrasado', fine_cents = ?, interest_cents = ?, total_amount_cents = ? WHERE id = ?`
  );
  const tx = db.transaction(() => {
    const todayMs = new Date(today).getTime();
    for (const row of overdueRows) {
      const dueMs = new Date(row.due_date).getTime();
      const daysLate = Math.max(1, Math.floor((todayMs - dueMs) / 86400000));
      const principal = Math.max(0, row.base_amount_cents - row.discount_cents);
      const fine = Math.round(principal * finePct);
      const interest = Math.round(principal * dailyInterestPct * daysLate);
      const total = principal + fine + interest;
      updateStmt.run(fine, interest, total, row.id);
    }
  });
  tx();
}

function listMonthsBetween(startYYYYMM: string, endYYYYMM: string): string[] {
  if (!/^\d{4}-\d{2}$/.test(startYYYYMM) || !/^\d{4}-\d{2}$/.test(endYYYYMM)) return [];
  if (startYYYYMM > endYYYYMM) return [];
  const [sy, sm] = startYYYYMM.split('-').map(Number);
  const [ey, em] = endYYYYMM.split('-').map(Number);
  const result: string[] = [];
  let y = sy;
  let m = sm;
  let guard = 0;
  while ((y < ey || (y === ey && m <= em)) && guard < 120) {
    result.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
    guard++;
  }
  return result;
}

function addMonthsYYYYMM(baseYYYYMM: string, offset: number): string {
  const [y, m] = baseYYYYMM.split('-').map(Number);
  const totalMonths = y * 12 + (m - 1) + offset;
  const nextY = Math.floor(totalMonths / 12);
  const nextM = (totalMonths % 12) + 1;
  return `${nextY}-${String(nextM).padStart(2, '0')}`;
}

function getDefaultTuitionSettings(): { defaultFeeCents: number; defaultDueDay: number } {
  const feeRow = db.prepare(`SELECT value FROM school_settings WHERE key = 'default_monthly_fee_cents'`).get() as
    | { value: string }
    | undefined;
  const dueRow = db.prepare(`SELECT value FROM school_settings WHERE key = 'default_due_day'`).get() as
    | { value: string }
    | undefined;
  const defaultFeeCents = Math.max(1000, parseInt(feeRow?.value || '115000', 10) || 115000);
  const rawDay = parseInt(dueRow?.value || '10', 10) || 10;
  const defaultDueDay = Math.min(28, Math.max(1, rawDay));
  return { defaultFeeCents, defaultDueDay };
}

function buildDueDateForMonth(yyyyMm: string, dueDay: number): string {
  const day = Math.min(28, Math.max(1, dueDay));
  return `${yyyyMm}-${String(day).padStart(2, '0')}`;
}

interface StudentFinancialSummaryRow {
  student_id: number;
  student_name: string;
  student_ra: string;
  class_name: string | null;
  enrollment_date: string;
  enrollment_status: string;
  current_date: string;
  monthly_fee_cents: number;
  expected_installments_since_enrollment: number;
  generated_count: number;
  generated_until_today_count: number;
  missing_months_count: number;
  missing_months: string[];
  paid_count: number;
  paid_on_time_count: number;
  paid_late_count: number;
  advance_paid_count: number;
  pending_count: number;
  overdue_count: number;
  overdue_cents: number;
  pending_cents: number;
  total_paid_cents: number;
  had_debt_ever: boolean;
  debt_status_label: 'Dívida ativa' | 'Já teve atraso (quitado)' | 'Sempre em dia';
  next_advance_month: string;
}

function computeStudentFinancialSummaries(studentIds?: number[]): {
  currentDate: string;
  summaries: StudentFinancialSummaryRow[];
} {
  refreshOverdueTuitions();
  const currentDate = new Date().toISOString().slice(0, 10);
  const currentMonth = currentDate.slice(0, 7);
  const { defaultFeeCents } = getDefaultTuitionSettings();

  if (studentIds && studentIds.length === 0) {
    return { currentDate, summaries: [] };
  }

  let studentsSql = `
    SELECT s.id, s.full_name, s.ra_code, s.enrollment_date, s.enrollment_status,
           c.name as class_name, COALESCE(c.monthly_fee_cents, ?) as monthly_fee_cents
    FROM students s
    LEFT JOIN classes c ON s.class_id = c.id
  `;
  const studentParams: Array<number> = [defaultFeeCents];
  if (studentIds && studentIds.length > 0) {
    const placeholders = studentIds.map(() => '?').join(',');
    studentsSql += ` WHERE s.id IN (${placeholders})`;
    studentParams.push(...studentIds);
  }
  studentsSql += ` ORDER BY s.full_name ASC`;

  const students = db.prepare(studentsSql).all(...studentParams) as Array<{
    id: number;
    full_name: string;
    ra_code: string;
    enrollment_date: string;
    enrollment_status: string;
    class_name: string | null;
    monthly_fee_cents: number;
  }>;

  if (students.length === 0) {
    return { currentDate, summaries: [] };
  }

  const targetIds = students.map((s) => s.id);
  const tPlaceholders = targetIds.map(() => '?').join(',');
  const tuitions = db
    .prepare(
      `SELECT id, student_id, reference_month, due_date, status, paid_at,
              fine_cents, interest_cents, total_amount_cents
       FROM tuitions
       WHERE student_id IN (${tPlaceholders}) AND status != 'Cancelado'`
    )
    .all(...targetIds) as Array<{
    id: number;
    student_id: number;
    reference_month: string;
    due_date: string;
    status: string;
    paid_at: string | null;
    fine_cents: number;
    interest_cents: number;
    total_amount_cents: number;
  }>;

  const byStudent = new Map<number, typeof tuitions>();
  for (const t of tuitions) {
    const arr = byStudent.get(t.student_id) || [];
    arr.push(t);
    byStudent.set(t.student_id, arr);
  }

  const summaries: StudentFinancialSummaryRow[] = students.map((st) => {
    const rows = byStudent.get(st.id) || [];
    const enrollYM =
      typeof st.enrollment_date === 'string' && /^\d{4}-\d{2}/.test(st.enrollment_date)
        ? st.enrollment_date.slice(0, 7)
        : currentMonth;
    const expectedMonths = listMonthsBetween(enrollYM, currentMonth);
    const activeMonths = new Set(rows.map((r) => r.reference_month));
    const missingMonths = expectedMonths.filter((m) => !activeMonths.has(m));

    let paidCount = 0;
    let paidOnTimeCount = 0;
    let paidLateCount = 0;
    let advancePaidCount = 0;
    let pendingCount = 0;
    let overdueCount = 0;
    let overdueCents = 0;
    let pendingCents = 0;
    let totalPaidCents = 0;
    let generatedUntilTodayCount = 0;
    let maxMonth = currentMonth;

    for (const r of rows) {
      if (r.reference_month <= currentMonth) {
        generatedUntilTodayCount++;
      }
      if (r.reference_month > maxMonth) {
        maxMonth = r.reference_month;
      }

      if (r.status === 'Pago') {
        paidCount++;
        totalPaidCents += r.total_amount_cents;
        if (r.reference_month > currentMonth) {
          advancePaidCount++;
        }
        const paidDate = r.paid_at ? r.paid_at.slice(0, 10) : '';
        const wasLate =
          (Boolean(paidDate) && Boolean(r.due_date) && paidDate > r.due_date) ||
          r.fine_cents > 0 ||
          r.interest_cents > 0;
        if (wasLate) {
          paidLateCount++;
        } else {
          paidOnTimeCount++;
        }
      } else if (r.status === 'Atrasado') {
        overdueCount++;
        overdueCents += r.total_amount_cents;
      } else if (r.status === 'Pendente') {
        pendingCount++;
        pendingCents += r.total_amount_cents;
      }
    }

    const hadDebtEver = overdueCount > 0 || paidLateCount > 0;
    const debtStatusLabel: StudentFinancialSummaryRow['debt_status_label'] =
      overdueCount > 0 ? 'Dívida ativa' : paidLateCount > 0 ? 'Já teve atraso (quitado)' : 'Sempre em dia';

    return {
      student_id: st.id,
      student_name: st.full_name,
      student_ra: st.ra_code,
      class_name: st.class_name,
      enrollment_date: st.enrollment_date,
      enrollment_status: st.enrollment_status,
      current_date: currentDate,
      monthly_fee_cents: st.monthly_fee_cents,
      expected_installments_since_enrollment: expectedMonths.length,
      generated_count: rows.length,
      generated_until_today_count: generatedUntilTodayCount,
      missing_months_count: missingMonths.length,
      missing_months: missingMonths,
      paid_count: paidCount,
      paid_on_time_count: paidOnTimeCount,
      paid_late_count: paidLateCount,
      advance_paid_count: advancePaidCount,
      pending_count: pendingCount,
      overdue_count: overdueCount,
      overdue_cents: overdueCents,
      pending_cents: pendingCents,
      total_paid_cents: totalPaidCents,
      had_debt_ever: hadDebtEver,
      debt_status_label: debtStatusLabel,
      next_advance_month: addMonthsYYYYMM(maxMonth, 1),
    };
  });

  return { currentDate, summaries };
}

function requirePortalAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Autenticação necessária.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Sessão expirada ou inválida. Faça login novamente.' });
    return;
  }
  const user = resolveUserFromPayload(payload);
  if (!user || user.status !== 'Ativo') {
    res.status(403).json({ error: 'Conta inativa ou não encontrada.' });
    return;
  }
  req.staffUser = user;
  next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  requirePortalAuth(req, res, () => {
    if (!req.staffUser || req.staffUser.user_type !== 'staff') {
      res.status(403).json({ error: 'Acesso restrito a funcionários e administradores.' });
      return;
    }
    next();
  });
}

function requireRole(...allowed: AccessLevel[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const user = req.staffUser;
    if (!user) {
      res.status(401).json({ error: 'Não autenticado.' });
      return;
    }
    if (user.access_level === 'admin' || allowed.includes(user.access_level)) {
      next();
      return;
    }
    res.status(403).json({ error: 'Seu perfil de acesso não possui permissão para esta operação.' });
  };
}

function generateUniqueCode(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function getSettingNumber(key: string): number {
  const row = db.prepare(`SELECT value FROM school_settings WHERE key = ?`).get(key) as { value: string } | undefined;
  const parsed = row ? Number.parseInt(row.value, 10) : 0;
  return Number.isFinite(parsed) ? parsed : 0;
}

function peekNextCodes(): { next_student_ra: string; next_guardian_code: string } {
  const maxStudentRow = db
    .prepare(
      `SELECT COALESCE(MAX(CASE WHEN ra_code GLOB '[0-9]*' THEN CAST(ra_code AS INTEGER) ELSE 0 END), 0) as m FROM students`
    )
    .get() as { m: number };
  const lastStudentSetting = getSettingNumber('last_student_ra');
  let nextStudent = Math.max(23444, maxStudentRow.m, lastStudentSetting) + 1;
  while (db.prepare(`SELECT id FROM students WHERE ra_code = ?`).get(String(nextStudent))) {
    nextStudent += 1;
  }

  const maxGuardianRow = db
    .prepare(
      `SELECT COALESCE(MAX(CASE WHEN guardian_code GLOB '[0-9]*' THEN CAST(guardian_code AS INTEGER) ELSE 0 END), 0) as m FROM guardians`
    )
    .get() as { m: number };
  const lastGuardianSetting = getSettingNumber('last_guardian_code');
  let nextGuardian = Math.max(492811, maxGuardianRow.m, lastGuardianSetting) + 1;
  while (db.prepare(`SELECT id FROM guardians WHERE guardian_code = ?`).get(String(nextGuardian))) {
    nextGuardian += 1;
  }

  return {
    next_student_ra: String(nextStudent),
    next_guardian_code: String(nextGuardian),
  };
}

function allocateNextStudentRa(): string {
  const { next_student_ra } = peekNextCodes();
  db.prepare(
    `INSERT INTO school_settings (key, value) VALUES ('last_student_ra', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(next_student_ra);
  return next_student_ra;
}

function allocateNextGuardianCode(): string {
  const { next_guardian_code } = peekNextCodes();
  db.prepare(
    `INSERT INTO school_settings (key, value) VALUES ('last_guardian_code', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(next_guardian_code);
  return next_guardian_code;
}

function upsertPortalCredential(opts: {
  accountType: 'responsavel' | 'aluno';
  targetId: number;
  defaultLogin: string;
  loginInput: unknown;
  passwordInput: unknown;
  portalStatusInput?: unknown;
  actor: StaffUser;
}): { ok: true } | { ok: false; error: string } {
  const rawPass = typeof opts.passwordInput === 'string' ? opts.passwordInput : '';
  const rawLogin = typeof opts.loginInput === 'string' ? opts.loginInput.trim().toLowerCase() : '';
  const hasPass = rawPass.length > 0;
  const hasLogin = rawLogin.length > 0;

  const col = opts.accountType === 'responsavel' ? 'guardian_id' : 'student_id';
  const existingAcc = db
    .prepare(`SELECT id, login, password_hash, status FROM portal_accounts WHERE account_type = ? AND ${col} = ?`)
    .get(opts.accountType, opts.targetId) as
    | { id: number; login: string; password_hash: string; status: string }
    | undefined;

  if (!hasPass && !hasLogin) {
    if (
      existingAcc &&
      (opts.portalStatusInput === 'Ativo' || opts.portalStatusInput === 'Inativo') &&
      opts.portalStatusInput !== existingAcc.status
    ) {
      db.prepare(`UPDATE portal_accounts SET status = ? WHERE id = ?`).run(opts.portalStatusInput, existingAcc.id);
      writeAudit(
        opts.actor,
        'UPDATE',
        'PORTAL_ACCOUNT',
        existingAcc.id,
        `Alterou situação da conta "${existingAcc.login}" para ${opts.portalStatusInput}.`
      );
    }
    return { ok: true };
  }

  if ((!existingAcc || !existingAcc.password_hash) && !hasPass) {
    return { ok: false, error: 'Informe uma senha (mínimo 6 caracteres) para ativar o primeiro acesso ao portal.' };
  }
  if (hasPass && rawPass.length < 6) {
    return { ok: false, error: 'A senha de acesso ao portal deve ter pelo menos 6 caracteres.' };
  }

  const nextLogin = (hasLogin ? rawLogin : existingAcc?.login || opts.defaultLogin).toLowerCase();
  if (nextLogin.length < 3) {
    return { ok: false, error: 'O login de acesso ao portal deve ter pelo menos 3 caracteres.' };
  }

  const takenStaff = db.prepare(`SELECT id FROM staff WHERE LOWER(login) = ?`).get(nextLogin);
  if (takenStaff) {
    return { ok: false, error: 'Este login já pertence a um funcionário ou administrador.' };
  }
  const takenPortal = existingAcc
    ? db.prepare(`SELECT id FROM portal_accounts WHERE LOWER(login) = ? AND id != ?`).get(nextLogin, existingAcc.id)
    : db.prepare(`SELECT id FROM portal_accounts WHERE LOWER(login) = ?`).get(nextLogin);
  if (takenPortal) {
    return { ok: false, error: 'Este login já está em uso por outra conta de pai ou aluno.' };
  }

  const nextStatus =
    opts.portalStatusInput === 'Inativo' || opts.portalStatusInput === 'Ativo'
      ? opts.portalStatusInput
      : existingAcc?.status || 'Ativo';

  if (existingAcc) {
    const nextHash = hasPass ? hashPassword(rawPass) : existingAcc.password_hash;
    db.prepare(`UPDATE portal_accounts SET login = ?, password_hash = ?, status = ? WHERE id = ?`).run(
      nextLogin,
      nextHash,
      nextStatus,
      existingAcc.id
    );
    writeAudit(
      opts.actor,
      'UPDATE',
      'PORTAL_ACCOUNT',
      existingAcc.id,
      `Atualizou credencial de portal (${opts.accountType}) para "${nextLogin}".`
    );
  } else {
    const guardianId = opts.accountType === 'responsavel' ? opts.targetId : null;
    const studentId = opts.accountType === 'aluno' ? opts.targetId : null;
    const resAcc = db
      .prepare(
        `INSERT INTO portal_accounts (account_type, guardian_id, student_id, login, password_hash, status)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(opts.accountType, guardianId, studentId, nextLogin, hashPassword(rawPass), nextStatus);
    writeAudit(
      opts.actor,
      'CREATE',
      'PORTAL_ACCOUNT',
      Number(resAcc.lastInsertRowid),
      `Criou acesso ao portal (${opts.accountType}) com login "${nextLogin}".`
    );
  }

  return { ok: true };
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // ==================== PUBLIC ROUTES ====================
  app.get('/api/public/info', (_req: Request, res: Response) => {
    const settingsRows = db.prepare('SELECT key, value FROM school_settings').all() as Array<{
      key: string;
      value: string;
    }>;
    const settings: Record<string, string> = {};
    for (const r of settingsRows) settings[r.key] = r.value;

    const classes = listActiveClassesWithVacancy().map((c) => ({
      id: c.id,
      name: c.name,
      stage: c.stage,
      age_range: c.age_range,
      period: c.period,
      monthly_fee_cents: c.monthly_fee_cents,
      capacity: c.capacity,
      student_count: c.active_count,
      reserved_count: c.reserved_count,
      available_seats: c.available_seats,
    }));

    res.json({
      school_name: settings.school_name || 'SENEI',
      legal_name: settings.legal_name || 'Serviço Nacional de Educação Infantil',
      phone: settings.phone || '(11) 3482-9100',
      email: settings.email || 'secretaria@senei.edu.br',
      address: settings.address || '',
      academic_year: settings.academic_year || '2026',
      lgpd_dpo_name: settings.lgpd_dpo_name || '',
      lgpd_dpo_email: settings.lgpd_dpo_email || '',
      classes,
    });
  });

  app.post('/api/public/pre-enrollments', (req: Request, res: Response) => {
    const {
      student_name,
      birth_date,
      intended_stage,
      intended_period,
      preferred_class_id,
      guardian_name,
      guardian_cpf,
      guardian_phone,
      guardian_email,
      notes,
    } = req.body ?? {};

    if (
      typeof student_name !== 'string' ||
      student_name.trim().length < 3 ||
      typeof birth_date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(birth_date.trim()) ||
      typeof guardian_name !== 'string' ||
      guardian_name.trim().length < 3 ||
      typeof guardian_phone !== 'string' ||
      guardian_phone.trim().length < 8 ||
      typeof guardian_email !== 'string' ||
      !guardian_email.includes('@')
    ) {
      res.status(400).json({ error: 'Preencha todos os campos obrigatórios corretamente.' });
      return;
    }

    const cleanStage =
      typeof intended_stage === 'string' && intended_stage.trim()
        ? intended_stage.trim().slice(0, 100)
        : 'Educação Infantil (4 a 5 anos)';
    const cleanPeriod =
      typeof intended_period === 'string' && ['Manhã', 'Tarde', 'Integral'].includes(intended_period)
        ? intended_period
        : 'Manhã';
    const cleanEmail = guardian_email.trim().toLowerCase();
    const cleanCpf = typeof guardian_cpf === 'string' ? guardian_cpf.trim().slice(0, 20) : '';
    const prefClassId =
      preferred_class_id !== undefined && preferred_class_id !== null && preferred_class_id !== ''
        ? Number(preferred_class_id)
        : null;
    if (prefClassId !== null && (!Number.isInteger(prefClassId) || prefClassId <= 0)) {
      res.status(400).json({ error: 'Turma selecionada inválida.' });
      return;
    }
    if (prefClassId !== null) {
      const existsClass = db.prepare(`SELECT id FROM classes WHERE id = ? AND status = 'Ativa'`).get(prefClassId);
      if (!existsClass) {
        res.status(400).json({ error: 'Turma selecionada não está disponível.' });
        return;
      }
    }

    const { defaultFeeCents } = getDefaultTuitionSettings();
    const year = new Date().getFullYear();

    const submitTx = db.transaction(() => {
      const matched = findAvailableClassForEnrollment(cleanStage, cleanPeriod, prefClassId);
      const hasVacancy = Boolean(matched);
      const status = hasVacancy ? 'Vaga Disponível' : 'Aguardando Vaga';
      const assignedClassId = matched ? matched.id : prefClassId;
      const reservedFeeCents = matched ? matched.monthly_fee_cents || defaultFeeCents : 0;

      const result = db
        .prepare(
          `INSERT INTO pre_enrollments (
            protocol_code, student_name, birth_date, intended_stage, intended_period,
            guardian_name, guardian_cpf, guardian_phone, guardian_email, notes,
            status, assigned_class_id, reserved_fee_cents, notified_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          null,
          student_name.trim(),
          birth_date.trim(),
          cleanStage,
          cleanPeriod,
          guardian_name.trim(),
          cleanCpf,
          guardian_phone.trim(),
          cleanEmail,
          typeof notes === 'string' ? notes.trim().slice(0, 600) : '',
          status,
          assignedClassId,
          reservedFeeCents,
          hasVacancy ? new Date().toISOString().replace('T', ' ').slice(0, 19) : null
        );

      const id = Number(result.lastInsertRowid);
      const protocolCode = `MAT-${year}-${String(id).padStart(4, '0')}`;
      db.prepare(`UPDATE pre_enrollments SET protocol_code = ? WHERE id = ?`).run(protocolCode, id);

      if (hasVacancy && matched) {
        const feeLabel = `R$ ${(reservedFeeCents / 100).toFixed(2).replace('.', ',')}`;
        createEnrollmentNotification({
          preEnrollmentId: id,
          recipientName: guardian_name.trim(),
          recipientEmail: cleanEmail,
          recipientPhone: guardian_phone.trim(),
          title: `Vaga confirmada para ${student_name.trim()}!`,
          message: `Recebemos sua solicitação (${protocolCode}) e há vaga disponível na turma ${matched.name} (${matched.period}). Efetue o pagamento da matrícula (${feeLabel}) para gerar automaticamente o registro da criança (RA) e o seu registro de responsável.`,
          notificationType: 'VAGA_DISPONIVEL',
        });
      } else {
        const pos = getWaitlistPosition(id) ?? 1;
        createEnrollmentNotification({
          preEnrollmentId: id,
          recipientName: guardian_name.trim(),
          recipientEmail: cleanEmail,
          recipientPhone: guardian_phone.trim(),
          title: `Solicitação recebida — Lista de Espera (#${pos})`,
          message: `Recebemos a solicitação de ${student_name.trim()} (${protocolCode}), mas todas as turmas compatíveis estão lotadas no momento. Você está na posição #${pos} da lista de espera e receberá uma notificação assim que abrir uma vaga.`,
          notificationType: 'FILA_ESPERA',
        });
      }

      return {
        id,
        protocol_code: protocolCode,
        status,
        has_vacancy: hasVacancy,
        assigned_class_name: matched?.name ?? null,
        assigned_class_period: matched?.period ?? null,
        reserved_fee_cents: reservedFeeCents,
        waitlist_position: hasVacancy ? null : getWaitlistPosition(id),
      };
    });

    const created = submitTx();
    writeAudit(
      null,
      'CREATE',
      'PRE_ENROLLMENT',
      created.id,
      `Matrícula online ${created.protocol_code} para ${student_name.trim()} — Status: ${created.status}.`
    );

    const token = signEnrollmentToken(created.id, cleanEmail);
    res.status(201).json({
      ...created,
      enrollment_token: token,
      message: created.has_vacancy
        ? `Há vaga disponível na turma ${created.assigned_class_name}! Enviamos uma notificação para você concluir o pagamento.`
        : `Solicitação registrada na lista de espera (posição #${created.waitlist_position}). Assim que abrir uma vaga, você será notificado.`,
    });
  });

  app.post('/api/public/pre-enrollments/lookup', (req: Request, res: Response) => {
    const { protocol_code, guardian_email } = req.body ?? {};
    if (
      typeof protocol_code !== 'string' ||
      protocol_code.trim().length < 4 ||
      typeof guardian_email !== 'string' ||
      !guardian_email.includes('@')
    ) {
      res.status(400).json({ error: 'Informe o número do protocolo e o e-mail do responsável.' });
      return;
    }

    const row = db
      .prepare(
        `SELECT id, guardian_email FROM pre_enrollments
         WHERE UPPER(protocol_code) = UPPER(?) AND LOWER(guardian_email) = LOWER(?)
         LIMIT 1`
      )
      .get(protocol_code.trim(), guardian_email.trim()) as { id: number; guardian_email: string } | undefined;

    if (!row) {
      res.status(404).json({ error: 'Nenhuma solicitação encontrada para este protocolo e e-mail.' });
      return;
    }

    const payload = buildEnrollmentLookupResponse(row.id);
    if (!payload) {
      res.status(404).json({ error: 'Solicitação não encontrada.' });
      return;
    }

    // Mark notifications as read on lookup
    db.prepare(
      `UPDATE enrollment_notifications SET read_at = COALESCE(read_at, datetime('now')) WHERE pre_enrollment_id = ?`
    ).run(row.id);

    res.json({
      ...payload,
      enrollment_token: signEnrollmentToken(row.id, row.guardian_email),
    });
  });

  app.post('/api/public/pre-enrollments/pay', (req: Request, res: Response) => {
    const { enrollment_token, protocol_code, guardian_email, payment_method, portal_password } = req.body ?? {};

    let targetId: number | null = null;
    if (typeof enrollment_token === 'string' && enrollment_token.trim()) {
      const verified = verifyEnrollmentToken(enrollment_token.trim());
      if (verified) {
        targetId = verified.preEnrollmentId;
      }
    }

    if (!targetId && typeof protocol_code === 'string' && typeof guardian_email === 'string') {
      const found = db
        .prepare(
          `SELECT id FROM pre_enrollments WHERE UPPER(protocol_code) = UPPER(?) AND LOWER(guardian_email) = LOWER(?)`
        )
        .get(protocol_code.trim(), guardian_email.trim()) as { id: number } | undefined;
      if (found) targetId = found.id;
    }

    if (!targetId) {
      res.status(401).json({ error: 'Não foi possível validar sua solicitação. Consulte novamente usando protocolo e e-mail.' });
      return;
    }

    const method = ['PIX', 'Cartão', 'Boleto'].includes(payment_method) ? payment_method : 'PIX';
    const rawPassword = typeof portal_password === 'string' ? portal_password : '';
    if (rawPassword.length < 6 || rawPassword.length > 128) {
      res.status(400).json({ error: 'Crie uma senha entre 6 e 128 caracteres para acessar os portais.' });
      return;
    }

    const { defaultFeeCents, defaultDueDay } = getDefaultTuitionSettings();
    const today = new Date().toISOString().slice(0, 10);
    const currentMonth = today.slice(0, 7);
    const year = new Date().getFullYear();
    const paidAt = new Date().toISOString().replace('T', ' ').slice(0, 19);

    try {
      const payTx = db.transaction(() => {
        const pe = db.prepare(`SELECT * FROM pre_enrollments WHERE id = ?`).get(targetId!) as
          | {
              id: number;
              protocol_code: string;
              student_name: string;
              birth_date: string;
              intended_stage: string;
              intended_period: string;
              guardian_name: string;
              guardian_cpf: string;
              guardian_phone: string;
              guardian_email: string;
              notes: string;
              status: string;
              assigned_class_id: number | null;
              reserved_fee_cents: number;
            }
          | undefined;

        if (!pe) {
          throw new Error('NOT_FOUND:Solicitação de matrícula não encontrada.');
        }
        if (pe.status === 'Convertido') {
          throw new Error('BAD_REQ:Esta matrícula já foi paga e efetivada.');
        }
        if (pe.status !== 'Vaga Disponível') {
          throw new Error('BAD_REQ:Esta solicitação ainda não possui uma vaga liberada para pagamento.');
        }

        let matchedClass = pe.assigned_class_id
          ? (db
              .prepare(`SELECT id, name, period, monthly_fee_cents, capacity, status FROM classes WHERE id = ?`)
              .get(pe.assigned_class_id) as
              | { id: number; name: string; period: string; monthly_fee_cents: number; capacity: number; status: string }
              | undefined)
          : undefined;

        if (!matchedClass || matchedClass.status !== 'Ativa') {
          const fallback = findAvailableClassForEnrollment(pe.intended_stage, pe.intended_period, null, pe.id);
          if (!fallback) {
            db.prepare(`UPDATE pre_enrollments SET status = 'Aguardando Vaga', assigned_class_id = NULL WHERE id = ?`).run(
              pe.id
            );
            throw new Error('BAD_REQ:A vaga desta turma não está mais disponível. Sua solicitação retornou à lista de espera.');
          }
          matchedClass = {
            id: fallback.id,
            name: fallback.name,
            period: fallback.period,
            monthly_fee_cents: fallback.monthly_fee_cents,
            capacity: fallback.capacity,
            status: 'Ativa',
          };
        } else {
          const occupied = (
            db
              .prepare(`SELECT COUNT(*) as c FROM students WHERE class_id = ? AND enrollment_status = 'Ativo'`)
              .get(matchedClass.id) as { c: number }
          ).c;
          if (occupied >= matchedClass.capacity) {
            const alt = findAvailableClassForEnrollment(pe.intended_stage, pe.intended_period, null, pe.id);
            if (!alt) {
              db.prepare(`UPDATE pre_enrollments SET status = 'Aguardando Vaga', assigned_class_id = NULL WHERE id = ?`).run(
                pe.id
              );
              throw new Error('BAD_REQ:As vagas da turma foram preenchidas. Sua solicitação voltou à lista de espera.');
            }
            matchedClass = {
              id: alt.id,
              name: alt.name,
              period: alt.period,
              monthly_fee_cents: alt.monthly_fee_cents,
              capacity: alt.capacity,
              status: 'Ativa',
            };
          }
        }

        const feeCents = pe.reserved_fee_cents > 0 ? pe.reserved_fee_cents : matchedClass.monthly_fee_cents || defaultFeeCents;

        // 1. Find or create Guardian record with automatic sequential guardian_code
        let guardianRow = pe.guardian_email
          ? (db
              .prepare(`SELECT id, guardian_code, badge_code, full_name FROM guardians WHERE LOWER(email) = LOWER(?) LIMIT 1`)
              .get(pe.guardian_email) as
              | { id: number; guardian_code: string; badge_code: string; full_name: string }
              | undefined)
          : undefined;
        if (!guardianRow && pe.guardian_cpf && !pe.guardian_cpf.startsWith('PRE-')) {
          guardianRow = db
            .prepare(`SELECT id, guardian_code, badge_code, full_name FROM guardians WHERE cpf = ? LIMIT 1`)
            .get(pe.guardian_cpf) as
            | { id: number; guardian_code: string; badge_code: string; full_name: string }
            | undefined;
        }

        let guardianId: number;
        let guardianCode: string;
        let guardianBadgeCode: string;
        let isNewGuardian = false;

        if (guardianRow) {
          guardianId = guardianRow.id;
          guardianCode = guardianRow.guardian_code;
          guardianBadgeCode = guardianRow.badge_code;
        } else {
          isNewGuardian = true;
          guardianCode = allocateNextGuardianCode();
          guardianBadgeCode = generateUniqueCode('SENEI-RSP');
          const safeCpf = pe.guardian_cpf && pe.guardian_cpf.length >= 6 ? pe.guardian_cpf : `PRE-${String(pe.id).padStart(6, '0')}`;
          const gRes = db
            .prepare(
              `INSERT INTO guardians (guardian_code, full_name, cpf, phone, whatsapp, email, address, photo_url, badge_code, notes)
               VALUES (?, ?, ?, ?, ?, ?, '', '/src/assets/images/avatar_guardian_mariana_1796487468096.jpg', ?, ?)`
            )
            .run(
              guardianCode,
              pe.guardian_name,
              safeCpf,
              pe.guardian_phone,
              pe.guardian_phone,
              pe.guardian_email,
              guardianBadgeCode,
              `Cadastrado automaticamente via Matrícula Online (${pe.protocol_code}).`
            );
          guardianId = Number(gRes.lastInsertRowid);
        }

        // 2. Create Student record with automatic sequential RA
        const raCode = allocateNextStudentRa();
        const studentBadgeCode = generateUniqueCode('SENEI-ALU');
        const period = ['Manhã', 'Tarde', 'Integral'].includes(matchedClass.period) ? matchedClass.period : 'Manhã';
        const sRes = db
          .prepare(
            `INSERT INTO students (
              ra_code, full_name, birth_date, cpf, photo_url, address, class_id, period,
              enrollment_date, enrollment_status, documents_notes, medical_observations,
              emergency_contacts, authorized_pickups_notes, badge_code
            ) VALUES (?, ?, ?, '', '/src/assets/images/avatar_student_sofia_1796487467842.jpg', '', ?, ?, ?, 'Ativo', ?, ?, ?, '', ?)`
          )
          .run(
            raCode,
            pe.student_name,
            pe.birth_date,
            matchedClass.id,
            period,
            today,
            `Matrícula online confirmada e paga (${pe.protocol_code}). Conferir documentos presenciais.`,
            pe.notes || '',
            `${pe.guardian_name} — ${pe.guardian_phone}`,
            studentBadgeCode
          );
        const studentId = Number(sRes.lastInsertRowid);

        // 3. Link student <-> guardian
        db.prepare(
          `INSERT OR IGNORE INTO student_guardians (student_id, guardian_id, relationship, pickup_authorized, is_financial_responsible)
           VALUES (?, ?, 'Responsável Legal', 1, 1)`
        ).run(studentId, guardianId);

        // 4. Create portal accounts (only if not already created for guardian)
        const passwordHash = hashPassword(rawPassword);
        let guardianAccountCreated = false;
        const existingGuardianAcc = db
          .prepare(`SELECT id FROM portal_accounts WHERE account_type = 'responsavel' AND guardian_id = ?`)
          .get(guardianId);
        if (!existingGuardianAcc) {
          db.prepare(
            `INSERT INTO portal_accounts (account_type, guardian_id, student_id, login, password_hash, status)
             VALUES ('responsavel', ?, NULL, ?, ?, 'Ativo')`
          ).run(guardianId, guardianCode, passwordHash);
          guardianAccountCreated = true;
        }

        db.prepare(
          `INSERT INTO portal_accounts (account_type, guardian_id, student_id, login, password_hash, status)
           VALUES ('aluno', NULL, ?, ?, ?, 'Ativo')`
        ).run(studentId, raCode, passwordHash);

        // 5. Record paid initial enrollment tuition & generate receipt
        const tuitionRes = db
          .prepare(
            `INSERT INTO tuitions (
              student_id, guardian_id, reference_month, description, base_amount_cents,
              discount_cents, scholarship_label, fine_cents, interest_cents, total_amount_cents,
              due_date, status, paid_at, payment_method, receipt_number, notes
            ) VALUES (?, ?, ?, ?, ?, 0, '', 0, 0, ?, ?, 'Pago', ?, ?, '', ?)`
          )
          .run(
            studentId,
            guardianId,
            currentMonth,
            `Matrícula / Mensalidade ${currentMonth} (${pe.protocol_code})`,
            feeCents,
            feeCents,
            buildDueDateForMonth(currentMonth, defaultDueDay),
            paidAt,
            method,
            `Pagamento de matrícula online (${pe.protocol_code}) via ${method}.`
          );
        const tuitionId = Number(tuitionRes.lastInsertRowid);
        const receiptNumber = `REC-${year}-${String(tuitionId).padStart(4, '0')}`;
        db.prepare(`UPDATE tuitions SET receipt_number = ? WHERE id = ?`).run(receiptNumber, tuitionId);

        // 6. Finalize pre_enrollment
        db.prepare(
          `UPDATE pre_enrollments
           SET status = 'Convertido',
               assigned_class_id = ?,
               reserved_fee_cents = ?,
               paid_at = ?,
               payment_method = ?,
               receipt_number = ?,
               student_id = ?,
               guardian_id = ?
           WHERE id = ?`
        ).run(matchedClass.id, feeCents, paidAt, method, receiptNumber, studentId, guardianId, pe.id);

        // 7. Send confirmation notification
        createEnrollmentNotification({
          preEnrollmentId: pe.id,
          recipientName: pe.guardian_name,
          recipientEmail: pe.guardian_email,
          recipientPhone: pe.guardian_phone,
          title: `Matrícula confirmada! RA ${raCode} / Resp. ${guardianCode}`,
          message: `Pagamento confirmado (${receiptNumber}, via ${method})! ${pe.student_name} está matriculado(a) na turma ${matchedClass.name}. Registro do Aluno (RA): ${raCode}. Registro do Responsável: ${guardianCode}. ${
            guardianAccountCreated
              ? 'Use os códigos acima com a senha que você acabou de criar para acessar os portais.'
              : 'Para o aluno, use o RA com a senha criada; para o responsável, mantenha sua senha já existente.'
          }`,
          notificationType: 'MATRICULA_CONFIRMADA',
        });

        return {
          preEnrollmentId: pe.id,
          protocolCode: pe.protocol_code,
          receiptNumber,
          feeCents,
          className: matchedClass.name,
          isNewGuardian,
          guardianAccountCreated,
          student: {
            id: studentId,
            ra_code: raCode,
            full_name: pe.student_name,
            badge_code: studentBadgeCode,
          },
          guardian: {
            id: guardianId,
            guardian_code: guardianCode,
            full_name: pe.guardian_name,
            badge_code: guardianBadgeCode,
          },
        };
      });

      const paid = payTx();
      writeAudit(
        null,
        'PAYMENT',
        'PRE_ENROLLMENT',
        paid.preEnrollmentId,
        `Matrícula online paga (${paid.protocolCode}, recibo ${paid.receiptNumber}) via ${method}. Gerado Aluno RA ${paid.student.ra_code} e Responsável ${paid.guardian.guardian_code}.`
      );

      const details = buildEnrollmentLookupResponse(paid.preEnrollmentId);
      res.status(201).json({
        ...paid,
        ...details,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao processar pagamento da matrícula.';
      if (msg.startsWith('NOT_FOUND:')) {
        res.status(404).json({ error: msg.slice(10) });
        return;
      }
      if (msg.startsWith('BAD_REQ:')) {
        res.status(400).json({ error: msg.slice(8) });
        return;
      }
      res.status(500).json({ error: msg });
    }
  });

  // ==================== AUTH ROUTES ====================
  app.get('/api/auth/status', (req: Request, res: Response) => {
    const initialized = isSystemInitialized();
    let user: StaffUser | null = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const payload = verifyToken(authHeader.slice(7).trim());
      if (payload) {
        const found = resolveUserFromPayload(payload);
        if (found && found.status === 'Ativo') {
          user = found;
        }
      }
    }
    res.json({
      initialized,
      envPasscodeConfigured: ENV_ADMIN_PASSCODE.length > 0,
      authenticated: Boolean(user),
      user,
    });
  });

  app.post('/api/auth/setup-admin', (req: Request, res: Response) => {
    if (isSystemInitialized()) {
      res.status(409).json({ error: 'O administrador principal já foi configurado.' });
      return;
    }
    const { full_name, email, login, password } = req.body ?? {};
    if (
      typeof full_name !== 'string' ||
      full_name.trim().length < 3 ||
      typeof login !== 'string' ||
      login.trim().length < 3 ||
      typeof password !== 'string' ||
      password.length < 6
    ) {
      res.status(400).json({ error: 'Informe nome completo, login (mín. 3 caracteres) e senha (mín. 6 caracteres).' });
      return;
    }

    const cleanLogin = login.trim().toLowerCase();
    const passHash = hashPassword(password);

    const existing = db.prepare(`SELECT id FROM staff WHERE login = ?`).get(cleanLogin) as { id: number } | undefined;
    let adminId: number;

    if (existing) {
      db.prepare(
        `UPDATE staff SET full_name = ?, email = ?, role_title = 'Direção Geral', access_level = 'admin', password_hash = ?, status = 'Ativo' WHERE id = ?`
      ).run(full_name.trim(), typeof email === 'string' ? email.trim() : '', passHash, existing.id);
      adminId = existing.id;
    } else {
      const inserted = db
        .prepare(
          `INSERT INTO staff (full_name, cpf, email, phone, role_title, access_level, login, password_hash, status)
           VALUES (?, '', ?, '', 'Direção Geral', 'admin', ?, ?, 'Ativo')`
        )
        .run(full_name.trim(), typeof email === 'string' ? email.trim() : '', cleanLogin, passHash);
      adminId = Number(inserted.lastInsertRowid);
    }

    const user = getStaffById(adminId)!;
    const token = signToken({
      staffId: user.id,
      userType: 'staff',
      login: user.login,
      accessLevel: user.access_level,
      fullName: user.full_name,
      exp: Date.now() + 12 * 3600 * 1000,
    });
    writeAudit(user, 'LOGIN', 'STAFF', user.id, `Primeiro acesso de administrador configurado (${user.login}).`);
    res.status(201).json({ token, user });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const { login, password, portal_role } = req.body ?? {};
    if (typeof login !== 'string' || typeof password !== 'string' || !login.trim() || !password) {
      res.status(400).json({ error: 'Informe o código/login e a senha.' });
      return;
    }
    const rawLogin = login.trim();
    const cleanLogin = rawLogin.toLowerCase();
    const roleHint = portal_role === 'aluno' || portal_role === 'responsavel' || portal_role === 'staff' ? portal_role : null;

    // 1. Env passcode override for admin (staff/unspecified only)
    if (
      roleHint !== 'aluno' &&
      roleHint !== 'responsavel' &&
      ENV_ADMIN_PASSCODE.length > 0 &&
      cleanLogin === 'admin' &&
      safeTimingEqual(password, ENV_ADMIN_PASSCODE)
    ) {
      let adminRow = db.prepare(`SELECT * FROM staff WHERE login = 'admin'`).get() as
        | (StaffUser & { password_hash: string })
        | undefined;
      if (!adminRow) {
        const ins = db
          .prepare(
            `INSERT INTO staff (full_name, cpf, email, phone, role_title, access_level, login, password_hash, status)
             VALUES ('Administrador SENEI', '', 'direcao@senei.edu.br', '', 'Direção Geral', 'admin', 'admin', '', 'Ativo')`
          )
          .run();
        adminRow = db.prepare(`SELECT * FROM staff WHERE id = ?`).get(ins.lastInsertRowid) as StaffUser & {
          password_hash: string;
        };
      }
      const user = getStaffById(adminRow.id)!;
      const token = signToken({
        staffId: user.id,
        userType: 'staff',
        login: user.login,
        accessLevel: user.access_level,
        fullName: user.full_name,
        exp: Date.now() + 12 * 3600 * 1000,
      });
      writeAudit(user, 'LOGIN', 'STAFF', user.id, `Login administrativo efetuado.`);
      res.json({ token, user });
      return;
    }

    // 2. Staff accounts (when not explicitly logging in as aluno/responsavel)
    if (roleHint !== 'aluno' && roleHint !== 'responsavel') {
      const staffRow = db.prepare(`SELECT * FROM staff WHERE LOWER(login) = ?`).get(cleanLogin) as
        | (StaffUser & { password_hash: string })
        | undefined;
      if (staffRow) {
        if (staffRow.status !== 'Ativo' || !staffRow.password_hash || !verifyPassword(password, staffRow.password_hash)) {
          res.status(401).json({ error: 'Credenciais inválidas ou conta inativa.' });
          return;
        }
        const user = getStaffById(staffRow.id)!;
        const token = signToken({
          staffId: user.id,
          userType: 'staff',
          login: user.login,
          accessLevel: user.access_level,
          fullName: user.full_name,
          exp: Date.now() + 12 * 3600 * 1000,
        });
        writeAudit(user, 'LOGIN', 'STAFF', user.id, `Acesso ao painel por ${user.full_name} (${user.access_level}).`);
        res.json({ token, user });
        return;
      }
      if (roleHint === 'staff') {
        res.status(401).json({ error: 'Login ou senha da equipe escolar inválidos.' });
        return;
      }
    }

    // 3. Guardian & Student portal accounts (by login OR numeric guardian_code / ra_code)
    let accRow: { id: number; account_type: 'responsavel' | 'aluno'; password_hash: string; status: string } | undefined;

    if (roleHint === 'responsavel') {
      accRow = db
        .prepare(
          `SELECT pa.id, pa.account_type, pa.password_hash, pa.status
           FROM portal_accounts pa
           LEFT JOIN guardians g ON pa.guardian_id = g.id
           WHERE pa.account_type = 'responsavel' AND (LOWER(pa.login) = ? OR g.guardian_code = ?)`
        )
        .get(cleanLogin, rawLogin) as typeof accRow;
    } else if (roleHint === 'aluno') {
      accRow = db
        .prepare(
          `SELECT pa.id, pa.account_type, pa.password_hash, pa.status
           FROM portal_accounts pa
           LEFT JOIN students s ON pa.student_id = s.id
           WHERE pa.account_type = 'aluno' AND (LOWER(pa.login) = ? OR s.ra_code = ?)`
        )
        .get(cleanLogin, rawLogin) as typeof accRow;
    } else {
      accRow = db
        .prepare(
          `SELECT pa.id, pa.account_type, pa.password_hash, pa.status
           FROM portal_accounts pa
           LEFT JOIN guardians g ON pa.guardian_id = g.id
           LEFT JOIN students s ON pa.student_id = s.id
           WHERE LOWER(pa.login) = ? OR g.guardian_code = ? OR s.ra_code = ?`
        )
        .get(cleanLogin, rawLogin, rawLogin) as typeof accRow;
    }

    if (!accRow) {
      const codeExists =
        roleHint === 'responsavel'
          ? db.prepare(`SELECT id FROM guardians WHERE guardian_code = ?`).get(rawLogin)
          : roleHint === 'aluno'
            ? db.prepare(`SELECT id FROM students WHERE ra_code = ?`).get(rawLogin)
            : null;
      if (codeExists) {
        res.status(401).json({
          error: 'Registro localizado, mas a senha de portal ainda não foi criada pela Direção/Secretaria em Usuários e Equipe.',
        });
        return;
      }
      res.status(401).json({ error: 'Credenciais inválidas ou conta inativa.' });
      return;
    }

    if (accRow.status !== 'Ativo' || !verifyPassword(password, accRow.password_hash)) {
      res.status(401).json({ error: 'Credenciais inválidas ou conta inativa.' });
      return;
    }

    const portalUser = getPortalUserByAccountId(accRow.id);
    if (!portalUser) {
      res.status(401).json({ error: 'Cadastro vinculado não localizado.' });
      return;
    }

    const token = signToken({
      staffId: portalUser.id,
      userType: accRow.account_type === 'responsavel' ? 'guardian' : 'student',
      login: portalUser.login,
      accessLevel: portalUser.access_level,
      fullName: portalUser.full_name,
      exp: Date.now() + 12 * 3600 * 1000,
    });
    writeAudit(null, 'LOGIN', 'PORTAL_ACCOUNT', portalUser.id, `Acesso ao portal por ${portalUser.full_name} (${portalUser.access_level}).`);
    res.json({ token, user: portalUser });
  });

  app.get('/api/auth/me', requirePortalAuth, (req: AuthedRequest, res: Response) => {
    res.json({ user: req.staffUser });
  });

  // ==================== DASHBOARD ====================
  app.get('/api/dashboard', requireAuth, (_req: AuthedRequest, res: Response) => {
    refreshOverdueTuitions();

    const studentsTotals = db
      .prepare(
        `SELECT
          COUNT(*) as total,
          SUM(CASE WHEN enrollment_status = 'Ativo' THEN 1 ELSE 0 END) as active,
          SUM(CASE WHEN enrollment_status != 'Ativo' THEN 1 ELSE 0 END) as inactive
         FROM students`
      )
      .get() as { total: number; active: number; inactive: number };

    const tuitionsTotals = db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN status = 'Pago' THEN total_amount_cents ELSE 0 END), 0) as received_cents,
          COALESCE(SUM(CASE WHEN status = 'Pendente' THEN total_amount_cents ELSE 0 END), 0) as pending_cents,
          COALESCE(SUM(CASE WHEN status = 'Atrasado' THEN total_amount_cents ELSE 0 END), 0) as overdue_cents,
          SUM(CASE WHEN status = 'Pago' THEN 1 ELSE 0 END) as received_count,
          SUM(CASE WHEN status = 'Pendente' THEN 1 ELSE 0 END) as pending_count,
          SUM(CASE WHEN status = 'Atrasado' THEN 1 ELSE 0 END) as overdue_count
         FROM tuitions`
      )
      .get() as {
      received_cents: number;
      pending_cents: number;
      overdue_cents: number;
      received_count: number;
      pending_count: number;
      overdue_count: number;
    };

    const today = new Date().toISOString().slice(0, 10);
    const accessToday = db
      .prepare(
        `SELECT
          SUM(CASE WHEN event_type = 'Entrada' AND authorization_status = 'Autorizado' THEN 1 ELSE 0 END) as entries,
          SUM(CASE WHEN event_type = 'Saída' AND authorization_status = 'Autorizado' THEN 1 ELSE 0 END) as exits,
          SUM(CASE WHEN authorization_status = 'Negado' THEN 1 ELSE 0 END) as denied
         FROM access_logs WHERE substr(recorded_at, 1, 10) = ?`
      )
      .get(today) as { entries: number | null; exits: number | null; denied: number | null };

    const pendingPre = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM pre_enrollments WHERE status IN ('Pendente', 'Aguardando Vaga', 'Vaga Disponível', 'Em Análise')`
        )
        .get() as { c: number }
    ).c;
    const totalGuardians = (db.prepare(`SELECT COUNT(*) as c FROM guardians`).get() as { c: number }).c;
    const totalClasses = (db.prepare(`SELECT COUNT(*) as c FROM classes WHERE status = 'Ativa'`).get() as { c: number }).c;

    const recentStudents = db
      .prepare(
        `SELECT s.*, c.name as class_name, c.stage as class_stage
         FROM students s LEFT JOIN classes c ON s.class_id = c.id
         ORDER BY s.created_at DESC, s.id DESC LIMIT 6`
      )
      .all();

    const monthlyRevenue = db
      .prepare(
        `SELECT reference_month as month,
          COALESCE(SUM(CASE WHEN status = 'Pago' THEN total_amount_cents ELSE 0 END), 0) as received_cents,
          COALESCE(SUM(CASE WHEN status = 'Pendente' THEN total_amount_cents ELSE 0 END), 0) as pending_cents,
          COALESCE(SUM(CASE WHEN status = 'Atrasado' THEN total_amount_cents ELSE 0 END), 0) as overdue_cents
         FROM tuitions
         GROUP BY reference_month
         ORDER BY reference_month ASC`
      )
      .all();

    const classDistribution = db
      .prepare(
        `SELECT c.name, c.stage, c.capacity,
          COUNT(s.id) as count
         FROM classes c
         LEFT JOIN students s ON s.class_id = c.id AND s.enrollment_status = 'Ativo'
         WHERE c.status = 'Ativa'
         GROUP BY c.id
         ORDER BY c.id ASC`
      )
      .all();

    res.json({
      students: {
        total: studentsTotals.total || 0,
        active: studentsTotals.active || 0,
        inactive: studentsTotals.inactive || 0,
      },
      tuitions: {
        received_cents: tuitionsTotals.received_cents || 0,
        pending_cents: tuitionsTotals.pending_cents || 0,
        overdue_cents: tuitionsTotals.overdue_cents || 0,
        received_count: tuitionsTotals.received_count || 0,
        pending_count: tuitionsTotals.pending_count || 0,
        overdue_count: tuitionsTotals.overdue_count || 0,
      },
      access_today: {
        entries: accessToday.entries || 0,
        exits: accessToday.exits || 0,
        denied: accessToday.denied || 0,
      },
      pending_pre_enrollments: pendingPre,
      total_guardians: totalGuardians,
      total_classes: totalClasses,
      recent_students: recentStudents,
      monthly_revenue: monthlyRevenue,
      class_distribution: classDistribution,
    });
  });

  app.get('/api/next-codes', requireAuth, (_req: AuthedRequest, res: Response) => {
    res.json(peekNextCodes());
  });

  // ==================== STUDENTS ====================
  app.get('/api/students', requireAuth, (req: AuthedRequest, res: Response) => {
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const classIdFilter = typeof req.query.class_id === 'string' ? req.query.class_id.trim() : '';

    let sql = `
      SELECT s.*, c.name as class_name, c.stage as class_stage,
             CASE WHEN pa.password_hash != '' THEN pa.login ELSE NULL END as portal_login,
             pa.status as portal_status
      FROM students s
      LEFT JOIN classes c ON s.class_id = c.id
      LEFT JOIN portal_accounts pa ON pa.student_id = s.id AND pa.account_type = 'aluno'
      WHERE 1=1
    `;
    const params: Array<string | number> = [];

    if (search) {
      sql += ` AND (s.full_name LIKE ? OR s.ra_code LIKE ? OR s.cpf LIKE ?)`;
      const like = `%${search}%`;
      params.push(like, like, like);
    }
    if (statusFilter && statusFilter !== 'Todos') {
      sql += ` AND s.enrollment_status = ?`;
      params.push(statusFilter);
    }
    if (classIdFilter && classIdFilter !== 'Todas') {
      sql += ` AND s.class_id = ?`;
      params.push(Number(classIdFilter));
    }
    sql += ` ORDER BY s.full_name ASC`;

    const students = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

    const linkStmt = db.prepare(`
      SELECT sg.id as link_id, sg.guardian_id, sg.student_id, sg.relationship,
             sg.pickup_authorized, sg.is_financial_responsible, sg.authorization_notes,
             g.guardian_code as guardian_code,
             g.full_name as guardian_name, g.cpf as guardian_cpf, g.phone as guardian_phone,
             g.whatsapp as guardian_whatsapp, g.email as guardian_email,
             g.photo_url as guardian_photo_url, g.badge_code as guardian_badge_code
      FROM student_guardians sg
      JOIN guardians g ON sg.guardian_id = g.id
      WHERE sg.student_id = ?
    `);

    const enriched = students.map((st) => ({
      ...st,
      guardians: linkStmt.all(st.id),
    }));

    res.json(enriched);
  });

  app.post(
    '/api/students',
    requireAuth,
    requireRole('admin', 'secretaria', 'pedagogico'),
    (req: AuthedRequest, res: Response) => {
      const b = req.body ?? {};
      if (typeof b.full_name !== 'string' || b.full_name.trim().length < 3 || typeof b.birth_date !== 'string') {
        res.status(400).json({ error: 'Nome completo e data de nascimento são obrigatórios.' });
        return;
      }

      try {
        const createdId = db.transaction(() => {
          const raCode = allocateNextStudentRa();
          const badgeCode = generateUniqueCode('SENEI-ALU');
          const result = db
            .prepare(
              `INSERT INTO students (
                ra_code, full_name, birth_date, cpf, photo_url, address, class_id, period,
                enrollment_date, enrollment_status, documents_notes, medical_observations,
                emergency_contacts, authorized_pickups_notes, badge_code
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              raCode,
              b.full_name.trim(),
              b.birth_date.trim(),
              typeof b.cpf === 'string' ? b.cpf.trim() : '',
              sanitizePhotoUrl(b.photo_url) || '/src/assets/images/avatar_student_lucas_1796487467991.jpg',
              typeof b.address === 'string' ? b.address.trim() : '',
              b.class_id ? Number(b.class_id) : null,
              ['Manhã', 'Tarde', 'Integral'].includes(b.period) ? b.period : 'Manhã',
              typeof b.enrollment_date === 'string' && b.enrollment_date ? b.enrollment_date : new Date().toISOString().slice(0, 10),
              ['Ativo', 'Inativo', 'Transferido', 'Trancado'].includes(b.enrollment_status) ? b.enrollment_status : 'Ativo',
              typeof b.documents_notes === 'string' ? b.documents_notes.trim() : '',
              typeof b.medical_observations === 'string' ? b.medical_observations.trim() : '',
              typeof b.emergency_contacts === 'string' ? b.emergency_contacts.trim() : '',
              typeof b.authorized_pickups_notes === 'string' ? b.authorized_pickups_notes.trim() : '',
              badgeCode
            );

          const newId = Number(result.lastInsertRowid);
          const insGuardianLink = db.prepare(
            `INSERT OR IGNORE INTO student_guardians (student_id, guardian_id, relationship, pickup_authorized, is_financial_responsible)
             VALUES (?, ?, ?, ?, ?)`
          );
          if (Array.isArray(b.guardian_links)) {
            for (const link of b.guardian_links) {
              if (link && link.guardian_id) {
                insGuardianLink.run(
                  newId,
                  Number(link.guardian_id),
                  typeof link.relationship === 'string' && link.relationship.trim()
                    ? link.relationship.trim()
                    : 'Responsável Legal',
                  link.pickup_authorized === false ? 0 : 1,
                  link.is_financial_responsible === false ? 0 : 1
                );
              }
            }
          } else if (b.guardian_id) {
            insGuardianLink.run(
              newId,
              Number(b.guardian_id),
              typeof b.relationship === 'string' && b.relationship.trim() ? b.relationship.trim() : 'Responsável Legal',
              1,
              1
            );
          }

          if (
            (b.portal_password || b.portal_login) &&
            (req.staffUser!.access_level === 'admin' || req.staffUser!.access_level === 'secretaria')
          ) {
            const credRes = upsertPortalCredential({
              accountType: 'aluno',
              targetId: newId,
              defaultLogin: raCode,
              loginInput: b.portal_login,
              passwordInput: b.portal_password,
              portalStatusInput: b.portal_status,
              actor: req.staffUser!,
            });
            if (!credRes.ok) {
              throw new Error(credRes.error);
            }
          }

          writeAudit(req.staffUser!, 'CREATE', 'STUDENT', newId, `Cadastrou aluno ${b.full_name.trim()} (${raCode}).`);
          return newId;
        })();

        const created = db.prepare(`SELECT * FROM students WHERE id = ?`).get(createdId);
        res.status(201).json(created);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Erro ao cadastrar aluno.';
        res.status(400).json({ error: msg.includes('UNIQUE') ? 'RA já existente no sistema.' : msg });
      }
    }
  );

  app.put(
    '/api/students/:id',
    requireAuth,
    requireRole('admin', 'secretaria', 'pedagogico'),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT * FROM students WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Aluno não encontrado.' });
        return;
      }
      const b = req.body ?? {};
      const nextPhoto = b.photo_url !== undefined ? sanitizePhotoUrl(b.photo_url) : String(existing.photo_url || '');

      db.prepare(
        `UPDATE students SET
          full_name = ?, birth_date = ?, cpf = ?, photo_url = ?, address = ?,
          class_id = ?, period = ?, enrollment_date = ?, enrollment_status = ?,
          documents_notes = ?, medical_observations = ?, emergency_contacts = ?,
          authorized_pickups_notes = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        typeof b.full_name === 'string' && b.full_name.trim() ? b.full_name.trim() : existing.full_name,
        typeof b.birth_date === 'string' && b.birth_date ? b.birth_date : existing.birth_date,
        typeof b.cpf === 'string' ? b.cpf.trim() : existing.cpf,
        nextPhoto || String(existing.photo_url || ''),
        typeof b.address === 'string' ? b.address.trim() : existing.address,
        b.class_id !== undefined ? (b.class_id ? Number(b.class_id) : null) : existing.class_id,
        ['Manhã', 'Tarde', 'Integral'].includes(b.period) ? b.period : existing.period,
        typeof b.enrollment_date === 'string' && b.enrollment_date ? b.enrollment_date : existing.enrollment_date,
        ['Ativo', 'Inativo', 'Transferido', 'Trancado'].includes(b.enrollment_status)
          ? b.enrollment_status
          : existing.enrollment_status,
        typeof b.documents_notes === 'string' ? b.documents_notes.trim() : existing.documents_notes,
        typeof b.medical_observations === 'string' ? b.medical_observations.trim() : existing.medical_observations,
        typeof b.emergency_contacts === 'string' ? b.emergency_contacts.trim() : existing.emergency_contacts,
        typeof b.authorized_pickups_notes === 'string'
          ? b.authorized_pickups_notes.trim()
          : existing.authorized_pickups_notes,
        id
      );

      if (
        (b.portal_password || b.portal_login) &&
        (req.staffUser!.access_level === 'admin' || req.staffUser!.access_level === 'secretaria')
      ) {
        const credRes = upsertPortalCredential({
          accountType: 'aluno',
          targetId: id,
          defaultLogin: String(existing.ra_code),
          loginInput: b.portal_login,
          passwordInput: b.portal_password,
          portalStatusInput: b.portal_status,
          actor: req.staffUser!,
        });
        if (!credRes.ok) {
          res.status(400).json({ error: credRes.error });
          return;
        }
      }

      writeAudit(req.staffUser!, 'UPDATE', 'STUDENT', id, `Atualizou ficha do aluno ${b.full_name || existing.full_name}.`);
      processWaitlistForVacancies(req.staffUser!);
      res.json(db.prepare(`SELECT * FROM students WHERE id = ?`).get(id));
    }
  );

  app.delete(
    '/api/students/:id',
    requireAuth,
    requireRole('admin', 'secretaria'),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT full_name, ra_code FROM students WHERE id = ?`).get(id) as
        | { full_name: string; ra_code: string }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Aluno não encontrado.' });
        return;
      }
      db.prepare(`DELETE FROM students WHERE id = ?`).run(id);
      writeAudit(
        req.staffUser!,
        'DELETE',
        'STUDENT',
        id,
        `Excluiu registro do aluno ${existing.full_name} (${existing.ra_code}). Histórico preservado em auditoria.`
      );
      const wl = processWaitlistForVacancies(req.staffUser!);
      res.json({ ok: true, waitlist_notified: wl.notified_count });
    }
  );

  app.post(
    '/api/students/:id/reissue-badge',
    requireAuth,
    requireRole('admin', 'secretaria'),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      const student = db.prepare(`SELECT full_name FROM students WHERE id = ?`).get(id) as { full_name: string } | undefined;
      if (!student) {
        res.status(404).json({ error: 'Aluno não encontrado.' });
        return;
      }
      const newCode = generateUniqueCode('SENEI-ALU');
      db.prepare(`UPDATE students SET badge_code = ?, badge_issued_at = datetime('now') WHERE id = ?`).run(newCode, id);
      writeAudit(
        req.staffUser!,
        'UPDATE',
        'BADGE',
        id,
        `Emitiu 2ª via do crachá do aluno ${student.full_name} (novo QR: ${newCode}).`
      );
      res.json({ badge_code: newCode });
    }
  );

  app.post(
    '/api/students/:id/guardians',
    requireAuth,
    requireRole('admin', 'secretaria'),
    (req: AuthedRequest, res: Response) => {
      const studentId = Number(req.params.id);
      const { guardian_id, relationship, pickup_authorized, is_financial_responsible, authorization_notes } =
        req.body ?? {};
      if (!guardian_id) {
        res.status(400).json({ error: 'Selecione um responsável.' });
        return;
      }
      db.prepare(
        `INSERT INTO student_guardians (student_id, guardian_id, relationship, pickup_authorized, is_financial_responsible, authorization_notes)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(student_id, guardian_id) DO UPDATE SET
           relationship = excluded.relationship,
           pickup_authorized = excluded.pickup_authorized,
           is_financial_responsible = excluded.is_financial_responsible,
           authorization_notes = excluded.authorization_notes`
      ).run(
        studentId,
        Number(guardian_id),
        typeof relationship === 'string' && relationship.trim() ? relationship.trim() : 'Responsável Legal',
        pickup_authorized ? 1 : 0,
        is_financial_responsible ? 1 : 0,
        typeof authorization_notes === 'string' ? authorization_notes.trim() : ''
      );
      writeAudit(
        req.staffUser!,
        'UPDATE',
        'STUDENT_GUARDIAN',
        `${studentId}-${guardian_id}`,
        `Atualizou vínculo/autorização de retirada (aluno #${studentId}, responsável #${guardian_id}).`
      );
      res.json({ ok: true });
    }
  );

  app.delete(
    '/api/students/:studentId/guardians/:guardianId',
    requireAuth,
    requireRole('admin', 'secretaria'),
    (req: AuthedRequest, res: Response) => {
      const studentId = Number(req.params.studentId);
      const guardianId = Number(req.params.guardianId);
      db.prepare(`DELETE FROM student_guardians WHERE student_id = ? AND guardian_id = ?`).run(studentId, guardianId);
      writeAudit(
        req.staffUser!,
        'DELETE',
        'STUDENT_GUARDIAN',
        `${studentId}-${guardianId}`,
        `Removeu vínculo entre aluno #${studentId} e responsável #${guardianId}.`
      );
      res.json({ ok: true });
    }
  );

  // ==================== GUARDIANS ====================
  app.get('/api/guardians', requireAuth, (req: AuthedRequest, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    let sql = `
      SELECT g.*,
             CASE WHEN pa.password_hash != '' THEN pa.login ELSE NULL END as portal_login,
             pa.status as portal_status
      FROM guardians g
      LEFT JOIN portal_accounts pa ON pa.guardian_id = g.id AND pa.account_type = 'responsavel'
      WHERE 1=1
    `;
    const params: string[] = [];
    if (q) {
      sql += ` AND (g.full_name LIKE ? OR g.cpf LIKE ? OR g.email LIKE ? OR g.guardian_code LIKE ?)`;
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }
    sql += ` ORDER BY g.full_name ASC`;
    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

    const linkStmt = db.prepare(`
      SELECT sg.id as link_id, sg.guardian_id, sg.student_id, sg.relationship,
             sg.pickup_authorized, sg.is_financial_responsible, sg.authorization_notes,
             s.full_name as student_name, s.ra_code as student_ra, s.photo_url as student_photo_url,
             s.enrollment_status as student_status, c.name as student_class_name
      FROM student_guardians sg
      JOIN students s ON sg.student_id = s.id
      LEFT JOIN classes c ON s.class_id = c.id
      WHERE sg.guardian_id = ?
    `);

    res.json(
      rows.map((g) => ({
        ...g,
        students: linkStmt.all(g.id),
      }))
    );
  });

  app.post(
    '/api/guardians',
    requireAuth,
    requireRole('admin', 'secretaria'),
    (req: AuthedRequest, res: Response) => {
      const b = req.body ?? {};
      if (typeof b.full_name !== 'string' || b.full_name.trim().length < 3 || typeof b.cpf !== 'string' || !b.cpf.trim()) {
        res.status(400).json({ error: 'Nome completo e CPF do responsável são obrigatórios.' });
        return;
      }
      try {
        const createdId = db.transaction(() => {
          const badgeCode = generateUniqueCode('SENEI-RSP');
          const guardianCode = allocateNextGuardianCode();
          const result = db
            .prepare(
              `INSERT INTO guardians (guardian_code, full_name, cpf, phone, whatsapp, email, address, photo_url, badge_code, notes)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              guardianCode,
              b.full_name.trim(),
              b.cpf.trim(),
              typeof b.phone === 'string' ? b.phone.trim() : '',
              typeof b.whatsapp === 'string' ? b.whatsapp.trim() : '',
              typeof b.email === 'string' ? b.email.trim() : '',
              typeof b.address === 'string' ? b.address.trim() : '',
              sanitizePhotoUrl(b.photo_url) || '/src/assets/images/avatar_guardian_mariana_1796487468096.jpg',
              badgeCode,
              typeof b.notes === 'string' ? b.notes.trim() : ''
            );
          const newId = Number(result.lastInsertRowid);

          if (Array.isArray(b.student_links)) {
            const insLink = db.prepare(
              `INSERT OR IGNORE INTO student_guardians (student_id, guardian_id, relationship, pickup_authorized, is_financial_responsible)
               VALUES (?, ?, ?, ?, ?)`
            );
            for (const link of b.student_links) {
              if (link && link.student_id) {
                insLink.run(
                  Number(link.student_id),
                  newId,
                  typeof link.relationship === 'string' ? link.relationship : 'Responsável Legal',
                  link.pickup_authorized === false ? 0 : 1,
                  link.is_financial_responsible === false ? 0 : 1
                );
              }
            }
          }

          if (b.portal_password || b.portal_login) {
            const credRes = upsertPortalCredential({
              accountType: 'responsavel',
              targetId: newId,
              defaultLogin: guardianCode,
              loginInput: b.portal_login,
              passwordInput: b.portal_password,
              portalStatusInput: b.portal_status,
              actor: req.staffUser!,
            });
            if (!credRes.ok) {
              throw new Error(credRes.error);
            }
          }

          writeAudit(req.staffUser!, 'CREATE', 'GUARDIAN', newId, `Cadastrou responsável ${b.full_name.trim()} (${guardianCode}).`);
          return newId;
        })();

        res.status(201).json(db.prepare(`SELECT * FROM guardians WHERE id = ?`).get(createdId));
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Erro ao cadastrar responsável.';
        res.status(400).json({ error: msg.includes('UNIQUE') ? 'CPF já cadastrado para outro responsável.' : msg });
      }
    }
  );

  app.put(
    '/api/guardians/:id',
    requireAuth,
    requireRole('admin', 'secretaria'),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT * FROM guardians WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Responsável não encontrado.' });
        return;
      }
      const b = req.body ?? {};
      const nextPhoto = b.photo_url !== undefined ? sanitizePhotoUrl(b.photo_url) : String(existing.photo_url || '');
      db.prepare(
        `UPDATE guardians SET full_name = ?, cpf = ?, phone = ?, whatsapp = ?, email = ?, address = ?, photo_url = ?, notes = ? WHERE id = ?`
      ).run(
        typeof b.full_name === 'string' && b.full_name.trim() ? b.full_name.trim() : existing.full_name,
        typeof b.cpf === 'string' && b.cpf.trim() ? b.cpf.trim() : existing.cpf,
        typeof b.phone === 'string' ? b.phone.trim() : existing.phone,
        typeof b.whatsapp === 'string' ? b.whatsapp.trim() : existing.whatsapp,
        typeof b.email === 'string' ? b.email.trim() : existing.email,
        typeof b.address === 'string' ? b.address.trim() : existing.address,
        nextPhoto || String(existing.photo_url || ''),
        typeof b.notes === 'string' ? b.notes.trim() : existing.notes,
        id
      );

      if (b.portal_password || b.portal_login || b.portal_status) {
        const credRes = upsertPortalCredential({
          accountType: 'responsavel',
          targetId: id,
          defaultLogin: String(existing.guardian_code || id),
          loginInput: b.portal_login,
          passwordInput: b.portal_password,
          portalStatusInput: b.portal_status,
          actor: req.staffUser!,
        });
        if (!credRes.ok) {
          res.status(400).json({ error: credRes.error });
          return;
        }
      }

      writeAudit(req.staffUser!, 'UPDATE', 'GUARDIAN', id, `Atualizou responsável ${b.full_name || existing.full_name}.`);
      res.json(db.prepare(`SELECT * FROM guardians WHERE id = ?`).get(id));
    }
  );

  app.delete(
    '/api/guardians/:id',
    requireAuth,
    requireRole('admin', 'secretaria'),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT full_name FROM guardians WHERE id = ?`).get(id) as { full_name: string } | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Responsável não encontrado.' });
        return;
      }
      db.prepare(`DELETE FROM guardians WHERE id = ?`).run(id);
      writeAudit(req.staffUser!, 'DELETE', 'GUARDIAN', id, `Excluiu responsável ${existing.full_name}.`);
      res.json({ ok: true });
    }
  );

  app.post(
    '/api/guardians/:id/reissue-badge',
    requireAuth,
    requireRole('admin', 'secretaria'),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      const guardian = db.prepare(`SELECT full_name FROM guardians WHERE id = ?`).get(id) as
        | { full_name: string }
        | undefined;
      if (!guardian) {
        res.status(404).json({ error: 'Responsável não encontrado.' });
        return;
      }
      const newCode = generateUniqueCode('SENEI-RSP');
      db.prepare(`UPDATE guardians SET badge_code = ? WHERE id = ?`).run(newCode, id);
      writeAudit(
        req.staffUser!,
        'UPDATE',
        'BADGE',
        id,
        `Emitiu 2ª via do crachá do responsável ${guardian.full_name} (novo QR: ${newCode}).`
      );
      res.json({ badge_code: newCode });
    }
  );

  // ==================== CLASSES ====================
  app.get('/api/classes', requireAuth, (_req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare(
        `SELECT c.*,
         (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.enrollment_status = 'Ativo') as student_count
         FROM classes c ORDER BY c.id ASC`
      )
      .all();
    res.json(rows);
  });

  app.post(
    '/api/classes',
    requireAuth,
    requireRole('admin', 'secretaria', 'pedagogico'),
    (req: AuthedRequest, res: Response) => {
      const b = req.body ?? {};
      if (typeof b.name !== 'string' || !b.name.trim()) {
        res.status(400).json({ error: 'Nome da turma é obrigatório.' });
        return;
      }
      const result = db
        .prepare(
          `INSERT INTO classes (name, stage, age_range, period, teacher_name, room, capacity, monthly_fee_cents, academic_year, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          b.name.trim(),
          b.stage === 'Ensino Fundamental I' ? 'Ensino Fundamental I' : 'Educação Infantil',
          typeof b.age_range === 'string' && b.age_range.trim() ? b.age_range.trim() : '4 a 5 anos',
          ['Manhã', 'Tarde', 'Integral'].includes(b.period) ? b.period : 'Manhã',
          typeof b.teacher_name === 'string' ? b.teacher_name.trim() : 'A definir',
          typeof b.room === 'string' ? b.room.trim() : 'Sala 01',
          Number(b.capacity) > 0 ? Number(b.capacity) : 20,
          Number(b.monthly_fee_cents) > 0 ? Number(b.monthly_fee_cents) : 115000,
          Number(b.academic_year) || 2026,
          b.status === 'Inativa' ? 'Inativa' : 'Ativa'
        );
      const id = Number(result.lastInsertRowid);
      writeAudit(req.staffUser!, 'CREATE', 'CLASS', id, `Criou turma ${b.name.trim()}.`);
      processWaitlistForVacancies(req.staffUser!);
      res.status(201).json(db.prepare(`SELECT * FROM classes WHERE id = ?`).get(id));
    }
  );

  app.put(
    '/api/classes/:id',
    requireAuth,
    requireRole('admin', 'secretaria', 'pedagogico'),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT * FROM classes WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Turma não encontrada.' });
        return;
      }
      const b = req.body ?? {};
      db.prepare(
        `UPDATE classes SET name = ?, stage = ?, age_range = ?, period = ?, teacher_name = ?, room = ?, capacity = ?, monthly_fee_cents = ?, academic_year = ?, status = ? WHERE id = ?`
      ).run(
        typeof b.name === 'string' && b.name.trim() ? b.name.trim() : existing.name,
        b.stage === 'Ensino Fundamental I' || b.stage === 'Educação Infantil' ? b.stage : existing.stage,
        typeof b.age_range === 'string' ? b.age_range.trim() : existing.age_range,
        ['Manhã', 'Tarde', 'Integral'].includes(b.period) ? b.period : existing.period,
        typeof b.teacher_name === 'string' ? b.teacher_name.trim() : existing.teacher_name,
        typeof b.room === 'string' ? b.room.trim() : existing.room,
        Number(b.capacity) > 0 ? Number(b.capacity) : existing.capacity,
        Number(b.monthly_fee_cents) > 0 ? Number(b.monthly_fee_cents) : existing.monthly_fee_cents,
        Number(b.academic_year) || existing.academic_year,
        b.status === 'Inativa' || b.status === 'Ativa' ? b.status : existing.status,
        id
      );
      writeAudit(req.staffUser!, 'UPDATE', 'CLASS', id, `Atualizou turma ${b.name || existing.name}.`);
      processWaitlistForVacancies(req.staffUser!);
      res.json(db.prepare(`SELECT * FROM classes WHERE id = ?`).get(id));
    }
  );

  app.delete(
    '/api/classes/:id',
    requireAuth,
    requireRole('admin', 'secretaria'),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT name FROM classes WHERE id = ?`).get(id) as { name: string } | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Turma não encontrada.' });
        return;
      }
      db.prepare(`DELETE FROM classes WHERE id = ?`).run(id);
      writeAudit(req.staffUser!, 'DELETE', 'CLASS', id, `Removeu turma ${existing.name}.`);
      res.json({ ok: true });
    }
  );

  // ==================== FINANCIAL / TUITIONS ====================
  app.get(
    '/api/tuitions',
    requireAuth,
    requireRole('admin', 'financeiro', 'secretaria'),
    (req: AuthedRequest, res: Response) => {
      refreshOverdueTuitions();
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const month = typeof req.query.month === 'string' ? req.query.month.trim() : '';
      const studentId = typeof req.query.student_id === 'string' ? req.query.student_id.trim() : '';
      const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
      const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';

      let sql = `
        SELECT t.*, s.full_name as student_name, s.ra_code as student_ra, c.name as class_name,
               g.full_name as guardian_name
        FROM tuitions t
        JOIN students s ON t.student_id = s.id
        LEFT JOIN classes c ON s.class_id = c.id
        LEFT JOIN guardians g ON t.guardian_id = g.id
        WHERE 1=1
      `;
      const params: Array<string | number> = [];
      if (status && status !== 'Todos') {
        sql += ` AND t.status = ?`;
        params.push(status);
      }
      if (month && month !== 'Todos') {
        sql += ` AND t.reference_month = ?`;
        params.push(month);
      }
      if (studentId) {
        sql += ` AND t.student_id = ?`;
        params.push(Number(studentId));
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(from)) {
        sql += ` AND t.due_date >= ?`;
        params.push(from);
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
        sql += ` AND t.due_date <= ?`;
        params.push(to);
      }
      sql += ` ORDER BY t.due_date DESC, t.id DESC`;
      res.json(db.prepare(sql).all(...params));
    }
  );

  app.get(
    '/api/tuitions/summaries',
    requireAuth,
    requireRole('admin', 'financeiro', 'secretaria'),
    (req: AuthedRequest, res: Response) => {
      const studentIdRaw = typeof req.query.student_id === 'string' ? req.query.student_id.trim() : '';
      const studentId = studentIdRaw ? Number(studentIdRaw) : null;
      if (studentIdRaw && (!Number.isInteger(studentId) || studentId! <= 0)) {
        res.status(400).json({ error: 'student_id inválido.' });
        return;
      }
      const data = computeStudentFinancialSummaries(studentId ? [studentId] : undefined);
      res.json({ current_date: data.currentDate, summaries: data.summaries });
    }
  );

  app.post(
    '/api/tuitions/sync-from-enrollment',
    requireAuth,
    requireRole('admin', 'financeiro'),
    (req: AuthedRequest, res: Response) => {
      const studentIdRaw = req.body?.student_id;
      const targetStudentId =
        studentIdRaw !== undefined && studentIdRaw !== null && studentIdRaw !== ''
          ? Number(studentIdRaw)
          : null;
      if (targetStudentId !== null && (!Number.isInteger(targetStudentId) || targetStudentId <= 0)) {
        res.status(400).json({ error: 'Aluno inválido.' });
        return;
      }

      const { defaultDueDay } = getDefaultTuitionSettings();
      const { summaries } = computeStudentFinancialSummaries(targetStudentId ? [targetStudentId] : undefined);
      const finGuardStmt = db.prepare(
        `SELECT guardian_id FROM student_guardians WHERE student_id = ? ORDER BY is_financial_responsible DESC LIMIT 1`
      );
      const existsStmt = db.prepare(
        `SELECT id FROM tuitions WHERE student_id = ? AND reference_month = ? AND status != 'Cancelado'`
      );
      const insertStmt = db.prepare(
        `INSERT INTO tuitions (
          student_id, guardian_id, reference_month, description, base_amount_cents,
          discount_cents, scholarship_label, fine_cents, interest_cents, total_amount_cents,
          due_date, status, notes
        ) VALUES (?, ?, ?, ?, ?, 0, '', 0, 0, ?, ?, 'Pendente', 'Gerada pela data de matrícula')`
      );

      let createdCount = 0;
      const tx = db.transaction(() => {
        for (const s of summaries) {
          if (s.enrollment_status !== 'Ativo' || s.missing_months.length === 0) continue;
          const finG = finGuardStmt.get(s.student_id) as { guardian_id: number } | undefined;
          for (const month of s.missing_months) {
            if (existsStmt.get(s.student_id, month)) continue;
            insertStmt.run(
              s.student_id,
              finG?.guardian_id ?? null,
              month,
              `Mensalidade ${month}`,
              s.monthly_fee_cents,
              s.monthly_fee_cents,
              buildDueDateForMonth(month, defaultDueDay)
            );
            createdCount++;
          }
        }
      });
      tx();
      refreshOverdueTuitions();

      writeAudit(
        req.staffUser!,
        'CREATE',
        'TUITION_SYNC',
        targetStudentId ?? 'ALL',
        `Sincronizou ${createdCount} parcela(s) pendente(s) a partir da data de matrícula.`
      );
      res.json({ created: createdCount });
    }
  );

  app.post(
    '/api/tuitions',
    requireAuth,
    requireRole('admin', 'financeiro'),
    (req: AuthedRequest, res: Response) => {
      const b = req.body ?? {};
      const studentId = Number(b.student_id);
      if (!studentId || !b.reference_month || !b.due_date || !b.base_amount_cents) {
        res.status(400).json({ error: 'Aluno, mês de referência, vencimento e valor são obrigatórios.' });
        return;
      }
      const baseCents = Math.max(0, Number(b.base_amount_cents));
      const discountCents = Math.max(0, Number(b.discount_cents) || 0);
      const totalCents = Math.max(0, baseCents - discountCents);

      let guardianId = b.guardian_id ? Number(b.guardian_id) : null;
      if (!guardianId) {
        const finGuardian = db
          .prepare(
            `SELECT guardian_id FROM student_guardians WHERE student_id = ? ORDER BY is_financial_responsible DESC LIMIT 1`
          )
          .get(studentId) as { guardian_id: number } | undefined;
        guardianId = finGuardian?.guardian_id ?? null;
      }

      const result = db
        .prepare(
          `INSERT INTO tuitions (
            student_id, guardian_id, reference_month, description, base_amount_cents,
            discount_cents, scholarship_label, fine_cents, interest_cents, total_amount_cents,
            due_date, status, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, 'Pendente', ?)`
        )
        .run(
          studentId,
          guardianId,
          String(b.reference_month).trim(),
          typeof b.description === 'string' && b.description.trim()
            ? b.description.trim()
            : `Mensalidade ${b.reference_month}`,
          baseCents,
          discountCents,
          typeof b.scholarship_label === 'string' ? b.scholarship_label.trim() : '',
          totalCents,
          String(b.due_date).trim(),
          typeof b.notes === 'string' ? b.notes.trim() : ''
        );

      refreshOverdueTuitions();
      const id = Number(result.lastInsertRowid);
      writeAudit(req.staffUser!, 'CREATE', 'TUITION', id, `Gerou cobrança para aluno #${studentId} (${b.reference_month}).`);
      res.status(201).json(db.prepare(`SELECT * FROM tuitions WHERE id = ?`).get(id));
    }
  );

  app.post(
    '/api/tuitions/generate-batch',
    requireAuth,
    requireRole('admin', 'financeiro'),
    (req: AuthedRequest, res: Response) => {
      const { reference_month, due_date, class_id, discount_percent } = req.body ?? {};
      if (typeof reference_month !== 'string' || !reference_month.trim() || typeof due_date !== 'string' || !due_date.trim()) {
        res.status(400).json({ error: 'Informe o mês de referência (AAAA-MM) e a data de vencimento.' });
        return;
      }

      let sql = `
        SELECT s.id, s.full_name, COALESCE(c.monthly_fee_cents, 115000) as fee_cents
        FROM students s
        LEFT JOIN classes c ON s.class_id = c.id
        WHERE s.enrollment_status = 'Ativo'
      `;
      const params: number[] = [];
      if (class_id && class_id !== 'Todas') {
        sql += ` AND s.class_id = ?`;
        params.push(Number(class_id));
      }
      const activeStudents = db.prepare(sql).all(...params) as Array<{
        id: number;
        full_name: string;
        fee_cents: number;
      }>;

      const discPct = Math.max(0, Math.min(100, Number(discount_percent) || 0)) / 100;
      let createdCount = 0;

      const existsStmt = db.prepare(`SELECT id FROM tuitions WHERE student_id = ? AND reference_month = ? AND status != 'Cancelado'`);
      const finGuardStmt = db.prepare(
        `SELECT guardian_id FROM student_guardians WHERE student_id = ? ORDER BY is_financial_responsible DESC LIMIT 1`
      );
      const insertStmt = db.prepare(
        `INSERT INTO tuitions (
          student_id, guardian_id, reference_month, description, base_amount_cents,
          discount_cents, scholarship_label, fine_cents, interest_cents, total_amount_cents,
          due_date, status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, 'Pendente', 'Gerada em lote')`
      );

      const tx = db.transaction(() => {
        for (const st of activeStudents) {
          const already = existsStmt.get(st.id, reference_month.trim());
          if (already) continue;
          const finG = finGuardStmt.get(st.id) as { guardian_id: number } | undefined;
          const disc = Math.round(st.fee_cents * discPct);
          const total = Math.max(0, st.fee_cents - disc);
          insertStmt.run(
            st.id,
            finG?.guardian_id ?? null,
            reference_month.trim(),
            `Mensalidade ${reference_month.trim()}`,
            st.fee_cents,
            disc,
            disc > 0 ? `Desconto Lote ${Math.round(discPct * 100)}%` : '',
            total,
            due_date.trim()
          );
          createdCount++;
        }
      });
      tx();
      refreshOverdueTuitions();
      writeAudit(
        req.staffUser!,
        'CREATE',
        'TUITION_BATCH',
        reference_month,
        `Gerou lote de ${createdCount} mensalidades para ${reference_month.trim()}.`
      );
      res.json({ created: createdCount });
    }
  );

  app.post(
    '/api/tuitions/:id/pay',
    requireAuth,
    requireRole('admin', 'financeiro'),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT * FROM tuitions WHERE id = ?`).get(id) as
        | { id: number; student_id: number; status: string; total_amount_cents: number }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Mensalidade não encontrada.' });
        return;
      }
      if (existing.status === 'Pago') {
        res.status(400).json({ error: 'Mensalidade já se encontra paga.' });
        return;
      }
      const { payment_method, notes } = req.body ?? {};
      const method = ['PIX', 'Boleto', 'Cartão', 'Dinheiro', 'Transferência'].includes(payment_method)
        ? payment_method
        : 'PIX';
      const receipt = `REC-${new Date().getFullYear()}-${String(id).padStart(4, '0')}`;
      const paidAt = new Date().toISOString().replace('T', ' ').slice(0, 19);

      db.prepare(
        `UPDATE tuitions SET status = 'Pago', paid_at = ?, payment_method = ?, receipt_number = ?, notes = COALESCE(NULLIF(?, ''), notes) WHERE id = ?`
      ).run(paidAt, method, receipt, typeof notes === 'string' ? notes.trim() : '', id);

      writeAudit(
        req.staffUser!,
        'PAYMENT',
        'TUITION',
        id,
        `Registrou pagamento (${method}) da mensalidade #${id} — Recibo ${receipt}.`
      );
      res.json(db.prepare(`SELECT * FROM tuitions WHERE id = ?`).get(id));
    }
  );

  app.patch(
    '/api/tuitions/:id',
    requireAuth,
    requireRole('admin', 'financeiro'),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT * FROM tuitions WHERE id = ?`).get(id) as
        | {
            id: number;
            status: string;
            base_amount_cents: number;
            discount_cents: number;
            scholarship_label: string;
            due_date: string;
            notes: string;
          }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Mensalidade não encontrada.' });
        return;
      }
      if (existing.status === 'Pago' || existing.status === 'Cancelado') {
        res.status(400).json({ error: 'Não é possível editar uma mensalidade já paga ou cancelada.' });
        return;
      }
      const b = req.body ?? {};
      const nextBase =
        b.base_amount_cents !== undefined ? Math.max(0, Number(b.base_amount_cents) || 0) : existing.base_amount_cents;
      const nextDiscount =
        b.discount_cents !== undefined ? Math.max(0, Number(b.discount_cents) || 0) : existing.discount_cents;
      const nextDueDate =
        typeof b.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.due_date.trim())
          ? b.due_date.trim()
          : existing.due_date;
      const nextLabel =
        typeof b.scholarship_label === 'string' ? b.scholarship_label.trim() : existing.scholarship_label;
      const nextNotes = typeof b.notes === 'string' ? b.notes.trim() : existing.notes;
      const principal = Math.max(0, nextBase - nextDiscount);

      db.prepare(
        `UPDATE tuitions
         SET base_amount_cents = ?, discount_cents = ?, scholarship_label = ?, due_date = ?,
             fine_cents = 0, interest_cents = 0, total_amount_cents = ?, status = 'Pendente', notes = ?
         WHERE id = ?`
      ).run(nextBase, nextDiscount, nextLabel, nextDueDate, principal, nextNotes, id);

      refreshOverdueTuitions();
      writeAudit(
        req.staffUser!,
        'UPDATE',
        'TUITION',
        id,
        `Atualizou desconto/vencimento da mensalidade #${id} (desconto ${nextDiscount} centavos, venc. ${nextDueDate}).`
      );
      res.json(db.prepare(`SELECT * FROM tuitions WHERE id = ?`).get(id));
    }
  );

  app.post(
    '/api/tuitions/:id/cancel',
    requireAuth,
    requireRole('admin', 'financeiro'),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT status FROM tuitions WHERE id = ?`).get(id) as
        | { status: string }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Mensalidade não encontrada.' });
        return;
      }
      if (existing.status === 'Pago') {
        res.status(400).json({ error: 'Mensalidade já quitada não pode ser cancelada.' });
        return;
      }
      db.prepare(`UPDATE tuitions SET status = 'Cancelado' WHERE id = ?`).run(id);
      writeAudit(req.staffUser!, 'UPDATE', 'TUITION', id, `Cancelou mensalidade #${id}.`);
      res.json({ ok: true });
    }
  );

  // ==================== ACCESS CONTROL (QR CODE) ====================
  app.get('/api/access/lookup', requireAuth, (req: AuthedRequest, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code.trim().toUpperCase() : '';
    if (!code) {
      res.status(400).json({ error: 'Informe um código QR para consulta.' });
      return;
    }

    const student = db
      .prepare(
        `SELECT s.*, c.name as class_name, c.stage as class_stage
         FROM students s LEFT JOIN classes c ON s.class_id = c.id
         WHERE UPPER(s.badge_code) = ? OR UPPER(s.ra_code) = ?`
      )
      .get(code, code) as Record<string, unknown> | undefined;

    if (student) {
      const guardians = db
        .prepare(
          `SELECT sg.*, g.guardian_code as guardian_code, g.full_name as guardian_name, g.cpf as guardian_cpf, g.phone as guardian_phone,
                  g.photo_url as guardian_photo_url, g.badge_code as guardian_badge_code
           FROM student_guardians sg
           JOIN guardians g ON sg.guardian_id = g.id
           WHERE sg.student_id = ?`
        )
        .all(student.id);
      res.json({
        type: 'student',
        code,
        student,
        guardians,
      });
      return;
    }

    const guardian = db
      .prepare(`SELECT * FROM guardians WHERE UPPER(badge_code) = ? OR UPPER(COALESCE(guardian_code, '')) = ?`)
      .get(code, code) as Record<string, unknown> | undefined;

    if (guardian) {
      const linkedStudents = db
        .prepare(
          `SELECT sg.*, s.id as student_id, s.full_name as student_name, s.ra_code as student_ra,
                  s.photo_url as student_photo_url, s.enrollment_status as student_status,
                  s.badge_code as student_badge_code, c.name as student_class_name
           FROM student_guardians sg
           JOIN students s ON sg.student_id = s.id
           LEFT JOIN classes c ON s.class_id = c.id
           WHERE sg.guardian_id = ?`
        )
        .all(guardian.id);
      res.json({
        type: 'guardian',
        code,
        guardian,
        linked_students: linkedStudents,
      });
      return;
    }

    res.status(404).json({ error: `Nenhum aluno ou responsável ativo encontrado para o código "${code}".` });
  });

  app.post(
    '/api/access/register',
    requireAuth,
    requireRole('admin', 'secretaria', 'portaria'),
    (req: AuthedRequest, res: Response) => {
      const { student_id, guardian_id, event_type, qr_scanned, identity_confirmed, force_deny, verification_notes } =
        req.body ?? {};
      const studentId = Number(student_id);
      if (!studentId || !['Entrada', 'Saída'].includes(event_type)) {
        res.status(400).json({ error: 'Aluno e tipo de evento (Entrada ou Saída) são obrigatórios.' });
        return;
      }

      const student = db.prepare(`SELECT id, full_name, enrollment_status FROM students WHERE id = ?`).get(studentId) as
        | { id: number; full_name: string; enrollment_status: string }
        | undefined;
      if (!student) {
        res.status(404).json({ error: 'Aluno não encontrado.' });
        return;
      }

      const guardianIdNum = guardian_id ? Number(guardian_id) : null;
      let isAuthorized = student.enrollment_status === 'Ativo';
      let denyReason = student.enrollment_status !== 'Ativo' ? `Matrícula ${student.enrollment_status}` : '';

      if (guardianIdNum) {
        const link = db
          .prepare(`SELECT pickup_authorized, authorization_notes FROM student_guardians WHERE student_id = ? AND guardian_id = ?`)
          .get(studentId, guardianIdNum) as { pickup_authorized: number; authorization_notes: string } | undefined;
        if (!link) {
          isAuthorized = false;
          denyReason = 'Pessoa não possui vínculo cadastrado com este aluno.';
        } else if (event_type === 'Saída' && link.pickup_authorized !== 1) {
          isAuthorized = false;
          denyReason = `Retirada NÃO autorizada no cadastro (${link.authorization_notes || 'bloqueio ativo'}).`;
        }
      } else if (event_type === 'Saída') {
        isAuthorized = false;
        denyReason = 'Retirada exige identificação presencial de um responsável autorizado.';
      }

      if (!force_deny && event_type === 'Saída' && isAuthorized && !identity_confirmed) {
        res.status(400).json({
          error:
            'Regra de segurança: a leitura do QR Code isoladamente não basta para retirada. Confirme visualmente a identidade do responsável.',
        });
        return;
      }

      const finalStatus = !force_deny && isAuthorized ? 'Autorizado' : 'Negado';
      const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
      const notes =
        typeof verification_notes === 'string' && verification_notes.trim()
          ? verification_notes.trim()
          : finalStatus === 'Negado'
            ? denyReason || 'Acesso negado pela portaria.'
            : `${event_type} validada presencialmente com conferência de vínculo.`;

      const result = db
        .prepare(
          `INSERT INTO access_logs (
            student_id, guardian_id, event_type, qr_scanned, verified_by_staff_id,
            verified_by_staff_name, authorization_status, verification_notes, recorded_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          studentId,
          guardianIdNum,
          event_type,
          typeof qr_scanned === 'string' ? qr_scanned : '',
          req.staffUser!.id,
          req.staffUser!.full_name,
          finalStatus,
          notes,
          nowStr
        );

      writeAudit(
        req.staffUser!,
        'ACCESS',
        'ACCESS_LOG',
        Number(result.lastInsertRowid),
        `${event_type} ${finalStatus} para ${student.full_name} (verificado por ${req.staffUser!.full_name}).`
      );

      const created = db
        .prepare(
          `SELECT a.*, s.full_name as student_name, s.ra_code as student_ra, s.photo_url as student_photo_url,
                  c.name as class_name, g.full_name as guardian_name, g.photo_url as guardian_photo_url
           FROM access_logs a
           JOIN students s ON a.student_id = s.id
           LEFT JOIN classes c ON s.class_id = c.id
           LEFT JOIN guardians g ON a.guardian_id = g.id
           WHERE a.id = ?`
        )
        .get(result.lastInsertRowid);

      res.status(finalStatus === 'Autorizado' ? 201 : 403).json({
        log: created,
        authorization_status: finalStatus,
        message: finalStatus === 'Autorizado' ? `${event_type} registrada com sucesso.` : denyReason || 'Acesso negado.',
      });
    }
  );

  app.get('/api/access/logs', requireAuth, (req: AuthedRequest, res: Response) => {
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 80));
    const rows = db
      .prepare(
        `SELECT a.*, s.full_name as student_name, s.ra_code as student_ra, s.photo_url as student_photo_url,
                c.name as class_name, g.full_name as guardian_name, g.photo_url as guardian_photo_url
         FROM access_logs a
         JOIN students s ON a.student_id = s.id
         LEFT JOIN classes c ON s.class_id = c.id
         LEFT JOIN guardians g ON a.guardian_id = g.id
         ORDER BY a.recorded_at DESC, a.id DESC LIMIT ?`
      )
      .all(limit);
    res.json(rows);
  });

  // ==================== STAFF / FUNCIONÁRIOS ====================
  app.get('/api/staff', requireAuth, requireRole('admin', 'secretaria'), (_req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare(
        `SELECT id, full_name, cpf, email, phone, role_title, access_level, login, status,
                CASE WHEN password_hash != '' THEN 1 ELSE 0 END as has_password, created_at
         FROM staff ORDER BY id ASC`
      )
      .all();
    res.json(rows);
  });

  app.post('/api/staff', requireAuth, requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const b = req.body ?? {};
    if (
      typeof b.full_name !== 'string' ||
      b.full_name.trim().length < 3 ||
      typeof b.login !== 'string' ||
      b.login.trim().length < 3 ||
      typeof b.password !== 'string' ||
      b.password.length < 6
    ) {
      res.status(400).json({ error: 'Nome, login (mín. 3) e senha (mín. 6) são obrigatórios.' });
      return;
    }
    const cleanLogin = b.login.trim().toLowerCase();
    const takenInPortal = db.prepare(`SELECT id FROM portal_accounts WHERE LOWER(login) = ?`).get(cleanLogin);
    if (takenInPortal) {
      res.status(400).json({ error: 'Login já em uso por uma conta de pai ou aluno.' });
      return;
    }
    const level: AccessLevel = ['admin', 'secretaria', 'financeiro', 'portaria', 'pedagogico'].includes(b.access_level)
      ? b.access_level
      : 'secretaria';
    try {
      const result = db
        .prepare(
          `INSERT INTO staff (full_name, cpf, email, phone, role_title, access_level, login, password_hash, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          b.full_name.trim(),
          typeof b.cpf === 'string' ? b.cpf.trim() : '',
          typeof b.email === 'string' ? b.email.trim() : '',
          typeof b.phone === 'string' ? b.phone.trim() : '',
          typeof b.role_title === 'string' && b.role_title.trim() ? b.role_title.trim() : 'Funcionário',
          level,
          cleanLogin,
          hashPassword(b.password),
          b.status === 'Inativo' ? 'Inativo' : 'Ativo'
        );
      const id = Number(result.lastInsertRowid);
      writeAudit(req.staffUser!, 'CREATE', 'STAFF', id, `Cadastrou usuário de equipe ${b.full_name.trim()} (${level}).`);
      res.status(201).json(getStaffById(id));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao cadastrar funcionário.';
      res.status(400).json({ error: msg.includes('UNIQUE') ? 'Login já em uso por outro funcionário.' : msg });
    }
  });

  app.put('/api/staff/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM staff WHERE id = ?`).get(id) as
      | (StaffUser & { password_hash: string })
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Funcionário não encontrado.' });
      return;
    }
    const b = req.body ?? {};
    const nextPasswordHash =
      typeof b.password === 'string' && b.password.length >= 6 ? hashPassword(b.password) : existing.password_hash;

    db.prepare(
      `UPDATE staff SET full_name = ?, cpf = ?, email = ?, phone = ?, role_title = ?, access_level = ?, status = ?, password_hash = ? WHERE id = ?`
    ).run(
      typeof b.full_name === 'string' && b.full_name.trim() ? b.full_name.trim() : existing.full_name,
      typeof b.cpf === 'string' ? b.cpf.trim() : existing.cpf,
      typeof b.email === 'string' ? b.email.trim() : existing.email,
      typeof b.phone === 'string' ? b.phone.trim() : existing.phone,
      typeof b.role_title === 'string' && b.role_title.trim() ? b.role_title.trim() : existing.role_title,
      ['admin', 'secretaria', 'financeiro', 'portaria', 'pedagogico'].includes(b.access_level)
        ? b.access_level
        : existing.access_level,
      b.status === 'Inativo' || b.status === 'Ativo' ? b.status : existing.status,
      nextPasswordHash,
      id
    );
    writeAudit(req.staffUser!, 'UPDATE', 'STAFF', id, `Atualizou permissões/dados de ${b.full_name || existing.full_name}.`);
    res.json(getStaffById(id));
  });

  app.delete('/api/staff/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (req.staffUser!.id === id) {
      res.status(400).json({ error: 'Não é possível excluir sua própria conta ativa.' });
      return;
    }
    db.prepare(`DELETE FROM staff WHERE id = ?`).run(id);
    writeAudit(req.staffUser!, 'DELETE', 'STAFF', id, `Excluiu conta de funcionário #${id}.`);
    res.json({ ok: true });
  });

  // ==================== PORTAL ACCOUNTS (PAIS E ALUNOS) ====================
  app.get('/api/accounts', requireAuth, requireRole('admin', 'secretaria'), (_req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare(
        `SELECT pa.id, pa.account_type, pa.guardian_id, pa.student_id, pa.login, pa.status, pa.created_at,
                COALESCE(g.full_name, s.full_name) as full_name,
                COALESCE(g.email, '') as email,
                CASE
                  WHEN pa.account_type = 'responsavel' THEN ('Cód: ' || COALESCE(g.guardian_code, '-') || ' · CPF: ' || COALESCE(g.cpf, ''))
                  ELSE ('RA: ' || COALESCE(s.ra_code, ''))
                END as subtitle
         FROM portal_accounts pa
         LEFT JOIN guardians g ON pa.guardian_id = g.id
         LEFT JOIN students s ON pa.student_id = s.id
         ORDER BY pa.id DESC`
      )
      .all();
    res.json(rows);
  });

  app.post('/api/accounts', requireAuth, requireRole('admin', 'secretaria'), (req: AuthedRequest, res: Response) => {
    const b = req.body ?? {};
    const accountType = b.account_type === 'aluno' ? 'aluno' : b.account_type === 'responsavel' ? 'responsavel' : null;
    if (!accountType || typeof b.login !== 'string' || b.login.trim().length < 3 || typeof b.password !== 'string' || b.password.length < 6) {
      res.status(400).json({ error: 'Tipo de conta, login (mín. 3) e senha (mín. 6) são obrigatórios.' });
      return;
    }

    const cleanLogin = b.login.trim().toLowerCase();
    const takenStaff = db.prepare(`SELECT id FROM staff WHERE LOWER(login) = ?`).get(cleanLogin);
    if (takenStaff) {
      res.status(400).json({ error: 'Este login já pertence a um funcionário ou administrador.' });
      return;
    }

    const guardianId = accountType === 'responsavel' ? Number(b.guardian_id) : null;
    const studentId = accountType === 'aluno' ? Number(b.student_id) : null;

    if (accountType === 'responsavel' && !guardianId) {
      res.status(400).json({ error: 'Selecione o pai/responsável vinculado a esta conta.' });
      return;
    }
    if (accountType === 'aluno' && !studentId) {
      res.status(400).json({ error: 'Selecione o aluno vinculado a esta conta.' });
      return;
    }

    try {
      const result = db
        .prepare(
          `INSERT INTO portal_accounts (account_type, guardian_id, student_id, login, password_hash, status)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(
          accountType,
          guardianId,
          studentId,
          cleanLogin,
          hashPassword(b.password),
          b.status === 'Inativo' ? 'Inativo' : 'Ativo'
        );
      const id = Number(result.lastInsertRowid);
      writeAudit(
        req.staffUser!,
        'CREATE',
        'PORTAL_ACCOUNT',
        id,
        `Criou conta de acesso (${accountType}) com login "${cleanLogin}".`
      );
      res.status(201).json({ id, login: cleanLogin, account_type: accountType });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao criar conta.';
      res.status(400).json({ error: msg.includes('UNIQUE') ? 'Login já em uso no sistema.' : msg });
    }
  });

  app.put('/api/accounts/:id', requireAuth, requireRole('admin', 'secretaria'), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM portal_accounts WHERE id = ?`).get(id) as
      | { id: number; login: string; password_hash: string; status: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Conta não encontrada.' });
      return;
    }
    const b = req.body ?? {};
    const nextHash =
      typeof b.password === 'string' && b.password.length >= 6 ? hashPassword(b.password) : existing.password_hash;
    const nextStatus = b.status === 'Inativo' || b.status === 'Ativo' ? b.status : existing.status;

    db.prepare(`UPDATE portal_accounts SET status = ?, password_hash = ? WHERE id = ?`).run(nextHash ? nextStatus : existing.status, nextHash, id);
    writeAudit(req.staffUser!, 'UPDATE', 'PORTAL_ACCOUNT', id, `Atualizou conta de portal "${existing.login}".`);
    res.json({ ok: true });
  });

  app.delete('/api/accounts/:id', requireAuth, requireRole('admin', 'secretaria'), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM portal_accounts WHERE id = ?`).run(id);
    writeAudit(req.staffUser!, 'DELETE', 'PORTAL_ACCOUNT', id, `Removeu conta de portal #${id}.`);
    res.json({ ok: true });
  });

  // ==================== FAMILY & STUDENT SCOPED PORTAL ====================
  app.get('/api/portal/me-data', requirePortalAuth, (req: AuthedRequest, res: Response) => {
    refreshOverdueTuitions();
    const user = req.staffUser!;

    const rawBooks = db.prepare(`SELECT * FROM school_books ORDER BY id ASC`).all() as Array<{
      id: number;
      title: string;
      author: string;
      stage: string;
      age_range: string;
      category: string;
      cover_color: string;
      summary: string;
      chapters_json: string;
      created_at: string;
    }>;
    const books = rawBooks.map((b) => {
      let chapters: Array<{ title: string; text: string }> = [];
      try {
        chapters = JSON.parse(b.chapters_json || '[]');
      } catch {
        chapters = [];
      }
      return {
        id: b.id,
        title: b.title,
        author: b.author,
        stage: b.stage,
        age_range: b.age_range,
        category: b.category,
        cover_color: b.cover_color,
        summary: b.summary,
        chapters,
        created_at: b.created_at,
      };
    });

    if (user.access_level === 'responsavel' && user.guardian_id) {
      const guardian = db.prepare(`SELECT * FROM guardians WHERE id = ?`).get(user.guardian_id);
      const students = db
        .prepare(
          `SELECT s.*, c.name as class_name, c.stage as class_stage, c.teacher_name, c.room,
                  sg.relationship, sg.pickup_authorized
           FROM student_guardians sg
           JOIN students s ON sg.student_id = s.id
           LEFT JOIN classes c ON s.class_id = c.id
           WHERE sg.guardian_id = ?
           ORDER BY s.full_name ASC`
        )
        .all(user.guardian_id) as Array<{ id: number }>;

      const studentIds = students.map((s) => s.id);
      let tuitions: unknown[] = [];
      let accessLogs: unknown[] = [];
      let grades: unknown[] = [];
      let documents: unknown[] = [];
      if (studentIds.length > 0) {
        const placeholders = studentIds.map(() => '?').join(',');
        tuitions = db
          .prepare(
            `SELECT t.*, s.full_name as student_name, s.ra_code as student_ra, c.name as class_name,
                    g.full_name as guardian_name
             FROM tuitions t
             JOIN students s ON t.student_id = s.id
             LEFT JOIN classes c ON s.class_id = c.id
             LEFT JOIN guardians g ON t.guardian_id = g.id
             WHERE t.student_id IN (${placeholders})
             ORDER BY t.due_date DESC`
          )
          .all(...studentIds);

        accessLogs = db
          .prepare(
            `SELECT a.*, s.full_name as student_name, s.ra_code as student_ra,
                    c.name as class_name, g.full_name as guardian_name
             FROM access_logs a
             JOIN students s ON a.student_id = s.id
             LEFT JOIN classes c ON s.class_id = c.id
             LEFT JOIN guardians g ON a.guardian_id = g.id
             WHERE a.student_id IN (${placeholders})
             ORDER BY a.recorded_at DESC LIMIT 40`
          )
          .all(...studentIds);

        grades = db
          .prepare(
            `SELECT gr.*, s.full_name as student_name, s.ra_code as student_ra, c.name as class_name
             FROM grades gr
             JOIN students s ON gr.student_id = s.id
             LEFT JOIN classes c ON s.class_id = c.id
             WHERE gr.student_id IN (${placeholders})
             ORDER BY s.full_name ASC, gr.bimester ASC, gr.subject ASC`
          )
          .all(...studentIds);

        documents = db
          .prepare(
            `SELECT d.*, s.full_name as student_name, s.ra_code as student_ra, c.name as class_name
             FROM secretary_documents d
             JOIN students s ON d.student_id = s.id
             LEFT JOIN classes c ON s.class_id = c.id
             WHERE d.student_id IN (${placeholders})
             ORDER BY d.created_at DESC, d.id DESC`
          )
          .all(...studentIds);
      }

      const summaryData = computeStudentFinancialSummaries(studentIds);

      res.json({
        role: 'responsavel',
        guardian,
        students,
        grades,
        books,
        documents,
        tuitions,
        access_logs: accessLogs,
        current_date: summaryData.currentDate,
        financial_summaries: summaryData.summaries,
      });
      return;
    }

    if (user.access_level === 'aluno' && user.student_id) {
      const student = db
        .prepare(
          `SELECT s.*, c.name as class_name, c.stage as class_stage, c.teacher_name, c.room
           FROM students s
           LEFT JOIN classes c ON s.class_id = c.id
           WHERE s.id = ?`
        )
        .get(user.student_id);

      const guardians = db
        .prepare(
          `SELECT sg.relationship, sg.pickup_authorized, g.full_name as guardian_name, g.phone as guardian_phone, g.guardian_code
           FROM student_guardians sg
           JOIN guardians g ON sg.guardian_id = g.id
           WHERE sg.student_id = ?`
        )
        .all(user.student_id);

      const grades = db
        .prepare(
          `SELECT gr.*, s.full_name as student_name, s.ra_code as student_ra, c.name as class_name
           FROM grades gr
           JOIN students s ON gr.student_id = s.id
           LEFT JOIN classes c ON s.class_id = c.id
           WHERE gr.student_id = ?
           ORDER BY gr.bimester ASC, gr.subject ASC`
        )
        .all(user.student_id);

      const accessLogs = db
        .prepare(
          `SELECT a.*, s.full_name as student_name, s.ra_code as student_ra,
                  c.name as class_name, g.full_name as guardian_name
           FROM access_logs a
           JOIN students s ON a.student_id = s.id
           LEFT JOIN classes c ON s.class_id = c.id
           LEFT JOIN guardians g ON a.guardian_id = g.id
           WHERE a.student_id = ?
           ORDER BY a.recorded_at DESC LIMIT 30`
        )
        .all(user.student_id);

      res.json({
        role: 'aluno',
        guardian: null,
        students: student ? [{ ...(student as Record<string, unknown>), guardians }] : [],
        grades,
        books,
        documents: [],
        tuitions: [],
        access_logs: accessLogs,
      });
      return;
    }

    res.status(403).json({ error: 'Endpoint exclusivo para contas de pais e alunos.' });
  });

  app.post('/api/portal/documents', requirePortalAuth, (req: AuthedRequest, res: Response) => {
    const user = req.staffUser!;
    if (user.access_level !== 'responsavel' || !user.guardian_id) {
      res.status(403).json({ error: 'Apenas responsáveis vinculados podem solicitar documentos da secretaria.' });
      return;
    }
    const { student_id, doc_type, notes } = req.body ?? {};
    const studentId = Number(student_id);
    if (!studentId || typeof doc_type !== 'string' || doc_type.trim().length < 3) {
      res.status(400).json({ error: 'Selecione o aluno e o tipo de documento.' });
      return;
    }
    const link = db
      .prepare(`SELECT id FROM student_guardians WHERE student_id = ? AND guardian_id = ?`)
      .get(studentId, user.guardian_id);
    if (!link) {
      res.status(403).json({ error: 'Aluno não vinculado ao seu registro de responsável.' });
      return;
    }
    const countRow = db.prepare(`SELECT COALESCE(MAX(id), 0) as m FROM secretary_documents`).get() as { m: number };
    const issuedCode = `DOC-2026-${1041 + countRow.m}`;
    const result = db
      .prepare(
        `INSERT INTO secretary_documents (student_id, guardian_id, doc_type, status, notes, issued_code)
         VALUES (?, ?, ?, 'Solicitado', ?, ?)`
      )
      .run(studentId, user.guardian_id, doc_type.trim(), typeof notes === 'string' ? notes.trim() : '', issuedCode);
    const id = Number(result.lastInsertRowid);
    writeAudit(
      user,
      'CREATE',
      'SECRETARY_DOCUMENT',
      id,
      `Responsável ${user.full_name} solicitou ${doc_type.trim()} (${issuedCode}).`
    );
    res.status(201).json(db.prepare(`SELECT * FROM secretary_documents WHERE id = ?`).get(id));
  });

  app.post('/api/portal/tuitions/pay', requirePortalAuth, (req: AuthedRequest, res: Response) => {
    const user = req.staffUser!;
    if (user.access_level !== 'responsavel' || !user.guardian_id) {
      res.status(403).json({ error: 'Apenas pais e responsáveis podem efetuar pagamentos no portal.' });
      return;
    }

    const body = req.body ?? {};
    const method = ['PIX', 'Cartão', 'Boleto'].includes(body.payment_method) ? body.payment_method : 'PIX';
    const mode = body.mode === 'all_overdue' || body.mode === 'all_open' ? body.mode : 'selected';
    const filterStudentId =
      body.student_id !== undefined && body.student_id !== null && body.student_id !== ''
        ? Number(body.student_id)
        : null;

    if (filterStudentId !== null && (!Number.isInteger(filterStudentId) || filterStudentId <= 0)) {
      res.status(400).json({ error: 'Aluno inválido.' });
      return;
    }

    const rawIds: number[] = Array.isArray(body.tuition_ids)
      ? Array.from(new Set(body.tuition_ids.map((n: unknown) => Number(n))))
      : [];

    if (mode === 'selected') {
      if (rawIds.length === 0 || rawIds.length > 60 || rawIds.some((n) => !Number.isInteger(n) || n <= 0)) {
        res.status(400).json({ error: 'Selecione ao menos uma parcela válida para quitar.' });
        return;
      }
    }

    const linkedRows = db
      .prepare(`SELECT student_id FROM student_guardians WHERE guardian_id = ?`)
      .all(user.guardian_id) as Array<{ student_id: number }>;
    const linkedStudentIds = new Set(linkedRows.map((r) => r.student_id));
    if (linkedStudentIds.size === 0) {
      res.status(403).json({ error: 'Nenhum aluno vinculado ao seu cadastro.' });
      return;
    }
    if (filterStudentId !== null && !linkedStudentIds.has(filterStudentId)) {
      res.status(403).json({ error: 'Aluno não vinculado ao seu registro de responsável.' });
      return;
    }

    refreshOverdueTuitions();

    let targets: Array<{
      id: number;
      student_id: number;
      status: string;
      total_amount_cents: number;
      reference_month: string;
    }> = [];

    if (mode === 'all_overdue' || mode === 'all_open') {
      const targetStudents = filterStudentId ? [filterStudentId] : Array.from(linkedStudentIds);
      const placeholders = targetStudents.map(() => '?').join(',');
      const statusClause = mode === 'all_overdue' ? `status = 'Atrasado'` : `status IN ('Pendente', 'Atrasado')`;
      targets = db
        .prepare(
          `SELECT id, student_id, status, total_amount_cents, reference_month
           FROM tuitions
           WHERE student_id IN (${placeholders}) AND ${statusClause}
           ORDER BY due_date ASC`
        )
        .all(...targetStudents) as typeof targets;

      if (targets.length === 0) {
        res.status(400).json({ error: 'Não há parcelas em aberto ou em atraso para quitar.' });
        return;
      }
    } else {
      const placeholders = rawIds.map(() => '?').join(',');
      targets = db
        .prepare(
          `SELECT id, student_id, status, total_amount_cents, reference_month
           FROM tuitions
           WHERE id IN (${placeholders})`
        )
        .all(...rawIds) as typeof targets;

      if (targets.length !== rawIds.length) {
        res.status(404).json({ error: 'Uma ou mais parcelas não foram encontradas.' });
        return;
      }
      for (const t of targets) {
        if (!linkedStudentIds.has(t.student_id)) {
          res.status(403).json({ error: 'Parcela não pertence a um aluno vinculado ao seu cadastro.' });
          return;
        }
        if (t.status !== 'Pendente' && t.status !== 'Atrasado') {
          res.status(400).json({ error: `A parcela ${t.reference_month} já foi quitada ou cancelada.` });
          return;
        }
      }
    }

    const year = new Date().getFullYear();
    const paidAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const updateStmt = db.prepare(
      `UPDATE tuitions
       SET status = 'Pago',
           paid_at = ?,
           payment_method = ?,
           guardian_id = COALESCE(guardian_id, ?),
           receipt_number = ?,
           notes = CASE
             WHEN notes IS NULL OR notes = '' THEN 'Quitado pelo responsável via Portal dos Pais'
             ELSE notes || ' · Quitado via Portal dos Pais'
           END
       WHERE id = ? AND status IN ('Pendente', 'Atrasado')`
    );

    const receiptNumbers: string[] = [];
    const paidIds: number[] = [];
    let totalPaidCents = 0;

    const tx = db.transaction(() => {
      for (const t of targets) {
        const receipt = `REC-${year}-${String(t.id).padStart(4, '0')}`;
        const info = updateStmt.run(paidAt, method, user.guardian_id, receipt, t.id);
        if (info.changes > 0) {
          paidIds.push(t.id);
          receiptNumbers.push(receipt);
          totalPaidCents += t.total_amount_cents;
        }
      }
    });
    tx();

    if (paidIds.length === 0) {
      res.status(409).json({ error: 'As parcelas selecionadas já foram processadas anteriormente.' });
      return;
    }

    writeAudit(
      user,
      'PAYMENT',
      'PORTAL_TUITION',
      paidIds.join(','),
      `Responsável ${user.full_name} quitou ${paidIds.length} parcela(s) via Portal (${method}) — Total ${totalPaidCents} centavos.`
    );

    res.json({
      paid_count: paidIds.length,
      total_paid_cents: totalPaidCents,
      paid_tuition_ids: paidIds,
      receipt_numbers: receiptNumbers,
    });
  });

  app.post('/api/portal/tuitions/advance-pay', requirePortalAuth, (req: AuthedRequest, res: Response) => {
    const user = req.staffUser!;
    if (user.access_level !== 'responsavel' || !user.guardian_id) {
      res.status(403).json({ error: 'Apenas pais e responsáveis podem realizar pagamentos adiantados.' });
      return;
    }

    const body = req.body ?? {};
    const studentId = Number(body.student_id);
    const monthsCount = Number(body.months_count);
    const method = ['PIX', 'Cartão', 'Boleto'].includes(body.payment_method) ? body.payment_method : 'PIX';

    if (!Number.isInteger(studentId) || studentId <= 0) {
      res.status(400).json({ error: 'Selecione um aluno válido.' });
      return;
    }
    if (!Number.isInteger(monthsCount) || monthsCount < 1 || monthsCount > 12) {
      res.status(400).json({ error: 'Escolha entre 1 e 12 mensalidades para pagamento adiantado.' });
      return;
    }

    const link = db
      .prepare(`SELECT id FROM student_guardians WHERE student_id = ? AND guardian_id = ?`)
      .get(studentId, user.guardian_id);
    if (!link) {
      res.status(403).json({ error: 'Aluno não vinculado ao seu registro de responsável.' });
      return;
    }

    const { defaultFeeCents, defaultDueDay } = getDefaultTuitionSettings();
    const student = db
      .prepare(
        `SELECT s.id, s.full_name, s.enrollment_status, COALESCE(c.monthly_fee_cents, ?) as monthly_fee_cents
         FROM students s
         LEFT JOIN classes c ON s.class_id = c.id
         WHERE s.id = ?`
      )
      .get(defaultFeeCents, studentId) as
      | { id: number; full_name: string; enrollment_status: string; monthly_fee_cents: number }
      | undefined;

    if (!student) {
      res.status(404).json({ error: 'Aluno não encontrado.' });
      return;
    }
    if (student.enrollment_status !== 'Ativo') {
      res.status(400).json({ error: 'Pagamento adiantado disponível apenas para matrículas ativas.' });
      return;
    }

    const currentMonth = new Date().toISOString().slice(0, 7);
    const year = new Date().getFullYear();
    const paidAt = new Date().toISOString().replace('T', ' ').slice(0, 19);

    const existingRows = db
      .prepare(`SELECT reference_month FROM tuitions WHERE student_id = ? AND status != 'Cancelado'`)
      .all(studentId) as Array<{ reference_month: string }>;
    const existingSet = new Set(existingRows.map((r) => r.reference_month));
    let maxMonth = currentMonth;
    for (const r of existingRows) {
      if (r.reference_month > maxMonth) maxMonth = r.reference_month;
    }

    const targetMonths: string[] = [];
    let offset = 1;
    while (targetMonths.length < monthsCount && offset <= 36) {
      const candidate = addMonthsYYYYMM(maxMonth, offset);
      if (!existingSet.has(candidate)) {
        targetMonths.push(candidate);
      }
      offset++;
    }

    const insertStmt = db.prepare(
      `INSERT INTO tuitions (
        student_id, guardian_id, reference_month, description, base_amount_cents,
        discount_cents, scholarship_label, fine_cents, interest_cents, total_amount_cents,
        due_date, status, paid_at, payment_method, receipt_number, notes
      ) VALUES (?, ?, ?, ?, ?, 0, '', 0, 0, ?, ?, 'Pago', ?, ?, '', 'Pagamento adiantado via Portal dos Pais')`
    );
    const setReceiptStmt = db.prepare(`UPDATE tuitions SET receipt_number = ? WHERE id = ?`);

    const createdIds: number[] = [];
    const createdReceipts: string[] = [];
    const tx = db.transaction(() => {
      for (const month of targetMonths) {
        const info = insertStmt.run(
          studentId,
          user.guardian_id,
          month,
          `Mensalidade ${month} (Adiantada)`,
          student.monthly_fee_cents,
          student.monthly_fee_cents,
          buildDueDateForMonth(month, defaultDueDay),
          paidAt,
          method
        );
        const insertedId = Number(info.lastInsertRowid);
        const receipt = `REC-${year}-${String(insertedId).padStart(4, '0')}`;
        setReceiptStmt.run(receipt, insertedId);
        createdIds.push(insertedId);
        createdReceipts.push(receipt);
      }
    });
    tx();

    const totalPaidCents = student.monthly_fee_cents * createdIds.length;
    writeAudit(
      user,
      'PAYMENT',
      'PORTAL_ADVANCE_TUITION',
      createdIds.join(','),
      `Responsável ${user.full_name} pagou adiantado ${createdIds.length} mensalidade(s) (${targetMonths.join(', ')}) de ${student.full_name} via ${method}.`
    );

    res.status(201).json({
      created_count: createdIds.length,
      total_paid_cents: totalPaidCents,
      months: targetMonths,
      receipt_numbers: createdReceipts,
      paid_tuition_ids: createdIds,
    });
  });

  app.post('/api/portal/change-password', requirePortalAuth, (req: AuthedRequest, res: Response) => {
    const user = req.staffUser!;
    if (user.user_type !== 'guardian' && user.user_type !== 'student') {
      res.status(403).json({ error: 'Endpoint exclusivo para contas de pais, responsáveis e alunos.' });
      return;
    }
    const { current_password, new_password } = req.body ?? {};
    if (typeof current_password !== 'string' || !current_password) {
      res.status(400).json({ error: 'Informe sua senha atual.' });
      return;
    }
    if (typeof new_password !== 'string' || new_password.length < 6 || new_password.length > 128) {
      res.status(400).json({ error: 'A nova senha deve ter entre 6 e 128 caracteres.' });
      return;
    }

    const acc = db
      .prepare(`SELECT id, login, password_hash, status FROM portal_accounts WHERE id = ?`)
      .get(user.id) as { id: number; login: string; password_hash: string; status: string } | undefined;

    if (!acc || acc.status !== 'Ativo' || !verifyPassword(current_password, acc.password_hash)) {
      res.status(400).json({ error: 'Senha atual incorreta.' });
      return;
    }

    db.prepare(`UPDATE portal_accounts SET password_hash = ? WHERE id = ?`).run(hashPassword(new_password), acc.id);
    writeAudit(
      user,
      'UPDATE',
      'PORTAL_PASSWORD',
      acc.id,
      `${user.full_name} (${user.access_level}) alterou a própria senha de acesso ao portal.`
    );
    res.json({ ok: true });
  });

  // ==================== GRADES, BOOKS & SECRETARY DOCUMENTS (ADMIN/STAFF) ====================
  app.get('/api/grades', requireAuth, (req: AuthedRequest, res: Response) => {
    const studentId = typeof req.query.student_id === 'string' && req.query.student_id ? Number(req.query.student_id) : null;
    let sql = `
      SELECT gr.*, s.full_name as student_name, s.ra_code as student_ra, c.name as class_name
      FROM grades gr
      JOIN students s ON gr.student_id = s.id
      LEFT JOIN classes c ON s.class_id = c.id
      WHERE 1=1
    `;
    const params: number[] = [];
    if (studentId) {
      sql += ` AND gr.student_id = ?`;
      params.push(studentId);
    }
    sql += ` ORDER BY s.full_name ASC, gr.bimester ASC, gr.subject ASC`;
    res.json(db.prepare(sql).all(...params));
  });

  app.post('/api/grades', requireAuth, requireRole('admin', 'secretaria', 'pedagogico'), (req: AuthedRequest, res: Response) => {
    const b = req.body ?? {};
    const studentId = Number(b.student_id);
    const score = Number(b.score);
    const attendance = b.attendance_percent !== undefined ? Number(b.attendance_percent) : 100;
    if (!studentId || typeof b.subject !== 'string' || !b.subject.trim() || typeof b.bimester !== 'string' || !b.bimester.trim() || Number.isNaN(score) || score < 0 || score > 10) {
      res.status(400).json({ error: 'Informe aluno, disciplina, bimestre e nota válida (0 a 10).' });
      return;
    }
    db.prepare(
      `INSERT INTO grades (student_id, subject, bimester, score, attendance_percent, teacher_comment, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(student_id, subject, bimester) DO UPDATE SET
         score = excluded.score,
         attendance_percent = excluded.attendance_percent,
         teacher_comment = excluded.teacher_comment,
         updated_at = datetime('now')`
    ).run(
      studentId,
      b.subject.trim(),
      b.bimester.trim(),
      Math.round(score * 10) / 10,
      Math.min(100, Math.max(0, attendance)),
      typeof b.teacher_comment === 'string' ? b.teacher_comment.trim() : ''
    );
    writeAudit(req.staffUser!, 'UPDATE', 'GRADE', `${studentId}-${b.subject}`, `Lançou nota ${score} em ${b.subject} (${b.bimester}) para aluno #${studentId}.`);
    res.status(201).json({ ok: true });
  });

  app.delete('/api/grades/:id', requireAuth, requireRole('admin', 'secretaria', 'pedagogico'), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM grades WHERE id = ?`).run(id);
    writeAudit(req.staffUser!, 'DELETE', 'GRADE', id, `Removeu lançamento de nota #${id}.`);
    res.json({ ok: true });
  });

  app.get('/api/books', requireAuth, (_req: AuthedRequest, res: Response) => {
    const raw = db.prepare(`SELECT * FROM school_books ORDER BY id DESC`).all() as Array<Record<string, unknown>>;
    res.json(
      raw.map((b) => {
        let chapters: unknown[] = [];
        try {
          chapters = JSON.parse(String(b.chapters_json || '[]'));
        } catch {
          chapters = [];
        }
        return {
          id: b.id,
          title: b.title,
          author: b.author,
          stage: b.stage,
          age_range: b.age_range,
          category: b.category,
          cover_color: b.cover_color,
          summary: b.summary,
          chapters,
          created_at: b.created_at,
        };
      })
    );
  });

  app.post('/api/books', requireAuth, requireRole('admin', 'secretaria', 'pedagogico'), (req: AuthedRequest, res: Response) => {
    const b = req.body ?? {};
    if (typeof b.title !== 'string' || b.title.trim().length < 2 || typeof b.author !== 'string' || !b.author.trim()) {
      res.status(400).json({ error: 'Título e autor do livro são obrigatórios.' });
      return;
    }
    const chapters = Array.isArray(b.chapters)
      ? b.chapters.filter((ch: unknown) => ch && typeof ch === 'object')
      : [];
    const result = db
      .prepare(
        `INSERT INTO school_books (title, author, stage, age_range, category, cover_color, summary, chapters_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        b.title.trim(),
        b.author.trim(),
        ['Educação Infantil', 'Ensino Fundamental I', 'Todos'].includes(b.stage) ? b.stage : 'Todos',
        typeof b.age_range === 'string' && b.age_range.trim() ? b.age_range.trim() : '4 a 10 anos',
        typeof b.category === 'string' && b.category.trim() ? b.category.trim() : 'Literatura Infantil',
        typeof b.cover_color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(b.cover_color) ? b.cover_color : '#1A2E6C',
        typeof b.summary === 'string' ? b.summary.trim() : '',
        JSON.stringify(chapters)
      );
    const id = Number(result.lastInsertRowid);
    writeAudit(req.staffUser!, 'CREATE', 'BOOK', id, `Adicionou livro "${b.title.trim()}" à biblioteca escolar.`);
    res.status(201).json({ id });
  });

  app.delete('/api/books/:id', requireAuth, requireRole('admin', 'secretaria', 'pedagogico'), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM school_books WHERE id = ?`).run(id);
    writeAudit(req.staffUser!, 'DELETE', 'BOOK', id, `Removeu livro #${id} da biblioteca.`);
    res.json({ ok: true });
  });

  app.get('/api/secretary-documents', requireAuth, requireRole('admin', 'secretaria'), (_req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare(
        `SELECT d.*, s.full_name as student_name, s.ra_code as student_ra, c.name as class_name,
                g.full_name as guardian_name
         FROM secretary_documents d
         JOIN students s ON d.student_id = s.id
         LEFT JOIN classes c ON s.class_id = c.id
         LEFT JOIN guardians g ON d.guardian_id = g.id
         ORDER BY d.created_at DESC, d.id DESC`
      )
      .all();
    res.json(rows);
  });

  app.patch('/api/secretary-documents/:id', requireAuth, requireRole('admin', 'secretaria'), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const { status, notes } = req.body ?? {};
    if (!['Solicitado', 'Em Preparo', 'Disponível'].includes(status)) {
      res.status(400).json({ error: 'Status inválido.' });
      return;
    }
    db.prepare(
      `UPDATE secretary_documents SET status = ?, notes = COALESCE(?, notes), updated_at = datetime('now') WHERE id = ?`
    ).run(status, typeof notes === 'string' ? notes.trim() : null, id);
    writeAudit(req.staffUser!, 'UPDATE', 'SECRETARY_DOCUMENT', id, `Atualizou documento #${id} para "${status}".`);
    res.json({ ok: true });
  });

  // ==================== PRE-ENROLLMENTS (SECRETARIA DIGITAL) ====================
  app.get('/api/pre-enrollments', requireAuth, requireRole('admin', 'secretaria'), (_req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare(
        `SELECT p.*,
                c.name as assigned_class_name,
                s.ra_code as student_ra,
                g.guardian_code as guardian_code,
                (SELECT COUNT(*) FROM enrollment_notifications n WHERE n.pre_enrollment_id = p.id) as notification_count
         FROM pre_enrollments p
         LEFT JOIN classes c ON p.assigned_class_id = c.id
         LEFT JOIN students s ON p.student_id = s.id
         LEFT JOIN guardians g ON p.guardian_id = g.id
         ORDER BY
           CASE p.status
             WHEN 'Vaga Disponível' THEN 0
             WHEN 'Aguardando Vaga' THEN 1
             WHEN 'Pendente' THEN 2
             WHEN 'Em Análise' THEN 3
             WHEN 'Convertido' THEN 4
             ELSE 5
           END ASC,
           p.created_at DESC,
           p.id DESC`
      )
      .all() as Array<{ id: number }>;

    res.json(
      rows.map((r) => ({
        ...r,
        waitlist_position: getWaitlistPosition(r.id),
      }))
    );
  });

  app.get(
    '/api/pre-enrollments/:id/notifications',
    requireAuth,
    requireRole('admin', 'secretaria'),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      const list = db
        .prepare(
          `SELECT * FROM enrollment_notifications WHERE pre_enrollment_id = ? ORDER BY created_at DESC, id DESC`
        )
        .all(id);
      res.json(list);
    }
  );

  app.post(
    '/api/pre-enrollments/process-waitlist',
    requireAuth,
    requireRole('admin', 'secretaria'),
    (req: AuthedRequest, res: Response) => {
      const result = processWaitlistForVacancies(req.staffUser!);
      res.json(result);
    }
  );

  app.post(
    '/api/pre-enrollments/:id/notify',
    requireAuth,
    requireRole('admin', 'secretaria'),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      const pe = db.prepare(`SELECT * FROM pre_enrollments WHERE id = ?`).get(id) as
        | {
            id: number;
            protocol_code: string;
            student_name: string;
            intended_stage: string;
            intended_period: string;
            guardian_name: string;
            guardian_phone: string;
            guardian_email: string;
            status: string;
            assigned_class_id: number | null;
          }
        | undefined;
      if (!pe) {
        res.status(404).json({ error: 'Solicitação não encontrada.' });
        return;
      }
      if (pe.status === 'Convertido') {
        res.status(400).json({ error: 'Esta solicitação já está matriculada e paga.' });
        return;
      }
      const matched = findAvailableClassForEnrollment(pe.intended_stage, pe.intended_period, pe.assigned_class_id, pe.id);
      if (!matched) {
        res.status(400).json({
          error: 'Não há vagas disponíveis em turmas compatíveis no momento. Aumente a capacidade da turma ou crie uma nova turma.',
        });
        return;
      }
      const { defaultFeeCents } = getDefaultTuitionSettings();
      const feeCents = matched.monthly_fee_cents || defaultFeeCents;
      db.prepare(
        `UPDATE pre_enrollments
         SET status = 'Vaga Disponível', assigned_class_id = ?, reserved_fee_cents = ?, notified_at = datetime('now')
         WHERE id = ?`
      ).run(matched.id, feeCents, pe.id);

      const feeLabel = `R$ ${(feeCents / 100).toFixed(2).replace('.', ',')}`;
      createEnrollmentNotification({
        preEnrollmentId: pe.id,
        recipientName: pe.guardian_name,
        recipientEmail: pe.guardian_email,
        recipientPhone: pe.guardian_phone,
        title: `Vaga liberada para ${pe.student_name}!`,
        message: `Vaga confirmada pela secretaria na turma ${matched.name} (${matched.period}). Acesse o protocolo ${pe.protocol_code} para efetuar o pagamento (${feeLabel}) e gerar os registros oficiais da criança e do responsável.`,
        notificationType: 'VAGA_DISPONIVEL',
      });
      writeAudit(
        req.staffUser!,
        'NOTIFY',
        'PRE_ENROLLMENT',
        pe.id,
        `Liberou vaga (${matched.name}) e notificou ${pe.guardian_name} (${pe.protocol_code}).`
      );
      res.json({ ok: true, assigned_class_name: matched.name, reserved_fee_cents: feeCents });
    }
  );

  app.patch('/api/pre-enrollments/:id', requireAuth, requireRole('admin', 'secretaria'), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const { status } = req.body ?? {};
    if (!['Pendente', 'Aguardando Vaga', 'Vaga Disponível', 'Em Análise', 'Convertido', 'Arquivado'].includes(status)) {
      res.status(400).json({ error: 'Status inválido.' });
      return;
    }
    db.prepare(`UPDATE pre_enrollments SET status = ? WHERE id = ?`).run(status, id);
    writeAudit(req.staffUser!, 'UPDATE', 'PRE_ENROLLMENT', id, `Alterou status da pré-matrícula #${id} para ${status}.`);
    let wlNotified = 0;
    if (status === 'Arquivado') {
      wlNotified = processWaitlistForVacancies(req.staffUser!).notified_count;
    }
    res.json({ ok: true, waitlist_notified: wlNotified });
  });

  app.post(
    '/api/pre-enrollments/:id/convert',
    requireAuth,
    requireRole('admin', 'secretaria'),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      const pe = db.prepare(`SELECT * FROM pre_enrollments WHERE id = ?`).get(id) as
        | {
            id: number;
            student_name: string;
            birth_date: string;
            intended_stage: string;
            intended_period: string;
            guardian_name: string;
            guardian_phone: string;
            guardian_email: string;
            notes: string;
            status: string;
          }
        | undefined;
      if (!pe) {
        res.status(404).json({ error: 'Solicitação de pré-matrícula não encontrada.' });
        return;
      }
      if (pe.status === 'Convertido') {
        res.status(400).json({ error: 'Esta solicitação já foi convertida em matrícula.' });
        return;
      }

      const convertTx = db.transaction(() => {
        const matchedClass =
          (db
            .prepare(
              `SELECT id, monthly_fee_cents FROM classes WHERE status = 'Ativa' AND stage = ? AND period = ? ORDER BY id ASC LIMIT 1`
            )
            .get(pe.intended_stage, pe.intended_period) as { id: number; monthly_fee_cents: number } | undefined) ||
          (db
            .prepare(`SELECT id, monthly_fee_cents FROM classes WHERE status = 'Ativa' AND stage = ? ORDER BY id ASC LIMIT 1`)
            .get(pe.intended_stage) as { id: number; monthly_fee_cents: number } | undefined) ||
          (db.prepare(`SELECT id, monthly_fee_cents FROM classes WHERE status = 'Ativa' ORDER BY id ASC LIMIT 1`).get() as
            | { id: number; monthly_fee_cents: number }
            | undefined);

        let guardianRow = db
          .prepare(`SELECT id, guardian_code FROM guardians WHERE LOWER(email) = LOWER(?) AND email != '' LIMIT 1`)
          .get(pe.guardian_email) as { id: number; guardian_code: string } | undefined;

        let guardianId: number;
        let guardianCode: string;

        if (guardianRow) {
          guardianId = guardianRow.id;
          guardianCode = guardianRow.guardian_code;
        } else {
          guardianCode = allocateNextGuardianCode();
          const gBadge = generateUniqueCode('SENEI-RSP');
          const placeholderCpf = `PRE-${String(pe.id).padStart(6, '0')}`;
          const gRes = db
            .prepare(
              `INSERT INTO guardians (guardian_code, full_name, cpf, phone, whatsapp, email, address, photo_url, badge_code, notes)
               VALUES (?, ?, ?, ?, ?, ?, '', '/src/assets/images/avatar_guardian_mariana_1796487468096.jpg', ?, ?)`
            )
            .run(
              guardianCode,
              pe.guardian_name,
              placeholderCpf,
              pe.guardian_phone,
              pe.guardian_phone,
              pe.guardian_email,
              gBadge,
              'Cadastrado via conversão da Secretaria Digital (atualizar CPF e documentos).'
            );
          guardianId = Number(gRes.lastInsertRowid);
        }

        const raCode = allocateNextStudentRa();
        const sBadge = generateUniqueCode('SENEI-ALU');
        const today = new Date().toISOString().slice(0, 10);
        const period = ['Manhã', 'Tarde', 'Integral'].includes(pe.intended_period) ? pe.intended_period : 'Manhã';

        const sRes = db
          .prepare(
            `INSERT INTO students (
              ra_code, full_name, birth_date, cpf, photo_url, address, class_id, period,
              enrollment_date, enrollment_status, documents_notes, medical_observations,
              emergency_contacts, authorized_pickups_notes, badge_code
            ) VALUES (?, ?, ?, '', '/src/assets/images/avatar_student_sofia_1796487467842.jpg', '', ?, ?, ?, 'Ativo', ?, ?, ?, '', ?)`
          )
          .run(
            raCode,
            pe.student_name,
            pe.birth_date,
            matchedClass?.id ?? null,
            period,
            today,
            'Matrícula originada da Secretaria Digital. Conferir documentos presenciais.',
            pe.notes || '',
            `${pe.guardian_name} — ${pe.guardian_phone}`,
            sBadge
          );
        const studentId = Number(sRes.lastInsertRowid);

        db.prepare(
          `INSERT OR IGNORE INTO student_guardians (student_id, guardian_id, relationship, pickup_authorized, is_financial_responsible)
           VALUES (?, ?, 'Responsável Legal', 1, 1)`
        ).run(studentId, guardianId);

        db.prepare(`UPDATE pre_enrollments SET status = 'Convertido' WHERE id = ?`).run(id);

        return { studentId, guardianId, raCode, guardianCode };
      });

      const created = convertTx();
      writeAudit(
        req.staffUser!,
        'CONVERT',
        'PRE_ENROLLMENT',
        id,
        `Efetivou matrícula da pré-matrícula #${id}: Aluno RA ${created.raCode} vinculado ao Responsável Cód. ${created.guardianCode}.`
      );
      res.status(201).json(created);
    }
  );

  // ==================== REPORTS ====================
  app.get('/api/reports/:type', requireAuth, (req: AuthedRequest, res: Response) => {
    refreshOverdueTuitions();
    const type = req.params.type;
    switch (type) {
      case 'students':
        res.json(
          db
            .prepare(
              `SELECT s.ra_code, s.full_name, s.birth_date, s.cpf, c.name as class_name, c.stage, s.period, s.enrollment_date, s.enrollment_status
               FROM students s LEFT JOIN classes c ON s.class_id = c.id ORDER BY s.full_name ASC`
            )
            .all()
        );
        return;
      case 'guardians':
        res.json(
          db
            .prepare(
              `SELECT g.full_name, g.cpf, g.phone, g.whatsapp, g.email, g.badge_code,
                      COUNT(sg.student_id) as linked_students_count
               FROM guardians g LEFT JOIN student_guardians sg ON g.id = sg.guardian_id
               GROUP BY g.id ORDER BY g.full_name ASC`
            )
            .all()
        );
        return;
      case 'classes':
        res.json(
          db
            .prepare(
              `SELECT c.name, c.stage, c.age_range, c.period, c.teacher_name, c.room, c.capacity,
                      COUNT(s.id) as enrolled_count, c.monthly_fee_cents
               FROM classes c LEFT JOIN students s ON s.class_id = c.id AND s.enrollment_status = 'Ativo'
               GROUP BY c.id ORDER BY c.id ASC`
            )
            .all()
        );
        return;
      case 'tuitions':
      case 'payments':
      case 'overdue': {
        let where = '';
        if (type === 'payments') where = `WHERE t.status = 'Pago'`;
        if (type === 'overdue') where = `WHERE t.status = 'Atrasado'`;
        res.json(
          db
            .prepare(
              `SELECT t.reference_month, s.ra_code, s.full_name as student_name, c.name as class_name,
                      g.full_name as guardian_name, t.due_date, t.base_amount_cents, t.discount_cents,
                      t.fine_cents, t.interest_cents, t.total_amount_cents, t.status, t.paid_at,
                      t.payment_method, t.receipt_number
               FROM tuitions t
               JOIN students s ON t.student_id = s.id
               LEFT JOIN classes c ON s.class_id = c.id
               LEFT JOIN guardians g ON t.guardian_id = g.id
               ${where}
               ORDER BY t.due_date DESC`
            )
            .all()
        );
        return;
      }
      case 'access':
        res.json(
          db
            .prepare(
              `SELECT a.recorded_at, a.event_type, a.authorization_status, s.ra_code, s.full_name as student_name,
                      g.full_name as guardian_name, a.verified_by_staff_name, a.qr_scanned, a.verification_notes
               FROM access_logs a
               JOIN students s ON a.student_id = s.id
               LEFT JOIN guardians g ON a.guardian_id = g.id
               ORDER BY a.recorded_at DESC`
            )
            .all()
        );
        return;
      case 'staff':
        res.json(
          db
            .prepare(
              `SELECT full_name, cpf, role_title, access_level, login, email, phone, status, created_at FROM staff ORDER BY id ASC`
            )
            .all()
        );
        return;
      case 'grades':
        res.json(
          db
            .prepare(
              `SELECT s.ra_code, s.full_name as student_name, c.name as class_name,
                      gr.bimester, gr.subject, gr.score, gr.attendance_percent, gr.teacher_comment, gr.updated_at
               FROM grades gr
               JOIN students s ON gr.student_id = s.id
               LEFT JOIN classes c ON s.class_id = c.id
               ORDER BY s.full_name ASC, gr.bimester ASC, gr.subject ASC`
            )
            .all()
        );
        return;
      case 'documents':
        res.json(
          db
            .prepare(
              `SELECT d.issued_code, s.ra_code, s.full_name as student_name, c.name as class_name,
                      g.full_name as guardian_name, d.doc_type, d.status, d.notes, d.created_at
               FROM secretary_documents d
               JOIN students s ON d.student_id = s.id
               LEFT JOIN classes c ON s.class_id = c.id
               LEFT JOIN guardians g ON d.guardian_id = g.id
               ORDER BY d.created_at DESC, d.id DESC`
            )
            .all()
        );
        return;
      default:
        res.status(400).json({ error: 'Tipo de relatório desconhecido.' });
    }
  });

  // ==================== SETTINGS, AUDIT & BACKUP JSON ====================
  app.get('/api/settings', requireAuth, (_req: AuthedRequest, res: Response) => {
    const rows = db.prepare(`SELECT key, value FROM school_settings`).all() as Array<{ key: string; value: string }>;
    const obj: Record<string, string> = {};
    for (const r of rows) obj[r.key] = r.value;
    res.json(obj);
  });

  app.put('/api/settings', requireAuth, requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const body = req.body ?? {};
    const upsert = db.prepare(`INSERT INTO school_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
    const allowedKeys = [
      'school_name',
      'legal_name',
      'cnpj',
      'address',
      'phone',
      'email',
      'default_monthly_fee_cents',
      'default_due_day',
      'late_fine_percent',
      'daily_interest_percent',
      'badge_template',
      'lgpd_dpo_name',
      'lgpd_dpo_email',
      'academic_year',
    ];
    const tx = db.transaction(() => {
      for (const k of allowedKeys) {
        if (body[k] !== undefined) {
          upsert.run(k, String(body[k]));
        }
      }
    });
    tx();
    writeAudit(req.staffUser!, 'UPDATE', 'SETTINGS', 'school_settings', 'Atualizou configurações gerais da instituição.');
    res.json({ ok: true });
  });

  app.get('/api/audit-logs', requireAuth, requireRole('admin', 'secretaria'), (_req: AuthedRequest, res: Response) => {
    res.json(db.prepare(`SELECT * FROM audit_logs ORDER BY id DESC LIMIT 120`).all());
  });

  app.get('/api/backup/json', requireAuth, requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const backup = {
      exported_at: new Date().toISOString(),
      institution: 'SENEI — Serviço Nacional de Educação Infantil',
      files: {
        'alunos.json': db.prepare(`SELECT * FROM students`).all(),
        'responsaveis.json': db.prepare(`SELECT * FROM guardians`).all(),
        'vinculos_aluno_responsavel.json': db.prepare(`SELECT * FROM student_guardians`).all(),
        'turmas.json': db.prepare(`SELECT * FROM classes`).all(),
        'mensalidades.json': db.prepare(`SELECT * FROM tuitions`).all(),
        'acessos.json': db.prepare(`SELECT * FROM access_logs`).all(),
        'funcionarios.json': db
          .prepare(`SELECT id, full_name, cpf, email, phone, role_title, access_level, login, status, created_at FROM staff`)
          .all(),
        'configuracoes.json': db.prepare(`SELECT * FROM school_settings`).all(),
      },
    };
    writeAudit(req.staffUser!, 'BACKUP', 'DATABASE', 'json_export', 'Gerou backup completo em formato JSON.');
    res.json(backup);
  });

  // ==================== VITE / STATIC ====================
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SENEI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SENEI server:', err);
  process.exit(1);
});
