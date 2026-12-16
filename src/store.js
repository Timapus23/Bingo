// Where games are kept: Supabase when configured, otherwise this browser (demo mode).
// Both backends offer the same functions, and errors carry one of the codes below.
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config.js';

export const ERRORS = {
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
      throw new StoreError(known || 'NETWORK');
    }
    return data;
  };

  const status = (result) => {
    if (result in ERRORS) throw new StoreError(result);
    return result;
  };

  return {
    async listGames() {
      const sb = await client();
      const { data, error } = await sb
        .from('games')
        .select('id,title,data,version,created_at,updated_at')
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) throw new StoreError('NETWORK');
      return data;
    },
    async getGame(id) {
      const sb = await client();
      const { data, error } = await sb.from('games').select('*').eq('id', id).maybeSingle();
      if (error) throw new StoreError('NETWORK');
      if (!data) throw new StoreError('GAME_NOT_FOUND');
      return data;
    },
    subscribe(id, onChange) {
      let channel;
      let closed = false;
      client().then((sb) => {
        if (closed) return;
        channel = sb
          .channel(`game-${id}`)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'games', filter: `id=eq.${id}` }, (payload) =>
            onChange(payload.eventType === 'DELETE' ? null : payload.new),
          )
          .subscribe();
      });
      return () => {
        closed = true;
        if (channel) client().then((sb) => sb.removeChannel(channel));
      };
    },
    createGame: (title, pin, data) => rpc('create_game', { p_title: title, p_pin: pin, p_data: data }),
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
