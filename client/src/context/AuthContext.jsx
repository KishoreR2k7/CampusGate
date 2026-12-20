import React, { createContext, useContext, useEffect, useState } from 'react';
import { http, setAccessToken, setUnauthorizedHandler } from '../api/http';
import i18n from '../i18n';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [demoConfig, setDemoConfig] = useState({ demoMode: false, demoAccounts: [] });

  const syncLanguage = (u) => {
    const lang = u?.language || localStorage.getItem('cg_lang') || 'en';
    localStorage.setItem('cg_lang', lang);
    i18n.changeLanguage(lang);
  };

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      setAccessToken(null);
    });

    async function bootstrap() {
      try {
        const cfgRes = await http.get('/auth/config');
        const envFlag = import.meta.env.VITE_DEMO_MODE;
        const enabled = envFlag === 'false' ? false : Boolean(cfgRes.data.demoMode);
        setDemoConfig({
          demoMode: enabled,
          demoAccounts: enabled ? cfgRes.data.demoAccounts || [] : [],
        });
      } catch {
        setDemoConfig({ demoMode: false, demoAccounts: [] });
      }

      try {
        const res = await http.post('/auth/refresh');
        setAccessToken(res.data.accessToken);
        setUser(res.data.user);
        syncLanguage(res.data.user);
      } catch {
        setAccessToken(null);
        setUser(null);
      } finally {
        setLoading(false);
      }
    }

    bootstrap();
  }, []);

  const loginStaff = async (email, password) => {
    const res = await http.post('/auth/login', { email, password });
    setAccessToken(res.data.accessToken);
    setUser(res.data.user);
    syncLanguage(res.data.user);
    return res.data.user;
  };

  const requestStudentOtp = async (phone) => {
    const res = await http.post('/auth/student/otp/request', { phone });
    return res.data;
  };

  const verifyStudentOtp = async (phone, otp) => {
    const res = await http.post('/auth/student/otp/verify', { phone, otp });
    setAccessToken(res.data.accessToken);
    setUser(res.data.user);
    syncLanguage(res.data.user);
    return res.data.user;
  };

  const updateUserSession = ({ user: nextUser, accessToken }) => {
    if (accessToken) setAccessToken(accessToken);
    if (nextUser) {
      setUser(nextUser);
      syncLanguage(nextUser);
    }
  };

  const refresh = async () => {
    const res = await http.post('/auth/refresh');
    setAccessToken(res.data.accessToken);
    setUser(res.data.user);
    syncLanguage(res.data.user);
    return res.data.user;
  };

  const logout = async () => {
    try {
      await http.post('/auth/logout');
    } catch {
      // ignore
    }
    setAccessToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        demoMode: demoConfig.demoMode,
        demoAccounts: demoConfig.demoAccounts,
        loginStaff,
        requestStudentOtp,
        verifyStudentOtp,
        updateUserSession,
        refresh,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
