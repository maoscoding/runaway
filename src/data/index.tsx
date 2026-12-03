import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import type { User } from '@/domain/types';
import { getSupabase, hasSupabaseConfig } from '@/lib/supabase';

import { DemoRepository } from './demo-repository';
import type { Repository } from './repository';
import { SupabaseRepository } from './supabase-repository';

export type { Repository } from './repository';

function createRepository(): Repository {
  return hasSupabaseConfig ? new SupabaseRepository(getSupabase()) : new DemoRepository();
}

interface AppData {
  repo: Repository;
  me: User | null;
  loadingMe: boolean;
  refreshMe: () => Promise<void>;
  /** Bumped after any change so screens reload their data. */
  version: number;
  invalidate: () => void;
}

const AppDataContext = createContext<AppData | null>(null);

export function AppDataProvider({ children }: { children: ReactNode }) {
  const repo = useMemo(() => createRepository(), []);
  const [me, setMe] = useState<User | null>(null);
  const [loadingMe, setLoadingMe] = useState(true);
  const [version, setVersion] = useState(0);

  const refreshMe = useCallback(async () => {
    try {
      setMe(await repo.getMe());
    } finally {
      setLoadingMe(false);
    }
  }, [repo]);

  useEffect(() => {
    refreshMe();
    if (repo.kind !== 'supabase') return;
    const { data } = getSupabase().auth.onAuthStateChange(() => {
      refreshMe();
    });
    return () => data.subscription.unsubscribe();
  }, [repo, refreshMe]);

  const invalidate = useCallback(() => setVersion((v) => v + 1), []);

  const value = useMemo(
    () => ({ repo, me, loadingMe, refreshMe, version, invalidate }),
    [repo, me, loadingMe, refreshMe, version, invalidate],
  );
  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useAppData(): AppData {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error('useAppData must be used inside AppDataProvider');
  return ctx;
}

/** Loads data with the repository and reloads whenever something changes. */
export function useQuery<T>(load: (repo: Repository) => Promise<T>, deps: (string | number | undefined)[] = []) {
  const { repo, version } = useAppData();
  const [tick, setTick] = useState(0);
  const key = JSON.stringify([version, tick, ...deps]);
  const [state, setState] = useState<{ key: string; data?: T; error: Error | null }>({ key: '', error: null });

  useEffect(() => {
    let cancelled = false;
    load(repo)
      .then((data) => !cancelled && setState({ key, data, error: null }))
      .catch((error: Error) => !cancelled && setState((s) => ({ key, data: s.data, error })));
    return () => {
      cancelled = true;
    };
    // `load` is usually an inline function; `key` captures everything it depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, key]);

  return {
    data: state.data,
    error: state.error,
    /** True until the data for the current inputs has arrived (stale data stays visible meanwhile). */
    loading: state.key !== key,
    reload: () => setTick((t) => t + 1),
  };
}
