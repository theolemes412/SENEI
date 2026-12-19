import { useState } from 'react';
import {
  BarChart3,
  BookMarked,
  BookOpen,
  CreditCard,
  DoorOpen,
  GraduationCap,
  Home,
  IdCard,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Shield,
  Users,
  X,
} from 'lucide-react';
import type { AccessLevel, StaffUser } from '../../types';
import { DashboardModule } from './DashboardModule';
import { StudentsModule } from './StudentsModule';
import { GuardiansModule } from './GuardiansModule';
import { FinanceModule } from './FinanceModule';
import { BadgesModule } from './BadgesModule';
import { AccessControlModule } from './AccessControlModule';
import { ClassesModule } from './ClassesModule';
import { StaffModule } from './StaffModule';
import { ReportsModule } from './ReportsModule';
import { SettingsModule } from './SettingsModule';
import { AcademicsModule } from './AcademicsModule';

export type AdminTab =
  | 'dashboard'
  | 'students'
  | 'guardians'
  | 'academics'
  | 'finance'
  | 'badges'
  | 'access'
  | 'classes'
  | 'staff'
  | 'reports'
  | 'settings';

interface AdminShellProps {
  user: StaffUser;
  initialTab?: AdminTab;
  onGoHome: () => void;
  onLogout: () => void;
}

interface MenuItem {
  id: AdminTab;
  label: string;
  icon: typeof LayoutDashboard;
  roles: AccessLevel[];
}

const MENU_ITEMS: MenuItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['admin', 'secretaria', 'financeiro', 'portaria', 'pedagogico'] },
  { id: 'students', label: 'Alunos', icon: GraduationCap, roles: ['admin', 'secretaria', 'financeiro', 'portaria', 'pedagogico'] },
  { id: 'guardians', label: 'Responsáveis', icon: Users, roles: ['admin', 'secretaria', 'portaria'] },
  { id: 'academics', label: 'Notas e Biblioteca', icon: BookMarked, roles: ['admin', 'secretaria', 'pedagogico'] },
  { id: 'finance', label: 'Financeiro', icon: CreditCard, roles: ['admin', 'financeiro', 'secretaria'] },
  { id: 'badges', label: 'Crachás', icon: IdCard, roles: ['admin', 'secretaria', 'portaria'] },
  { id: 'access', label: 'Controle de Acesso', icon: DoorOpen, roles: ['admin', 'secretaria', 'portaria'] },
  { id: 'classes', label: 'Turmas', icon: BookOpen, roles: ['admin', 'secretaria', 'pedagogico'] },
  { id: 'staff', label: 'Usuários e Equipe', icon: Shield, roles: ['admin', 'secretaria'] },
  { id: 'reports', label: 'Relatórios', icon: BarChart3, roles: ['admin', 'secretaria', 'financeiro', 'pedagogico'] },
  { id: 'settings', label: 'Configurações', icon: Settings, roles: ['admin', 'secretaria'] },
];

export function AdminShell({ user, initialTab = 'dashboard', onGoHome, onLogout }: AdminShellProps) {
  const allowedMenu = MENU_ITEMS.filter(
    (m) => user.access_level === 'admin' || m.roles.includes(user.access_level)
  );
  const safeInitial = allowedMenu.some((m) => m.id === initialTab) ? initialTab : allowedMenu[0]?.id || 'dashboard';

  const [activeTab, setActiveTab] = useState<AdminTab>(safeInitial);
  const [badgeStudentId, setBadgeStudentId] = useState<number | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isAdmin = user.access_level === 'admin';
  const canEditStudents = isAdmin || user.access_level === 'secretaria' || user.access_level === 'pedagogico';
  const canDeleteRecords = isAdmin || user.access_level === 'secretaria';
  const canEditFinance = isAdmin || user.access_level === 'financeiro';
  const canRegisterAccess = isAdmin || user.access_level === 'secretaria' || user.access_level === 'portaria';

  const currentItem = MENU_ITEMS.find((m) => m.id === activeTab) || MENU_ITEMS[0];

  function handleSelectTab(tab: AdminTab) {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  }

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-[#0F1B42] text-white shrink-0 no-print">
        <div className="px-5 py-4 border-b border-white/10 flex items-center gap-3">
          <img
            src="/assets/aistudio/Logo_SENEI_64ccf91d.png"
            alt="SENEI"
            className="h-9 w-9 object-contain bg-white rounded-lg p-0.5 shrink-0"
          />
          <div>
            <div className="font-display font-bold text-base tracking-tight leading-none">SENEI</div>
            <div className="text-[11px] text-sky-200 mt-0.5">Gestão Escolar</div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {allowedMenu.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#0052CC] text-white'
                    : 'text-slate-300 hover:text-white hover:bg-white/10'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/10 space-y-1.5">
          <button
            type="button"
            onClick={onGoHome}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-xs font-medium text-sky-200 hover:text-white hover:bg-white/10 transition-colors"
          >
            <Home className="w-4 h-4" />
            <span>Portais Públicos</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-xs font-medium text-red-200 hover:text-white hover:bg-red-500/20 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Sair do Sistema</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-64 max-w-[80vw] bg-[#0F1B42] text-white flex flex-col z-10">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <span className="font-display font-bold text-base">SENEI Gestão</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {allowedMenu.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTab(item.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium ${
                      active ? 'bg-[#0052CC] text-white' : 'text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-white/10 space-y-1">
              <button
                type="button"
                onClick={onGoHome}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs text-sky-200"
              >
                <Home className="w-4 h-4" />
                <span>Portais Públicos</span>
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs text-red-200"
              >
                <LogOut className="w-4 h-4" />
                <span>Sair</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between gap-6 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-xs text-slate-500">SENEI / Gestão Escolar / {currentItem.label}</div>
              <h1 className="font-display font-bold text-lg text-slate-900 truncate">{currentItem.label}</h1>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="text-right hidden sm:block">
              <div className="text-xs font-semibold text-slate-900">{user.full_name}</div>
              <div className="text-[11px] text-slate-500">{user.role_title}</div>
            </div>
            <button
              type="button"
              onClick={onGoHome}
              className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Ver Site Público
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'dashboard' && <DashboardModule onNavigate={(t) => handleSelectTab(t as AdminTab)} />}
          {activeTab === 'students' && (
            <StudentsModule
              canEdit={canEditStudents}
              canDelete={canDeleteRecords}
              onOpenBadge={(id) => {
                setBadgeStudentId(id);
                handleSelectTab('badges');
              }}
            />
          )}
          {activeTab === 'guardians' && (
            <GuardiansModule canEdit={canEditStudents} canDelete={canDeleteRecords} />
          )}
          {activeTab === 'academics' && (
            <AcademicsModule canEdit={canEditStudents} canApproveDocs={canDeleteRecords} />
          )}
          {activeTab === 'finance' && <FinanceModule canEdit={canEditFinance} />}
          {activeTab === 'badges' && <BadgesModule canEdit={canEditStudents} initialStudentId={badgeStudentId} />}
          {activeTab === 'access' && <AccessControlModule canRegister={canRegisterAccess} />}
          {activeTab === 'classes' && <ClassesModule canEdit={canEditStudents} canDelete={canDeleteRecords} />}
          {activeTab === 'staff' && <StaffModule canEdit={isAdmin} currentUserId={user.id} />}
          {activeTab === 'reports' && <ReportsModule />}
          {activeTab === 'settings' && <SettingsModule canEdit={isAdmin} />}
        </main>
      </div>
    </div>
  );
}
