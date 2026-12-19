import { useEffect, useState } from 'react';
import { apiRequest, setAuthToken } from './utils/api';
import type { StaffUser } from './types';
import { PublicHome } from './components/PublicHome';
import { AuthModal, type AuthRoleHint } from './components/AuthModal';
import { AdminShell, type AdminTab } from './components/admin/AdminShell';
import { FamilyPortal } from './components/FamilyPortal';

interface AuthStatusResponse {
  initialized: boolean;
  envPasscodeConfigured: boolean;
  authenticated: boolean;
  user: StaffUser | null;
}

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse>({
    initialized: true,
    envPasscodeConfigured: false,
    authenticated: false,
    user: null,
  });
  const [currentUser, setCurrentUser] = useState<StaffUser | null>(null);
  const [view, setView] = useState<'public' | 'portal'>('public');
  const [initialAdminTab, setInitialAdminTab] = useState<AdminTab>('dashboard');
  const [initialFamilyTab, setInitialFamilyTab] = useState<string>('academico');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authRoleHint, setAuthRoleHint] = useState<AuthRoleHint>('responsavel');

  async function checkAuthStatus() {
    try {
      const status = await apiRequest<AuthStatusResponse>('/api/auth/status');
      setAuthStatus(status);
      if (status.authenticated && status.user) {
        setCurrentUser(status.user);
      }
    } catch {
      // ignore initial check failure
    }
  }

  useEffect(() => {
    checkAuthStatus();
  }, []);

  function handleOpenAuth(role: AuthRoleHint = 'responsavel', desiredFamilyTab?: string) {
    setAuthRoleHint(role);
    if (desiredFamilyTab) {
      setInitialFamilyTab(desiredFamilyTab);
    }
    setAuthModalOpen(true);
  }

  function handleAuthSuccess(user: StaffUser) {
    setCurrentUser(user);
    setAuthStatus((prev) => ({ ...prev, initialized: true, authenticated: true, user }));
    setAuthModalOpen(false);
    setView('portal');
  }

  function handleLogout() {
    setAuthToken(null);
    setCurrentUser(null);
    setView('public');
  }

  function handleEnterPortal(tab?: string) {
    if (!currentUser) {
      handleOpenAuth('staff');
      return;
    }
    if (
      currentUser.user_type === 'guardian' ||
      currentUser.user_type === 'student' ||
      currentUser.access_level === 'responsavel' ||
      currentUser.access_level === 'aluno'
    ) {
      if (tab) setInitialFamilyTab(tab);
      setView('portal');
      return;
    }
    setInitialAdminTab((tab as AdminTab) || 'dashboard');
    setView('portal');
  }

  if (view === 'portal' && currentUser) {
    if (
      currentUser.user_type === 'guardian' ||
      currentUser.user_type === 'student' ||
      currentUser.access_level === 'responsavel' ||
      currentUser.access_level === 'aluno'
    ) {
      return (
        <FamilyPortal
          user={currentUser}
          initialTab={initialFamilyTab}
          onGoHome={() => setView('public')}
          onLogout={handleLogout}
        />
      );
    }

    return (
      <AdminShell
        user={currentUser}
        initialTab={initialAdminTab}
        onGoHome={() => setView('public')}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <>
      <PublicHome
        currentUser={currentUser}
        onOpenAuth={handleOpenAuth}
        onEnterAdmin={handleEnterPortal}
      />
      <AuthModal
        isOpen={authModalOpen}
        initialized={authStatus.initialized}
        initialRole={authRoleHint}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />
    </>
  );
}
