import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    let active = true;

    async function loadSession(initialSession) {
      if (!active) return;
      setSession(initialSession);

      if (!initialSession) {
        setProfile(null);
        setAuthError('');
        setLoading(false);
        return;
      }

      setLoading(true);
      setAuthError('');
      try {
        const response = await fetch(
          `${import.meta.env.VITE_API_URL || 'http://localhost:4000'}/me`,
          {
            headers: { Authorization: `Bearer ${initialSession.access_token}` },
          }
        );
        if (!response.ok) {
          setProfile(null);
          if (response.status === 401 || response.status === 403) {
            setAuthError('Your account is not authorized to access this workspace.');
            setTimeout(() => {
              supabase.auth.signOut({ scope: 'local' }).catch((error) => {
                if (active) setAuthError(error.message);
              });
            }, 0);
          } else {
            setAuthError('Could not load your account. Please try again.');
          }
          return;
        }
        setProfile(await response.json());
      } catch {
        if (active) {
          setProfile(null);
          setAuthError('Could not connect to the workspace. Check your connection and reload.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    supabase.auth.getSession()
      .then(({ data }) => loadSession(data.session))
      .catch(() => {
        if (active) {
          setAuthError('Could not restore your sign-in session. Please sign in again.');
          setLoading(false);
        }
      });
    const { data: subscription } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION') {
        setSession(nextSession);
        return;
      }
      loadSession(nextSession);
    });

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo(
    () => ({ session, profile, loading, authError }),
    [session, profile, loading, authError]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
