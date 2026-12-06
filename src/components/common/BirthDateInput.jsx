import React, { useEffect, useRef, useState } from 'react';

// 생년월일을 년/월/일 세 칸에 숫자로 바로 입력한다.
// (브라우저 달력은 휴대폰에서 연도를 한 해씩 넘겨야 해서 어르신들이 수백 번 누르는 문제가 있었다.)
// onChange 로는 올바른 날짜일 때만 'YYYY-MM-DD', 아직 덜 채웠거나 틀린 날짜면 '' 을 넘긴다.
const EMPTY = { y: '', m: '', d: '' };

export function partsToIso({ y, m, d }) {
  if (!/^\d{4}$/.test(y) || !/^\d{1,2}$/.test(m) || !/^\d{1,2}$/.test(d)) return '';
  const year = Number(y), month = Number(m), day = Number(d);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return '';
  if (year < 1900 || date > new Date()) return '';
  return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const isoToParts = value => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || '');
  return match ? { y: match[1], m: String(Number(match[2])), d: String(Number(match[3])) } : EMPTY;
};

export default function BirthDateInput({ value, onChange, disabled = false, required = false, idPrefix = 'birth' }) {
  const [parts, setParts] = useState(() => isoToParts(value));
  const yearRef = useRef(null);
  const monthRef = useRef(null);
  const dayRef = useRef(null);

  // 부모가 값을 비우거나(폼 초기화) 다른 값으로 바꾸면 칸도 맞춰 준다.
  useEffect(() => {
    const composed = partsToIso(parts);
    if (value && value !== composed) setParts(isoToParts(value));
    else if (!value && composed) setParts(EMPTY);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const complete = parts.y.length === 4 && parts.m !== '' && parts.d !== '';
  const invalid = complete && !partsToIso(parts);

  useEffect(() => {
    dayRef.current?.setCustomValidity(invalid ? '생년월일을 다시 확인해 주세요.' : '');
  }, [invalid]);

  const update = (key, maxLen, nextRef, advance) => event => {
    const digits = event.target.value.replace(/\D/g, '').slice(0, maxLen);
    const next = { ...parts, [key]: digits };
    setParts(next);
    onChange(partsToIso(next));
    if (nextRef && advance(digits)) nextRef.current?.focus();
  };

  const backTo = (key, prevRef) => event => {
    if (event.key === 'Backspace' && parts[key] === '' && prevRef) prevRef.current?.focus();
  };

  const box = (ref, key, label, placeholder, width, maxLen, onInput, onKeyDown) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: width }}>
      <input
        ref={ref}
        id={`${idPrefix}-${key}`}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete={key === 'y' ? 'bday-year' : key === 'm' ? 'bday-month' : 'bday-day'}
        className="form-input"
        aria-label={`생년월일 ${label}`}
        placeholder={placeholder}
        maxLength={maxLen}
        value={parts[key]}
        onChange={onInput}
        onKeyDown={onKeyDown}
        disabled={disabled}
        required={required}
        style={{ textAlign: 'center', minWidth: 0 }}
      />
      <span style={{ fontSize: '14px', color: 'var(--color-charcoal)', whiteSpace: 'nowrap' }}>{label}</span>
    </div>
  );

  return (
    <div>
      <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
        {box(yearRef, 'y', '년', '예: 1965', 1.6, 4, update('y', 4, monthRef, v => v.length === 4))}
        {box(monthRef, 'm', '월', '3', 1, 2, update('m', 2, dayRef, v => v.length === 2 || Number(v) > 1), backTo('m', yearRef))}
        {box(dayRef, 'd', '일', '12', 1, 2, update('d', 2, null, () => false), backTo('d', monthRef))}
      </div>
      {invalid && (
        <div role="alert" style={{ fontSize: '12px', color: 'var(--color-coral)', marginTop: '4px' }}>
          없는 날짜예요. 년·월·일을 다시 확인해 주세요.
        </div>
      )}
    </div>
  );
}
