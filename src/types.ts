export type StaffAccessLevel = 'admin' | 'secretaria' | 'financeiro' | 'portaria' | 'pedagogico';

export type AccessLevel = StaffAccessLevel | 'responsavel' | 'aluno';

export type UserType = 'staff' | 'guardian' | 'student';

export type EnrollmentStatus = 'Ativo' | 'Inativo' | 'Transferido' | 'Trancado';

export type SchoolPeriod = 'Manhã' | 'Tarde' | 'Integral';

export type TuitionStatus = 'Pendente' | 'Pago' | 'Atrasado' | 'Cancelado';

export type PaymentMethod = 'PIX' | 'Boleto' | 'Cartão' | 'Dinheiro' | 'Transferência';

export interface StaffUser {
  id: number;
  full_name: string;
  cpf: string;
  email: string;
  phone: string;
  role_title: string;
  access_level: AccessLevel;
  user_type?: UserType;
  guardian_id?: number | null;
  student_id?: number | null;
  login: string;
  status: 'Ativo' | 'Inativo';
  has_password?: boolean;
  created_at: string;
}

export interface PortalAccount {
  id: number;
  account_type: 'responsavel' | 'aluno';
  guardian_id: number | null;
  student_id: number | null;
  login: string;
  status: 'Ativo' | 'Inativo';
  full_name: string;
  subtitle: string;
  email: string;
  created_at: string;
}

export interface SchoolClass {
  id: number;
  name: string;
  stage: 'Educação Infantil' | 'Ensino Fundamental I';
  age_range: string;
  period: SchoolPeriod;
  teacher_name: string;
  room: string;
  capacity: number;
  monthly_fee_cents: number;
  academic_year: number;
  status: 'Ativa' | 'Inativa';
  student_count?: number;
  created_at: string;
}

export interface GuardianLink {
  link_id: number;
  guardian_id: number;
  student_id: number;
  relationship: string;
  pickup_authorized: number;
  is_financial_responsible: number;
  authorization_notes: string;
  guardian_name?: string;
  guardian_code?: string;
  guardian_cpf?: string;
  guardian_phone?: string;
  guardian_whatsapp?: string;
  guardian_email?: string;
  guardian_photo_url?: string;
  guardian_badge_code?: string;
  student_name?: string;
  student_ra?: string;
  student_class_name?: string;
  student_photo_url?: string;
  student_status?: EnrollmentStatus;
}

export interface Student {
  id: number;
  ra_code: string;
  full_name: string;
  birth_date: string;
  cpf: string;
  photo_url: string;
  address: string;
  class_id: number | null;
  class_name?: string;
  class_stage?: string;
  teacher_name?: string;
  room?: string;
  period: SchoolPeriod;
  enrollment_date: string;
  enrollment_status: EnrollmentStatus;
  documents_notes: string;
  medical_observations: string;
  emergency_contacts: string;
  authorized_pickups_notes: string;
  badge_code: string;
  badge_issued_at: string;
  created_at: string;
  updated_at: string;
  guardians?: GuardianLink[];
  portal_login?: string | null;
  portal_status?: 'Ativo' | 'Inativo' | null;
}

export interface Guardian {
  id: number;
  guardian_code: string;
  full_name: string;
  cpf: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  photo_url: string;
  badge_code: string;
  notes: string;
  created_at: string;
  students?: GuardianLink[];
  portal_login?: string | null;
  portal_status?: 'Ativo' | 'Inativo' | null;
}

export interface GradeRecord {
  id: number;
  student_id: number;
  student_name?: string;
  student_ra?: string;
  class_name?: string;
  subject: string;
  bimester: string;
  score: number;
  attendance_percent: number;
  teacher_comment: string;
  updated_at: string;
}

export interface BookChapter {
  title: string;
  text: string;
}

export interface SchoolBook {
  id: number;
  title: string;
  author: string;
  stage: 'Educação Infantil' | 'Ensino Fundamental I' | 'Todos';
  age_range: string;
  category: string;
  cover_color: string;
  summary: string;
  chapters: BookChapter[];
  created_at: string;
}

export interface SecretaryDocument {
  id: number;
  student_id: number;
  student_name?: string;
  student_ra?: string;
  class_name?: string;
  guardian_id: number | null;
  guardian_name?: string;
  doc_type: string;
  status: 'Solicitado' | 'Em Preparo' | 'Disponível';
  notes: string;
  issued_code: string;
  created_at: string;
  updated_at: string;
}

