import { useEffect, useState } from 'preact/hooks';
import { store } from '../store.js';
import { computeGame, countRounds } from '../scoring.js';
import { go, thaiDateTime } from '../util.js';

export function Home() {
  const [games, setGames] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    store.listGames().then(setGames, (e) => setError(e.message));
  }, []);

  return (
    <>
      <header class="page-head">
        <div>
          <h1>บิงโก</h1>
          <p class="muted">เก็บคะแนนและสรุปยอดจ่าย</p>
        </div>
        <button class="btn primary" onClick={() => go('/new')}>
          + เกมใหม่
        </button>
      </header>

      {error && <p class="alert">{error}</p>}
      {!games && !error && <p class="muted">กำลังโหลด…</p>}
      {games && games.length === 0 && (
        <div class="empty">
          <p>ยังไม่มีเกม</p>
          <button class="btn primary" onClick={() => go('/new')}>
            สร้างเกมแรก
          </button>
        </div>
      )}
      {games && games.length > 0 && (
        <>
          <h2 class="section-title">ประวัติเกม</h2>
          <ul class="game-list">
            {games.map((g) => (
              <GameItem key={g.id} game={g} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function GameItem({ game }) {
  const data = game.data;
  const result = computeGame(data);
  const best = data.players
    .map((p) => ({ name: p.name, net: result.net[p.id] ?? 0 }))
    .sort((a, b) => b.net - a.net)[0];
  return (
    <li>
      <a class="card game-item" href={`#/g/${game.id}`}>
        <div class="game-item-main">
          <strong>{game.title}</strong>
          <span class="muted small">
            {thaiDateTime(game.created_at)} · {data.players.length} คน · {countRounds(data.rounds)} รอบ
          </span>
        </div>
        {best && countRounds(data.rounds) > 0 && best.net > 0 && (
          <span class="badge">
            🏆 {best.name} +{best.net}
          </span>
        )}
      </a>
    </li>
  );
}
