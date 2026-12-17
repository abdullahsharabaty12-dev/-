import { AppProvider, useApp } from './context/AppContext.tsx';
import { AuthView } from './components/AuthView.tsx';
import { CustomerShell } from './components/CustomerShell.tsx';
import { AdminDashboard } from './components/admin/AdminDashboard.tsx';

function AppRouter() {
  const { user, authLoading, toast, t } = useApp();

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-6">
        <p className="text-sm font-medium text-[#6B655D]">{t.loading}</p>
      </div>
    );
  }

  return (
    <>
      {!user ? (
        <AuthView />
      ) : user.role === 'administrator' ? (
        <AdminDashboard />
      ) : (
        <CustomerShell />
      )}

      {toast ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 inset-x-4 z-50 max-w-md mx-auto pointer-events-none flex justify-center"
        >
          <div className="rounded-xl bg-[#141413] text-white px-4 py-2.5 text-xs font-semibold shadow-lg">
            {toast}
          </div>
        </div>
      ) : null}
    </>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppRouter />
    </AppProvider>
  );
}
