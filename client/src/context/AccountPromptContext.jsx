import { createContext, useCallback, useContext, useState } from 'react';
import { useAuth } from './AuthContext.jsx';
import { track } from '../analytics.js';
import SaveProgressSheet from '../components/SaveProgressSheet.jsx';

// "Create your account" for people using Betbooks as a guest. Anything can ask for it with askForAccount(reason);
// it does nothing for people who already have an account.
const Ctx = createContext({ askForAccount: () => {} });

export function AccountPromptProvider({ children }) {
  const { user } = useAuth();
  const [ask, setAsk] = useState(null); // { reason, after }
  // `after` runs once the account has been created (e.g. to save the bet they were in the middle of).
  const askForAccount = useCallback((reason = 'generic', opts = {}) => { if (user?.isGuest) { track(`/prompt/${String(reason).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`, 'step'); setAsk({ reason, after: opts.after }); } }, [user?.isGuest]);
  return (
    <Ctx.Provider value={{ askForAccount }}>
      {children}
      {ask && <SaveProgressSheet reason={ask.reason} after={ask.after} onClose={() => setAsk(null)} />}
    </Ctx.Provider>
  );
}

export const useAccountPrompt = () => useContext(Ctx);