export interface Tuition {
  id: number;
  student_id: number;
  student_name?: string;
  student_ra?: string;
  class_name?: string;
  guardian_id: number | null;
  guardian_name?: string;
  reference_month: string;
  description: string;
  base_amount_cents: number;
  discount_cents: number;
  scholarship_label: string;
  fine_cents: number;
  interest_cents: number;
  total_amount_cents: number;
  due_date: string;
  status: TuitionStatus;
  paid_at: string | null;
  payment_method: PaymentMethod | null;
  receipt_number: string | null;
  notes: string;
  created_at: string;
}

export interface AccessLog {
  id: number;
  student_id: number;
  student_name?: string;
  student_ra?: string;
  student_photo_url?: string;
  class_name?: string;
  guardian_id: number | null;
  guardian_name?: string;
  guardian_photo_url?: string;
  event_type: 'Entrada' | 'Saída';
  qr_scanned: string;
  verified_by_staff_id: number | null;
  verified_by_staff_name: string;
  authorization_status: 'Autorizado' | 'Negado';
  verification_notes: string;
  recorded_at: string;
}

export type PreEnrollmentStatus =
  | 'Pendente'
  | 'Aguardando Vaga'
  | 'Vaga Disponível'
  | 'Em Análise'
  | 'Convertido'
  | 'Arquivado';

export interface EnrollmentNotification {
  id: number;
  pre_enrollment_id: number;
  channel: string;
  recipient_name: string;
  recipient_email: string;
  recipient_phone: string;
  title: string;
  message: string;
  notification_type: 'RECEBIDA' | 'FILA_ESPERA' | 'VAGA_DISPONIVEL' | 'MATRICULA_CONFIRMADA';
  read_at: string | null;
  created_at: string;
}

export interface PreEnrollment {
  id: number;
  protocol_code: string;
  student_name: string;
  birth_date: string;
  intended_stage: string;
  intended_period: SchoolPeriod;
  guardian_name: string;
  guardian_cpf?: string;
  guardian_phone: string;
  guardian_email: string;
  notes: string;
  status: PreEnrollmentStatus;
  assigned_class_id?: number | null;
  assigned_class_name?: string | null;
  reserved_fee_cents?: number;
  notified_at?: string | null;
  paid_at?: string | null;
  payment_method?: string | null;
  receipt_number?: string | null;
  student_id?: number | null;
  student_ra?: string | null;
  guardian_id?: number | null;
  guardian_code?: string | null;
  notification_count?: number;
  waitlist_position?: number | null;
  created_at: string;
}

export interface AuditLog {
  id: number;
  actor_staff_id: number | null;
  actor_name: string;
  action: string;
  entity_type: string;
  entity_id: string;
  summary: string;
  created_at: string;
}

export interface SchoolSettings {
  school_name: string;
  legal_name: string;
  cnpj: string;
  address: string;
  phone: string;
  email: string;
  default_monthly_fee_cents: string;
  default_due_day: string;
  late_fine_percent: string;
  daily_interest_percent: string;
  badge_template: 'navy' | 'purple' | 'minimal';
  lgpd_dpo_name: string;
  lgpd_dpo_email: string;
  academic_year: string;
}

export interface DashboardSummary {
  students: {
    total: number;
    active: number;
    inactive: number;
  };
  tuitions: {
    received_cents: number;
    pending_cents: number;
    overdue_cents: number;
    received_count: number;
    pending_count: number;
    overdue_count: number;
  };
  access_today: {
    entries: number;
    exits: number;
    denied: number;
  };
  pending_pre_enrollments: number;
  total_guardians: number;
  total_classes: number;
  recent_students: Student[];
  monthly_revenue: Array<{
    month: string;
    received_cents: number;
    pending_cents: number;
    overdue_cents: number;
  }>;
  class_distribution: Array<{
    name: string;
    stage: string;
    count: number;
    capacity: number;
  }>;
}

export interface StudentFinancialSummary {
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

export interface FamilyPortalData {
  role: 'responsavel' | 'aluno';
  guardian: Guardian | null;
  students: Student[];
  grades: GradeRecord[];
  books: SchoolBook[];
  documents: SecretaryDocument[];
  tuitions: Tuition[];
  access_logs: AccessLog[];
  current_date?: string;
  financial_summaries?: StudentFinancialSummary[];
}
