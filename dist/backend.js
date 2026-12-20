// 드라마투르그 · 순수 함수(백엔드·화면·시험이 같이 쓴다). 루미버스 API를 부르지 않는다.

export const TIERS = { 쉬움: 2, 보통: 1, 어려움: 0, 극한: -1 };
export const EDGE_MAX = 3;
export const MOD_MIN = -3;
export const MOD_MAX = 3;
export const RESULTS = ['실패', '부분', '성공'];

// 판정식 기본값(영문, 값은 한국어). 확장 설정에서 사용자가 고칠 수 있다.
export const DEFAULT_JUDGMENT = `# Judgment (dramaturg)
Dice: use the two dice in this turn's <dice>. If no roll is needed, ignore them.
Roll only when the outcome is uncertain and either way moves the story. Dialogue, certain actions and actions without risk are not rolled.
Impossible under the world's rules: no roll, the attempt simply cannot happen (시도 불가).

Difficulty (added to the sum of the two dice)
- 쉬움 +2: little resistance; time and tools are available
- 보통 +1: ordinary resistance; a wary opponent, a locked door, one bad condition
- 어려움 0: a skilled opponent, time pressure, several bad conditions
- 극한 -1: overwhelming scale or numbers; close to impossible

Edges / snags: +1 / -1 each, at most 3 each. Only what really exists in the scene: preparation, information, terrain, gear, numbers, the opponent's state. Never count one cause twice.
Clamp the total modifier (difficulty + edges - snags) to -3..+3.

Result
- 10+ 성공: it goes as intended.
- 7-9 부분: it works, but with a cost, risk or hard choice (time, resources, incomplete information, exposure, a conditional deal, a hard choice; only what fits the scene).
- 6- 실패: the action does not happen, and the failure moves the situation (a new threat, a counterattack, an unwelcome fact, a lost chance, things getting worse, an unexpected intervention; only what fits the scene).
- Never decide the user's character's feelings or choices through the result.

Record each roll once, where the action resolves, as a pair tag:
<check act="short action" roll="d1,d2" tier="보통" edge="지형" snag="" result="성공"></check>
English attribute names, values in Korean; separate several edges or snags with ·; never put ">" inside a value.`;

export const diceLine = (d1, d2) => `<dice d1="${d1}" d2="${d2}" />`;

// 2d6 한 번. rand()는 0 이상 1 미만.
export function roll2d6(rand = Math.random) {
  const die = () => Math.min(6, Math.floor(rand() * 6) + 1);
  return { d1: die(), d2: die() };
}

