import { useEffect, useState, type FormEvent } from 'react';
import { BookOpen, CheckCircle2, FileCheck2, GraduationCap, Plus, Trash2, X } from 'lucide-react';
import { apiRequest } from '../../utils/api';
import { formatDateTimeBR } from '../../utils/formatters';
import type { BookChapter, GradeRecord, SchoolBook, SecretaryDocument, Student } from '../../types';

interface AcademicsModuleProps {
  canEdit: boolean;
  canApproveDocs: boolean;
}

type SubTab = 'grades' | 'books' | 'documents';

const DEFAULT_SUBJECTS = [
  'Língua Portuguesa',
  'Matemática',
  'Ciências da Natureza',
  'História e Geografia',
  'Artes e Expressão',
  'Educação Física',
];

const BIMESTERS = ['1º Bimestre', '2º Bimestre', '3º Bimestre', '4º Bimestre'];

export function AcademicsModule({ canEdit, canApproveDocs }: AcademicsModuleProps) {
  const [subTab, setSubTab] = useState<SubTab>('grades');
  const [students, setStudents] = useState<Student[]>([]);
  const [grades, setGrades] = useState<GradeRecord[]>([]);
  const [books, setBooks] = useState<SchoolBook[]>([]);
  const [documents, setDocuments] = useState<SecretaryDocument[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Grade modal
  const [gradeModalOpen, setGradeModalOpen] = useState(false);
  const [gradeForm, setGradeForm] = useState({
    student_id: '',
    subject: DEFAULT_SUBJECTS[0],
    bimester: BIMESTERS[0],
    score: '9.0',
    attendance_percent: '100',
    teacher_comment: '',
  });
  const [savingGrade, setSavingGrade] = useState(false);

  // Book modal & reader
  const [bookModalOpen, setBookModalOpen] = useState(false);
  const [bookForm, setBookForm] = useState({
    title: '',
    author: '',
    stage: 'Todos' as 'Educação Infantil' | 'Ensino Fundamental I' | 'Todos',
    age_range: '4 a 10 anos',
    category: 'Literatura Infantil',
    cover_color: '#1A2E6C',
    summary: '',
  });
  const [chapters, setChapters] = useState<BookChapter[]>([
    { title: 'Capítulo 1 — Início da Leitura', text: '' },
  ]);
  const [savingBook, setSavingBook] = useState(false);
  const [readingBook, setReadingBook] = useState<SchoolBook | null>(null);

  // Document edit notes map
  const [docNotes, setDocNotes] = useState<Record<number, string>>({});

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const stList = await apiRequest<Student[]>('/api/students');
      setStudents(stList);

      const q = selectedStudentId ? `?student_id=${selectedStudentId}` : '';
      const [gList, bList] = await Promise.all([
        apiRequest<GradeRecord[]>(`/api/grades${q}`),
        apiRequest<SchoolBook[]>('/api/books'),
      ]);
      setGrades(gList);
      setBooks(bList);

      if (canApproveDocs) {
        const dList = await apiRequest<SecretaryDocument[]>('/api/secretary-documents');
        setDocuments(dList);
        const notesMap: Record<number, string> = {};
        for (const d of dList) notesMap[d.id] = d.notes || '';
        setDocNotes(notesMap);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar dados acadêmicos.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStudentId]);

  async function handleSaveGrade(e: FormEvent) {
    e.preventDefault();
    setSavingGrade(true);
    setError('');
    setFeedback('');
    try {
      await apiRequest('/api/grades', {
        method: 'POST',
        body: JSON.stringify({
          student_id: Number(gradeForm.student_id),
          subject: gradeForm.subject,
          bimester: gradeForm.bimester,
          score: Number(gradeForm.score),
          attendance_percent: Number(gradeForm.attendance_percent),
          teacher_comment: gradeForm.teacher_comment,
        }),
      });
      setGradeModalOpen(false);
      setFeedback('Nota e desempenho registrados com sucesso.');
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar nota.');
    } finally {
      setSavingGrade(false);
    }
  }

  async function handleDeleteGrade(id: number) {
    if (!window.confirm('Deseja remover este lançamento de nota?')) return;
    try {
      await apiRequest(`/api/grades/${id}`, { method: 'DELETE' });
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao remover nota.');
    }
  }

  async function handleSaveBook(e: FormEvent) {
    e.preventDefault();
    setSavingBook(true);
    setError('');
    setFeedback('');
    try {
      const validChapters = chapters.filter((c) => c.title.trim() && c.text.trim());
      await apiRequest('/api/books', {
        method: 'POST',
        body: JSON.stringify({
          ...bookForm,
          chapters: validChapters,
        }),
      });
      setBookModalOpen(false);
      setBookForm({
        title: '',
        author: '',
        stage: 'Todos',
        age_range: '4 a 10 anos',
        category: 'Literatura Infantil',
        cover_color: '#1A2E6C',
        summary: '',
      });
      setChapters([{ title: 'Capítulo 1 — Início da Leitura', text: '' }]);
      setFeedback('Livro publicado na Biblioteca Escolar dos Alunos.');
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao cadastrar livro.');
    } finally {
      setSavingBook(false);
    }
  }

  async function handleDeleteBook(book: SchoolBook) {
    if (!window.confirm(`Remover "${book.title}" da biblioteca escolar?`)) return;
    try {
      await apiRequest(`/api/books/${book.id}`, { method: 'DELETE' });
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao remover livro.');
    }
  }

  async function handleUpdateDocStatus(docId: number, nextStatus: SecretaryDocument['status']) {
    setError('');
    setFeedback('');
    try {
      await apiRequest(`/api/secretary-documents/${docId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, notes: docNotes[docId] ?? '' }),
      });
      setFeedback(`Status do documento atualizado para "${nextStatus}".`);
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar documento.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setSubTab('grades')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
              subTab === 'grades' ? 'bg-[#1A2E6C] text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <GraduationCap className="w-4 h-4" />
            <span>Notas e Desempenho</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('books')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
              subTab === 'books' ? 'bg-[#1A2E6C] text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>Biblioteca Escolar ({books.length})</span>
          </button>
          {canApproveDocs && (
            <button
              type="button"
              onClick={() => setSubTab('documents')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
                subTab === 'documents' ? 'bg-[#1A2E6C] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileCheck2 className="w-4 h-4" />
              <span>Documentos da Secretaria ({documents.length})</span>
            </button>
          )}
        </div>

        {subTab === 'grades' && canEdit && (
          <button
            type="button"
            onClick={() => {
              setGradeForm((p) => ({
                ...p,
                student_id: selectedStudentId || (students[0]?.id ? String(students[0].id) : ''),
              }));
              setGradeModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-sm font-semibold whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Lançar Nota</span>
          </button>
        )}

        {subTab === 'books' && canEdit && (
          <button
            type="button"
            onClick={() => setBookModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-sm font-semibold whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Adicionar Livro</span>
          </button>
        )}
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}
      {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">{error}</div>}

      {/* SUBTAB 1: GRADES */}
      {subTab === 'grades' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center gap-3">
            <label className="text-xs font-semibold text-slate-600">Filtrar por Aluno:</label>
            <select
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white min-w-[260px]"
            >
              <option value="">Todos os alunos ({students.length})</option>
              {students.map((st) => (
                <option key={st.id} value={String(st.id)}>
                  {st.full_name} (RA {st.ra_code})
                </option>
              ))}
            </select>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            {loading ? (
              <div className="p-8 text-center text-sm text-slate-500">Carregando boletins...</div>
            ) : grades.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">Nenhuma nota lançada para este filtro.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                      <th className="py-3 px-4">Aluno (RA)</th>
                      <th className="py-3 px-3">Bimestre</th>
                      <th className="py-3 px-3">Disciplina</th>
                      <th className="py-3 px-3 text-right">Nota</th>
                      <th className="py-3 px-3 text-right">Frequência</th>
                      <th className="py-3 px-3">Parecer Pedagógico</th>
                      {canEdit && <th className="py-3 px-4 text-right">Ações</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {grades.map((gr) => (
                      <tr key={gr.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{gr.student_name}</div>
                          <div className="text-xs font-mono text-slate-500">
                            RA {gr.student_ra} · {gr.class_name || 'Sem turma'}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs font-medium text-slate-700">{gr.bimester}</td>
                        <td className="py-3 px-3 text-xs font-semibold text-[#1A2E6C]">{gr.subject}</td>
                        <td className="py-3 px-3 text-right font-mono font-bold tabular-nums">
                          <span className={gr.score >= 7 ? 'text-emerald-700' : gr.score >= 5 ? 'text-amber-700' : 'text-red-700'}>
                            {gr.score.toFixed(1)}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-700">
                          {gr.attendance_percent}%
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-600 max-w-xs truncate" title={gr.teacher_comment}>
                          {gr.teacher_comment || '—'}
                        </td>
                        {canEdit && (
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleDeleteGrade(gr.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50"
                              title="Excluir nota"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: BOOKS */}
      {subTab === 'books' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {books.map((book) => (
            <div key={book.id} className="bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col justify-between">
              <div>
                <div className="h-3 w-full" style={{ backgroundColor: book.cover_color }} />
                <div className="p-5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-[11px] font-semibold text-[#5B21B6]">
                      {book.category} · {book.age_range}
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleDeleteBook(book)}
                        className="p-1 rounded text-slate-400 hover:text-red-700"
                        title="Remover livro"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <h4 className="font-display font-bold text-lg text-slate-900 leading-snug">{book.title}</h4>
                  <div className="text-xs font-medium text-slate-500">Por {book.author} · {book.stage}</div>
                  <p className="text-xs text-slate-600 leading-relaxed">{book.summary}</p>
                </div>
              </div>
              <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between text-xs">
                <span className="font-mono text-slate-500">{book.chapters.length} capítulo(s)</span>
                <button
                  type="button"
                  onClick={() => setReadingBook(book)}
                  className="font-semibold text-[#0052CC] hover:text-[#1A2E6C]"
                >
                  Visualizar Leitura
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* SUBTAB 3: SECRETARY DOCUMENTS */}
      {subTab === 'documents' && canApproveDocs && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          {documents.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Nenhuma solicitação de documento registrada.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {documents.map((doc) => (
                <div key={doc.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#1A2E6C]">{doc.issued_code}</span>
                      <span className="font-display font-bold text-slate-900">{doc.doc_type}</span>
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
                    <div className="text-xs text-slate-600">
                      Aluno: <strong>{doc.student_name}</strong> (RA {doc.student_ra}) · Solicitado por:{' '}
                      <strong>{doc.guardian_name || 'Secretaria'}</strong> · {formatDateTimeBR(doc.created_at)}
                    </div>
                    <input
                      type="text"
                      value={docNotes[doc.id] ?? ''}
                      onChange={(e) => setDocNotes((prev) => ({ ...prev, [doc.id]: e.target.value }))}
                      placeholder="Parecer / observação da secretaria para a família..."
                      className="mt-2 w-full max-w-xl px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {(['Solicitado', 'Em Preparo', 'Disponível'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => handleUpdateDocStatus(doc.id, st)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                          doc.status === st
                            ? 'bg-[#1A2E6C] text-white border-[#1A2E6C]'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* GRADE MODAL */}
      {gradeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="bg-[#1A2E6C] px-6 py-4 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Lançar Nota e Desempenho</h3>
              <button type="button" onClick={() => setGradeModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveGrade} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Aluno *</label>
                <select
                  required
                  value={gradeForm.student_id}
                  onChange={(e) => setGradeForm({ ...gradeForm, student_id: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Selecione o aluno...</option>
                  {students.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.full_name} (RA {s.ra_code})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Disciplina *</label>
                  <select
                    value={gradeForm.subject}
                    onChange={(e) => setGradeForm({ ...gradeForm, subject: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {DEFAULT_SUBJECTS.map((subj) => (
                      <option key={subj} value={subj}>
                        {subj}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Bimestre *</label>
                  <select
                    value={gradeForm.bimester}
                    onChange={(e) => setGradeForm({ ...gradeForm, bimester: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {BIMESTERS.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nota (0 a 10) *</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="10"
                    required
                    value={gradeForm.score}
                    onChange={(e) => setGradeForm({ ...gradeForm, score: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Frequência (%) *</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    required
                    value={gradeForm.attendance_percent}
                    onChange={(e) => setGradeForm({ ...gradeForm, attendance_percent: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Observação Pedagógica</label>
                <textarea
                  rows={2}
                  value={gradeForm.teacher_comment}
                  onChange={(e) => setGradeForm({ ...gradeForm, teacher_comment: e.target.value })}
                  placeholder="Comentário sobre participação, leitura e desenvolvimento..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setGradeModalOpen(false)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingGrade}
                  className="px-5 py-2 text-sm font-semibold bg-[#0052CC] text-white rounded-lg"
                >
                  {savingGrade ? 'Salvando...' : 'Salvar Nota'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BOOK MODAL */}
      {bookModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden my-8">
            <div className="bg-[#1A2E6C] px-6 py-4 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Publicar Livro na Biblioteca Escolar</h3>
              <button type="button" onClick={() => setBookModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveBook} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Título do Livro *</label>
                  <input
                    type="text"
                    required
                    value={bookForm.title}
                    onChange={(e) => setBookForm({ ...bookForm, title: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Autor / Docente *</label>
                  <input
                    type="text"
                    required
                    value={bookForm.author}
                    onChange={(e) => setBookForm({ ...bookForm, author: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Etapa</label>
                  <select
                    value={bookForm.stage}
                    onChange={(e) =>
                      setBookForm({
                        ...bookForm,
                        stage: e.target.value as 'Educação Infantil' | 'Ensino Fundamental I' | 'Todos',
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Todos">Todas as etapas</option>
                    <option value="Educação Infantil">Educação Infantil</option>
                    <option value="Ensino Fundamental I">Ensino Fundamental I</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Categoria</label>
                  <input
                    type="text"
                    value={bookForm.category}
                    onChange={(e) => setBookForm({ ...bookForm, category: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Faixa Etária</label>
                  <input
                    type="text"
                    value={bookForm.age_range}
                    onChange={(e) => setBookForm({ ...bookForm, age_range: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Sinopse / Resumo</label>
                <textarea
                  rows={2}
                  value={bookForm.summary}
                  onChange={(e) => setBookForm({ ...bookForm, summary: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800">Capítulos para Leitura Online</label>
                  <button
                    type="button"
                    onClick={() =>
                      setChapters((prev) => [
                        ...prev,
                        { title: `Capítulo ${prev.length + 1}`, text: '' },
                      ])
                    }
                    className="text-xs font-semibold text-[#0052CC] hover:underline"
                  >
                    + Adicionar Capítulo
                  </button>
                </div>
                {chapters.map((ch, idx) => (
                  <div key={idx} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <input
                      type="text"
                      value={ch.title}
                      onChange={(e) =>
                        setChapters((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item))
                        )
                      }
                      placeholder="Título do capítulo"
                      className="w-full px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white"
                    />
                    <textarea
                      rows={3}
                      value={ch.text}
                      onChange={(e) =>
                        setChapters((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, text: e.target.value } : item))
                        )
                      }
                      placeholder="Conteúdo do capítulo..."
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setBookModalOpen(false)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingBook}
                  className="px-5 py-2 text-sm font-semibold bg-[#0052CC] text-white rounded-lg"
                >
                  {savingBook ? 'Publicando...' : 'Publicar Livro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* READER PREVIEW MODAL */}
      {readingBook && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden my-8">
            <div className="px-6 py-4 text-white flex items-center justify-between" style={{ backgroundColor: readingBook.cover_color }}>
              <div>
                <h3 className="font-display font-bold text-base">{readingBook.title}</h3>
                <p className="text-xs text-white/80">Por {readingBook.author} · {readingBook.age_range}</p>
              </div>
              <button type="button" onClick={() => setReadingBook(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
              {readingBook.chapters.map((ch, idx) => (
                <div key={idx} className="space-y-1.5 pb-4 border-b border-slate-100 last:border-0">
                  <h4 className="font-display font-bold text-slate-900">{ch.title}</h4>
                  <p className="text-sm text-slate-700 leading-relaxed">{ch.text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
