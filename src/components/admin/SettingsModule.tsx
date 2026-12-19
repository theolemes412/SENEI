import { useEffect, useState, type FormEvent } from 'react';
import { Database, Download, History, Save } from 'lucide-react';
import { apiRequest } from '../../utils/api';
import { downloadJson, formatDateTimeBR } from '../../utils/formatters';
import type { AuditLog, SchoolSettings } from '../../types';

interface SettingsModuleProps {
  canEdit: boolean;
}

export function SettingsModule({ canEdit }: SettingsModuleProps) {
  const [settings, setSettings] = useState<SchoolSettings | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  async function loadAll() {
    try {
      const [s, logs] = await Promise.all([
        apiRequest<SchoolSettings>('/api/settings'),
        apiRequest<AuditLog[]>('/api/audit-logs').catch(() => [] as AuditLog[]),
      ]);
      setSettings(s);
      setAuditLogs(logs);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar configurações.');
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setFeedback('');
    setError('');
    try {
      await apiRequest('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setFeedback('Configurações institucionais e parâmetros financeiros salvos com sucesso.');
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar configurações.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDownloadBackup() {
    try {
      const backup = await apiRequest<unknown>('/api/backup/json');
      const dateStr = new Date().toISOString().slice(0, 10);
      downloadJson(`senei-backup-completo-${dateStr}.json`, backup);
      setFeedback('Backup JSON consolidado gerado e baixado.');
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar backup.');
    }
  }

  if (!settings) {
    return <div className="p-8 text-center text-sm text-slate-500">Carregando configurações...</div>;
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {feedback}
        </div>
      )}
      {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Institutional & Financial Parameters */}
        <form onSubmit={handleSave} className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div>
              <h3 className="font-display font-bold text-slate-900">Parâmetros Institucionais e Financeiros</h3>
              <p className="text-xs text-slate-500">Dados exibidos nos portais, recibos, crachás e regras de cobrança</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Razão Social</label>
              <input
                type="text"
                disabled={!canEdit}
                value={settings.legal_name}
                onChange={(e) => setSettings({ ...settings, legal_name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">CNPJ</label>
              <input
                type="text"
                disabled={!canEdit}
                value={settings.cnpj}
                onChange={(e) => setSettings({ ...settings, cnpj: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Telefone da Secretaria</label>
              <input
                type="text"
                disabled={!canEdit}
                value={settings.phone}
                onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Endereço da Escola</label>
              <input
                type="text"
                disabled={!canEdit}
                value={settings.address}
                onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Multa por Atraso (%)</label>
              <input
                type="text"
                disabled={!canEdit}
                value={settings.late_fine_percent}
                onChange={(e) => setSettings({ ...settings, late_fine_percent: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Juros Diários (%)</label>
              <input
                type="text"
                disabled={!canEdit}
                value={settings.daily_interest_percent}
                onChange={(e) => setSettings({ ...settings, daily_interest_percent: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Ano Letivo Vigente</label>
              <input
                type="text"
                disabled={!canEdit}
                value={settings.academic_year}
                onChange={(e) => setSettings({ ...settings, academic_year: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Modelo Padrão dos Crachás</label>
              <select
                disabled={!canEdit}
                value={settings.badge_template}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    badge_template: e.target.value as SchoolSettings['badge_template'],
                  })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
              >
                <option value="navy">Clássico Azul-Marinho</option>
                <option value="purple">Institucional Roxo & Royal</option>
                <option value="minimal">Minimalista Claro</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Encarregado LGPD (DPO)</label>
              <input
                type="text"
                disabled={!canEdit}
                value={settings.lgpd_dpo_name}
                onChange={(e) => setSettings({ ...settings, lgpd_dpo_name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">E-mail LGPD</label>
              <input
                type="email"
                disabled={!canEdit}
                value={settings.lgpd_dpo_email}
                onChange={(e) => setSettings({ ...settings, lgpd_dpo_email: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>
          </div>

          {canEdit && (
            <div className="pt-3 flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0052CC] hover:bg-[#1A2E6C] text-white text-sm font-semibold"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Salvando...' : 'Salvar Configurações'}</span>
              </button>
            </div>
          )}
        </form>

        {/* Backup & Storage */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <Database className="w-5 h-5 text-[#1A2E6C]" />
              <h3 className="font-display font-bold text-slate-900">Banco de Dados SQL e Backup JSON</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Os dados do SENEI são armazenados permanentemente em banco relacional SQLite no servidor (<code>data/senei.db</code>). Você também pode exportar um pacote completo contendo os equivalentes em JSON (<code>alunos.json</code>, <code>responsaveis.json</code>, <code>mensalidades.json</code>, <code>turmas.json</code>, <code>acessos.json</code>, <code>funcionarios.json</code> e <code>configuracoes.json</code>).
            </p>
            {canEdit && (
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#1A2E6C] hover:bg-[#0052CC] text-white text-sm font-semibold transition-colors"
              >
                <Download className="w-4 h-4" />
                <span>Baixar Backup Completo (.JSON)</span>
              </button>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-3">
            <div className="flex items-center gap-2">
              <History className="w-5 h-5 text-[#5B21B6]" />
              <h3 className="font-display font-bold text-slate-900">Auditoria Administrativa</h3>
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
              {auditLogs.map((log) => (
                <div key={log.id} className="py-2.5 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {log.actor_name} · <span className="text-[#0052CC]">{log.action}</span>
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">{formatDateTimeBR(log.created_at)}</span>
                  </div>
                  <p className="text-slate-600">{log.summary}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
