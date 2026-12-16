import { useState } from 'preact/hooks';
import { setGroupCode, store } from '../store.js';

// Asked once per browser: the code that lets this device see the group's games.
export function GroupGate() {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const value = code.trim();
    if (!value) return;
    setBusy(true);
    setError('');
    try {
      const status = await store.checkGroupCode(value);
      if (status === 'OK') {
        setGroupCode(value);
        return;
      }
      setError(
        status === 'GROUP_CODE_NOT_SET'
          ? 'ยังไม่ได้ตั้งรหัสกลุ่มในฐานข้อมูล (ดูวิธีใน README)'
          : 'รหัสกลุ่มไม่ถูกต้อง',
      );
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  return (
    <form class="gate" onSubmit={submit}>
      <h1>บิงโก</h1>
      <p class="muted">ใส่รหัสกลุ่มเพื่อดูคะแนน ใส่ครั้งเดียว เครื่องนี้จะจำไว้</p>
      <input
        type="password"
        autoComplete="current-password"
        autoFocus
        placeholder="รหัสกลุ่ม"
        value={code}
        onInput={(e) => setCode(e.currentTarget.value)}
      />
      {error && <p class="alert">{error}</p>}
      <button class="btn primary block" disabled={busy || !code.trim()}>
        {busy ? 'กำลังตรวจ…' : 'เข้าดูคะแนน'}
      </button>
    </form>
  );
}
