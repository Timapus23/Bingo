// Where games are kept: Supabase when configured, otherwise this browser (demo mode).
// Both backends offer the same functions, and errors carry one of the codes below.
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config.js';

export const ERRORS = {
  GROUP_CODE_WRONG: 'รหัสกลุ่มไม่ถูกต้อง',
  GROUP_CODE_NOT_SET: 'ยังไม่ได้ตั้งรหัสกลุ่มในฐานข้อมูล (ดูวิธีใน README)',
  PIN_WRONG: 'PIN ไม่ถูกต้อง',
  PIN_LOCKED: 'ใส่ PIN ผิดหลายครั้ง ระบบล็อกไว้ 5 นาที',
  PIN_TOO_SHORT: 'PIN ต้องมีอย่างน้อย 4 ตัว',
  GAME_NOT_FOUND: 'ไม่พบเกมนี้',
  VERSION_CONFLICT: 'มีคนบันทึกคะแนนก่อนหน้านี้ไม่กี่วินาที โหลดข้อมูลล่าสุดแล้ว ลองอีกครั้ง',
  NETWORK: 'เชื่อมต่อฐานข้อมูลไม่ได้ ลองใหม่อีกครั้ง',
};

export class StoreError extends Error {
  constructor(code) {
    super(ERRORS[code] || code);
    this.code = code;
  }
}

export const isDemo = !(SUPABASE_URL && SUPABASE_ANON_KEY);

const PIN_KEY = 'bingo-pins';
const GROUP_KEY = 'bingo-group-code';

// The group code lets this browser see the group's games. Demo mode has none.
export const needsGroupCode = !isDemo;

export function groupCode() {
  return localStorage.getItem(GROUP_KEY) || '';
}

export function setGroupCode(code) {
  if (code) localStorage.setItem(GROUP_KEY, code);
  else localStorage.removeItem(GROUP_KEY);
  window.dispatchEvent(new Event('bingo-group-code'));
}

export function rememberPin(id, pin) {
  const pins = JSON.parse(localStorage.getItem(PIN_KEY) || '{}');
  if (pin) pins[id] = pin;
  else delete pins[id];
  localStorage.setItem(PIN_KEY, JSON.stringify(pins));
}

export function savedPin(id) {
  return JSON.parse(localStorage.getItem(PIN_KEY) || '{}')[id] || '';
}

// ---------- Supabase ----------

