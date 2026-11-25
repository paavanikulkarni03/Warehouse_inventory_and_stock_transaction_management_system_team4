import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('wi_token');
    if (!token) {
      setLoading(false);
      return;
    }
    apiRequest('/auth/me', { token })
      .then((res) => setUser(res.data.user))
      .catch(() => {
        localStorage.removeItem('wi_token');
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = async (email, password) => {
    const res = await apiRequest('/auth/login', { method: 'POST', body: { email, password } });
    localStorage.setItem('wi_token', res.data.token);
    setUser(res.data.user);
    return res.data.user;
  };

  const register = async (name, email, password) => {
    const res = await apiRequest('/auth/register', { method: 'POST', body: { name, email, password } });
    localStorage.setItem('wi_token', res.data.token);
    setUser(res.data.user);
    return res.data.user;
  };

  const logout = () => {
    localStorage.removeItem('wi_token');
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
