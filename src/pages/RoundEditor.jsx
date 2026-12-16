import { useState } from 'preact/hooks';
import { computeRound, validateRound } from '../scoring.js';

// Bottom sheet for adding or editing one round.
// `players` are the players to offer (active ones plus anyone already in this round).
export function RoundEditor({ title, initial, players, stakes, carryIn, onSave, onDelete, onClose, busy }) {
  const [joined, setJoined] = useState(new Set(initial.players));
  const [stake, setStake] = useState(initial.stake);
  const [winners, setWinners] = useState(new Set(initial.winners));
  const [error, setError] = useState('');

  const order = (set) => players.map((p) => p.id).filter((id) => set.has(id));
  const round = { ...initial, players: order(joined), stake, winners: order(winners) };
  const preview = computeRound(round, carryIn);
  const stakeOptions = [...new Set([...stakes, initial.stake].filter(Boolean))].sort((a, b) => a - b);

  const toggleJoined = (id) => {
    const next = new Set(joined);
    if (next.has(id)) {
      next.delete(id);
      if (winners.has(id)) {
        const w = new Set(winners);
        w.delete(id);
        setWinners(w);
      }
    } else next.add(id);
    setJoined(next);
    setError('');
  };

  const toggleWinner = (id) => {
    const next = new Set(winners);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setWinners(next);
    setError('');
  };

  const save = () => {
    const problem = validateRound(round);
    if (problem) return setError(problem);
    onSave(round);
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

        <section>
          <div class="step-head">
            <h3>1. ใครลงเล่น ({joined.size} คน)</h3>
            <div class="row tight">
              <button class="btn small" onClick={() => setJoined(new Set(players.map((p) => p.id)))}>
                ทุกคน
              </button>
              <button
                class="btn small"
                onClick={() => {
                  setJoined(new Set());
                  setWinners(new Set());
                }}
              >
                ล้าง
              </button>
            </div>
          </div>
          <div class="chips">
            {players.map((p) => (
              <button
                key={p.id}
                class={`chip ${joined.has(p.id) ? 'on' : ''}`}
                aria-pressed={joined.has(p.id)}
                onClick={() => toggleJoined(p.id)}
              >
                {p.name}
              </button>
            ))}
          </div>
        </section>

        <section>
          <h3>2. ลงคนละกี่แต้ม</h3>
          <div class="segmented">
            {stakeOptions.map((s) => (
              <button key={s} class={stake === s ? 'on' : ''} aria-pressed={stake === s} onClick={() => setStake(s)}>
                {s}
              </button>
            ))}
          </div>
        </section>

        <section>
          <h3>3. ใครได้บิงโก ({winners.size} คน)</h3>
          {joined.size === 0 ? (
            <p class="muted small">เลือกคนที่ลงเล่นก่อน</p>
          ) : (
            <div class="chips">
              {players
                .filter((p) => joined.has(p.id))
                .map((p) => (
                  <button
                    key={p.id}
                    class={`chip win ${winners.has(p.id) ? 'on' : ''}`}
                    aria-pressed={winners.has(p.id)}
                    onClick={() => toggleWinner(p.id)}
                  >
                    {winners.has(p.id) ? '🏆 ' : ''}
                    {p.name}
                  </button>
                ))}
            </div>
          )}
        </section>

        <div class="preview">
          <div>
            กองกลาง <strong>{preview.pot}</strong> แต้ม
            <span class="muted small">
              {' '}
              ({preview.joined} คน × {stake}
              {carryIn > 0 ? ` + ทบ ${carryIn}` : ''})
            </span>
          </div>
          {preview.winnerCount > 0 && (
            <div>
              ผู้ชนะได้คนละ <strong>{preview.share}</strong> แต้ม
              {preview.carryOut > 0 && <span class="muted small"> · เหลือทบรอบหน้า {preview.carryOut}</span>}
            </div>
          )}
        </div>

        {error && <p class="alert">{error}</p>}

        <div class="row">
          {onDelete && (
            <button class="btn danger" disabled={busy} onClick={onDelete}>
              ลบรอบนี้
            </button>
          )}
          <button class="btn primary grow" disabled={busy} onClick={save}>
            {busy ? 'กำลังบันทึก…' : 'บันทึก'}
          </button>
        </div>
      </div>
    </div>
  );
}
