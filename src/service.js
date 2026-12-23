import { DEFAULT_JUDGMENT, diceLine, roll2d6, hashText, stripBlocks, injectJudgment, lastUserTurn, TAG_NAME_RE, propsFromCode, formatLine, usesBody, componentPrompt, trimLedgers, proseLength, normLength, lengthPrompt, lastAssistantText, normRead, foldState, stateMeta, normStance, effectiveStance, stancePrompt, VIEWERS_TAG, normViewers, viewersDue, viewersPrompt, parseViewers } from './core.js';
import { createStudio } from './studio-service.js';
import { createStory } from './story-service.js';
import { normStory, LORE_TAG } from './story.js';
import { notePrompt, NOTE_MAX } from './studio.js';

// 드라마투르그 · 백엔드 서비스. 저장은 확장 사용자별 저장소(userStorage)만 쓴다.
//   settings.json      { judgment: string|null, exclude: { [presetId]: string[] }, files: FileMeta[], ledgerKeep: number, sets: id[], jsx: id[] }
//   sets/<id>.json      묶음 { id, name, header, components: [{ id, tag, kind, source, code, jsxId, formatLine, enabled }], guides: [{ id, name, text, enabled }] }
//   jsx/<id>.json       JSX 보관함 { id, name, tag, code }  (묶음의 컴포넌트가 source:'link'로 불러 씀)
//   chats/<chatId>.json { judgment: boolean, sets: id[], length: {min,max}|null }   (판정 사용, 이 채팅에서 쓰는 묶음들, 응답 분량)
//   files/<name>        첨부 파일 원본(이미지·JSON 등)
//   dice/<chatId>.json  { [userMessageId]: { hash, rolls: [{ d1, d2, at }] } }
const ID_RE = /^[\w-]{1,128}$/;
const validId = (v) => typeof v === 'string' && ID_RE.test(v);
const MAX_DICE = 400;
const MAX_ROLLS = 20;
const MAX_FILE = 4 * 1024 * 1024;
const FILE_NAME_RE = /^[^\\/:*?"<>|\u0000-\u001f]{1,80}$/;
const MAX_CODE = 200000;
const MAX_GUIDE = 20000;
const MAX_SETS = 50;
const MAX_JSX = 100;
const MAX_ITEMS = 20; // 묶음 하나의 컴포넌트·지침 수
const MAX_NAME = 60;
const MAX_EXAMPLES = 50000; // 예시 호출(화면 미리 보기용, 프롬프트에 안 들어감)
const RESERVED_TAG = /^(check|dice|lore|viewers)$/i;
// 태그 이름 = 코드의 함수 이름이라 -는 쓸 수 없다. 저장할 때만 막는다(예전에 저장한 것은 그대로 읽는다).
function checkTag(tag, where = '') {
  if (!TAG_NAME_RE.test(tag) || tag.includes('-')) throw new Error(`${where}태그 이름은 영문으로 시작하고 영문·숫자·_만 씁니다(40자까지). 코드의 함수 이름과 같아야 합니다.`);
  if (RESERVED_TAG.test(tag)) throw new Error(`${where}「${tag}」는 드라마투르그가 쓰는 이름입니다. 다른 이름을 써 주세요.`);
}

export function createService(api) {
  const studio = createStudio(api, { tuneTargets, tuneWrite, onSaved: (chatId, saved, kind, user) => story.onStudioSaved(chatId, saved, kind, user) });
  const story = createStory(api, {
    getStory: async (chatId, user) => (await chatRec(chatId, user)).story,
    putStory: async (chatId, user, st) => { await saveChatRec(chatId, user, { story: normStory(st) }); },
    // 연결: 작업실에 정한 연결 → 없으면 이 채팅에 고정한 연결 → 없으면 앱 기본.
    callModel: async (messages, user, maxTokens = 3000, chatId = '') => {
      const st = await readJson('studio/settings.json', user, {});
      const req = { type: 'quiet', messages, parameters: { max_tokens: maxTokens, temperature: 0.3 }, userId: user };
      let conn = String(st?.connectionId || '');
      if (!conn && chatId) conn = String((await api.chats.get(chatId, user).catch(() => null))?.metadata?.connection_profile_id || '');
      if (conn) req.connection_id = conn;
      const r = await api.generate.quiet(req);
      const text = typeof r === 'string' ? r : r?.content ?? '';
      if (!String(text).trim()) throw new Error('모델 응답이 비었습니다.');
      return String(text);
    },
  });
  const readJson = async (path, user, fallback) => {
    try {
      if (!(await api.userStorage.exists(path, user))) return fallback;
      return await api.userStorage.getJson(path, { userId: user, fallback });
    } catch { return fallback; }
  };
  const writeJson = (path, value, user) => api.userStorage.setJson(path, value, { userId: user, indent: 2 });

  // 매크로 처리 단계는 자주 불리므로 사용자별로 켜진 채팅·제외 블록 id를 메모리에 둔다.
  const cache = new Map(); // user → { settings, enabled: Map<chatId, rec>, sets: Map, jsx: Map }
  const userCache = async (user) => {
    let c = cache.get(user);
    if (!c) {
      const settings = cleanSettings(await readJson('settings.json', user, {}));
      const sets = new Map();
      const jsx = new Map();
      for (const id of settings.jsx) { const j = cleanJsx(await readJson(`jsx/${id}.json`, user, null)); if (j && j.id === id) jsx.set(id, j); }
      for (const id of settings.sets) { const x = cleanSet(await readJson(`sets/${id}.json`, user, null)); if (x && x.id === id) sets.set(id, x); }
      settings.sets = settings.sets.filter((id) => sets.has(id));
      settings.jsx = settings.jsx.filter((id) => jsx.has(id));
      c = { settings, enabled: new Map(), sets, jsx };
      cache.set(user, c);
    }
    return c;
  };
  const newId = (p) => `${p}${Date.now().toString(36)}${Math.floor(rand() * 1e8).toString(36)}`;

  // 묶음의 컴포넌트를 실제 코드·태그·형식 줄로 푼다(연결된 JSX는 보관함에서).
  function resolveComp(c, comp) {
    let code = comp.code, tag = comp.tag, at = comp.updatedAt || 0, broken = false, libExamples = '';
    if (comp.source === 'link') {
      const j = c.jsx.get(comp.jsxId);
      if (j) { code = j.code; tag = j.tag; at = Math.max(at, j.updatedAt || 0); libExamples = j.examples || ''; } else broken = true;
    }
    const auto = TAG_NAME_RE.test(tag) ? formatLine(tag, propsFromCode(code), usesBody(code)) : '';
    return { id: comp.id, tag, kind: comp.kind, enabled: comp.enabled, source: comp.source, jsxId: comp.jsxId, code, updatedAt: at, broken, autoFormat: auto, rawFormat: comp.formatLine, formatLine: comp.formatLine || auto, rawExamples: comp.examples || '', examples: comp.examples || libExamples };
  }
  const resolveSet = (c, set) => ({ ...set, components: set.components.map((x) => resolveComp(c, x)) });
  const orderedSets = (c) => c.settings.sets.map((id) => c.sets.get(id)).filter(Boolean);
  const excludedIds = (c) => new Set(Object.values(c.settings.exclude).flat());

  // 연출 메모: once = 다음 응답 1회(같은 사용자 입력의 다시 생성까지), keep = 끌 때까지
  function normNotes(n) {
    const once = n?.once && String(n.once.text || '').trim() ? { text: String(n.once.text).slice(0, NOTE_MAX), turn: typeof n.once.turn === 'string' ? n.once.turn : null, at: Number(n.once.at) || Date.now() } : null;
    const keep = (Array.isArray(n?.keep) ? n.keep : []).filter((x) => validId(x?.id) && String(x?.text || '').trim()).slice(0, 10)
      .map((x) => ({ id: x.id, text: String(x.text).slice(0, NOTE_MAX), on: x.on !== false, at: Number(x.at) || Date.now() }));
    return { once, keep };
  }
  async function chatRec(chatId, user) {
    const c = await userCache(user);
    if (c.enabled.has(chatId)) return c.enabled.get(chatId);
    const raw = await readJson(`chats/${chatId}.json`, user, {});
    // 0.1의 { enabled }는 판정 사용으로 옮긴다.
    const rec = {
      judgment: typeof raw?.judgment === 'boolean' ? raw.judgment : raw?.enabled === true,
      sets: Array.isArray(raw?.sets) ? raw.sets.filter(validId) : [],
      length: normLength(raw?.length),
      notes: normNotes(raw?.notes),
      stance: normStance(raw?.stance, raw?.agency),
      viewers: normViewers(raw?.viewers),
      story: normStory(raw?.story),
    };
    c.enabled.set(chatId, rec);
    return rec;
  }
  const judgmentOn = async (chatId, user) => (await chatRec(chatId, user)).judgment;
  async function saveChatRec(chatId, user, patch) {
    const rec = { ...(await chatRec(chatId, user)), ...patch };
    await writeJson(`chats/${chatId}.json`, rec, user);
    (await userCache(user)).enabled.set(chatId, rec);
    return rec;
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

  // 상태 읽기 → 채팅 메타데이터 dramaturg -------------------------------------
  // 이 채팅에서 쓰는 묶음 중 상태 읽기가 있는 첫 묶음을 따른다. 다른 확장이 읽는다.
  const chatRead = (c, rec) => rec.sets.map((id) => c.sets.get(id)).find((x) => x?.read)?.read || null;
  const metaSig = new Map(); // chatId → 마지막으로 쓴 값(같으면 다시 안 씀)
  async function syncMeta(chatId, user, msgs = null) {
    if (!api.chats?.get || !api.chats?.update) return null;
    const c = await userCache(user);
    const rec = await chatRec(chatId, user);
    const read = chatRead(c, rec);
    const chat = await api.chats.get(chatId, user);
    if (!chat) return null;
    const prev = chat.metadata?.dramaturg ?? null;
    let next = null;
    if (read) {
      let list = msgs;
      if (!list && api.chat?.getMessages) {
        try {
          const raw = await api.chat.getMessages(chatId);
          list = (Array.isArray(raw) ? raw : []).map((m) => ({ id: m.id, role: m.role || (m.is_user ? 'user' : 'assistant'), content: typeof m.content === 'string' ? m.content : '' }));
        } catch { list = []; }
      }
      const sameRead = prev && JSON.stringify(prev.read) === JSON.stringify(read);
      next = stateMeta(read, foldState(list || [], read), sameRead ? prev.cast : []);
    }
    const sig = JSON.stringify(next);
    if (sig === JSON.stringify(prev)) { metaSig.set(chatId, sig); return next; }
    const md = { ...(chat.metadata || {}) };
    if (next) md.dramaturg = next; else delete md.dramaturg;
    await api.chats.update(chatId, { metadata: md }, user);
    metaSig.set(chatId, sig);
    return next;
  }
  const historyAsChat = (list) => list.filter((m) => m?.__isChatHistory === true && (m.role === 'user' || m.role === 'assistant')).map((m) => ({
    id: typeof m.sourceMessageId === 'string' ? m.sourceMessageId : '',
    role: m.role,
    content: typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.map((p) => p?.text || '').join('') : '',
  }));

  // 연결 → 모델 이름(모델별 보정용). 1분 동안 기억한다.
  const connCache = new Map();
  async function connectionsOf(user) {
    const hit = connCache.get(user);
    if (hit && Date.now() - hit.at < 60000) return hit.list;
    let list = [];
    try { list = ((await api.connections?.list?.(user)) || []).map((x) => ({ id: x.id, name: x.name, model: String(x.model || ''), isDefault: !!x.is_default })); } catch {}
    connCache.set(user, { at: Date.now(), list });
    return list;
  }
  async function modelOf(connectionId, user) {
    const list = await connectionsOf(user);
    const x = list.find((k) => k.id === connectionId) || (!connectionId && list.find((k) => k.isDefault));
    return x?.model || '';
  }

  // 인터셉터 -----------------------------------------------------------------
  async function intercept(messages, context) {
    try {
      const chatId = context?.chatId;
      const user = context?.userId;
      const gen = context?.generationType;
      if (!validId(chatId) || typeof user !== 'string' || !user) return messages;
      if (gen === 'quiet' || gen === 'impersonate') return messages;
      const rec = await chatRec(chatId, user);
      const c = await userCache(user);
      const active = rec.sets.map((id) => c.sets.get(id)).filter(Boolean).map((x) => resolveSet(c, x));
      const hasNotes = !!rec.notes.once || rec.notes.keep.some((x) => x.on);
      const hasStance = Object.values(rec.stance).some((v) => v != null);
      // 지난 응답의 시청자 채팅은 끈 뒤에도 프롬프트에서 뺀다.
      const oldViewers = Array.isArray(messages) && messages.some((m) => m?.__isChatHistory === true && m.role === 'assistant' && typeof m.content === 'string' && /<viewers\b/i.test(m.content));
      const storyOn = rec.story?.on === true;
      if (!rec.judgment && !active.length && !rec.length && !hasNotes && !hasStance && !rec.viewers && !oldViewers && !storyOn) return messages;
      let list = Array.isArray(messages) ? messages : [];
      if (oldViewers) list = trimLedgers(list, [VIEWERS_TAG], 0);
      // 상태 읽기: 자르기 전 대화 기록으로 채팅 메타데이터를 맞춘다(뒤에 도는 다른 확장이 읽음).
      if (active.some((x) => x.read) && !context.isDryRun) {
        try { await syncMeta(chatId, user, historyAsChat(list)); } catch (e) { try { api.log?.warn?.(`드라마투르그: 상태를 쓰지 못했습니다 — ${e?.message || e}`); } catch {} }
      }

      // 블록 제외(매크로가 없는 블록): 판정을 쓸 때만, 지금 프리셋의 고른 블록 글을 뺀다.
      const presetId = context.presetId;
      const ids = rec.judgment && presetId ? c.settings.exclude[presetId] || [] : [];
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

      // 이 채팅의 묶음: 기록장 태그는 최근 n개 응답 것만 프롬프트에 남긴다.
      const enabledComps = active.flatMap((x) => x.components.filter((k) => k.enabled && !k.broken));
      const ledgerTags = [...new Set(enabledComps.filter((k) => k.kind !== 'card').map((k) => k.tag))];
      if (ledgerTags.length) list = trimLedgers(list, ledgerTags, c.settings.ledgerKeep);

      const breakdown = [];
      // 이야기 구성: 나레이터·출연진은 첫 대화 기록 앞에, 연결란 규칙은 끝쪽에. 지난 lore 태그는 마지막 것만 남긴다.
      let storyLink = '';
      if (storyOn) {
        list = trimLedgers(list, [LORE_TAG], 1);
        const parts = await story.promptParts(chatId, user);
        if (parts?.story) {
          let at = list.findIndex((m) => m?.__isChatHistory === true);
          if (at < 0) at = list.length;
          list = list.slice();
          list.splice(at, 0, { role: 'system', content: parts.story });
          breakdown.push({ messageIndex: at, name: '드라마투르그 · 이야기' });
        }
        storyLink = parts?.link || '';
      }
      const turn = rec.judgment ? lastUserTurn(list) : null;
      const d = turn ? await diceFor(chatId, turn, gen, user, context.isDryRun === true) : null;
      if (d) {
        const text = `${c.settings.judgment || DEFAULT_JUDGMENT}\n\n${diceLine(d.d1, d.d2)}`;
        const r = injectJudgment(list, text);
        list = r.messages;
        if (r.at >= 0) breakdown.push({ messageIndex: r.at, name: '드라마투르그 · 판정' });
      }
      const cmpText = componentPrompt(active.map((x) => ({
        name: x.name, header: x.header,
        components: x.components.filter((k) => k.enabled && !k.broken),
        guides: x.guides.filter((g) => g.enabled).map((g) => g.text),
      })));
      if (cmpText) {
        const r = injectJudgment(list, cmpText);
        list = r.messages;
        for (const b of breakdown) if (b.messageIndex >= r.at) b.messageIndex++;
        if (r.at >= 0) breakdown.push({ messageIndex: r.at, name: '드라마투르그 · 형식' });
      }
      if (storyLink) {
        const r = injectJudgment(list, storyLink);
        list = r.messages;
        for (const b of breakdown) if (b.messageIndex >= r.at) b.messageIndex++;
        if (r.at >= 0) breakdown.push({ messageIndex: r.at, name: '드라마투르그 · 연결' });
      }
      // 연출 메모: 1회 메모는 처음 쓰인 사용자 입력에 묶고, 새 입력이 오면 지운다(다시 생성·스와이프에는 남음).
      if (hasNotes) {
        const notes = rec.notes;
        let once = notes.once;
        const t = lastUserTurn(list);
        if (once && !context.isDryRun && t) {
          if (!once.turn) { once = { ...once, turn: t.id }; await saveChatRec(chatId, user, { notes: { ...notes, once } }); }
          else if (once.turn !== t.id) { once = null; await saveChatRec(chatId, user, { notes: { ...notes, once: null } }); }
        }
        const noteText = notePrompt([once?.text, ...notes.keep.filter((x) => x.on).map((x) => x.text)]);
        if (noteText) {
          const r = injectJudgment(list, noteText);
          list = r.messages;
          for (const b of breakdown) if (b.messageIndex >= r.at) b.messageIndex++;
          if (r.at >= 0) breakdown.push({ messageIndex: r.at, name: '드라마투르그 · 연출 메모' });
        }
      }
      // 응답 분량: 맨 마지막(사용자 입력 바로 앞)에. 직전 응답이 짧았으면 한 줄 더.
      if (rec.length) {
        const prev = lastAssistantText(list);
        const lenText = lengthPrompt(rec.length, prev == null ? null : proseLength(prev));
        const r = injectJudgment(list, lenText);
        list = r.messages;
        for (const b of breakdown) if (b.messageIndex >= r.at) b.messageIndex++;
        if (r.at >= 0) breakdown.push({ messageIndex: r.at, name: '드라마투르그 · 분량' });
      }
      // 시청자 채팅: n턴마다. 이어 쓰기에는 넣지 않는다.
      if (rec.viewers && gen !== 'continue' && viewersDue(list, rec.viewers.every)) {
        const r = injectJudgment(list, viewersPrompt());
        list = r.messages;
        for (const b of breakdown) if (b.messageIndex >= r.at) b.messageIndex++;
        if (r.at >= 0) breakdown.push({ messageIndex: r.at, name: '드라마투르그 · 시청자 채팅' });
      }
      // 연기 수위(사칭·세계·인물·유저 취급): 사용자 입력 바로 앞, 맨 마지막에. 세계·인물은 모델별 보정을 더한다.
      if (hasStance) {
        const model = await modelOf(context.connectionId, user);
        const st = effectiveStance(rec.stance, model ? c.settings.modelBias[model] : null);
        const r = injectJudgment(list, stancePrompt(st));
        list = r.messages;
        for (const b of breakdown) if (b.messageIndex >= r.at) b.messageIndex++;
        if (r.at >= 0) breakdown.push({ messageIndex: r.at, name: '드라마투르그 · 연기 수위' });
      }
      return breakdown.length ? { messages: list, breakdown } : list;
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
      if (!(await judgmentOn(chatId, user))) return;
      return { text: '', volatile: true };
    } catch { return; }
  }

  // 화면 요청 ----------------------------------------------------------------
  async function run(payload, user) {
    const chatId = payload.chatId;
    if (typeof payload.type === 'string' && payload.type.startsWith('story')) return story.run(payload, user);
    switch (payload.type) {
      case 'load': {
        const c = await userCache(user);
        const conns = await connectionsOf(user);
        const out = { judgment: c.settings.judgment, defaultJudgment: DEFAULT_JUDGMENT, chatJudgment: false, preset: null, blocks: [], excluded: [],
          ...library(c), files: c.settings.files, ledgerKeep: c.settings.ledgerKeep, chatSets: [],
          modelBias: c.settings.modelBias, models: [...new Set(conns.map((x) => x.model).filter(Boolean))], connections: conns };
        if (!validId(chatId)) return out;
        const rec = await chatRec(chatId, user);
        out.chatJudgment = rec.judgment;
        out.chatSets = rec.sets.filter((id) => c.sets.has(id));
        out.chatLength = rec.length;
        out.chatViewers = rec.viewers;
        out.chatNotes = rec.notes;
        out.chatStance = rec.stance;
        try { out.chatState = (await api.chats?.get?.(chatId, user))?.metadata?.dramaturg || null; } catch { out.chatState = null; }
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
      case 'noteAdd': {
        // mode: once(다음 응답 1회, 있던 1회 메모는 바꿈) | keep(끌 때까지)
        if (!validId(chatId)) throw new Error('채팅이 없습니다');
        const text = String(payload.text || '').trim().slice(0, NOTE_MAX);
        if (!text) throw new Error('메모가 비었습니다.');
        const notes = (await chatRec(chatId, user)).notes;
        const next = payload.mode === 'keep'
          ? { ...notes, keep: [{ id: `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text, on: true, at: Date.now() }, ...notes.keep].slice(0, 10) }
          : { ...notes, once: { text, turn: null, at: Date.now() } };
        return { chatNotes: (await saveChatRec(chatId, user, { notes: next })).notes };
      }
      case 'noteEdit': {
        // id: 'once' 또는 지속 메모 id. on(켜기·끄기), text(고치기), remove(지우기)
        if (!validId(chatId)) throw new Error('채팅이 없습니다');
        const notes = (await chatRec(chatId, user)).notes;
        let next;
        if (payload.id === 'once') next = { ...notes, once: payload.remove || !notes.once ? null : { ...notes.once, text: String(payload.text ?? notes.once.text).trim().slice(0, NOTE_MAX) || notes.once.text } };
        else next = { ...notes, keep: notes.keep.flatMap((x) => (x.id !== payload.id ? [x] : payload.remove ? [] : [{ ...x, on: typeof payload.on === 'boolean' ? payload.on : x.on, text: String(payload.text ?? x.text).trim().slice(0, NOTE_MAX) || x.text }])) };
        return { chatNotes: (await saveChatRec(chatId, user, { notes: next })).notes };
      }
      case 'setChat': {
        if (!validId(chatId)) throw new Error('채팅이 없습니다');
        const c = await userCache(user);
        const patch = {};
        if (typeof payload.judgment === 'boolean') patch.judgment = payload.judgment;
        if ('viewers' in payload) patch.viewers = normViewers(payload.viewers);
        if (payload.stance && typeof payload.stance === 'object') patch.stance = normStance({ ...(await chatRec(chatId, user)).stance, ...payload.stance });
        if (Array.isArray(payload.sets)) patch.sets = [...new Set(payload.sets.filter((id) => validId(id) && c.sets.has(id)))];
        if ('length' in payload) {
          if (payload.length == null) patch.length = null;
          else {
            const len = normLength(payload.length);
            if (!len) throw new Error('분량은 100~20000자, 최소 ≤ 최대로 적어 주세요.');
            patch.length = len;
          }
        }
        const rec = await saveChatRec(chatId, user, patch);
        let chatState = null;
        if ('sets' in patch) { try { chatState = await syncMeta(chatId, user); } catch {} }
        return { chatJudgment: rec.judgment, chatSets: rec.sets, chatLength: rec.length, chatStance: rec.stance, chatViewers: rec.viewers, ...('sets' in patch ? { chatState } : {}) };
      }
      case 'viewersLatest': {
        // 마지막 응답의 시청자 채팅(화면의 떠 있는 창용).
        if (!validId(chatId)) return { viewers: null };
        const rec = await chatRec(chatId, user);
        let list = null;
        try { list = await api.chat.getMessages(chatId); } catch {}
        const last = Array.isArray(list) ? [...list].reverse().find((m) => m && m.is_user !== true && typeof m.content === 'string') : null;
        const lines = last ? parseViewers(last.content) : null;
        return { on: !!rec.viewers, viewers: lines ? { messageId: last.id, swipe: last.swipe_id ?? 0, lines } : null };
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
      case 'components': {
        // 화면이 태그를 그릴 때 쓰는 목록(모든 묶음, 코드까지 푼 것)
        const c = await userCache(user);
        return { sets: orderedSets(c).map((x) => resolveSet(c, x)), files: c.settings.files };
      }
      case 'formatLine': {
        // 코드에서 형식 줄을 다시 만든다(저장하지 않음)
        const tag = String(payload.tag || '').trim();
        if (!TAG_NAME_RE.test(tag)) throw new Error('태그 이름을 먼저 정해 주세요.');
        const code = String(payload.code || '');
        return { formatLine: formatLine(tag, propsFromCode(code), usesBody(code)) };
      }
      case 'saveSet': {
        const c = await userCache(user);
        const set = checkSet(c, payload.set || {});
        if (!c.sets.has(set.id) && c.settings.sets.length >= MAX_SETS) throw new Error(`묶음은 ${MAX_SETS}개까지 만들 수 있습니다.`);
        await writeJson(`sets/${set.id}.json`, set, user);
        c.sets.set(set.id, set);
        if (!c.settings.sets.includes(set.id)) await saveSettings(user, { sets: [...c.settings.sets, set.id] });
        return { set: resolveSet(c, set), ...library(c) };
      }
      case 'deleteSet': {
        const c = await userCache(user);
        if (!c.sets.has(payload.id)) return library(c);
        try { await api.userStorage.delete(`sets/${payload.id}.json`, user); } catch {}
        c.sets.delete(payload.id);
        await saveSettings(user, { sets: c.settings.sets.filter((id) => id !== payload.id) });
        return library(c);
      }
      case 'saveJsx': {
        const c = await userCache(user);
        const x = payload.jsx || {};
        const id = validId(x.id) && c.jsx.has(x.id) ? x.id : newId('j');
        const tag = String(x.tag || '').trim();
        checkTag(tag);
        const code = String(x.code || '');
        if (code.length > MAX_CODE) throw new Error(`코드는 ${MAX_CODE}자까지입니다.`);
        if (!c.jsx.has(id) && c.settings.jsx.length >= MAX_JSX) throw new Error(`보관함은 ${MAX_JSX}개까지입니다.`);
        const examples = String(x.examples || '');
        if (examples.length > MAX_EXAMPLES) throw new Error(`예시 호출은 ${MAX_EXAMPLES}자까지입니다.`);
        const j = { id, name: String(x.name || '').trim().slice(0, MAX_NAME) || tag, tag, code, examples, updatedAt: Date.now() };
        await writeJson(`jsx/${id}.json`, j, user);
        c.jsx.set(id, j);
        if (!c.settings.jsx.includes(id)) await saveSettings(user, { jsx: [...c.settings.jsx, id] });
        return { jsx: j, ...library(c) };
      }
      case 'deleteJsx': {
        const c = await userCache(user);
        const users = orderedSets(c).filter((x) => x.components.some((k) => k.source === 'link' && k.jsxId === payload.id)).map((x) => x.name);
        if (users.length) throw new Error(`이 JSX를 쓰는 묶음이 있습니다: ${users.join(', ')}. 연결을 먼저 풀어 주세요.`);
        try { await api.userStorage.delete(`jsx/${payload.id}.json`, user); } catch {}
        c.jsx.delete(payload.id);
        await saveSettings(user, { jsx: c.settings.jsx.filter((id) => id !== payload.id) });
        return library(c);
      }
      case 'exportSet': {
        // 묶음 하나를 파일로: 연결된 JSX도 함께 담는다.
        const c = await userCache(user);
        const set = c.sets.get(payload.id);
        if (!set) throw new Error('묶음이 없습니다.');
        const jsx = [...new Set(set.components.filter((k) => k.source === 'link').map((k) => k.jsxId))].map((id) => c.jsx.get(id)).filter(Boolean);
        return { file: { format: 'dramaturg-set', version: 1, set, jsx } };
      }
      case 'importSet': {
        const c = await userCache(user);
        const f = payload.file;
        if (!f || f.format !== 'dramaturg-set' || !f.set) throw new Error('드라마투르그 묶음 파일이 아닙니다.');
        // 연결된 JSX: 보관함에 같은 태그·같은 코드가 있으면 그것을, 없으면 새로 넣는다.
        const map = new Map();
        for (const raw of Array.isArray(f.jsx) ? f.jsx : []) {
          const j = cleanJsx(raw);
          if (!j) continue;
          const same = [...c.jsx.values()].find((o) => o.tag === j.tag && o.code === j.code);
          if (same) { map.set(j.id, same.id); continue; }
          const r = await run({ type: 'saveJsx', jsx: { name: j.name, tag: j.tag, code: j.code, examples: j.examples } }, user);
          map.set(j.id, r.jsx.id);
        }
        const src = cleanSet(f.set) || {};
        // replaceId: 그 묶음 자리에 덮어쓴다(id·이름 유지 → 그 묶음을 쓰던 채팅에 그대로 남음).
        const old = validId(payload.replaceId) ? c.sets.get(payload.replaceId) : null;
        let name = old ? old.name : src.name || '가져온 묶음';
        if (!old) {
          const names = new Set(orderedSets(c).map((x) => x.name));
          while (names.has(name)) name = `${name} (가져옴)`;
        }
        const set = {
          ...src, id: old ? old.id : undefined, name,
          components: (src.components || []).map((k) => ({ ...k, id: undefined, jsxId: k.source === 'link' ? map.get(k.jsxId) || '' : '' })),
          guides: (src.guides || []).map((g) => ({ ...g, id: undefined })),
        };
        return run({ type: 'saveSet', set }, user);
      }
      case 'setModelBias': {
        // 모델마다 세계·인물 편향 보정(−2~+2). 둘 다 0이면 지운다.
        const model = String(payload.model || '').slice(0, 200);
        if (!model) throw new Error('모델이 없습니다.');
        const c = await userCache(user);
        const cl = (v) => Math.max(-2, Math.min(2, Math.round(Number(v) || 0)));
        const next = { ...c.settings.modelBias };
        const b = { world: cl(payload.world), people: cl(payload.people) };
        if (b.world || b.people) next[model] = b; else delete next[model];
        return { modelBias: (await saveSettings(user, { modelBias: next })).modelBias };
      }
      case 'setLedgerKeep': {
        const n = Math.max(0, Math.min(50, Math.floor(Number(payload.keep))));
        if (!Number.isFinite(n)) throw new Error('숫자를 넣어 주세요.');
        const s = await saveSettings(user, { ledgerKeep: n });
        return { ledgerKeep: s.ledgerKeep };
      }
      case 'refreshState': {
        if (!validId(chatId)) throw new Error('채팅이 없습니다');
        return { chatState: await syncMeta(chatId, user) };
      }
      case 'fileUpload': {
        const name = String(payload.name || '').trim();
        if (!FILE_NAME_RE.test(name) || name.startsWith('.')) throw new Error('파일 이름에 쓸 수 없는 글자가 있습니다.');
        const bytes = Uint8Array.from(atob(String(payload.b64 || '')), (ch) => ch.charCodeAt(0));
        if (!bytes.length || bytes.length > MAX_FILE) throw new Error('파일은 4MB까지 넣을 수 있습니다.');
        await api.userStorage.writeBinary(`files/${name}`, bytes, user);
        const c = await userCache(user);
        const meta = { name, mime: String(payload.mime || 'application/octet-stream').slice(0, 100), size: bytes.length, at: Date.now() };
        await saveSettings(user, { files: [...c.settings.files.filter((f) => f.name !== name), meta] });
        return { file: meta };
      }
      case 'fileGet': {
        const c = await userCache(user);
        const meta = c.settings.files.find((f) => f.name === payload.name);
        if (!meta) throw new Error(`첨부 파일 「${payload.name}」이 없습니다.`);
        const bytes = await api.userStorage.readBinary(`files/${meta.name}`, user);
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return { name: meta.name, mime: meta.mime, b64: btoa(bin) };
      }
      case 'fileDelete': {
        const c = await userCache(user);
        try { await api.userStorage.delete(`files/${payload.name}`, user); } catch {}
        await saveSettings(user, { files: c.settings.files.filter((f) => f.name !== payload.name) });
        return {};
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
      default: {
        if (String(payload.type || '').startsWith('studio')) { const r = await studio.run(payload, user); if (r) return r; }
        throw new Error(`모르는 요청: ${payload.type}`);
      }
    }
  }

  // 묶음·보관함 요약(화면 목록용). 보관함 코드도 함께 보낸다(미리 보기·연결 고르기).
  function library(c) {
    const sets = orderedSets(c).map((x) => resolveSet(c, x));
    const jsx = c.settings.jsx.map((id) => c.jsx.get(id)).filter(Boolean).map((j) => ({
      ...j, usedBy: orderedSets(c).filter((x) => x.components.some((k) => k.source === 'link' && k.jsxId === j.id)).map((x) => x.name),
    }));
    return { sets, jsxList: jsx };
  }

  // 저장 전 묶음 검사
  function checkSet(c, x) {
    const name = String(x.name || '').trim().slice(0, MAX_NAME);
    if (!name) throw new Error('묶음 이름을 정해 주세요.');
    if (orderedSets(c).some((o) => o.name === name && o.id !== x.id)) throw new Error(`「${name}」 묶음이 이미 있습니다.`);
    const comps = (Array.isArray(x.components) ? x.components : []).slice(0, MAX_ITEMS + 1);
    const guides = (Array.isArray(x.guides) ? x.guides : []).slice(0, MAX_ITEMS + 1);
    if (comps.length > MAX_ITEMS || guides.length > MAX_ITEMS) throw new Error(`컴포넌트·지침은 묶음마다 ${MAX_ITEMS}개까지입니다.`);
    const seen = new Set();
    const components = comps.map((k, i) => {
      const source = k.source === 'link' ? 'link' : 'inline';
      let tag = String(k.tag || '').trim();
      if (source === 'link') {
        const j = c.jsx.get(k.jsxId);
        if (!j) throw new Error(`${i + 1}번째 컴포넌트: 연결할 JSX를 보관함에서 골라 주세요.`);
        tag = j.tag;
      }
      checkTag(tag, `${i + 1}번째 컴포넌트: `);
      if (seen.has(tag.toLowerCase())) throw new Error(`「${tag}」 태그가 이 묶음에 두 번 있습니다.`);
      seen.add(tag.toLowerCase());
      const code = source === 'inline' ? String(k.code || '') : '';
      if (code.length > MAX_CODE) throw new Error(`「${tag}」 코드는 ${MAX_CODE}자까지입니다.`);
      const fl = String(k.formatLine || '').trim();
      const examples = String(k.examples || '');
      if (examples.length > MAX_EXAMPLES) throw new Error(`「${tag}」 예시 호출은 ${MAX_EXAMPLES}자까지입니다.`);
      return {
        id: validId(k.id) ? k.id : newId('k'), tag, kind: k.kind === 'card' ? 'card' : 'ledger', source, code,
        jsxId: source === 'link' ? k.jsxId : '', formatLine: fl.slice(0, 4000), examples, enabled: k.enabled !== false, updatedAt: Date.now(),
      };
    });
    const gnames = new Set();
    const gl = guides.map((g, i) => {
      const gname = String(g.name || '').trim().slice(0, MAX_NAME) || `지침 ${i + 1}`;
      const text = String(g.text || '').replace(/\r\n/g, '\n');
      if (text.length > MAX_GUIDE) throw new Error(`「${gname}」 지침은 ${MAX_GUIDE}자까지입니다.`);
      if (gnames.has(gname)) throw new Error(`「${gname}」 지침 이름이 두 번 있습니다.`);
      gnames.add(gname);
      return { id: validId(g.id) ? g.id : newId('g'), name: gname, text, enabled: g.enabled !== false };
    });
    // 상태 읽기: 칸에서 읽는 태그는 이 묶음의 컴포넌트여야 한다.
    let read = null;
    if (x.read) {
      read = normRead(x.read);
      const usesAttr = read && [read.time, read.place, read.cast].some((v) => v?.from === 'attr');
      if (read && usesAttr && !components.some((k) => k.tag === read.tag)) throw new Error(`상태 읽기: 「${read.tag}」는 이 묶음의 컴포넌트가 아닙니다.`);
      if (read && !usesAttr) read.tag = '';
    }
    return { id: validId(x.id) ? x.id : newId('s'), name, header: x.header !== false, components, guides: gl, read, updatedAt: Date.now() };
  }

  async function precedingUser(chatId, messageId) {
    let list = null;
    try { list = await api.chat.getMessages(chatId, { light: true, includeExtra: false }); } catch {}
    if (!Array.isArray(list)) list = await api.chat.getMessages(chatId);
    const idx = (list || []).findIndex((m) => m.id === messageId);
    for (let i = idx - 1; i >= 0; i--) if (list[i].is_user === true) return list[i].id;
    return null;
  }

  // 지침 손보기가 고칠 수 있는 글: 판정식 · 묶음 지침 · 형식 줄. 이 채팅에서 쓰는 묶음이 먼저.
  async function tuneTargets(chatId, user) {
    const c = await userCache(user);
    const used = validId(chatId) ? (await chatRec(chatId, user)).sets : [];
    const out = [{ key: 'judgment', group: '판정', label: '판정식', text: c.settings.judgment ?? DEFAULT_JUDGMENT, inChat: true }];
    const sets = orderedSets(c).sort((a, b) => (used.includes(b.id) ? 1 : 0) - (used.includes(a.id) ? 1 : 0));
    for (const set of sets) {
      const inChat = used.includes(set.id);
      const group = `묶음 「${set.name}」${inChat ? ' · 이 채팅' : ''}`;
      for (const g of set.guides) out.push({ key: `guide:${set.id}:${g.id}`, group, label: `지침 · ${g.name}`, text: g.text, inChat });
      for (const k of resolveSet(c, set).components) out.push({ key: `format:${set.id}:${k.id}`, group, label: `형식 줄 · ${k.tag || '(태그 없음)'}`, text: k.formatLine, inChat });
    }
    return out;
  }
  async function tuneWrite(key, text, user) {
    const c = await userCache(user);
    const body = String(text ?? '').replace(/\r\n/g, '\n').trim();
    if (key === 'judgment') {
      await saveSettings(user, { judgment: body && body !== DEFAULT_JUDGMENT.trim() ? body : null });
      return;
    }
    const [kind, setId, itemId] = String(key).split(':');
    const raw = c.sets.get(setId);
    if (!raw) throw new Error('묶음을 찾지 못했습니다(지워졌을 수 있음).');
    let next;
    if (kind === 'guide') {
      if (!raw.guides.some((g) => g.id === itemId)) throw new Error('지침을 찾지 못했습니다.');
      next = { ...raw, guides: raw.guides.map((g) => (g.id === itemId ? { ...g, text: body } : g)) };
    } else if (kind === 'format') {
      const k = resolveSet(c, raw).components.find((x) => x.id === itemId);
      if (!k) throw new Error('컴포넌트를 찾지 못했습니다.');
      next = { ...raw, components: raw.components.map((x) => (x.id === itemId ? { ...x, formatLine: body === k.autoFormat ? '' : body } : x)) };
    } else throw new Error('알 수 없는 대상입니다.');
    const set = checkSet(c, next);
    await writeJson(`sets/${set.id}.json`, set, user);
    c.sets.set(set.id, set);
  }

  async function forgetChat(chatId, user) {
    for (const p of [`chats/${chatId}.json`, `dice/${chatId}.json`]) {
      try { if (await api.userStorage.exists(p, user)) await api.userStorage.delete(p, user); } catch {}
    }
    cache.get(user)?.enabled.delete(chatId);
  }

  return { intercept, macro, run, forgetChat, worldInfo: (ctx) => story.worldInfo(ctx) };
}

function cleanJsx(j) {
  if (!j || typeof j.id !== 'string' || !TAG_NAME_RE.test(String(j.tag || ''))) return null;
  return { id: j.id, name: String(j.name || j.tag), tag: j.tag, code: String(j.code || ''), examples: String(j.examples || ''), updatedAt: Number(j.updatedAt) || 0 };
}

function cleanSet(x) {
  if (!x || typeof x !== 'object') return null;
  return {
    id: typeof x.id === 'string' ? x.id : undefined,
    name: String(x.name || ''),
    header: x.header !== false,
    read: normRead(x.read),
    components: (Array.isArray(x.components) ? x.components : []).filter((k) => k && typeof k === 'object').map((k) => ({
      id: typeof k.id === 'string' ? k.id : undefined, tag: String(k.tag || ''), kind: k.kind === 'card' ? 'card' : 'ledger',
      source: k.source === 'link' ? 'link' : 'inline', code: String(k.code || ''), jsxId: String(k.jsxId || ''),
      formatLine: String(k.formatLine || ''), examples: String(k.examples || ''), enabled: k.enabled !== false, updatedAt: Number(k.updatedAt) || 0,
    })),
    guides: (Array.isArray(x.guides) ? x.guides : []).filter((g) => g && typeof g === 'object').map((g) => ({
      id: typeof g.id === 'string' ? g.id : undefined, name: String(g.name || ''), text: String(g.text || ''), enabled: g.enabled !== false,
    })),
    updatedAt: Number(x.updatedAt) || 0,
  };
}

function cleanBias(m) {
  const out = {};
  for (const [k, v] of Object.entries(m && typeof m === 'object' ? m : {})) {
    const cl = (x) => Math.max(-2, Math.min(2, Math.round(Number(x) || 0)));
    const b = { world: cl(v?.world), people: cl(v?.people) };
    if (k && (b.world || b.people)) out[String(k).slice(0, 200)] = b;
  }
  return out;
}
function cleanSettings(s) {
  const exclude = {};
  for (const [k, v] of Object.entries(s?.exclude || {})) if (Array.isArray(v)) exclude[k] = v.filter((x) => typeof x === 'string');
  const ids = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && /^[\w-]{1,128}$/.test(x)))] : []);
  const files = (Array.isArray(s?.files) ? s.files : []).filter((f) => f && typeof f.name === 'string')
    .map((f) => ({ name: f.name, mime: String(f.mime || ''), size: Number(f.size) || 0, at: Number(f.at) || 0 }));
  const keep = Number(s?.ledgerKeep);
  return {
    judgment: typeof s?.judgment === 'string' && s.judgment.trim() ? s.judgment : null,
    exclude, files, sets: ids(s?.sets), jsx: ids(s?.jsx),
    ledgerKeep: Number.isFinite(keep) && keep >= 0 ? Math.min(50, Math.floor(keep)) : 5,
    modelBias: cleanBias(s?.modelBias),
  };
}
