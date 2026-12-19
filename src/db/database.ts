import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'senei.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      stage TEXT NOT NULL,
      age_range TEXT NOT NULL,
      period TEXT NOT NULL,
      teacher_name TEXT NOT NULL,
      room TEXT NOT NULL,
      capacity INTEGER NOT NULL DEFAULT 22,
      monthly_fee_cents INTEGER NOT NULL DEFAULT 95000,
      academic_year INTEGER NOT NULL DEFAULT 2026,
      status TEXT NOT NULL DEFAULT 'Ativa',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ra_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      birth_date TEXT NOT NULL,
      cpf TEXT DEFAULT '',
      photo_url TEXT DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      period TEXT NOT NULL DEFAULT 'Manhã',
      enrollment_date TEXT NOT NULL,
      enrollment_status TEXT NOT NULL DEFAULT 'Ativo',
      documents_notes TEXT DEFAULT '',
      medical_observations TEXT DEFAULT '',
      emergency_contacts TEXT DEFAULT '',
      authorized_pickups_notes TEXT DEFAULT '',
      badge_code TEXT NOT NULL UNIQUE,
      badge_issued_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS guardians (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guardian_code TEXT UNIQUE,
      full_name TEXT NOT NULL,
      cpf TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL DEFAULT '',
      whatsapp TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      photo_url TEXT DEFAULT '',
      badge_code TEXT NOT NULL UNIQUE,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS student_guardians (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      guardian_id INTEGER NOT NULL REFERENCES guardians(id) ON DELETE CASCADE,
      relationship TEXT NOT NULL DEFAULT 'Mãe',
      pickup_authorized INTEGER NOT NULL DEFAULT 1,
      is_financial_responsible INTEGER NOT NULL DEFAULT 1,
      authorization_notes TEXT DEFAULT '',
      UNIQUE(student_id, guardian_id)
    );

    CREATE TABLE IF NOT EXISTS tuitions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      guardian_id INTEGER REFERENCES guardians(id) ON DELETE SET NULL,
      reference_month TEXT NOT NULL,
      description TEXT NOT NULL,
      base_amount_cents INTEGER NOT NULL,
      discount_cents INTEGER NOT NULL DEFAULT 0,
      scholarship_label TEXT DEFAULT '',
      fine_cents INTEGER NOT NULL DEFAULT 0,
      interest_cents INTEGER NOT NULL DEFAULT 0,
      total_amount_cents INTEGER NOT NULL,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pendente',
      paid_at TEXT,
      payment_method TEXT,
      receipt_number TEXT,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS staff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      cpf TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      role_title TEXT NOT NULL,
      access_level TEXT NOT NULL DEFAULT 'secretaria',
      login TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Ativo',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS portal_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_type TEXT NOT NULL,
      guardian_id INTEGER REFERENCES guardians(id) ON DELETE CASCADE,
      student_id INTEGER REFERENCES students(id) ON DELETE CASCADE,
      login TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Ativo',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS access_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      guardian_id INTEGER REFERENCES guardians(id) ON DELETE SET NULL,
      event_type TEXT NOT NULL,
      qr_scanned TEXT NOT NULL,
      verified_by_staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      verified_by_staff_name TEXT NOT NULL,
      authorization_status TEXT NOT NULL DEFAULT 'Autorizado',
      verification_notes TEXT DEFAULT '',
      recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS pre_enrollments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      protocol_code TEXT,
      student_name TEXT NOT NULL,
      birth_date TEXT NOT NULL,
      intended_stage TEXT NOT NULL,
      intended_period TEXT NOT NULL,
      guardian_name TEXT NOT NULL,
      guardian_cpf TEXT DEFAULT '',
      guardian_phone TEXT NOT NULL,
      guardian_email TEXT NOT NULL,
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pendente',
      assigned_class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      reserved_fee_cents INTEGER DEFAULT 0,
      notified_at TEXT,
      paid_at TEXT,
      payment_method TEXT,
      receipt_number TEXT,
      student_id INTEGER REFERENCES students(id) ON DELETE SET NULL,
      guardian_id INTEGER REFERENCES guardians(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS enrollment_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pre_enrollment_id INTEGER NOT NULL REFERENCES pre_enrollments(id) ON DELETE CASCADE,
      channel TEXT NOT NULL DEFAULT 'Portal / E-mail / WhatsApp',
      recipient_name TEXT NOT NULL,
      recipient_email TEXT NOT NULL,
      recipient_phone TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      notification_type TEXT NOT NULL,
      read_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_staff_id INTEGER,
      actor_name TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS school_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS grades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      bimester TEXT NOT NULL,
      score REAL NOT NULL,
      attendance_percent REAL NOT NULL DEFAULT 100,
      teacher_comment TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, subject, bimester)
    );

    CREATE TABLE IF NOT EXISTS school_books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      stage TEXT NOT NULL DEFAULT 'Todos',
      age_range TEXT NOT NULL DEFAULT '4 a 10 anos',
      category TEXT NOT NULL DEFAULT 'Literatura Infantil',
      cover_color TEXT NOT NULL DEFAULT '#1A2E6C',
      summary TEXT NOT NULL DEFAULT '',
      chapters_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS secretary_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      guardian_id INTEGER REFERENCES guardians(id) ON DELETE SET NULL,
      doc_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Solicitado',
      notes TEXT DEFAULT '',
      issued_code TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  migrateLegacyCodes();
  seedInitialData();
  seedAcademicContent();
}

