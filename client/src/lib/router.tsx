import React, { createContext, useCallback, useContext } from 'react';
import { BrowserRouter, useNavigate, useLocation } from 'react-router-dom';

interface RouterContextValue {
  path: string;
  search: string;
  navigate: (to: string, replace?: boolean) => void;
}

const RouterContext = createContext<RouterContextValue | null>(null);

function RouterInner({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigateFn = useNavigate();

  const path = location.pathname || '/';
  const search = location.search || '';

  const navigate = useCallback((to: string, replace = false) => {
    navigateFn(to, { replace });
  }, [navigateFn]);

  return (
    <RouterContext.Provider value={{ path, search, navigate }}>
      {children}
    </RouterContext.Provider>
  );
}

export function RouterProvider({ children }: { children: React.ReactNode }) {
  return (
    <BrowserRouter>
      <RouterInner>{children}</RouterInner>
    </BrowserRouter>
  );
}

export function useRouter(): RouterContextValue {
  const ctx = useContext(RouterContext);
  if (!ctx) throw new Error('useRouter must be used inside RouterProvider');
  return ctx;
}

