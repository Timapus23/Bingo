import { useState } from 'preact/hooks';
import { validatePenalty } from '../scoring.js';

// Bottom sheet for recording (or editing) a foul: the round is voided and played again,
// and only the player who broke the rules loses points, which go into the pot.
export function PenaltyEditor({ title, initial, players, carryIn, onSave, onDelete, onClose, busy }) {
  const [player, setPlayer] = useState(initial.player);
  const [points, setPoints] = useState(String(initial.points ?? ''));
  const [error, setError] = useState('');

  const entry = { ...initial, player, points: Number(points) };
  const valid = !validatePenalty(entry);

  const save = () => {
    const problem = validatePenalty(entry);
    if (problem) return setError(problem);
    onSave(entry);
  };

  return (
    <div class="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="sheet" role="dialog" aria-label={title}>
        <div class="sheet-head">
          <h2>{title}</h2>
          <button class="btn ghost" onClick={onClose} aria-label="ปิด">
            ✕
          </button>
        </div>

        <p class="muted small">
          รอบที่กำลังเล่นจะเป็นโมฆะและเริ่มใหม่ ไม่มีใครเสียแต้มที่ลง คนที่ทำผิดกติกาโดนหักคนเดียว แต้มที่หักเข้ากองกลางรอบถัดไป
        </p>

        <section>
          <h3>1. ใครทำผิดกติกา</h3>
          <div class="chips">
            {players.map((p) => (
              <button
                key={p.id}
                class={`chip foul ${player === p.id ? 'on' : ''}`}
                aria-pressed={player === p.id}
                onClick={() => {
                  setPlayer(p.id);
                  setError('');
                }}
              >
                {p.name}
              </button>
            ))}
          </div>
        </section>

        <section>
          <h3>2. หักกี่แต้ม</h3>
          <div class="row stepper">
            <button
              class="btn"
              aria-label="ลด"
              onClick={() => setPoints(String(Math.max(1, (Number(points) || 1) - 1)))}
            >
              −
            </button>
            <input
              type="number"
              inputMode="numeric"
              min="1"
              step="1"
              value={points}
              onInput={(e) => {
                setPoints(e.currentTarget.value);
                setError('');
              }}
            />
            <button class="btn" aria-label="เพิ่ม" onClick={() => setPoints(String((Number(points) || 0) + 1))}>
              +
            </button>
          </div>
        </section>

        {valid && (
          <div class="preview">
            <div>
              {players.find((p) => p.id === player)?.name} ถูกหัก <strong>{entry.points}</strong> แต้ม
            </div>
            <div class="muted small">
              กองกลางรอบถัดไปเริ่มที่ {carryIn + entry.points} แต้ม
              {carryIn > 0 ? ` (ค้างอยู่ ${carryIn} + หัก ${entry.points})` : ''}
            </div>
          </div>
        )}

        {error && <p class="alert">{error}</p>}

        <div class="row">
          {onDelete && (
            <button class="btn danger" disabled={busy} onClick={onDelete}>
              ลบรายการนี้
            </button>
          )}
          <button class="btn primary grow" disabled={busy} onClick={save}>
            {busy ? 'กำลังบันทึก…' : 'บันทึกการหักคะแนน'}
          </button>
        </div>
      </div>
    </div>
  );
}
