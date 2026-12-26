import { useEffect, useState } from 'react';
import Admin from './pages/Admin';
import Ledger from './pages/Ledger';
import MainPage from './pages/MainPage';
import ConsolePage from './pages/ConsolePage';
import LoginPage from './pages/LoginPage';
import Sidebar from './components/SideBar/Sidebar';
import { Routes, Route } from 'react-router-dom';
import { MobileSidebarProvider } from './context/MobileSidebarContext';
import SessionAlarm from './components/SessionAlarm';
import { IPC } from '../common/constants';
import { setupFirebaseMessaging } from './lib/firebaseMessaging';

function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let cleanup: (() => void) | undefined;
  
    setupFirebaseMessaging().then((removeListeners) => {
      if (cancelled) {
        removeListeners();
      } else {
        cleanup = removeListeners;
      }
    });
  
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);
  
  useEffect(() => {
    let mounted = true;

    const unsubscribe = window.ipcRenderer.on?.(IPC.AuthExpired, () => {
      setAuthenticated(false);
      setAuthChecked(true);
    });

    window.ipcRenderer.invoke(IPC.AuthStatus)
      .then((result) => {
        if (!mounted) return;
        setAuthenticated(Boolean(result?.authenticated));
        setAuthChecked(true);
      })
      .catch(() => {
        if (!mounted) return;
        setAuthenticated(false);
        setAuthChecked(true);
      });

    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, []);

  if (!authChecked) {
    return (
      <div className="flex h-screen h-[100dvh] items-center justify-center bg-black px-4 text-center text-sm text-neutral-400">
        Starting GRINDxGAMING PlayStation Manager...
      </div>
    );
  }

  if (!authenticated) {
    return <LoginPage onLogin={() => setAuthenticated(true)} />;
  }

  return (
    <MobileSidebarProvider>
      <div className="app-shell relative flex h-screen h-[100dvh] overflow-hidden bg-black pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
        <Sidebar />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <Routes>
            <Route path="/" element={<MainPage />} />
            <Route path="/console/:id" element={<ConsolePage />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="/ledger" element={<Ledger />} />
          </Routes>
        </div>
      </div>
      <SessionAlarm />
    </MobileSidebarProvider>
  );
}

export default App;