// 입력이 바뀌었는지 볼 짧은 해시(FNV-1a 32비트).
export function hashText(text) {
  let h = 0x811c9dc5;
  const s = String(text ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

// 따옴표를 구분해 태그 속성을 읽는다. 값 속 ">"도 읽는다. 속성 이름은 영문·숫자·_·-·:.
export function parseTag(fullMatch, tagName) {
  const s = String(fullMatch || '');
  const open = new RegExp(`^\\s*<${tagName}\\b`, 'i').exec(s);
  if (!open) return null;
  let i = open[0].length;
  const attrs = {};
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (s[i] === '>' || (s[i] === '/' && s[i + 1] === '>')) break;
    const name = /^[A-Za-z_:][\w:.-]*/.exec(s.slice(i));
    if (!name) { i++; continue; }
    i += name[0].length;
    while (i < s.length && /\s/.test(s[i])) i++;
    if (s[i] !== '=') { attrs[name[0]] = ''; continue; }
    i++;
    while (i < s.length && /\s/.test(s[i])) i++;
    const q = s[i];
    let value = '';
    if (q === '"' || q === "'") {
      const end = s.indexOf(q, i + 1);
      value = end < 0 ? s.slice(i + 1) : s.slice(i + 1, end);
      i = end < 0 ? s.length : end + 1;
    } else {
      const m = /^[^\s>]*/.exec(s.slice(i));
      value = m[0];
      i += value.length;
    }
    attrs[name[0]] = decodeEntities(value);
  }
  return attrs;
}

function decodeEntities(v) {
  return v.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

// "지형·장비" / "지형, 장비" → 개수(최대 3)
export function countList(v) {
  const items = String(v || '').split(/[·,、\/]|\s+및\s+/).map((x) => x.trim()).filter(Boolean);
  return items;
}

export function normalizeResult(v) {
  const s = String(v || '').trim();
  if (/^(성공|success)/i.test(s)) return '성공';
  if (/^(부분|partial)/i.test(s)) return '부분';
  if (/^(실패|fail|miss)/i.test(s)) return '실패';
  return '';
}

export function parseRoll(v) {
  const m = /^\s*([1-6])\s*[,+\s]\s*([1-6])\s*$/.exec(String(v || ''));
  return m ? { d1: Number(m[1]), d2: Number(m[2]) } : null;
}

// 엔진 판정. tier가 없거나 모르는 값이면 null(계산 불가).
export function judge({ d1, d2, tier, edge, snag }) {
  if (!(tier in TIERS)) return null;
  const edges = countList(edge).slice(0, EDGE_MAX);
  const snags = countList(snag).slice(0, EDGE_MAX);
  const raw = TIERS[tier] + edges.length - snags.length;
  const mod = Math.max(MOD_MIN, Math.min(MOD_MAX, raw));
  const total = d1 + d2 + mod;
  const result = total >= 10 ? '성공' : total >= 7 ? '부분' : '실패';
  return { mod, raw, total, result, edges, snags, clamped: raw !== mod };
}

// 판정 칩 내용. rolls: 그 사용자 메시지에 굴린 주사위 기록(오래된 것 → 최신).
export function chipModel(attrs, rolls) {
  const list = Array.isArray(rolls) ? rolls : [];
  const claimed = parseRoll(attrs.roll);
  let used = null;
  let note = '';
  if (claimed) {
    used = [...list].reverse().find((r) => r.d1 === claimed.d1 && r.d2 === claimed.d2)
      || [...list].reverse().find((r) => r.d1 === claimed.d2 && r.d2 === claimed.d1) || null;
    if (!used) note = list.length ? '응답이 적은 주사위가 엔진 기록에 없음' : '엔진 주사위 기록 없음';
  } else if (list.length) {
    used = list[list.length - 1];
    note = '응답에 주사위 표기가 없어 최신 주사위로 계산';
  } else {
    note = '엔진 주사위 기록 없음';
  }
  const tier = String(attrs.tier || '').trim();
  const modelResult = normalizeResult(attrs.result);
  const calc = used ? judge({ d1: used.d1, d2: used.d2, tier, edge: attrs.edge, snag: attrs.snag }) : null;
  if (used && !calc) note = note || `난이도 「${tier || '없음'}」를 읽지 못함`;
  const mismatch = !!(calc && modelResult && calc.result !== modelResult);
  // 회차: 이 입력에서 엔진이 굴린 몇 번째 주사위인지. 다시 굴리면 늘어난다.
  const round = used ? used.n || list.lastIndexOf(used) + 1 : 0;
  const rounds = list.reduce((m, r, i) => Math.max(m, r.n || i + 1), 0);
  return {
    act: String(attrs.act || '').trim(),
    tier,
    dice: used ? [used.d1, used.d2] : null,
    round,
    rounds,
    rerolled: used?.by === 'reroll' || round > 1,
    calc,
    modelResult,
    result: calc ? calc.result : modelResult,
    mismatch,
    note,
  };
}

// 프롬프트에서 고른 블록 글을 뺀다(매크로가 없는 블록용). 대화 기록 메시지는 건드리지 않는다.
export function stripBlocks(messages, texts) {
  const needles = (texts || []).map((t) => String(t || '').trim()).filter((t) => t.length >= 8);
  if (!needles.length) return { messages, removed: 0 };
  let removed = 0;
  const out = [];
  for (const m of messages) {
    if (!m || m.__isChatHistory === true || typeof m.content !== 'string') { out.push(m); continue; }
    let c = m.content;
    for (const n of needles) {
      if (c.includes(n)) { c = c.split(n).join(''); removed++; }
    }
    if (c === m.content) { out.push(m); continue; }
    c = c.replace(/\n{3,}/g, '\n\n').trim();
    if (c) out.push({ ...m, content: c });
  }
  return { messages: out, removed };
}

// 판정 글 + 주사위를 마지막 대화 기록 메시지 바로 앞에 넣는다.
export function injectJudgment(messages, text) {
  if (!text) return { messages, at: -1 };
  const out = messages.slice();
  let at = -1;
  for (let i = out.length - 1; i >= 0; i--) if (out[i]?.__isChatHistory === true) { at = i; break; }
  if (at < 0) at = out.length;
  out.splice(at, 0, { role: 'system', content: text });
  return { messages: out, at };
}

// 이번 생성의 대상 사용자 메시지(대화 기록 중 마지막 user).
export function lastUserTurn(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.__isChatHistory === true && m.role === 'user' && typeof m.sourceMessageId === 'string' && m.sourceMessageId) {
      const content = typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.map((p) => p?.text || '').join('') : '';
      return { id: m.sourceMessageId, content };
    }
  }
  return null;
}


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


export function start(api) {
  const service = createService(api);
  // priority 70: 기본(100)보다 먼저 돈다.
  const offInterceptor = api.registerInterceptor((messages, context) => service.intercept(messages, context), { priority: 70, required: false });
  // 블록 제외(매크로가 든 블록): 매크로를 풀기 전 단계에서 블록 id로 찾아 비운다.
  try { api.registerMacroInterceptor?.((ctx) => service.macro(ctx), 50); } catch (e) { api.log?.warn?.(`드라마투르그: 매크로 단계 등록 실패 — ${e?.message || e}`); }
  const offMessage = api.onFrontendMessage(async (payload, userId, frontendSessionId) => {
    if (typeof userId !== 'string' || !userId) return;
    if (!payload || typeof payload.requestId !== 'string') return;
    let reply;
    try {
      reply = { ok: true, ...(await service.run(payload, userId)) };
    } catch (error) {
      reply = { ok: false, error: error?.message || String(error) };
    }
    api.sendToFrontend({ ...reply, requestId: payload.requestId }, userId, frontendSessionId ? { frontendSessionId } : undefined);
  });
  let offDeleted = null;
  try {
    offDeleted = api.on?.('CHAT_DELETED', (payload, userId) => {
      const id = payload?.id || payload?.chatId;
      const user = typeof userId === 'string' && userId ? userId : payload?.userId;
      if (id && user) service.forgetChat(id, user);
    }) || null;
  } catch {}
  api.log?.info?.('드라마투르그 준비됨');
  return () => { offMessage?.(); offInterceptor?.(); try { offDeleted?.(); } catch {} };
}
if (typeof spindle !== 'undefined') start(spindle);
