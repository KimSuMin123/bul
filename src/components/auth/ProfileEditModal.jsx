import React, { useState } from 'react';
import { UserCog, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import BirthDateInput from '../common/BirthDateInput.jsx';

// 회원 정보 수정 창(회원 본인·관리자 공용). 아이디·회원번호는 바꿀 수 없다.
// 저장하면 자격증·질문 게시판·기부금 영수증 대장 등 같은 정보가 들어 있는 곳도 서버에서 함께 바뀐다.
export default function ProfileEditModal({ user, onClose, onSaved, asAdmin = false }) {
  const { updateMemberProfile } = useAuth();
  const [form, setForm] = useState({
    name: user.name || '',
    dharmaName: user.dharmaName || '',
    birthDate: String(user.birthDate || '').slice(0, 10),
    phone: user.phone || ''
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = key => event => setForm(prev => ({ ...prev, [key]: event.target.value }));

  const submit = async event => {
    event.preventDefault();
    if (saving) return;
    setError('');
    setSaving(true);
    try {
      const profile = await updateMemberProfile(user.id, form);
      onSaved?.(profile);
    } catch (err) {
      setError(err.message || '회원 정보를 저장하지 못했습니다. 다시 시도해 주세요.');
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" style={{ zIndex: 1500 }}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="profile-edit-title"
        style={{ maxWidth: '440px', padding: '28px 24px', maxHeight: '92vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
          <h3 id="profile-edit-title" className="heading-2" style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
            <UserCog size={20} /> {asAdmin ? '회원 정보 수정' : '내 정보 수정'}
          </h3>
          <button type="button" onClick={onClose} aria-label="닫기" disabled={saving}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--color-text-muted)' }}>
            <X size={20} />
          </button>
        </div>
        <p className="text-caption" style={{ marginBottom: '16px' }}>
          아이디 <strong>{user.loginId || user.id}</strong>
          {user.memberNo ? <> · 회원번호 {user.memberNo}</> : null}
          <br />
          바꾼 이름·생년월일은 비밀번호 찾기와 자격증에도 그대로 쓰입니다.
        </p>
        <form onSubmit={submit}>
          <div className="form-group">
            <label className="form-label" htmlFor="profile-name">이름 (실명) *</label>
            <input id="profile-name" className="form-input" autoComplete="name" maxLength={100}
              value={form.name} onChange={set('name')} disabled={saving} required />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="profile-dharma">법명</label>
            <input id="profile-dharma" className="form-input" maxLength={50} placeholder="법명이 있으면 자격증에 함께 표기됩니다"
              value={form.dharmaName} onChange={set('dharmaName')} disabled={saving} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="profile-birth-y">생년월일 *</label>
            <BirthDateInput idPrefix="profile-birth" value={form.birthDate} disabled={saving} required
              onChange={birthDate => setForm(prev => ({ ...prev, birthDate }))} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="profile-phone">휴대전화 번호 *</label>
            <input id="profile-phone" type="tel" inputMode="numeric" className="form-input" autoComplete="tel" placeholder="010-1234-5678"
              value={form.phone} onChange={set('phone')} disabled={saving} required />
          </div>
          {error && <p role="alert" style={{ color: '#DC2626', fontSize: '13px', margin: '0 0 12px' }}>{error}</p>}
          <button type="submit" className="btn btn-primary" style={{ width: '100%', padding: '12px' }} disabled={saving}>
            {saving ? '저장하는 중...' : '저장하기'}
          </button>
        </form>
      </div>
    </div>
  );
}
