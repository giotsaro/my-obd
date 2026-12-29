import { createContext, useContext, type ReactNode } from 'react';
import { useObd } from './useObd';

const ObdContext = createContext<ReturnType<typeof useObd> | undefined>(undefined);

/** Holds the one adapter connection, so it survives switching tabs. */
export function ObdProvider({ children }: { children: ReactNode }) {
  return <ObdContext.Provider value={useObd()}>{children}</ObdContext.Provider>;
}

export function useObdContext() {
  const obd = useContext(ObdContext);
  if (!obd) throw new Error('useObdContext needs an ObdProvider above it');
  return obd;
}
