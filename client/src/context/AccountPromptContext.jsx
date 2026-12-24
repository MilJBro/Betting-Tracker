import { createContext, useCallback, useContext, useState } from 'react';
import { useAuth } from './AuthContext.jsx';
import SaveProgressSheet from '../components/SaveProgressSheet.jsx';

// "Create your account" for people using Betbooks as a guest. Anything can ask for it with askForAccount(reason);
// it does nothing for people who already have an account.
const Ctx = createContext({ askForAccount: () => {} });

export function AccountPromptProvider({ children }) {
  const { user } = useAuth();
  const [reason, setReason] = useState(null);
  const askForAccount = useCallback((r = 'generic') => { if (user?.isGuest) setReason(r); }, [user?.isGuest]);
  return (
    <Ctx.Provider value={{ askForAccount }}>
      {children}
      {reason && <SaveProgressSheet reason={reason} onClose={() => setReason(null)} />}
    </Ctx.Provider>
  );
}

export const useAccountPrompt = () => useContext(Ctx);
