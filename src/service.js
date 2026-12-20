import { DEFAULT_JUDGMENT, diceLine, roll2d6, hashText, stripBlocks, injectJudgment, lastUserTurn } from './core.js';

// 드라마투르그 · 백엔드 서비스. 저장은 확장 사용자별 저장소(userStorage)만 쓴다.
//   settings.json      { judgment: string|null, exclude: { [presetId]: string[] } }
//   chats/<chatId>.json { enabled: boolean }
//   dice/<chatId>.json  { [userMessageId]: { hash, rolls: [{ d1, d2, at }] } }
const ID_RE = /^[\w-]{1,128}$/;
const validId = (v) => typeof v === 'string' && ID_RE.test(v);
const MAX_DICE = 400;
const MAX_ROLLS = 20;

export function createService(api) {
  const readJson = async (path, user, fallback) => {
    try {
      if (!(await api.userStorage.exists(path, user))) return fallback;
      return await api.userStorage.getJson(path, { userId: user, fallback });
    } catch { return fallback; }
  };
  const writeJson = (path, value, user) => api.userStorage.setJson(path, value, { userId: user, indent: 2 });

  // 매크로 처리 단계는 자주 불리므로 사용자별로 켜진 채팅·제외 블록 id를 메모리에 둔다.
  const cache = new Map(); // user → { settings, enabled: Map<chatId, boolean> }
  const userCache = async (user) => {
    let c = cache.get(user);
    if (!c) {
      const settings = await readJson('settings.json', user, {});
      c = { settings: cleanSettings(settings), enabled: new Map() };
      cache.set(user, c);
    }
    return c;
  };
  const excludedIds = (c) => new Set(Object.values(c.settings.exclude).flat());

  async function isEnabled(chatId, user) {
    const c = await userCache(user);
    if (c.enabled.has(chatId)) return c.enabled.get(chatId);
    const rec = await readJson(`chats/${chatId}.json`, user, {});
    const on = rec?.enabled === true;
    c.enabled.set(chatId, on);
    return on;
  }

  async function saveSettings(user, patch) {
    const c = await userCache(user);
    c.settings = cleanSettings({ ...c.settings, ...patch });
    await writeJson('settings.json', c.settings, user);
    return c.settings;
  }

  // 주사위 기록 ---------------------------------------------------------------
  const rand = () => {
    try {
      const a = new Uint32Array(1);
      globalThis.crypto.getRandomValues(a);
      return a[0] / 4294967296;
    } catch { return Math.random(); }
  };
  const readDice = (chatId, user) => readJson(`dice/${chatId}.json`, user, {});
  async function writeDice(chatId, map, user) {
    const keys = Object.keys(map);
    if (keys.length > MAX_DICE) {
      keys.sort((a, b) => lastAt(map[a]) - lastAt(map[b]));
      for (const k of keys.slice(0, keys.length - MAX_DICE)) delete map[k];
    }
    await writeJson(`dice/${chatId}.json`, map, user);
  }
  const lastAt = (r) => r?.rolls?.[r.rolls.length - 1]?.at || 0;
  // 회차 번호: 오래된 기록이 잘려도 번호는 이어진다.
  const nextN = (rolls) => (rolls || []).reduce((m, r, i) => Math.max(m, r.n || i + 1), 0) + 1;

  // 이번 생성에 쓸 주사위. 입력이 같으면(스와이프·다시 생성) 같은 주사위.
  async function diceFor(chatId, turn, gen, user, dry) {
    const map = await readDice(chatId, user);
    const rec = map[turn.id];
    const hash = hashText(turn.content);
    const current = rec?.rolls?.length ? rec.rolls[rec.rolls.length - 1] : null;
    if (gen === 'continue') return current;
    if (current && rec.hash === hash) return current;
    const keep = rec?.hash === hash ? rec.rolls : [];
    const r = { ...roll2d6(rand), at: Date.now(), n: nextN(keep), by: 'input' };
    if (dry) return r;
    map[turn.id] = { hash, rolls: [...keep, r].slice(-MAX_ROLLS) };
    await writeDice(chatId, map, user);
    return r;
  }

  // 인터셉터 -----------------------------------------------------------------
  async function intercept(messages, context) {
    try {
      const chatId = context?.chatId;
      const user = context?.userId;
      const gen = context?.generationType;
      if (!validId(chatId) || typeof user !== 'string' || !user) return messages;
      if (gen === 'quiet' || gen === 'impersonate') return messages;
      if (!(await isEnabled(chatId, user))) return messages;
      const c = await userCache(user);
      let list = Array.isArray(messages) ? messages : [];

      // 블록 제외(매크로가 없는 블록): 지금 프리셋의 고른 블록 글을 뺀다.
      const presetId = context.presetId;
      const ids = presetId ? c.settings.exclude[presetId] || [] : [];
      if (ids.length && api.presets?.blocks?.get) {
        const texts = [];
        for (const id of ids) {
          try {
            const b = await api.presets.blocks.get(presetId, id, user);
            if (b && typeof b.content === 'string' && !b.content.includes('{{')) texts.push(b.content);
          } catch {}
        }
        list = stripBlocks(list, texts).messages;
      }

      const turn = lastUserTurn(list);
      if (!turn) return list;
      const d = await diceFor(chatId, turn, gen, user, context.isDryRun === true);
      if (!d) return list;
      const text = `${c.settings.judgment || DEFAULT_JUDGMENT}\n\n${diceLine(d.d1, d.d2)}`;
      const { messages: out, at } = injectJudgment(list, text);
      return { messages: out, breakdown: at >= 0 ? [{ messageIndex: at, name: '드라마투르그 · 판정' }] : [] };
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      try { api.log?.warn?.(`드라마투르그: 판정을 넣지 못했습니다 — ${error?.message || error}`); } catch {}
      return messages;
    }
  }

  // 매크로 처리 단계: 고른 블록(매크로가 든 것)을 원문 단계에서 비운다. 블록 id로 찾는다.
  async function macro(ctx) {
    try {
      if (ctx?.phase !== 'prompt') return;
      const id = ctx.env?.promptBlock?.id;
      const chatId = ctx.env?.chat?.id;
      const user = ctx.userId;
      if (!id || !validId(chatId) || typeof user !== 'string' || !user) return;
      const c = await userCache(user);
      if (!excludedIds(c).has(id)) return;
      if (!(await isEnabled(chatId, user))) return;
      return { text: '', volatile: true };
    } catch { return; }
  }

  // 화면 요청 ----------------------------------------------------------------
  async function run(payload, user) {
    const chatId = payload.chatId;
    switch (payload.type) {
      case 'load': {
        const c = await userCache(user);
        const out = { judgment: c.settings.judgment, defaultJudgment: DEFAULT_JUDGMENT, enabled: false, preset: null, blocks: [], excluded: [] };
        if (!validId(chatId)) return out;
        out.enabled = await isEnabled(chatId, user);
        try {
          const active = await api.presets.getActive(chatId, user);
          const pid = active?.preset_id || null;
          if (pid) {
            const blocks = await api.presets.blocks.list(pid, user);
            const preset = await api.presets.get(pid, user).catch(() => null);
            out.preset = { id: pid, name: preset?.name || '' };
            out.blocks = (blocks || []).filter((b) => b.marker !== 'category' && !b.marker).map((b) => ({
              id: b.id, name: b.name, enabled: b.enabled, macro: String(b.content || '').includes('{{'), size: String(b.content || '').length,
            }));
            out.excluded = c.settings.exclude[pid] || [];
          }
        } catch (e) { out.presetError = e?.message || String(e); }
        return out;
      }
      case 'setEnabled': {
        if (!validId(chatId)) throw new Error('채팅이 없습니다');
        const on = payload.enabled === true;
        await writeJson(`chats/${chatId}.json`, { enabled: on }, user);
        (await userCache(user)).enabled.set(chatId, on);
        return { enabled: on };
      }
      case 'setExclude': {
        const pid = payload.presetId;
        if (!validId(pid)) throw new Error('프리셋이 없습니다');
        const c = await userCache(user);
        const exclude = { ...c.settings.exclude, [pid]: (payload.blockIds || []).filter(validId) };
        await saveSettings(user, { exclude });
        return { excluded: exclude[pid] };
      }
      case 'setJudgment': {
        const raw = typeof payload.judgment === 'string' ? payload.judgment.replace(/\r\n/g, '\n').trim() : '';
        // 기본값과 같으면 「기본」으로 저장한다. 그래야 기본 판정식이 바뀌면 따라간다.
        const text = raw && raw !== DEFAULT_JUDGMENT.trim() ? raw : null;
        const s = await saveSettings(user, { judgment: text });
        return { judgment: s.judgment };
      }
      case 'dice': {
        // 칩: 응답 메시지 바로 앞 사용자 메시지의 주사위 기록
        if (!validId(chatId) || !validId(payload.messageId)) throw new Error('메시지가 없습니다');
        const userId = await precedingUser(chatId, payload.messageId);
        const map = await readDice(chatId, user);
        return { userMessageId: userId, rolls: userId ? map[userId]?.rolls || [] : [] };
      }
      case 'reroll': {
        if (!validId(chatId) || !validId(payload.messageId)) throw new Error('메시지가 없습니다');
        const userId = await precedingUser(chatId, payload.messageId);
        if (!userId) throw new Error('앞의 사용자 메시지를 찾지 못했습니다');
        const map = await readDice(chatId, user);
        const rec = map[userId] || { hash: '', rolls: [] };
        rec.rolls = [...rec.rolls, { ...roll2d6(rand), at: Date.now(), n: nextN(rec.rolls), by: 'reroll' }].slice(-MAX_ROLLS);
        map[userId] = rec;
        await writeDice(chatId, map, user);
        return { userMessageId: userId, rolls: rec.rolls };
      }
      default:
        throw new Error(`모르는 요청: ${payload.type}`);
    }
  }

  async function precedingUser(chatId, messageId) {
    let list = null;
    try { list = await api.chat.getMessages(chatId, { light: true, includeExtra: false }); } catch {}
    if (!Array.isArray(list)) list = await api.chat.getMessages(chatId);
    const idx = (list || []).findIndex((m) => m.id === messageId);
    for (let i = idx - 1; i >= 0; i--) if (list[i].is_user === true) return list[i].id;
    return null;
  }

  async function forgetChat(chatId, user) {
    for (const p of [`chats/${chatId}.json`, `dice/${chatId}.json`]) {
      try { if (await api.userStorage.exists(p, user)) await api.userStorage.delete(p, user); } catch {}
    }
    cache.get(user)?.enabled.delete(chatId);
  }

  return { intercept, macro, run, forgetChat };
}

function cleanSettings(s) {
  const exclude = {};
  for (const [k, v] of Object.entries(s?.exclude || {})) if (Array.isArray(v)) exclude[k] = v.filter((x) => typeof x === 'string');
  return { judgment: typeof s?.judgment === 'string' && s.judgment.trim() ? s.judgment : null, exclude };
}
