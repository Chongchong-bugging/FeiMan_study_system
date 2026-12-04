import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext.jsx';
import { tokenOwner } from '../offline/syncCore.js';
import { subscribeLocalChanges } from '../offline/database.js';
import { startSynchronization } from '../offline/synchronizer.js';
const OfflineContext = createContext(null);
export function OfflineProvider({ children }) {
  const { token } = useAuth();
  const owner = tokenOwner(token || '');
  const [epoch, setEpoch] = useState(0), [state, setState] = useState('idle'), [message, setMessage] = useState('');
  const coordinator = useRef(null);
  useEffect(() => subscribeLocalChanges(() => setEpoch(value => value + 1)), []);
  useEffect(() => {
    setState('idle'); setMessage('');
    if (!owner) return;
    const current = startSynchronization({ owner, token, onState: (next, error = '') => { setState(next); setMessage(error); } });
    coordinator.current = current;
    return () => { current.stop(); coordinator.current = null; };
  }, [owner, token]);
  return <OfflineContext.Provider value={{ owner, epoch, state, message, syncNow: () => coordinator.current?.sync() }}>{children}</OfflineContext.Provider>;
}
export const useOffline = () => useContext(OfflineContext);