function migrateLegacyCodes(): void {
  const gCols = db.prepare(`PRAGMA table_info(guardians)`).all() as Array<{ name: string }>;
  if (!gCols.some((c) => c.name === 'guardian_code')) {
    db.exec(`ALTER TABLE guardians ADD COLUMN guardian_code TEXT`);
  }
  const guardiansMissing = db
    .prepare(`SELECT id FROM guardians WHERE guardian_code IS NULL OR guardian_code = ''`)
    .all() as Array<{ id: number }>;
  for (const g of guardiansMissing) {
    const code = String(492811 + g.id);
    db.prepare(`UPDATE guardians SET guardian_code = ? WHERE id = ?`).run(code, g.id);
  }
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_guardians_code ON guardians(guardian_code)`);

  const legacyStudents = db
    .prepare(`SELECT id, ra_code FROM students WHERE ra_code LIKE 'SENEI-2026-%'`)
    .all() as Array<{ id: number; ra_code: string }>;
  for (const st of legacyStudents) {
    const newRa = String(23444 + st.id);
    const taken = db.prepare(`SELECT id FROM students WHERE ra_code = ?`).get(newRa);
    if (!taken) {
      db.prepare(`UPDATE students SET ra_code = ? WHERE id = ?`).run(newRa, st.id);
    }
  }

  // Migrate pre_enrollments columns for online enrollment waitlist, notifications & payments
  const peCols = db.prepare(`PRAGMA table_info(pre_enrollments)`).all() as Array<{ name: string }>;
  const peColNames = new Set(peCols.map((c) => c.name));
  const peAdditions: Array<[string, string]> = [
    ['protocol_code', 'TEXT'],
    ['guardian_cpf', "TEXT DEFAULT ''"],
    ['assigned_class_id', 'INTEGER REFERENCES classes(id) ON DELETE SET NULL'],
    ['reserved_fee_cents', 'INTEGER DEFAULT 0'],
    ['notified_at', 'TEXT'],
    ['paid_at', 'TEXT'],
    ['payment_method', 'TEXT'],
    ['receipt_number', 'TEXT'],
    ['student_id', 'INTEGER REFERENCES students(id) ON DELETE SET NULL'],
    ['guardian_id', 'INTEGER REFERENCES guardians(id) ON DELETE SET NULL'],
  ];
  for (const [col, def] of peAdditions) {
    if (!peColNames.has(col)) {
      db.exec(`ALTER TABLE pre_enrollments ADD COLUMN ${col} ${def}`);
    }
  }

  const peMissingProto = db
    .prepare(`SELECT id, created_at FROM pre_enrollments WHERE protocol_code IS NULL OR protocol_code = ''`)
    .all() as Array<{ id: number; created_at: string }>;
  for (const row of peMissingProto) {
    const yr = (row.created_at || '').slice(0, 4);
    const year = /^\d{4}$/.test(yr) ? yr : String(new Date().getFullYear());
    const proto = `MAT-${year}-${String(row.id).padStart(4, '0')}`;
    db.prepare(`UPDATE pre_enrollments SET protocol_code = ? WHERE id = ?`).run(proto, row.id);
  }
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_pre_enrollments_protocol ON pre_enrollments(protocol_code)`);
}

