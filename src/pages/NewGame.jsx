import { useEffect, useState } from 'preact/hooks';
import { rememberPin, store } from '../store.js';
import { go, newId, parseStakes, recentNames } from '../util.js';

export function NewGame() {
  const [title, setTitle] = useState(
    `บิงโก ${new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })}`,
  );
  const [players, setPlayers] = useState([]);
  const [name, setName] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [stakesText, setStakesText] = useState('1, 2, 3');
  const [rate, setRate] = useState('1');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    store.listGames().then((games) => setSuggestions(recentNames(games)), () => {});
  }, []);

  const addPlayer = (raw) => {
    const n = raw.trim();
    if (!n) return;
    if (players.includes(n)) {
      setError(`มี "${n}" อยู่แล้ว`);
      return;
    }
    setError('');
    setPlayers([...players, n]);
    setName('');
  };

  const submit = async (e) => {
    e.preventDefault();
    const stakes = parseStakes(stakesText);
    const bahtPerPoint = Number(rate);
    if (players.length < 2) return setError('ต้องมีผู้เล่นอย่างน้อย 2 คน');
    if (!stakes.length) return setError('ใส่แต้มที่ลงเป็นจำนวนเต็มบวก เช่น 1, 2, 3');
    if (!(bahtPerPoint >= 0)) return setError('ใส่จำนวนบาทต่อแต้มให้ถูกต้อง');
    if (!/^\d{4,8}$/.test(pin)) return setError('PIN ต้องเป็นตัวเลข 4–8 หลัก');
    setBusy(true);
    try {
      const data = {
        players: players.map((n) => ({ id: newId(), name: n, active: true })),
        stakes,
        bahtPerPoint,
        rounds: [],
      };
      const id = await store.createGame(title.trim(), pin, data);
      rememberPin(id, pin);
      go(`/g/${id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const unused = suggestions.filter((s) => !players.includes(s));

  return (
    <form onSubmit={submit}>
      <header class="page-head">
        <button type="button" class="btn ghost" onClick={() => go('/')}>
          ← กลับ
        </button>
        <h1>เกมใหม่</h1>
        <span />
      </header>

      <label class="field">
        <span>ชื่อเกม</span>
        <input value={title} onInput={(e) => setTitle(e.currentTarget.value)} maxLength={100} />
      </label>

      <div class="field">
        <span>ผู้เล่น ({players.length} คน)</span>
        <div class="chips">
          {players.map((p) => (
            <button
              type="button"
              class="chip on"
              key={p}
              onClick={() => setPlayers(players.filter((x) => x !== p))}
              title="แตะเพื่อเอาออก"
            >
              {p} ✕
            </button>
          ))}
        </div>
        <div class="row">
          <input
            placeholder="พิมพ์ชื่อแล้วกด เพิ่ม"
            value={name}
            onInput={(e) => setName(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addPlayer(name);
              }
            }}
            maxLength={30}
          />
          <button type="button" class="btn" onClick={() => addPlayer(name)}>
            เพิ่ม
          </button>
        </div>
        {unused.length > 0 && (
          <>
            <span class="muted small">เคยเล่นด้วยกัน แตะเพื่อเพิ่ม</span>
            <div class="chips">
              {unused.slice(0, 30).map((s) => (
                <button type="button" class="chip" key={s} onClick={() => addPlayer(s)}>
                  + {s}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <div class="grid-2">
        <label class="field">
          <span>แต้มที่ลงได้ต่อรอบ</span>
          <input value={stakesText} onInput={(e) => setStakesText(e.currentTarget.value)} inputMode="numeric" />
          <span class="muted small">คั่นด้วยจุลภาค เช่น 1, 2, 3</span>
        </label>
        <label class="field">
          <span>1 แต้ม = กี่บาท</span>
          <input
            type="number"
            min="0"
            step="any"
            value={rate}
            onInput={(e) => setRate(e.currentTarget.value)}
            inputMode="decimal"
          />
        </label>
      </div>

      <label class="field">
        <span>PIN สำหรับคนจดคะแนน</span>
        <input
          type="password"
          inputMode="numeric"
          autoComplete="new-password"
          placeholder="ตัวเลข 4–8 หลัก"
          value={pin}
          onInput={(e) => setPin(e.currentTarget.value.replace(/\D/g, ''))}
          maxLength={8}
        />
        <span class="muted small">คนที่มีลิงก์ดูคะแนนได้ทุกคน แต่ต้องใส่ PIN นี้ถึงจะกรอกหรือแก้คะแนนได้</span>
      </label>

      {error && <p class="alert">{error}</p>}

      <button class="btn primary block" disabled={busy}>
        {busy ? 'กำลังสร้าง…' : 'เริ่มเกม'}
      </button>
    </form>
  );
}
