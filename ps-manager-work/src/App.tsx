
import { useEffect, useRef, useState } from 'react';
import Admin from './pages/Admin';
import Ledger from './pages/Ledger';
import MainPage from './pages/MainPage';
import ConsolePage from './pages/ConsolePage';
import AddonsPage from './pages/AddonsPage';
import LoginPage from './pages/LoginPage';
import Sidebar from './components/SideBar/Sidebar';
import BottomNav from './components/BottomNav';
import { Routes, Route } from 'react-router-dom';
import SessionAlarm from './components/SessionAlarm';
import { IPC } from '../common/constants';
import { setupFirebaseMessaging } from './lib/firebaseMessaging';
import { usePlaystations } from './hooks/usePlaystations';
import { useNavigate } from 'react-router-dom';
import { App as CapacitorApp } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';

type UserRole = 'owner' | 'partner';

function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [role, setRole] = useState<UserRole | null>(null);

  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const { getAllPlaystations } = usePlaystations();

  useEffect(() => {
    let active = true;
    let listener: PluginListenerHandle | undefined;
  
    const handleDeepLink = (url: string) => {
      try {
        const parsed = new URL(url);
  
        if (
          parsed.protocol !== 'grindxgaming:' ||
          parsed.hostname !== 'console'
        ) {
          return;
        }
  
        const consoleId = parsed.pathname.replace(/^\/+/, '');
  
        if (/^\d+$/.test(consoleId) && Number(consoleId) > 0) {
          navigateRef.current(`/console/${consoleId}`);
        }
      } catch (error) {
        console.warn('[Notification Navigation] Invalid deep link.', error);
      }
    };
  
    CapacitorApp.addListener('appUrlOpen', ({ url }) => {
      if (active) handleDeepLink(url);
    }).then((handle) => {
      if (active) {
        listener = handle;
      } else {
        void handle.remove();
      }
    });
  
    // Read the cold-start URL only once when App mounts.
    CapacitorApp.getLaunchUrl().then((launch) => {
      if (active && launch?.url) {
        handleDeepLink(launch.url);
      }
    });
  
    return () => {
      active = false;
      void listener?.remove();
    };
  }, []);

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
      setRole(null);
      setAuthChecked(true);
    });

    window.ipcRenderer.invoke(IPC.AuthStatus)
      .then((result) => {
        if (!mounted) return;

        const validRole =
          result?.role === 'owner' || result?.role === 'partner';

        setAuthenticated(Boolean(result?.authenticated && validRole));
        setRole(validRole ? result.role : null);
        setAuthChecked(true);
      })
      .catch(() => {
        if (!mounted) return;

        setAuthenticated(false);
        setRole(null);
        setAuthChecked(true);
      });

    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, []);

  // Re-read backend session state whenever the app returns to the foreground.
  // This restores the exact active/paused state after minimizing or reopening.
  useEffect(() => {
    if (!authenticated) return undefined;

    let active = true;
    let stateListener: PluginListenerHandle | undefined;

    const refreshSessions = () => {
      void getAllPlaystations();
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') refreshSessions();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', refreshSessions);

    CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) refreshSessions();
    }).then((handle) => {
      if (active) {
        stateListener = handle;
      } else {
        void handle.remove();
      }
    });

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', refreshSessions);
      void stateListener?.remove();
    };
  }, [authenticated, getAllPlaystations]);

  const handleLogin = (nextRole: UserRole) => {
    setRole(nextRole);
    setAuthenticated(true);
  };

  if (!authChecked) {
    return (
      <div className="flex h-screen h-[100dvh] items-center justify-center bg-black px-4 text-center text-sm text-neutral-400">
        Starting GRINDxGAMING PlayStation Manager...
      </div>
    );
  }

  if (!authenticated || !role) {
    return <LoginPage onLogin={handleLogin} />;
  }

  return (
    <div className="app-shell relative flex h-screen h-[100dvh] overflow-hidden bg-black pt-[env(safe-area-inset-top)]">
      <Sidebar />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
        <Routes>
          <Route path="/" element={<MainPage />} />
          <Route path="/console/:id" element={<ConsolePage />} />
          <Route path="/add-ons" element={<AddonsPage />} />
          <Route path="/admin" element={<Admin role={role} />} />
          <Route path="/ledger" element={<Ledger />} />
        </Routes>
      </div>

      <BottomNav />
      <SessionAlarm />
    </div>
  );
}

export default App;