function seedInitialData(): void {
  const settingsCount = (db.prepare('SELECT COUNT(*) as c FROM school_settings').get() as { c: number }).c;
  if (settingsCount === 0) {
    const insertSetting = db.prepare('INSERT INTO school_settings (key, value) VALUES (?, ?)');
    const defaults: Record<string, string> = {
      school_name: 'SENEI',
      legal_name: 'Serviço Nacional de Educação Infantil Ltda.',
      cnpj: '14.892.310/0001-45',
      address: 'Av. das Nações Educacionais, 420 — Jardim Paulista, São Paulo - SP',
      phone: '(11) 3482-9100',
      email: 'secretaria@senei.edu.br',
      default_monthly_fee_cents: '115000',
      default_due_day: '10',
      late_fine_percent: '2.0',
      daily_interest_percent: '0.033',
      badge_template: 'navy',
      lgpd_dpo_name: 'Dra. Helena Vasconcelos',
      lgpd_dpo_email: 'lgpd@senei.edu.br',
      academic_year: '2026',
    };
    const tx = db.transaction(() => {
      for (const [k, v] of Object.entries(defaults)) {
        insertSetting.run(k, v);
      }
    });
    tx();
  }

  const classCount = (db.prepare('SELECT COUNT(*) as c FROM classes').get() as { c: number }).c;
  if (classCount === 0) {
    const tx = db.transaction(() => {
      const insertClass = db.prepare(`
        INSERT INTO classes (name, stage, age_range, period, teacher_name, room, capacity, monthly_fee_cents, academic_year, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 2026, 'Ativa')
      `);
      const c1 = insertClass.run('Infantil I - A', 'Educação Infantil', '4 anos', 'Manhã', 'Prof.ª Camila Andrade', 'Sala 01', 18, 108000).lastInsertRowid;
      const c2 = insertClass.run('Infantil II - B', 'Educação Infantil', '5 anos', 'Tarde', 'Prof.ª Beatriz Nogueira', 'Sala 02', 20, 108000).lastInsertRowid;
      const c3 = insertClass.run('1º Ano Fundamental - A', 'Ensino Fundamental I', '6 anos', 'Manhã', 'Prof.ª Fernanda Costa', 'Sala 04', 22, 118000).lastInsertRowid;
      const c4 = insertClass.run('2º Ano Fundamental - A', 'Ensino Fundamental I', '7 anos', 'Manhã', 'Prof. Rafael Monteiro', 'Sala 05', 24, 118000).lastInsertRowid;
      const c5 = insertClass.run('3º Ano Fundamental - B', 'Ensino Fundamental I', '8 anos', 'Integral', 'Prof.ª Juliana Mendes', 'Sala 06', 24, 149000).lastInsertRowid;
      const c6 = insertClass.run('4º Ano Fundamental - A', 'Ensino Fundamental I', '9 anos', 'Tarde', 'Prof. Thiago Ribeiro', 'Sala 07', 25, 122000).lastInsertRowid;
      const c7 = insertClass.run('5º Ano Fundamental - A', 'Ensino Fundamental I', '10 anos', 'Manhã', 'Prof.ª Patrícia Duarte', 'Sala 08', 25, 125000).lastInsertRowid;

      const insertGuardian = db.prepare(`
        INSERT INTO guardians (guardian_code, full_name, cpf, phone, whatsapp, email, address, photo_url, badge_code, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const g1 = insertGuardian.run(
        '492812',
        'Mariana Almeida Silva',
        '321.654.987-01',
        '(11) 98412-3301',
        '(11) 98412-3301',
        'mariana.silva@email.com.br',
        'Rua Alameda Santos, 890, Apto 42 — São Paulo/SP',
        '/src/assets/images/avatar_guardian_mariana_1796487468096.jpg',
        'SENEI-RSP-0001',
        'Responsável principal e financeira.'
      ).lastInsertRowid;

      const g2 = insertGuardian.run(
        '492813',
        'Carlos Eduardo Silva',
        '412.789.321-09',
        '(11) 97221-8840',
        '(11) 97221-8840',
        'carlos.silva@email.com.br',
        'Rua Alameda Santos, 890, Apto 42 — São Paulo/SP',
        '/src/assets/images/avatar_guardian_carlos_1796487469833.jpg',
        'SENEI-RSP-0002',
        'Pai autorizado para retirada no período da tarde.'
      ).lastInsertRowid;

      const g3 = insertGuardian.run(
        '492814',
        'Renata Ferreira Oliveira',
        '589.123.456-12',
        '(11) 99104-5519',
        '(11) 99104-5519',
        'renata.oliveira@email.com.br',
        'Rua Oscar Freire, 1210, Casa 3 — São Paulo/SP',
        '/src/assets/images/avatar_guardian_mariana_1796487468096.jpg',
        'SENEI-RSP-0003',
        'Mãe da aluna Sofia e do aluno Gabriel.'
      ).lastInsertRowid;

      const g4 = insertGuardian.run(
        '492815',
        'Roberto Augusto Mendes',
        '671.234.890-44',
        '(11) 96330-1120',
        '(11) 96330-1120',
        'roberto.mendes@email.com.br',
        'Av. Brasil, 512 — São Paulo/SP',
        '/src/assets/images/avatar_guardian_carlos_1796487469833.jpg',
        'SENEI-RSP-0004',
        'Autorização suspensa temporariamente mediante atualização judicial.'
      ).lastInsertRowid;

      const insertStudent = db.prepare(`
        INSERT INTO students (
          ra_code, full_name, birth_date, cpf, photo_url, address, class_id, period,
          enrollment_date, enrollment_status, documents_notes, medical_observations,
          emergency_contacts, authorized_pickups_notes, badge_code
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const s1 = insertStudent.run(
        '23445',
        'Lucas Almeida Silva',
        '2019-04-18',
        '512.334.910-15',
        '/src/assets/images/avatar_student_lucas_1796487467991.jpg',
        'Rua Alameda Santos, 890, Apto 42 — São Paulo/SP',
        c4,
        'Manhã',
        '2026-01-20',
        'Ativo',
        'Certidão de Nascimento, Comprovante de Residência e Carteira de Vacinação entregues.',
        'Leve intolerância à lactose. Sem restrições motoras.',
        'Mariana Silva (11) 98412-3301 / Avó Lúcia (11) 98111-2233',
        'Mariana Almeida Silva e Carlos Eduardo Silva.',
        'SENEI-ALU-0001'
      ).lastInsertRowid;

      const s2 = insertStudent.run(
        '23446',
        'Sofia Ferreira Oliveira',
        '2020-08-11',
        '612.881.203-22',
        '/src/assets/images/avatar_student_sofia_1796487467842.jpg',
        'Rua Oscar Freire, 1210, Casa 3 — São Paulo/SP',
        c3,
        'Manhã',
        '2026-01-22',
        'Ativo',
        'Documentação completa validada pela Secretaria.',
        'Nenhuma alergia registrada.',
        'Renata Ferreira Oliveira (11) 99104-5519',
        'Somente Renata Ferreira Oliveira.',
        'SENEI-ALU-0002'
      ).lastInsertRowid;

      const s3 = insertStudent.run(
        '23447',
        'Gabriel Ferreira Oliveira',
        '2022-02-05',
        '',
        '/src/assets/images/avatar_student_lucas_1796487467991.jpg',
        'Rua Oscar Freire, 1210, Casa 3 — São Paulo/SP',
        c1,
        'Manhã',
        '2026-02-01',
        'Ativo',
        'Certidão e ficha médica assinadas.',
        'Alergia a amendoim.',
        'Renata Ferreira Oliveira (11) 99104-5519',
        'Somente Renata Ferreira Oliveira.',
        'SENEI-ALU-0003'
      ).lastInsertRowid;

      const s4 = insertStudent.run(
        '23448',
        'Valentina Souza Mendes',
        '2018-09-29',
        '718.902.114-50',
        '/src/assets/images/avatar_student_sofia_1796487467842.jpg',
        'Av. Brasil, 512 — São Paulo/SP',
        c5,
        'Integral',
        '2026-01-15',
        'Ativo',
        'Histórico escolar anterior anexado.',
        'Uso contínuo de óculos durante leitura.',
        'Mariana Silva (tia) (11) 98412-3301',
        'Retirada somente com autorização expressa da coordenação.',
        'SENEI-ALU-0004'
      ).lastInsertRowid;

      const s5 = insertStudent.run(
        '23449',
        'Matheus Henrique Costa',
        '2017-06-14',
        '804.119.503-08',
        '/src/assets/images/avatar_student_lucas_1796487467991.jpg',
        'Rua Haddock Lobo, 340 — São Paulo/SP',
        c6,
        'Tarde',
        '2026-01-18',
        'Ativo',
        'Documentação completa.',
        'Asma leve — bombinha na mochila.',
        'Carlos Silva (11) 97221-8840',
        'Carlos Eduardo Silva.',
        'SENEI-ALU-0005'
      ).lastInsertRowid;

      const s6 = insertStudent.run(
        '23450',
        'Helena Beatriz Prado',
        '2016-11-03',
        '902.441.780-19',
        '/src/assets/images/avatar_student_sofia_1796487467842.jpg',
        'Rua Bela Cintra, 710 — São Paulo/SP',
        c7,
        'Manhã',
        '2025-02-10',
        'Inativo',
        'Transferência solicitada para o próximo semestre.',
        'Sem observações.',
        'Mariana Silva (11) 98412-3301',
        'Mariana Almeida Silva.',
        'SENEI-ALU-0006'
      ).lastInsertRowid;

      const s7 = insertStudent.run(
        '23451',
        'Pedro Augusto Lima',
        '2021-05-21',
        '',
        '/src/assets/images/avatar_student_lucas_1796487467991.jpg',
        'Rua Augusta, 1520 — São Paulo/SP',
        c2,
        'Tarde',
        '2026-02-03',
        'Ativo',
        'Carteira de vacinação atualizada.',
        'Sem restrições.',
        'Carlos Silva (11) 97221-8840',
        'Carlos Eduardo Silva.',
        'SENEI-ALU-0007'
      ).lastInsertRowid;

      const insertLink = db.prepare(`
        INSERT INTO student_guardians (student_id, guardian_id, relationship, pickup_authorized, is_financial_responsible, authorization_notes)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      insertLink.run(s1, g1, 'Mãe', 1, 1, 'Autorização permanente.');
      insertLink.run(s1, g2, 'Pai', 1, 0, 'Autorização permanente.');
      insertLink.run(s2, g3, 'Mãe', 1, 1, 'Autorização permanente.');
      insertLink.run(s3, g3, 'Mãe', 1, 1, 'Autorização permanente (irmão vinculado).');
      insertLink.run(s4, g1, 'Tia / Responsável Legal', 1, 1, 'Autorização confirmada em ata.');
      insertLink.run(s4, g4, 'Pai', 0, 0, 'Retirada NÃO autorizada — verificar secretaria.');
      insertLink.run(s5, g2, 'Pai', 1, 1, 'Autorização permanente.');
      insertLink.run(s6, g1, 'Responsável Legal', 1, 1, 'Matrícula inativa.');
      insertLink.run(s7, g2, 'Pai', 1, 1, 'Autorização permanente.');

      const insertTuition = db.prepare(`
        INSERT INTO tuitions (
          student_id, guardian_id, reference_month, description, base_amount_cents,
          discount_cents, scholarship_label, fine_cents, interest_cents, total_amount_cents,
          due_date, status, paid_at, payment_method, receipt_number, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      // Historical and current 2026 tuitions
      insertTuition.run(s1, g1, '2026-10', 'Mensalidade Outubro/2026', 118000, 0, '', 0, 0, 118000, '2026-10-10', 'Pago', '2026-10-08 14:20:00', 'PIX', 'REC-2026-1001', 'Pago antes do vencimento');
      insertTuition.run(s1, g1, '2026-11', 'Mensalidade Novembro/2026', 118000, 0, '', 0, 0, 118000, '2026-11-10', 'Pago', '2026-11-09 09:45:00', 'PIX', 'REC-2026-1104', 'Pago via PIX');
      insertTuition.run(s1, g1, '2026-12', 'Mensalidade Dezembro/2026', 118000, 0, '', 0, 0, 118000, '2026-12-10', 'Pendente', null, null, null, 'Aguardando pagamento');

      insertTuition.run(s2, g3, '2026-10', 'Mensalidade Outubro/2026', 118000, 11800, 'Desconto Irmãos 10%', 0, 0, 106200, '2026-10-10', 'Pago', '2026-10-10 11:10:00', 'Boleto', 'REC-2026-1002', '');
      insertTuition.run(s2, g3, '2026-11', 'Mensalidade Novembro/2026', 118000, 11800, 'Desconto Irmãos 10%', 0, 0, 106200, '2026-11-10', 'Pago', '2026-11-10 15:05:00', 'Cartão', 'REC-2026-1105', '');
      insertTuition.run(s2, g3, '2026-12', 'Mensalidade Dezembro/2026', 118000, 11800, 'Desconto Irmãos 10%', 0, 0, 106200, '2026-12-10', 'Pendente', null, null, null, '');

      insertTuition.run(s3, g3, '2026-11', 'Mensalidade Novembro/2026', 108000, 10800, 'Desconto Irmãos 10%', 1944, 480, 99624, '2026-11-10', 'Atrasado', null, null, null, 'Parcela em atraso com multa 2% e juros');
      insertTuition.run(s3, g3, '2026-12', 'Mensalidade Dezembro/2026', 108000, 10800, 'Desconto Irmãos 10%', 0, 0, 97200, '2026-12-10', 'Pendente', null, null, null, '');

      insertTuition.run(s4, g1, '2026-10', 'Mensalidade Outubro/2026', 149000, 0, '', 0, 0, 149000, '2026-10-10', 'Pago', '2026-10-07 10:00:00', 'Transferência', 'REC-2026-1008', '');
      insertTuition.run(s4, g1, '2026-11', 'Mensalidade Novembro/2026', 149000, 0, '', 0, 0, 149000, '2026-11-10', 'Pago', '2026-11-08 16:30:00', 'PIX', 'REC-2026-1110', '');
      insertTuition.run(s4, g1, '2026-12', 'Mensalidade Dezembro/2026', 149000, 0, '', 0, 0, 149000, '2026-12-10', 'Pendente', null, null, null, '');

      insertTuition.run(s5, g2, '2026-11', 'Mensalidade Novembro/2026', 122000, 0, '', 2440, 610, 125050, '2026-11-10', 'Atrasado', null, null, null, 'Notificação enviada ao responsável');
      insertTuition.run(s5, g2, '2026-12', 'Mensalidade Dezembro/2026', 122000, 0, '', 0, 0, 122000, '2026-12-10', 'Pendente', null, null, null, '');

      insertTuition.run(s7, g2, '2026-11', 'Mensalidade Novembro/2026', 108000, 16200, 'Bolsa Convênio 15%', 0, 0, 91800, '2026-11-10', 'Pago', '2026-11-09 13:15:00', 'PIX', 'REC-2026-1115', '');
      insertTuition.run(s7, g2, '2026-12', 'Mensalidade Dezembro/2026', 108000, 16200, 'Bolsa Convênio 15%', 0, 0, 91800, '2026-12-10', 'Pendente', null, null, null, '');

      const insertAccess = db.prepare(`
        INSERT INTO access_logs (
          student_id, guardian_id, event_type, qr_scanned, verified_by_staff_id,
          verified_by_staff_name, authorization_status, verification_notes, recorded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const today = new Date().toISOString().slice(0, 10);
      insertAccess.run(s1, g1, 'Entrada', 'SENEI-ALU-0001', null, 'Portaria Central', 'Autorizado', 'Entrada matutina conferida com responsável.', `${today} 07:42:10`);
      insertAccess.run(s2, g3, 'Entrada', 'SENEI-ALU-0002', null, 'Portaria Central', 'Autorizado', 'Entrada matutina regular.', `${today} 07:48:25`);
      insertAccess.run(s3, g3, 'Entrada', 'SENEI-ALU-0003', null, 'Portaria Central', 'Autorizado', 'Entrada conjunta com irmã Sofia.', `${today} 07:48:40`);
      insertAccess.run(s4, g1, 'Entrada', 'SENEI-ALU-0004', null, 'Portaria Central', 'Autorizado', 'Período integral iniciado.', `${today} 07:55:02`);
      insertAccess.run(s4, g4, 'Saída', 'SENEI-RSP-0004', null, 'Portaria Central', 'Negado', 'Retirada bloqueada: responsável sem autorização ativa no sistema.', `${today} 11:30:18`);

      const insertPre = db.prepare(`
        INSERT INTO pre_enrollments (student_name, birth_date, intended_stage, intended_period, guardian_name, guardian_phone, guardian_email, notes, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      insertPre.run(
        'Laura Martins Carvalho',
        '2021-03-14',
        'Educação Infantil (4 a 5 anos)',
        'Manhã',
        'Fernanda Martins Carvalho',
        '(11) 98874-1122',
        'fernanda.carvalho@email.com.br',
        'Interesse em vaga para 2027 com visita agendada.',
        'Pendente'
      );

      const insertAudit = db.prepare(`
        INSERT INTO audit_logs (actor_staff_id, actor_name, action, entity_type, entity_id, summary)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      insertAudit.run(null, 'Sistema SENEI', 'CREATE', 'DATABASE', 'init', 'Base de dados inicial SENEI configurada com turmas, alunos, responsáveis e financeiro 2026.');
    });
    tx();
  }
}

function seedAcademicContent(): void {
  const gradesCount = (db.prepare(`SELECT COUNT(*) as c FROM grades`).get() as { c: number }).c;
  if (gradesCount === 0) {
    const students = db
      .prepare(`SELECT id, ra_code, full_name FROM students ORDER BY id ASC`)
      .all() as Array<{ id: number; ra_code: string; full_name: string }>;

    if (students.length > 0) {
      const insertGrade = db.prepare(`
        INSERT OR IGNORE INTO grades (student_id, subject, bimester, score, attendance_percent, teacher_comment)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      const subjects = [
        'Língua Portuguesa',
        'Matemática',
        'Ciências da Natureza',
        'História e Geografia',
        'Artes e Expressão',
      ];
      const bimesters = ['1º Bimestre', '2º Bimestre', '3º Bimestre'];
      const comments = [
        'Excelente participação nas atividades em grupo e leitura fluente.',
        'Ótimo raciocínio lógico e capricho na resolução dos desafios.',
        'Demonstra curiosidade investigativa e ótimo convívio com os colegas.',
      ];

      const txGrades = db.transaction(() => {
        students.forEach((st, sIdx) => {
          bimesters.forEach((bim, bIdx) => {
            subjects.forEach((subj, subIdx) => {
              const rawScore = 7.8 + ((sIdx * 3 + bIdx * 2 + subIdx) % 21) * 0.1;
              const score = Math.min(10, Math.round(rawScore * 10) / 10);
              const attendance = 94 + ((sIdx + bIdx + subIdx) % 6);
              insertGrade.run(
                st.id,
                subj,
                bim,
                score,
                attendance,
                comments[(sIdx + bIdx + subIdx) % comments.length]
              );
            });
          });
        });
      });
      txGrades();
    }
  }

  const booksCount = (db.prepare(`SELECT COUNT(*) as c FROM school_books`).get() as { c: number }).c;
  if (booksCount === 0) {
    const insertBook = db.prepare(`
      INSERT INTO school_books (title, author, stage, age_range, category, cover_color, summary, chapters_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const books = [
      {
        title: 'O Jardim das Letras Brilhantes',
        author: 'Prof.ª Camila Andrade',
        stage: 'Educação Infantil',
        age_range: '4 a 5 anos',
        category: 'Alfabetização e Leitura',
        cover_color: '#1A2E6C',
        summary: 'Uma aventura encantada em que as vogais e consoantes ganham vida para ensinar os primeiros sons da leitura.',
        chapters: [
          {
            title: 'Capítulo 1 — A Descoberta das Cinco Vogais',
            text: 'No alto da colina do SENEI havia um jardim onde cada flor cantava um som diferente. A letra A abria as pétalas com alegria toda manhã, enquanto a letra E desenhava estrelas no orvalho. Logo chegaram I, O e U, formando uma ciranda sonora que todas as crianças aprendiam cantando.',
          },
          {
            title: 'Capítulo 2 — O Encontro das Sílabas',
            text: 'Quando o B resolveu dar as mãos para o A, nasceu o som BA de bala e balão. As crianças descobriram que juntar letras era como montar peças coloridas de um grande quebra-cabeça de histórias.',
          },
          {
            title: 'Capítulo 3 — A Primeira Palavra Lida Sozinha',
            text: 'Ao final da tarde, cada pequeno leitor escolheu três cartas mágicas do jardim e leu em voz alta para toda a turma: CASA, SOL e AMIGO.',
          },
        ],
      },
      {
        title: 'Aventuras no Reino dos Números',
        author: 'Prof. Rafael Monteiro',
        stage: 'Ensino Fundamental I',
        age_range: '6 a 8 anos',
        category: 'Matemática Lúdica',
        cover_color: '#0052CC',
        summary: 'Histórias ilustradas com desafios de soma, subtração, formas geométricas e medidas no cotidiano escolar.',
        chapters: [
          {
            title: 'Capítulo 1 — A Ponte da Dezena',
            text: 'Para atravessar o rio dos cálculos, Leo precisava agrupar dez pedrinhas brilhantes em cada cesto. Assim aprendeu que dez unidades formam exatamente uma dezena, tornando a contagem muito mais rápida e divertida.',
          },
          {
            title: 'Capítulo 2 — O Mercado das Frutas',
            text: 'Na feira da escola, cada cesta tinha etiquetas com preços simples. Somando 12 maçãs com 8 laranjas, a turma descobriu na prática como os números ajudam a organizar trocos, quantidades e receitas.',
          },
          {
            title: 'Capítulo 3 — O Mapa das Formas Geométricas',
            text: 'Triângulos nos telhados, círculos nos relógios e retângulos nos cadernos: o mundo inteiro é desenhado com geometria! Que tal contar quantos quadrados existem na sua sala hoje?',
          },
        ],
      },
      {
        title: 'Guardiões da Água e da Floresta',
        author: 'Prof.ª Juliana Mendes',
        stage: 'Ensino Fundamental I',
        age_range: '7 a 10 anos',
        category: 'Ciências e Natureza',
        cover_color: '#0D9488',
        summary: 'Descubra como funciona o ciclo da água, a importância das árvores e pequenas atitudes para proteger o planeta.',
        chapters: [
          {
            title: 'Capítulo 1 — A Viagem da Gotinha Clara',
            text: 'Clara nasceu em um riacho cristalino, subiu até as nuvens aquecida pelo sol e voltou em forma de chuva mansa para regar a horta da escola. Essa jornada chama-se ciclo hidrológico.',
          },
          {
            title: 'Capítulo 2 — As Raízes que Seguram o Solo',
            text: 'Cada árvore funciona como um guarda-chuva vivo que protege a terra, abriga pássaros e refresca o ar da cidade. Plantar uma muda é cuidar do futuro de todos.',
          },
        ],
      },
      {
        title: 'Contos da Nossa Terra',
        author: 'Prof. Thiago Ribeiro',
        stage: 'Todos',
        age_range: '5 a 10 anos',
        category: 'História e Cultura',
        cover_color: '#5B21B6',
        summary: 'Lendas, cantigas de roda e narrativas do folclore brasileiro contadas em linguagem acessível para ler em família.',
        chapters: [
          {
            title: 'Capítulo 1 — O Violão que Tinha Memória',
            text: 'Nas rodas de conversa de sexta-feira, o avô de Pedro contava causos antigos sobre festas juninas, cantigas de roda e brincadeiras de quintal que atravessaram gerações.',
          },
          {
            title: 'Capítulo 2 — A Ciranda das Regiões',
            text: 'Do Norte ao Sul do Brasil, cada lugar tem um jeito especial de falar, cozinhar e celebrar. Conhecer nossas histórias nos ensina respeito e admiração pela diversidade.',
          },
        ],
      },
      {
        title: 'Ateliê de Cores, Formas e Música',
        author: 'Prof.ª Beatriz Nogueira',
        stage: 'Educação Infantil',
        age_range: '4 a 7 anos',
        category: 'Artes e Expressão',
        cover_color: '#7C3AED',
        summary: 'Guia prático de mistura de cores primárias, colagens criativas e exploração de ritmos musicais.',
        chapters: [
          {
            title: 'Capítulo 1 — A Mágica das Cores Primárias',
            text: 'Com apenas três tintas — azul, amarelo e vermelho — podemos inventar o verde das folhas, o laranja do pôr do sol e o roxo das flores do jardim.',
          },
          {
            title: 'Capítulo 2 — Ritmos com o Próprio Corpo',
            text: 'Antes mesmo de tocar um tambor, nosso coração e nossas palmas já marcam o compasso. Experimente bater duas palmas rápidas e uma devagar para criar sua própria música!',
          },
        ],
      },
    ];

    const txBooks = db.transaction(() => {
      for (const b of books) {
        insertBook.run(
          b.title,
          b.author,
          b.stage,
          b.age_range,
          b.category,
          b.cover_color,
          b.summary,
          JSON.stringify(b.chapters)
        );
      }
    });
    txBooks();
  }

  const docsCount = (db.prepare(`SELECT COUNT(*) as c FROM secretary_documents`).get() as { c: number }).c;
  if (docsCount === 0) {
    const firstStudent = db.prepare(`SELECT id FROM students ORDER BY id ASC LIMIT 1`).get() as
      | { id: number }
      | undefined;
    const secondStudent = db.prepare(`SELECT id FROM students ORDER BY id ASC LIMIT 1 OFFSET 1`).get() as
      | { id: number }
      | undefined;
    const firstGuardian = db.prepare(`SELECT id FROM guardians ORDER BY id ASC LIMIT 1`).get() as
      | { id: number }
      | undefined;

    if (firstStudent && firstGuardian) {
      const insertDoc = db.prepare(`
        INSERT INTO secretary_documents (student_id, guardian_id, doc_type, status, notes, issued_code)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      insertDoc.run(
        firstStudent.id,
        firstGuardian.id,
        'Declaração de Matrícula 2026',
        'Disponível',
        'Documento validado e assinado pela Secretaria Escolar SENEI. Pronto para impressão ou retirada.',
        'DOC-2026-1041'
      );
      insertDoc.run(
        firstStudent.id,
        firstGuardian.id,
        'Declaração de Quitação / Imposto de Renda',
        'Em Preparo',
        'Em conferência pelo setor financeiro e secretaria para liberação digital.',
        'DOC-2026-1042'
      );
      if (secondStudent) {
        insertDoc.run(
          secondStudent.id,
          null,
          'Histórico Escolar Parcial',
          'Solicitado',
          'Aguardando validação pedagógica.',
          'DOC-2026-1043'
        );
      }
    }
  }
}
