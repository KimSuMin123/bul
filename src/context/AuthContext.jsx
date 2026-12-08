import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { removeStored, STORAGE_KEYS, initStorage } from '../services/storage';
import { remoteDb } from '../services/apiClient';
import { callAuthAction, changeOwnPassword, clearAuthSession, getAuthSession, revokeOtherSessions, setRememberLogin, signOutSession } from '../services/authSession';
import { PRIVACY_POLICY_VERSION } from '../config/sitePolicy.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [sessionConflict, setSessionConflict] = useState(false);
  const authVersion = useRef(0);
  const userRef = useRef(null);
  userRef.current = currentUser;

  const refreshUsers = useCallback(async () => {
    if (userRef.current?.role !== 'admin') return [];
    const version = authVersion.current;
    const rows = await remoteDb.getUsers();
    if (version === authVersion.current) setUsers(rows);
    return rows;
  }, []);

  useEffect(() => {
    initStorage();
    // Cached profile fields are never evidence of identity or administrator access.
    removeStored(STORAGE_KEYS.CURRENT_USER);
    const version = ++authVersion.current;
    remoteDb.getCurrentUser().then(user => {
      if (version !== authVersion.current) return;
      if (!user) clearAuthSession();
      setCurrentUser(user);
    }).catch(() => {
      if (version === authVersion.current) {
        clearAuthSession();
        setError('로그인 세션을 확인하지 못했습니다. 다시 로그인해 주세요.');
      }
    }).finally(() => { if (version === authVersion.current) setLoading(false); });
    const expired = event => {
      // 수강생이 사용 중에 로그인 연장을 거절당하면 다른 기기 로그인으로 끊긴 것(1인 1기기)
      const replaced = event?.detail?.reason === 'refresh' && userRef.current && userRef.current.role !== 'admin';
      authVersion.current++;
      setCurrentUser(null);
      setUsers([]);
      setLoading(false);
      if (replaced) {
        setSessionConflict(true);
        setError(null);
      } else {
        setError('로그인이 만료되었습니다. 다시 로그인해 주세요.');
      }
    };
    window.addEventListener('buddha_auth_expired', expired);
    return () => { authVersion.current++; window.removeEventListener('buddha_auth_expired', expired); };
  }, []);

  useEffect(() => {
    if (currentUser?.role === 'admin') refreshUsers().catch(() => setError('회원 목록을 불러오지 못했습니다. 다시 시도해 주세요.'));
    else setUsers([]);
  }, [currentUser?.id, currentUser?.role, refreshUsers]);

  // remember: 자동 로그인(브라우저를 닫아도 로그인 유지). 끄면 탭을 닫을 때 로그아웃된다.
  const login = async (id, password, remember = false) => {
    const version = ++authVersion.current;
    setRememberLogin(remember);
    const user = await remoteDb.authenticateUser(id.trim(), password);
    if (version !== authVersion.current) return null;
    setCurrentUser({ ...user, activeSessionToken: getAuthSession()?.access_token });
    setSessionConflict(false);
    // 1인 1기기(관리자 제외): 다른 기기 로그인을 끊는다. 실패해도 이 기기의 로그인은 유지한다.
    if (user.role !== 'admin') void revokeOtherSessions().catch(() => {});
    setError(null);
    setLoading(false);
    return user;
  };

  const logout = () => {
    authVersion.current++;
    setCurrentUser(null);
    setUsers([]);
    setError(null);
    removeStored(STORAGE_KEYS.CURRENT_USER);
    void signOutSession().catch(() => setError('이 기기에서는 로그아웃했습니다. 서버 연결을 확인해 주세요.'));
  };
  const checkIdAvailable = async id => (await remoteDb.checkAvailability({ id: id.trim() })).idAvailable === true;
  const checkPhoneAvailable = async phone => (await remoteDb.checkAvailability({ phone: phone.replace(/[^0-9]/g, '') })).phoneAvailable === true;
  const passwordRuleError = password => (!password || password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password))
    ? '비밀번호는 영문, 숫자, 기호를 포함하여 8자 이상이어야 합니다.' : null;
  const changePassword = async (currentPassword, newPassword) => {
    if (!currentUser) throw new Error('로그인이 필요합니다.');
    if (!currentPassword) throw new Error('현재 비밀번호를 입력해 주세요.');
    const ruleError = passwordRuleError(newPassword);
    if (ruleError) throw new Error(ruleError);
    if (newPassword === currentPassword) throw new Error('새 비밀번호가 현재 비밀번호와 같습니다.');
    await changeOwnPassword(currentUser.loginId || currentUser.id, currentPassword, newPassword);
    // 1인 1기기(관리자 제외): 비밀번호를 바꾸면 다른 기기 로그인도 끊는다.
    if (currentUser.role !== 'admin') void revokeOtherSessions().catch(() => {});
    return true;
  };
  const validateMember = ({ id, password, name, birthDate, phone, privacyConsent, privacyPolicyVersion }) => {
    if (privacyConsent !== true || privacyPolicyVersion !== PRIVACY_POLICY_VERSION) throw new Error('현재 개인정보 수집·이용 안내를 확인하고 동의해 주세요.');
    if (!id?.trim() || !name?.trim() || !birthDate || !phone?.trim()) throw new Error('회원 정보를 모두 입력해 주세요.');
    if (!password || password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
      throw new Error('비밀번호는 영문, 숫자, 기호를 포함하여 8자 이상이어야 합니다.');
    }
  };
  const register = async fields => {
    validateMember(fields);
    return remoteDb.insertUser({ ...fields, id: fields.id.trim(), role: 'student' });
  };
  const adminRegisterUser = async fields => {
    validateMember(fields);
    const version = authVersion.current;
    const user = await remoteDb.insertUser({ ...fields, id: fields.id.trim() }, true);
    if (version === authVersion.current) setUsers(prev => [...prev.filter(existing => existing.id !== user.id), user]);
    return user;
  };
  const adminDeleteUser = async userId => {
    const version = authVersion.current;
    await remoteDb.deleteUser(userId);
    if (version === authVersion.current) setUsers(prev => prev.filter(user => user.id !== userId));
    return true;
  };
  const adminResetPassword = async (userId, password) => {
    await remoteDb.updateUserPassword(userId, password);
    return true;
  };
  // 비밀번호를 잊은 회원의 셀프 재설정(아이디·이름·생년월일 확인은 서버에서, 5회 실패 시 30분 잠금)
  const resetPassword = async ({ id, name, birthDate, newPassword }) => {
    if (!id?.trim() || !name?.trim() || !birthDate) throw new Error('아이디, 이름, 생년월일을 모두 입력해 주세요.');
    const ruleError = passwordRuleError(newPassword);
    if (ruleError) throw new Error(ruleError);
    await callAuthAction('self-reset', { id: id.trim(), name: name.trim(), birthDate, newPassword });
    return true;
  };

  // 회원 정보 수정: 본인은 자기 정보만, 관리자는 모든 회원. 저장 후 화면의 로그인 정보·회원 목록도 바로 바꾼다.
  const updateMemberProfile = async (userId, fields) => {
    if (!currentUser) throw new Error('로그인이 필요합니다.');
    const name = fields.name?.trim();
    const phone = String(fields.phone || '').replace(/[^0-9]/g, '');
    if (!name) throw new Error('이름을 입력해 주세요.');
    if (!fields.birthDate) throw new Error('생년월일을 년·월·일까지 정확히 입력해 주세요.');
    if (!/^\d{9,15}$/.test(phone)) throw new Error('휴대전화 번호를 다시 확인해 주세요.');
    const version = authVersion.current;
    const profile = await remoteDb.updateMemberProfile(userId, { ...fields, name, phone });
    if (version !== authVersion.current) return profile;
    const changed = { name: profile.name, dharmaName: profile.dharmaName || '', birthDate: profile.birthDate, phone: profile.phone };
    if (userId === currentUser.id) setCurrentUser(prev => (prev ? { ...prev, ...changed } : prev));
    setUsers(prev => prev.map(user => (user.id === userId ? { ...user, ...changed } : user)));
    return profile;
  };

  return <AuthContext.Provider value={{ currentUser, users, loading, error, sessionConflict, updateMemberProfile,
    clearConflictAlert: () => setSessionConflict(false), refreshUsers, login, logout, register,
    adminRegisterUser, adminDeleteUser, adminResetPassword, checkIdAvailable, checkPhoneAvailable,
    resetPassword, changePassword, isAdmin: currentUser?.role === 'admin' }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
