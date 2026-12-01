import React, { createContext, useState, useEffect, useContext } from 'react';
import { getProfile, logoutSession } from '../services/api';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  // Sécurité OWASP : aucun jeton JWT n'est stocké dans localStorage.
  // La session repose sur le cookie HttpOnly, Secure, SameSite=Lax (LC_AUTH_TOKEN).
  const [user, setUser] = useState(() => {
    try {
      // Purge systématique d'éventuels anciens jetons stockés en localStorage
      localStorage.removeItem('token');
      const saved = localStorage.getItem('user_data');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [token, setToken] = useState(() => (user ? 'cookie-session' : null));
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const verifyCookieSession = async () => {
      try {
        const profile = await getProfile();
        if (profile && profile.username) {
          const savedData = localStorage.getItem('user_data');
          const parsedSaved = savedData ? JSON.parse(savedData) : {};
          const merged = { ...parsedSaved, ...profile };
          setUser(merged);
          setToken('cookie-session');
          localStorage.setItem('user_data', JSON.stringify(merged));
        }
      } catch (error) {
        // Si le cookie HttpOnly est absent ou expiré (401), nettoyer la session locale
        if (error.message && (error.message.includes('401') || error.message.includes('Authentification requise') || error.message.includes('privilèges incorrects'))) {
          localStorage.removeItem('token');
          localStorage.removeItem('user_data');
          setToken(null);
          setUser(null);
        }
      }
    };

    verifyCookieSession();
  }, []);

  const loginUser = (_newToken, userData) => {
    // Ne jamais persister le jeton JWT dans localStorage (cookie HttpOnly géré par le navigateur)
    localStorage.removeItem('token');
    if (userData) {
      localStorage.setItem('user_data', JSON.stringify(userData));
    }
    setToken('cookie-session');
    setUser(userData);
  };

  const updateUser = (newUserData) => {
    setUser(prev => {
      const updated = { ...prev, ...newUserData };
      localStorage.setItem('user_data', JSON.stringify(updated));
      return updated;
    });
  };

  const logout = () => {
    const currentSessionId = user?.sessionId;
    const currentUsername = user?.username;
    logoutSession(currentSessionId, currentUsername).catch(() => {});
    localStorage.removeItem('token');
    localStorage.removeItem('user_data');
    setToken(null);
    setUser(null);
  };

  const isVisitor = !user || user.role === 'VISITOR';
  const role = user ? user.role : 'VISITOR';

  return (
    <AuthContext.Provider value={{ user, token, loading, login: loginUser, logout, updateUser, isVisitor, role, isLoggedIn: !!user }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
export default AuthContext;