function supabaseStore() {
  let clientPromise;
  const client = () => {
    clientPromise ||= import('@supabase/supabase-js').then(({ createClient }) =>
      createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } }),
    );
    return clientPromise;
  };

  const rpc = async (fn, args) => {
    const sb = await client();
    const { data, error } = await sb.rpc(fn, args);
    if (error) {
      const known = Object.keys(ERRORS).find((code) => error.message?.includes(code));
      if (known === 'GROUP_CODE_WRONG') setGroupCode('');
      throw new StoreError(known || 'NETWORK');
    }
    return data;
  };

  const status = (result) => {
    if (result in ERRORS) throw new StoreError(result);
    return result;
  };

  // Open pages learn about changes through a Realtime broadcast on the game's channel,
  // sent by whoever saved, and then reload the game with the group code.
  const channels = new Map();

  const getGame = async (id) => {
    const rows = await rpc('get_game', { p_code: groupCode(), p_id: id });
    if (!rows?.length) throw new StoreError('GAME_NOT_FOUND');
    return rows[0];
  };

  return {
    listGames: () => rpc('list_games', { p_code: groupCode() }),
    getGame,
    checkGroupCode: (code) => rpc('check_group_code', { p_code: code }),
    subscribe(id, onChange) {
      let closed = false;
      let channel;
      const reload = () =>
        getGame(id).then(
          (row) => !closed && onChange(row),
          (e) => !closed && e.code === 'GAME_NOT_FOUND' && onChange(null),
        );
      const onVisible = () => document.visibilityState === 'visible' && reload();
      document.addEventListener('visibilitychange', onVisible);
      client().then((sb) => {
        if (closed) return;
        let connectedBefore = false;
        channel = sb
          .channel(`game-${id}`, { config: { broadcast: { self: false } } })
          .on('broadcast', { event: 'changed' }, ({ payload }) => (payload?.deleted ? onChange(null) : reload()))
          .subscribe((status) => {
            // After a dropped connection comes back, catch up on anything missed.
            if (status === 'SUBSCRIBED') {
              if (connectedBefore) reload();
              connectedBefore = true;
            }
          });
        channels.set(id, channel);
      });
      return () => {
        closed = true;
        document.removeEventListener('visibilitychange', onVisible);
        channels.delete(id);
        if (channel) client().then((sb) => sb.removeChannel(channel));
      };
    },
    notify(id, payload = {}) {
      channels.get(id)?.send({ type: 'broadcast', event: 'changed', payload });
    },
    createGame: (title, pin, data) =>
      rpc('create_game', { p_code: groupCode(), p_title: title, p_pin: pin, p_data: data }),
    checkPin: async (id, pin) => status(await rpc('check_pin', { p_id: id, p_pin: pin })),
    async updateGame(id, pin, version, title, data) {
      const result = await rpc('update_game', { p_id: id, p_pin: pin, p_version: version, p_title: title, p_data: data });
      return Number(status(result));
    },
    deleteGame: async (id, pin) => status(await rpc('delete_game', { p_id: id, p_pin: pin })),
  };
}

// ---------- Demo: this browser only ----------

function demoStore() {
  const KEY = 'bingo-demo-games';
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('bingo-demo') : null;
  const listeners = new Set();
  const load = () => JSON.parse(localStorage.getItem(KEY) || '{}');
  const save = (all, changedId) => {
    localStorage.setItem(KEY, JSON.stringify(all));
    channel?.postMessage(changedId);
    listeners.forEach((fn) => fn(changedId));
  };
  channel?.addEventListener('message', (e) => listeners.forEach((fn) => fn(e.data)));
  const publicRow = ({ pin, ...row }) => row;
  const newId = () =>
    globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const verify = (all, id, pin) => {
    if (!all[id]) throw new StoreError('GAME_NOT_FOUND');
    if (all[id].pin !== pin) throw new StoreError('PIN_WRONG');
  };

  return {
    async listGames() {
      return Object.values(load())
        .map(publicRow)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    },
    async getGame(id) {
      const row = load()[id];
      if (!row) throw new StoreError('GAME_NOT_FOUND');
      return publicRow(row);
    },
    subscribe(id, onChange) {
      const fn = (changedId) => {
        if (changedId !== id) return;
        const row = load()[id];
        onChange(row ? publicRow(row) : null);
      };
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    notify() {},
    async checkGroupCode() {
      return 'OK';
    },
    async createGame(title, pin, data) {
      if (!pin || pin.length < 4) throw new StoreError('PIN_TOO_SHORT');
      const all = load();
      const id = newId();
      const now = new Date().toISOString();
      all[id] = { id, title: title || 'เกมบิงโก', data, version: 1, created_at: now, updated_at: now, pin };
      save(all, id);
      return id;
    },
    async checkPin(id, pin) {
      verify(load(), id, pin);
      return 'OK';
    },
    async updateGame(id, pin, version, title, data) {
      const all = load();
      verify(all, id, pin);
      if (all[id].version !== version) throw new StoreError('VERSION_CONFLICT');
      all[id] = { ...all[id], title: title || all[id].title, data, version: version + 1, updated_at: new Date().toISOString() };
      save(all, id);
      return version + 1;
    },
    async deleteGame(id, pin) {
      const all = load();
      verify(all, id, pin);
      delete all[id];
      save(all, id);
      return 'OK';
    },
  };
}

export const store = isDemo ? demoStore() : supabaseStore();
