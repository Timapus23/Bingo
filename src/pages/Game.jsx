import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { computeGame, isPenalty, settle } from '../scoring.js';
import { rememberPin, savedPin, store, StoreError } from '../store.js';
import { baht, go, newId, parseStakes, signed, signedBaht, thaiDateTime } from '../util.js';
import { RoundEditor } from './RoundEditor.jsx';
import { PenaltyEditor } from './PenaltyEditor.jsx';

export function Game({ id }) {
  const [row, setRow] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [pin, setPin] = useState('');
  const [tab, setTab] = useState('score');
  const [editing, setEditing] = useState(null); // { index } ; index === -1 for a new round
  const [fouling, setFouling] = useState(null); // same, for a foul
  const [unlocking, setUnlocking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const versionRef = useRef(0);

  const flash = (msg) => {
    setToast(msg);
    setTimeout(() => setToast((t) => (t === msg ? '' : t)), 3000);
  };

  const accept = (next) => {
    if (next && next.version >= versionRef.current) {
      versionRef.current = next.version;
      setRow(next);
    }
  };

  useEffect(() => {
    store.getGame(id).then(accept, (e) => setLoadError(e.message));
    const unsubscribe = store.subscribe(id, (next) => {
      if (next === null) setLoadError('เกมนี้ถูกลบแล้ว');
      else accept(next);
    });
    const known = savedPin(id);
    if (known) {
      store.checkPin(id, known).then(
        () => setPin(known),
        (e) => {
          if (e.code === 'PIN_WRONG') rememberPin(id, '');
        },
      );
    }
    return unsubscribe;
  }, [id]);

  const result = useMemo(() => (row ? computeGame(row.data) : null), [row]);

  if (loadError)
    return (
      <div class="empty">
        <p class="alert">{loadError}</p>
        <button class="btn" onClick={() => go('/')}>
          กลับหน้าแรก
        </button>
      </div>
    );
  if (!row) return <p class="muted">กำลังโหลด…</p>;

  const data = row.data;
  const canEdit = Boolean(pin);
  const nameOf = (pid) => data.players.find((p) => p.id === pid)?.name ?? '(ไม่ทราบชื่อ)';

  // Apply a change to the game and save it with the PIN.
  const save = async (change, title = row.title) => {
    setBusy(true);
    try {
      const nextData = change(structuredClone(data));
      const version = await store.updateGame(id, pin, row.version, title, nextData);
      accept({ ...row, title, data: nextData, version, updated_at: new Date().toISOString() });
      store.notify(id, { version });
      return true;
    } catch (e) {
      if (e.code === 'VERSION_CONFLICT') {
        store.getGame(id).then(accept, () => {});
      }
      if (e.code === 'PIN_WRONG' || e.code === 'PIN_LOCKED') {
        rememberPin(id, '');
        setPin('');
      }
      flash(e instanceof StoreError ? e.message : 'บันทึกไม่สำเร็จ');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const openNewRound = () => {
    const last = [...data.rounds].reverse().find((r) => !isPenalty(r));
    const active = new Set(data.players.filter((p) => p.active).map((p) => p.id));
    const players = last ? last.players.filter((pid) => active.has(pid)) : [...active];
    setEditing({
      index: -1,
      round: { id: newId(), players, stake: last?.stake ?? data.stakes[0], winners: [] },
    });
  };

  const openFoul = () =>
    setFouling({
      index: -1,
      entry: { id: newId(), type: 'penalty', player: '', points: data.defaultPenalty ?? data.stakes[0] ?? 1 },
    });

  const share = async () => {
    const url = location.href;
    try {
      if (navigator.share) await navigator.share({ title: row.title, url });
      else {
        await navigator.clipboard.writeText(url);
        flash('คัดลอกลิงก์แล้ว ส่งให้เพื่อนเปิดดูคะแนนได้เลย');
      }
    } catch {
      /* user closed the share sheet */
    }
  };

  const ranked = data.players
    .map((p) => ({
      ...p,
      net: result.net[p.id] ?? 0,
      wins: result.wins[p.id] ?? 0,
      played: result.played[p.id] ?? 0,
      penalty: result.penalties[p.id] ?? 0,
    }))
    .sort((a, b) => b.net - a.net || a.name.localeCompare(b.name, 'th'));

  const editorPlayers = (round) =>
    data.players.filter((p) => p.active || round.players.includes(p.id));

  return (
    <>
      <header class="page-head">
        <button class="btn ghost" onClick={() => go('/')}>
          ←
        </button>
        <div class="title-block">
          <h1>{row.title}</h1>
          <span class="muted small">
            {result.roundCount} รอบ · 1 แต้ม = {baht(data.bahtPerPoint)}
          </span>
        </div>
        <div class="row tight">
          <button class="btn small" onClick={share}>
            แชร์
          </button>
          {canEdit ? (
            <button
              class="btn small"
              onClick={() => {
                rememberPin(id, '');
                setPin('');
                flash('ล็อกแล้ว ตอนนี้ดูได้อย่างเดียว');
              }}
              title="ล็อก"
            >
              🔓
            </button>
          ) : (
            <button class="btn small" onClick={() => setUnlocking(true)} title="ใส่ PIN เพื่อแก้ไข">
              🔒
            </button>
          )}
        </div>
      </header>

      <nav class="tabs">
        {[
          ['score', 'คะแนน'],
          ['rounds', 'รอบ'],
          ['pay', 'จ่ายเงิน'],
          ...(canEdit ? [['settings', 'ตั้งค่า']] : []),
        ].map(([key, label]) => (
          <button key={key} class={tab === key ? 'on' : ''} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </nav>

      {result.carry > 0 && (
        <p class="carry">
          กองกลางค้าง <strong>{result.carry}</strong> แต้ม ทบเข้ารอบถัดไป
        </p>
      )}

      {tab === 'score' && (
        <>
          <ol class="scoreboard">
            {ranked.map((p, i) => (
              <li key={p.id} class={`card score-row ${p.active ? '' : 'inactive'}`}>
                <span class="rank">{i + 1}</span>
                <div class="grow">
                  <strong>{p.name}</strong>
                  <span class="muted small">
                    ชนะ {p.wins} / เล่น {p.played} รอบ
                    {p.penalty > 0 ? ` · โดนหัก ${p.penalty}` : ''}
                    {p.active ? '' : ' · พักอยู่'}
                  </span>
                </div>
                <div class="score">
                  <strong class={p.net > 0 ? 'pos' : p.net < 0 ? 'neg' : ''}>{signed(p.net)}</strong>
                  <span class="muted small">{signedBaht(p.net * data.bahtPerPoint)}</span>
                </div>
              </li>
            ))}
          </ol>
          {!canEdit && (
            <p class="muted small center">ดูได้อย่างเดียว · คนจดคะแนนแตะ 🔒 แล้วใส่ PIN เพื่อกรอกคะแนน</p>
          )}
        </>
      )}

      {tab === 'rounds' && (
        <RoundList
          result={result}
          nameOf={nameOf}
          canEdit={canEdit}
          onEdit={(index) =>
            isPenalty(data.rounds[index])
              ? setFouling({ index, entry: data.rounds[index] })
              : setEditing({ index, round: data.rounds[index] })
          }
        />
      )}

      {tab === 'pay' && <Payments data={data} result={result} nameOf={nameOf} title={row.title} flash={flash} />}

      {tab === 'settings' && canEdit && (
        <Settings row={row} save={save} busy={busy} pin={pin} id={id} flash={flash} />
      )}

      {canEdit && tab !== 'settings' && (
        <div class="fab">
          <button class="btn foul-btn" onClick={openFoul}>
            ⚠️ ทำผิดกติกา
          </button>
          <button class="btn primary grow" onClick={openNewRound}>
            + เพิ่มรอบ {result.roundCount + 1}
          </button>
        </div>
      )}

      {editing && (
        <RoundEditor
          key={editing.round.id}
          title={editing.index === -1 ? `รอบ ${result.roundCount + 1}` : `แก้รอบ ${result.rounds[editing.index].number}`}
          initial={editing.round}
          players={editorPlayers(editing.round)}
          stakes={data.stakes}
          carryIn={editing.index === -1 ? result.carry : result.rounds[editing.index].carryIn}
          busy={busy}
          onClose={() => setEditing(null)}
          onSave={async (round) => {
            const ok = await save((d) => {
              if (editing.index === -1) d.rounds.push({ ...round, at: new Date().toISOString() });
              else d.rounds[editing.index] = round;
              return d;
            });
            if (ok) {
              setEditing(null);
              flash(editing.index === -1 ? `บันทึกรอบ ${result.roundCount + 1} แล้ว` : 'แก้ไขแล้ว');
            }
          }}
          onDelete={
            editing.index === -1
              ? null
              : async () => {
                  if (!confirm(`ลบรอบ ${result.rounds[editing.index].number}? คะแนนรอบหลังจากนี้จะคำนวณใหม่`)) return;
                  const ok = await save((d) => {
                    d.rounds.splice(editing.index, 1);
                    return d;
                  });
                  if (ok) setEditing(null);
                }
          }
        />
      )}

      {fouling && (
        <PenaltyEditor
          key={fouling.entry.id}
          title={fouling.index === -1 ? 'ทำผิดกติกา' : 'แก้การหักคะแนน'}
          initial={fouling.entry}
          players={data.players.filter((p) => p.active || p.id === fouling.entry.player)}
          carryIn={fouling.index === -1 ? result.carry : result.rounds[fouling.index].carryIn}
          busy={busy}
          onClose={() => setFouling(null)}
          onSave={async (entry) => {
            const ok = await save((d) => {
              if (fouling.index === -1) d.rounds.push({ ...entry, at: new Date().toISOString() });
              else d.rounds[fouling.index] = entry;
              return d;
            });
            if (ok) {
              setFouling(null);
              flash(`หัก ${nameOf(entry.player)} ${entry.points} แต้ม เข้ากองกลางแล้ว เริ่มรอบใหม่ได้เลย`);
            }
          }}
          onDelete={
            fouling.index === -1
              ? null
              : async () => {
                  if (!confirm('ลบการหักคะแนนนี้? คะแนนหลังจากนี้จะคำนวณใหม่')) return;
                  const ok = await save((d) => {
                    d.rounds.splice(fouling.index, 1);
                    return d;
                  });
                  if (ok) setFouling(null);
                }
          }
        />
      )}

      {unlocking && (
        <UnlockDialog
          id={id}
          onClose={() => setUnlocking(false)}
          onUnlocked={(p) => {
            setPin(p);
            setUnlocking(false);
            flash('ปลดล็อกแล้ว กรอกคะแนนได้');
          }}
        />
      )}

      {toast && !editing && !fouling && !unlocking && <div class="toast">{toast}</div>}
    </>
  );
}

function RoundList({ result, nameOf, canEdit, onEdit }) {
  if (!result.rounds.length) return <p class="muted center">ยังไม่มีรอบ</p>;
  return (
    <ol class="round-list">
      {result.rounds
        .map((r, index) => ({ r, index }))
        .reverse()
        .map(({ r, index }) =>
          r.kind === 'penalty' ? (
            <li key={r.round.id} class="card round-item foul-item">
              <div class="round-top">
                <strong>⚠️ ทำผิดกติกา</strong>
                <span class="muted small">{r.afterRound > 0 ? `หลังรอบ ${r.afterRound}` : 'ก่อนรอบแรก'}</span>
                {canEdit && (
                  <button class="btn small ghost" onClick={() => onEdit(index)}>
                    แก้
                  </button>
                )}
              </div>
              <div>
                {nameOf(r.round.player)} ถูกหัก {r.round.points} แต้ม
                <span class="muted small"> · เข้ากองกลาง รอบนั้นเริ่มใหม่</span>
              </div>
            </li>
          ) : (
            <li key={r.round.id} class="card round-item">
              <div class="round-top">
                <strong>รอบ {r.number}</strong>
                <span class="muted small">
                  {r.joined} คน × {r.round.stake}
                  {r.carryIn > 0 ? ` + ทบ ${r.carryIn}` : ''} = {r.pot} แต้ม
                </span>
                {canEdit && (
                  <button class="btn small ghost" onClick={() => onEdit(index)}>
                    แก้
                  </button>
                )}
              </div>
              <div>
                🏆 {r.round.winners.map(nameOf).join(', ')}
                <span class="muted small">
                  {' '}
                  ได้คนละ {r.share}
                  {r.carryOut > 0 ? ` · เหลือทบ ${r.carryOut}` : ''}
                </span>
              </div>
              <div class="muted small">ลง: {r.round.players.map(nameOf).join(', ')}</div>
            </li>
          ),
        )}
    </ol>
  );
}

function Payments({ data, result, nameOf, title, flash }) {
  const s = settle(data, result);
  const rate = data.bahtPerPoint;

  const text = [
    `สรุป ${title}`,
    `${result.roundCount} รอบ · 1 แต้ม = ${baht(rate)}`,
    '',
    ...data.players
      .map((p) => ({ name: p.name, net: result.net[p.id] ?? 0 }))
      .sort((a, b) => b.net - a.net)
      .map((p) => `${p.name}: ${signed(p.net)} แต้ม (${signedBaht(p.net * rate)})`),
    '',
    'ใครจ่ายใคร',
    ...(s.transfers.length ? s.transfers.map((t) => `${nameOf(t.from)} → ${nameOf(t.to)} ${baht(t.amount)}`) : ['ไม่มีใครต้องจ่าย']),
    ...(s.carryPoints > 0
      ? ['', `แต้มค้างในกองกลาง ${s.carryPoints} แต้ม (${baht(s.carryBaht)}) ยังไม่มีผู้ได้`]
      : []),
  ].join('\n');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      flash('คัดลอกสรุปแล้ว วางในแชตได้เลย');
    } catch {
      flash('คัดลอกไม่ได้ในเบราว์เซอร์นี้');
    }
  };

  return (
    <>
      <h2 class="section-title">ใครต้องโอนให้ใคร</h2>
      {rate === 0 && <p class="muted">ตั้งค่า 1 แต้ม = 0 บาท จึงไม่มียอดเงิน</p>}
      {s.transfers.length === 0 && rate > 0 && <p class="muted">ยังไม่มีใครต้องจ่าย</p>}
      <ul class="transfers">
        {s.transfers.map((t, i) => (
          <li key={i} class="card transfer">
            <span>
              <strong>{nameOf(t.from)}</strong> → <strong>{nameOf(t.to)}</strong>
            </span>
            <strong>{baht(t.amount)}</strong>
          </li>
        ))}
      </ul>
      {s.carryPoints > 0 && (
        <div class="card note">
          <p>
            กองกลางยังค้าง <strong>{s.carryPoints}</strong> แต้ม ({baht(s.carryBaht)}) ยังไม่มีผู้ได้ ให้กลุ่มตกลงกันเอง
          </p>
          {s.unsettled.length > 0 && (
            <p class="muted small">
              ยอดนี้มาจาก: {s.unsettled.map((u) => `${nameOf(u.from)} ${baht(u.amount)}`).join(', ')}
            </p>
          )}
        </div>
      )}
      <button class="btn block" onClick={copy}>
        คัดลอกสรุปไปวางในแชต
      </button>
    </>
  );
}

function Settings({ row, save, busy, pin, id, flash }) {
  const data = row.data;
  const [title, setTitle] = useState(row.title);
  const [stakesText, setStakesText] = useState(data.stakes.join(', '));
  const [rate, setRate] = useState(String(data.bahtPerPoint));
  const [penalty, setPenalty] = useState(String(data.defaultPenalty ?? data.stakes[0] ?? 1));
  const [newName, setNewName] = useState('');
  // Players with any round or foul keep their history, so they can only be put on a break.
  const played = new Set(data.rounds.flatMap((r) => (isPenalty(r) ? [r.player] : r.players)));

  const saveBasics = async () => {
    const stakes = parseStakes(stakesText);
    const bahtPerPoint = Number(rate);
    if (!stakes.length) return flash('ใส่แต้มที่ลงเป็นจำนวนเต็มบวก เช่น 1, 2, 3');
    if (!(bahtPerPoint >= 0)) return flash('ใส่จำนวนบาทต่อแต้มให้ถูกต้อง');
    const defaultPenalty = Number(penalty);
    if (!Number.isInteger(defaultPenalty) || defaultPenalty <= 0)
      return flash('ใส่แต้มที่หักเป็นจำนวนเต็มมากกว่า 0');
    const ok = await save((d) => ({ ...d, stakes, bahtPerPoint, defaultPenalty }), title.trim() || row.title);
    if (ok) flash('บันทึกแล้ว');
  };

  const addPlayer = async () => {
    const name = newName.trim();
    if (!name) return;
    if (data.players.some((p) => p.name === name)) return flash(`มี "${name}" อยู่แล้ว`);
    const ok = await save((d) => {
      d.players.push({ id: newId(), name, active: true });
      return d;
    });
    if (ok) setNewName('');
  };

  const rename = (pid, name) => {
    const n = name.trim();
    if (!n || data.players.some((p) => p.id !== pid && p.name === n)) return;
    save((d) => {
      d.players.find((p) => p.id === pid).name = n;
      return d;
    });
  };

  return (
    <>
      <h2 class="section-title">ผู้เล่น</h2>
      <ul class="player-settings">
        {data.players.map((p) => (
          <li key={p.id} class={`card player-setting ${p.active ? '' : 'inactive'}`}>
            <input
              value={p.name}
              maxLength={30}
              onBlur={(e) => e.currentTarget.value.trim() !== p.name && rename(p.id, e.currentTarget.value)}
            />
            {played.has(p.id) ? (
              <button
                class="btn small"
                disabled={busy}
                onClick={() =>
                  save((d) => {
                    const target = d.players.find((x) => x.id === p.id);
                    target.active = !target.active;
                    return d;
                  })
                }
              >
                {p.active ? 'พักไว้' : 'กลับมาเล่น'}
              </button>
            ) : (
              <button
                class="btn small danger"
                disabled={busy}
                onClick={() =>
                  save((d) => {
                    d.players = d.players.filter((x) => x.id !== p.id);
                    return d;
                  })
                }
              >
                ลบ
              </button>
            )}
          </li>
        ))}
      </ul>
      <p class="muted small">คนที่ "พักไว้" จะไม่ขึ้นในรอบใหม่ แต่คะแนนเดิมยังอยู่</p>
      <div class="row">
        <input
          placeholder="ชื่อผู้เล่นใหม่"
          value={newName}
          maxLength={30}
          onInput={(e) => setNewName(e.currentTarget.value)}
          onKeyDown={(e) => e.key === 'Enter' && addPlayer()}
        />
        <button class="btn" disabled={busy} onClick={addPlayer}>
          เพิ่ม
        </button>
      </div>

      <h2 class="section-title">เกม</h2>
      <label class="field">
        <span>ชื่อเกม</span>
        <input value={title} maxLength={100} onInput={(e) => setTitle(e.currentTarget.value)} />
      </label>
      <div class="grid-2">
        <label class="field">
          <span>แต้มที่ลงได้ต่อรอบ</span>
          <input value={stakesText} onInput={(e) => setStakesText(e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>1 แต้ม = กี่บาท</span>
          <input type="number" min="0" step="any" value={rate} onInput={(e) => setRate(e.currentTarget.value)} />
        </label>
      </div>
      <label class="field">
        <span>ทำผิดกติกา หักกี่แต้ม (ค่าเริ่มต้น)</span>
        <input
          type="number"
          min="1"
          step="1"
          inputMode="numeric"
          value={penalty}
          onInput={(e) => setPenalty(e.currentTarget.value)}
        />
        <span class="muted small">ตอนกด "ทำผิดกติกา" จะใส่ค่านี้ให้ก่อน แก้จำนวนได้ทุกครั้ง</span>
      </label>
      <button class="btn primary block" disabled={busy} onClick={saveBasics}>
        บันทึกการตั้งค่า
      </button>

      <h2 class="section-title">ลบเกม</h2>
      <button
        class="btn danger block"
        disabled={busy}
        onClick={async () => {
          if (!confirm(`ลบเกม "${row.title}" และคะแนนทั้งหมด? กู้คืนไม่ได้`)) return;
          try {
            await store.deleteGame(id, pin);
            store.notify(id, { deleted: true });
            rememberPin(id, '');
            go('/');
          } catch (e) {
            flash(e.message);
          }
        }}
      >
        ลบเกมนี้
      </button>
    </>
  );
}

function UnlockDialog({ id, onClose, onUnlocked }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await store.checkPin(id, value);
      rememberPin(id, value);
      onUnlocked(value);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div class="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form class="sheet small" onSubmit={submit}>
        <div class="sheet-head">
          <h2>ใส่ PIN เพื่อกรอกคะแนน</h2>
          <button type="button" class="btn ghost" onClick={onClose} aria-label="ปิด">
            ✕
          </button>
        </div>
        <input
          type="password"
          inputMode="numeric"
          autoFocus
          placeholder="PIN"
          value={value}
          maxLength={8}
          onInput={(e) => setValue(e.currentTarget.value.replace(/\D/g, ''))}
        />
        {error && <p class="alert">{error}</p>}
        <button class="btn primary block" disabled={busy || value.length < 4}>
          {busy ? 'กำลังตรวจ…' : 'ปลดล็อก'}
        </button>
      </form>
    </div>
  );
}
