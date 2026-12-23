import { DEFAULT_STUDIO_GUIDES, STUDIO_MAX_MATERIAL, STUDIO_MAX_SESSIONS, pickMessages, materialSections, studioPrompt, parseStudioJson, normResult, normOptions, normDraft, normFinal, mesExample, personEntryText, checkPrompt, normCheck, CHECK_FOCUS, tunePrompt, normTune, TUNE_MAX_TEXT } from './studio.js';

// 드라마투르그 작업실 · 백엔드. 재료 모으기, 세션 저장, 모델 호출(버튼 누를 때만), 카드·로어북 저장.
// host: 묶음·판정식을 읽고 쓰는 길(service.js가 줌). 지침 손보기에서 쓴다.
export function createStudio(api, host = {}) {
  const SID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  const sid = () => `st${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const get = (p, user, fallback) => api.userStorage.getJson(p, { fallback, userId: user });
  const put = (p, v, user) => api.userStorage.setJson(p, v, { userId: user, indent: 1 });

  // 설정: 도구별 고친 지침(없으면 기본), 기본 연결
  async function settings(user) {
    const s = await get('studio/settings.json', user, {});
    const guides = {};
    for (const k of Object.keys(DEFAULT_STUDIO_GUIDES)) guides[k] = s?.guides?.[k] ?? null;
    return { guides, connectionId: String(s?.connectionId || '') };
  }
  const guideOf = (s, key) => s.guides[key] || DEFAULT_STUDIO_GUIDES[key] || DEFAULT_STUDIO_GUIDES.person;

  // 세션 ----------------------------------------------------------------------
  const indexPath = (chatId) => `studio/chats/${chatId}/index.json`;
  const sessPath = (chatId, id) => `studio/chats/${chatId}/${id}.json`;
  async function listSessions(chatId, user) {
    const idx = await get(indexPath(chatId), user, []);
    return Array.isArray(idx) ? idx : [];
  }
  const summary = (s) => ({ id: s.id, tool: s.tool, kind: s.kind, target: s.tool === 'check' ? checkTitle(s) : s.tool === 'tune' ? s.tuneLabel || '' : s.target, applied: (s.applied || []).length, talks: (s.talk || []).filter((x) => x.role === 'author').length, stage: s.stage, asked: (s.qa || []).filter((x) => x.a || x.skipped).length, savedAs: s.savedAs || null, updatedAt: s.updatedAt });
  const checkTitle = (s) => [...(s.focus || []).map((k) => CHECK_FOCUS[k]).filter(Boolean), String(s.focusText || '').trim().slice(0, 30)].filter(Boolean).join(' · ') || '전체 점검';
  async function saveSession(chatId, s, user) {
    s.updatedAt = Date.now();
    await put(sessPath(chatId, s.id), s, user);
    let idx = (await listSessions(chatId, user)).filter((x) => x.id !== s.id);
    idx.unshift(summary(s));
    const drop = idx.slice(STUDIO_MAX_SESSIONS);
    idx = idx.slice(0, STUDIO_MAX_SESSIONS);
    for (const d of drop) { try { await api.userStorage.delete(sessPath(chatId, d.id), user); } catch {} }
    await put(indexPath(chatId), idx, user);
    return s;
  }
  async function loadSession(chatId, id, user) {
    if (!SID_RE.test(String(id || ''))) throw new Error('세션이 없습니다.');
    const s = await get(sessPath(chatId, id), user, null);
    if (!s) throw new Error('세션이 없습니다(지워졌을 수 있음).');
    return s;
  }
  // 화면에서 고친 것만 받아 세션에 합친다(모델이 만든 칸은 화면에서 고친 값을 그대로 씀).
  function mergeEdits(s, e = {}) {
    if (e.kind && ['person', 'setting'].includes(e.kind)) s.kind = e.kind;
    if ('target' in e) s.target = String(e.target || '').slice(0, 200);
    if (e.materials && typeof e.materials === 'object') s.materials = e.materials;
    if ('extra' in e) s.extra = String(e.extra || '').slice(0, 20000);
    if ('connectionId' in e) s.connectionId = String(e.connectionId || '');
    if (Number.isInteger(e.stage)) s.stage = Math.max(1, Math.min(5, e.stage));
    if (e.draft) s.draft = normDraft(s.kind, e.draft);
    if (Array.isArray(e.facts)) s.facts = normResult(s.kind, { facts: e.facts }).facts;
    if (e.final && typeof e.final === 'object') s.final = normFinal(s.kind, e.final);
    if ('finalDialogue' in e) s.finalDialogue = !!e.finalDialogue;
    if (Array.isArray(e.focus)) s.focus = e.focus.filter((k) => k in CHECK_FOCUS);
    if ('focusText' in e) s.focusText = String(e.focusText || '').slice(0, 4000);
    if ('note' in e) s.note = String(e.note || '').slice(0, 2000);
    if ('tuneKey' in e) s.tuneKey = String(e.tuneKey || '').slice(0, 300);
    if ('tuneLabel' in e) s.tuneLabel = String(e.tuneLabel || '').slice(0, 300);
    if ('problem' in e) s.problem = String(e.problem || '').slice(0, 6000);
    if ('attach' in e) s.attach = Math.max(0, Math.min(10, Math.round(Number(e.attach) || 0)));
    if (e.proposal && typeof e.proposal === 'object' && s.proposal) s.proposal.text = String(e.proposal.text ?? s.proposal.text).replace(/\r\n/g, '\n').slice(0, TUNE_MAX_TEXT);
    if (Array.isArray(e.qa)) s.qa = e.qa.slice(0, 60).map((x) => ({ q: String(x.q || '').slice(0, 500), a: String(x.a || '').slice(0, 4000), skipped: !!x.skipped }));
    return s;
  }
  const newSession = (tool = 'make') => ({ id: sid(), tool: ['check', 'tune'].includes(tool) ? tool : 'make', tuneKey: '', tuneLabel: '', problem: '', attach: 3, original: null, proposal: null, applied: [], kind: 'person', focus: [], focusText: '', diag: null, talk: [], note: '', target: '', stage: 1, extra: '', connectionId: '', materials: { recent: { mode: 'last', n: 20 }, bodyOnly: true, memory: { on: true, topK: 8, query: '' }, books: {}, state: true, card: false }, draft: null, facts: [], qa: [], versions: [], createdAt: Date.now() });

  // 재료 ----------------------------------------------------------------------
  async function chatInfo(chatId, user) {
    const chat = await api.chats.get(chatId, user);
    if (!chat) throw new Error('채팅을 찾지 못했습니다.');
    let character = null;
    if (chat.character_id && api.characters?.get) { try { character = await api.characters.get(chat.character_id, user); } catch {} }
    return { chat, character };
  }
  // 이 채팅에 걸린 로어북: 캐릭터 카드 · 채팅 · 전체 적용
  async function chatBooks(chat, character, user) {
    const src = new Map();
    for (const id of character?.extensions?.world_book_ids || []) src.set(id, '캐릭터 카드');
    for (const id of chat?.metadata?.chat_world_book_ids || []) if (!src.has(id)) src.set(id, '채팅');
    try { for (const id of (await api.world_books.getGlobal(user)) || []) if (!src.has(id)) src.set(id, '전체 적용'); } catch {}
    const out = [];
    for (const [id, from] of src) {
      try {
        const b = await api.world_books.get(id, user);
        if (!b) continue;
        const list = await api.world_books.entries.list(id, { limit: 500, userId: user });
        out.push({ id, name: b.name, from, entries: (list?.data || []).filter((e) => !e.disabled).map((e) => ({ id: e.id, comment: e.comment || '', key: e.key || [], content: e.content || '' })) });
      } catch {}
    }
    return out;
  }
  async function allBooks(user) {
    try { return ((await api.world_books.list({ limit: 200, userId: user }))?.data || []).map((b) => ({ id: b.id, name: b.name })); } catch { return []; }
  }

  async function gather(chatId, s, user) {
    const m = s.materials || {};
    const { chat, character } = await chatInfo(chatId, user);
    const raw = { extra: s.extra };
    if (m.recent?.mode !== 'none') {
      const list = await api.chat.getMessages(chatId);
      raw.messages = pickMessages((list || []).map((x) => ({ is_user: !!x.is_user, name: x.name || '', content: typeof x.content === 'string' ? x.content : '' })), m.recent);
    }
    if (m.memory?.on) {
      const query = String(m.memory.query || s.target || '').trim();
      const topK = Math.max(1, Math.min(30, Number(m.memory.topK) || 8));
      try {
        if (api.memories?.cortex?.query && query) {
          const r = await api.memories.cortex.query({ chatId, queryText: query, topK, includeRelationships: true, userId: user });
          const names = query.split(/\s+/);
          raw.memory = {
            items: (r?.memories || []).map((x) => x.content).filter(Boolean),
            entities: (r?.entityContext || []).filter((e) => names.some((n) => String(e.name).includes(n) || n.includes(e.name))).slice(0, 3),
          };
        } else if (api.chats?.getMemories) {
          const r = await api.chats.getMemories(chatId, { topK, userId: user });
          raw.memory = { items: (r?.chunks || []).map((x) => x.content).filter(Boolean), entities: [] };
        }
      } catch (e) { raw.memoryError = e?.message || String(e); }
    }
    const sel = m.books || {};
    if (Object.values(sel).some((b) => b?.on)) {
      const books = await chatBooks(chat, character, user);
      raw.books = books.filter((b) => sel[b.id]?.on).map((b) => {
        const pick = Array.isArray(sel[b.id].entries) ? new Set(sel[b.id].entries) : null;
        return { id: b.id, name: b.name, entries: pick ? b.entries.filter((e) => pick.has(e.id)) : b.entries };
      });
    }
    if (m.state) raw.state = chat.metadata?.dramaturg?.state || null;
    if (m.card && character) raw.card = { name: character.name, description: character.description || '', personality: character.personality || '' };
    const sections = materialSections(raw, { bodyOnly: m.bodyOnly !== false });
    return { sections, total: sections.reduce((a, x) => a + x.chars, 0), memoryError: raw.memoryError || null };
  }

  // 모델 호출 -----------------------------------------------------------------
  // 멈추기: 도는 호출마다 AbortController를 둔다(사용자·채팅·작업별). 신호는 세션 객체에 붙여 넘긴다(저장되지 않음).
  const running = new Map();
  const signals = new WeakMap();
  const runKey = (user, chatId, id) => `${user}:${chatId}:${id}`;
  const STOPPED = '멈췄습니다. 아무것도 바뀌지 않았습니다.';
  async function callModel(s, messages, user) {
    const req = { type: 'quiet', messages };
    if (s.connectionId) req.connection_id = s.connectionId;
    const signal = signals.get(s);
    if (signal) req.signal = signal;
    const r = await api.generate.quiet({ ...req, userId: user });
    const text = typeof r === 'string' ? r : r?.content ?? '';
    if (!String(text).trim()) throw new Error('모델 응답이 비었습니다.');
    return String(text);
  }
  // 작가가 정한 사실은 모델이 빠뜨려도 남긴다.
  const keepAuthor = (old, fresh) => {
    const mine = (old || []).filter((f) => f.kind === 'author');
    const rest = fresh.filter((f) => f.kind !== 'author' && !mine.some((a) => a.text === f.text));
    return [...mine, ...rest];
  };
  const sent = (messages) => messages.reduce((a, m) => a + [...m.content].length, 0);

  async function runStep(chatId, s, step, extra, user) {
    const st = await settings(user);
    if (s.tool === 'check') return runCheck(chatId, s, step, extra, user, st);
    if (s.tool === 'tune') return runTune(chatId, s, step, extra, user, st);
    const guide = guideOf(st, s.kind);
    if (step === 'draft') {
      const g = await gather(chatId, s, user);
      if (g.total > STUDIO_MAX_MATERIAL) throw new Error(`재료가 너무 깁니다(${g.total.toLocaleString()}자, 최대 ${STUDIO_MAX_MATERIAL.toLocaleString()}자). 범위를 줄여 주세요.`);
      const messages = studioPrompt({ kind: s.kind, guide, step, target: s.target, sections: g.sections });
      const out = normResult(s.kind, parseStudioJson(await callModel(s, messages, user)));
      if (s.draft) s.versions = [...(s.versions || []), { at: Date.now(), draft: s.draft }].slice(-10);
      Object.assign(s, { draft: out.draft, facts: keepAuthor(s.facts, out.facts), enough: out.enough, stage: 3, materialNote: g.sections.map((x) => `${x.label} ${x.chars}자`).join(' · ') });
      s.qa = [...(s.qa || []).filter((x) => x.a || x.skipped), ...out.questions.map((q) => ({ q, a: '', skipped: false }))];
      return { session: s, sentChars: sent(messages) };
    }
    if (step === 'revise') {
      if (!s.draft) throw new Error('초안이 아직 없습니다.');
      const messages = studioPrompt({ kind: s.kind, guide, step, target: s.target, session: s });
      const out = normResult(s.kind, parseStudioJson(await callModel(s, messages, user)));
      s.versions = [...(s.versions || []), { at: Date.now(), draft: s.draft }].slice(-10);
      const answered = (s.qa || []).filter((x) => x.a || x.skipped);
      const asked = new Set(answered.map((x) => x.q));
      Object.assign(s, { draft: out.draft, facts: out.facts.length ? keepAuthor(s.facts, out.facts) : s.facts, enough: out.enough });
      s.qa = [...answered, ...out.questions.filter((q) => !asked.has(q)).map((q) => ({ q, a: '', skipped: false }))];
      return { session: s, sentChars: sent(messages) };
    }
    if (step === 'compress') {
      if (!s.draft) throw new Error('초안이 아직 없습니다.');
      const messages = studioPrompt({ kind: s.kind, guide: guideOf(st, s.kind === 'setting' ? 'settingFinal' : 'personFinal'), step, target: s.target, session: s, dialogue: !!s.finalDialogue });
      const out = normFinal(s.kind, parseStudioJson(await callModel(s, messages, user)));
      if (!out.name) out.name = s.draft.name;
      if (s.kind === 'setting' && !out.keys.length) out.keys = s.draft.keys || [];
      s.final = out; s.finalDraft = JSON.stringify(s.draft); s.stage = 5;
      return { session: s, sentChars: sent(messages) };
    }
    if (step === 'suggest' || step === 'enhance') {
      const messages = studioPrompt({ kind: s.kind, guide, step, target: s.target, session: s, question: String(extra.question || ''), answer: String(extra.answer || '') });
      return { session: s, options: normOptions(parseStudioJson(await callModel(s, messages, user))), sentChars: sent(messages) };
    }
    throw new Error('알 수 없는 단계입니다.');
  }

  // 전개 점검: 진단(재료 보냄) → 주고받기(진단·대화만 보냄)
  async function runCheck(chatId, s, step, extra, user, st) {
    if (step === 'diagnose') {
      const g = await gather(chatId, s, user);
      if (g.total > STUDIO_MAX_MATERIAL) throw new Error(`재료가 너무 깁니다(${g.total.toLocaleString()}자, 최대 ${STUDIO_MAX_MATERIAL.toLocaleString()}자). 범위를 줄여 주세요.`);
      const messages = checkPrompt({ guide: guideOf(st, 'check'), step, sections: g.sections, session: s });
      const out = normCheck(parseStudioJson(await callModel(s, messages, user)));
      Object.assign(s, { diag: { summary: out.summary, issues: out.issues, options: out.options }, note: out.note, talk: [], stage: 2, materialNote: g.sections.map((x) => `${x.label} ${x.chars}자`).join(' · ') });
      return { session: s, sentChars: sent(messages) };
    }
    if (step === 'talk') {
      if (!s.diag) throw new Error('진단이 아직 없습니다.');
      const message = String(extra.message || '').trim().slice(0, 4000);
      if (!message) throw new Error('할 말을 적어 주세요.');
      const messages = checkPrompt({ guide: guideOf(st, 'checkTalk'), step, session: s, message });
      const o = parseStudioJson(await callModel(s, messages, user));
      const reply = String(o.reply || '').trim().slice(0, 6000);
      s.talk = [...(s.talk || []), { role: 'author', text: message }, { role: 'dramaturg', text: reply || '(답이 비었습니다)' }].slice(-40);
      if (String(o.note || '').trim()) s.note = String(o.note).trim().slice(0, 2000);
      s.stage = 3;
      return { session: s, sentChars: sent(messages) };
    }
    throw new Error('알 수 없는 단계입니다.');
  }

  // 지침 손보기 ------------------------------------------------------------------
  // 대상: 판정식 · 묶음 지침 · 형식 줄(host) + 작업실 지침
  async function tuneTargets(chatId, user) {
    const out = [];
    try { out.push(...((await host.tuneTargets?.(chatId, user)) || [])); } catch {}
    const st = await settings(user);
    const LABEL = { person: '인물 · 작업 초안', personFinal: '인물 · 압축', setting: '설정 · 작업 초안', settingFinal: '설정 · 압축', check: '전개 점검 · 진단', checkTalk: '전개 점검 · 주고받기', tune: '지침 손보기 · 수정안', tuneTalk: '지침 손보기 · 주고받기' };
    for (const k of Object.keys(DEFAULT_STUDIO_GUIDES)) out.push({ key: `studio:${k}`, group: '작업실 지침', label: LABEL[k] || k, text: guideOf(st, k) });
    return out;
  }
  async function tuneRead(chatId, key, user) {
    const t = (await tuneTargets(chatId, user)).find((x) => x.key === key);
    if (!t) throw new Error('고칠 대상을 찾지 못했습니다(지워졌을 수 있음).');
    return t;
  }
  async function tuneWrite(key, text, user) {
    if (key.startsWith('studio:')) {
      const kind = key.slice(7);
      if (!(kind in DEFAULT_STUDIO_GUIDES)) throw new Error('알 수 없는 지침입니다.');
      const st = await settings(user);
      const t = String(text || '').replace(/\r\n/g, '\n').trim();
      st.guides[kind] = !t || t === DEFAULT_STUDIO_GUIDES[kind].trim() ? null : t.slice(0, 20000);
      await put('studio/settings.json', st, user);
      return;
    }
    if (!host.tuneWrite) throw new Error('이 대상은 고칠 수 없습니다.');
    await host.tuneWrite(key, text, user);
  }
  const same = (a, b) => String(a ?? '').replace(/\r\n/g, '\n').trim() === String(b ?? '').replace(/\r\n/g, '\n').trim();

  async function runTune(chatId, s, step, extra, user, st) {
    if (!s.tuneKey) throw new Error('고칠 지침을 골라 주세요.');
    if (step === 'propose') {
      const target = await tuneRead(chatId, s.tuneKey, user);
      let sections = [];
      if (s.attach > 0) {
        const g = await gather(chatId, { materials: { recent: { mode: 'last', n: s.attach * 2 }, bodyOnly: !s.tuneKey.startsWith('format:'), memory: { on: false }, books: {}, state: false, card: false }, extra: '' }, user);
        sections = g.sections;
      }
      const messages = tunePrompt({ guide: guideOf(st, 'tune'), step, target, problem: s.problem, sections });
      const out = normTune(parseStudioJson(await callModel(s, messages, user)), target.text);
      Object.assign(s, { tuneLabel: `${target.group} · ${target.label}`, original: target.text, proposal: { text: out.text, reason: out.reason, changes: out.changes }, talk: [], stage: 2 });
      return { session: s, sentChars: sent(messages) };
    }
    if (step === 'talk') {
      if (!s.proposal) throw new Error('수정안이 아직 없습니다.');
      const message = String(extra.message || '').trim().slice(0, 4000);
      if (!message) throw new Error('할 말을 적어 주세요.');
      const messages = tunePrompt({ guide: guideOf(st, 'tuneTalk'), step, target: { label: s.tuneLabel, text: s.original }, session: s, message });
      const out = normTune(parseStudioJson(await callModel(s, messages, user)), s.proposal.text);
      s.talk = [...(s.talk || []), { role: 'author', text: message }, { role: 'dramaturg', text: out.reply || '(답이 비었습니다)' }].slice(-40);
      s.proposal = { ...s.proposal, text: out.text, changes: out.changes.length ? out.changes : s.proposal.changes };
      s.stage = 3;
      return { session: s, sentChars: sent(messages) };
    }
    throw new Error('알 수 없는 단계입니다.');
  }

  // 저장 ----------------------------------------------------------------------
  async function saveResult(s, dest, user) {
    const d = s.final;
    if (!d) throw new Error('압축본이 없습니다. 「압축본 만들기」를 먼저 눌러 주세요.');
    if (!d.name) throw new Error('이름이 비었습니다.');
    let bookId = String(dest.bookId || '');
    if (dest.to === 'card') {
      if (s.kind !== 'person') throw new Error('설정은 캐릭터 카드로 저장하지 않습니다.');
      const ch = await api.characters.create({ name: d.name, description: d.description, personality: d.personality, post_history_instructions: d.post_history, mes_example: mesExample(d.dialogue), creator_notes: '드라마투르그 작업실에서 만듦', tags: ['dramaturg'] }, user);
      return { type: 'card', id: ch?.id || '', name: d.name };
    }
    if (dest.newBook) {
      const b = await api.world_books.create({ name: String(dest.newBook).slice(0, 200), description: '드라마투르그 작업실에서 만듦' }, user);
      bookId = b.id;
    }
    if (!bookId) throw new Error('저장할 로어북을 골라 주세요.');
    const entry = s.kind === 'person'
      ? { key: [d.name], content: personEntryText(d), comment: d.name }
      : { key: d.keys?.length ? d.keys : [d.name], content: d.content, comment: d.name };
    const e = await api.world_books.entries.create(bookId, entry, user);
    return { type: 'entry', id: e?.id || '', bookId, name: d.name, ...(s.kind === 'setting' ? { group: d.group === 'L' ? 'L' : 'I' } : {}) };
  }

  // 요청 ----------------------------------------------------------------------
  async function run(payload, user) {
    const chatId = payload.chatId;
    const needChat = () => { if (typeof chatId !== 'string' || !/^[\w-]{1,80}$/.test(chatId)) throw new Error('채팅이 없습니다'); };
    switch (payload.type) {
      case 'studioInit': {
        needChat();
        const st = await settings(user);
        const { chat, character } = await chatInfo(chatId, user);
        const books = await chatBooks(chat, character, user);
        let connections = [];
        try { connections = ((await api.connections.list(user)) || []).map((c) => ({ id: c.id, name: c.name, model: c.model, isDefault: !!c.is_default })); } catch {}
        let messageCount = 0;
        try { messageCount = ((await api.chat.getMessages(chatId)) || []).length; } catch {}
        const dmt = chat.metadata?.dramaturg;
        return {
          sessions: await listSessions(chatId, user),
          books: books.map((b) => ({ id: b.id, name: b.name, from: b.from, entries: b.entries.map((e) => ({ id: e.id, title: e.comment || e.key[0] || '(제목 없음)', chars: e.content.length })) })),
          allBooks: await allBooks(user),
          connections, defaultConnection: st.connectionId,
          cast: dmt?.cast?.map((x) => x.name) || dmt?.state?.met || [],
          character: character ? { id: character.id, name: character.name } : null,
          messageCount,
          hasMemory: !!(api.memories?.cortex?.query || api.chats?.getMemories),
          targets: (await tuneTargets(chatId, user)).map((x) => ({ key: x.key, group: x.group, label: x.label, chars: [...String(x.text || '')].length, inChat: !!x.inChat })),
        };
      }
      case 'studioNew': {
        needChat();
        const st = await settings(user);
        const s = newSession(payload.tool || 'make');
        s.connectionId = st.connectionId;
        mergeEdits(s, payload.edits || {});
        return { session: await saveSession(chatId, s, user), sessions: await listSessions(chatId, user) };
      }
      case 'studioGet': { needChat(); return { session: await loadSession(chatId, payload.id, user) }; }
      case 'studioUpdate': {
        needChat();
        const s = mergeEdits(await loadSession(chatId, payload.id, user), payload.edits || {});
        return { session: await saveSession(chatId, s, user), sessions: await listSessions(chatId, user) };
      }
      case 'studioDelete': {
        needChat();
        if (!SID_RE.test(String(payload.id || ''))) throw new Error('세션이 없습니다.');
        try { await api.userStorage.delete(sessPath(chatId, payload.id), user); } catch {}
        const idx = (await listSessions(chatId, user)).filter((x) => x.id !== payload.id);
        await put(indexPath(chatId), idx, user);
        return { sessions: idx };
      }
      case 'studioMeasure': {
        // 보낼 양만 잰다(모델 호출 없음)
        needChat();
        const s = mergeEdits(newSession(), payload.edits || {});
        const g = await gather(chatId, s, user);
        return { sections: g.sections.map((x) => ({ key: x.key, label: x.label, chars: x.chars })), total: g.total, max: STUDIO_MAX_MATERIAL, memoryError: g.memoryError };
      }
      case 'studioRun': {
        needChat();
        const s = mergeEdits(await loadSession(chatId, payload.id, user), payload.edits || {});
        const key = runKey(user, chatId, s.id);
        running.get(key)?.abort();
        const ctl = new AbortController();
        running.set(key, ctl);
        signals.set(s, ctl.signal);
        let r;
        try {
          r = await runStep(chatId, s, payload.step, payload, user);
          if (ctl.signal.aborted) throw new Error(STOPPED);
        } catch (e) {
          if (ctl.signal.aborted || e?.name === 'AbortError') throw new Error(STOPPED);
          throw e;
        } finally {
          if (running.get(key) === ctl) running.delete(key);
        }
        await saveSession(chatId, s, user);
        return { ...r, sessions: await listSessions(chatId, user) };
      }
      case 'studioStop': {
        needChat();
        const ctl = running.get(runKey(user, chatId, String(payload.id || '')));
        if (ctl) ctl.abort();
        return { stopped: !!ctl };
      }
      case 'studioSave': {
        needChat();
        const s = mergeEdits(await loadSession(chatId, payload.id, user), payload.edits || {});
        const saved = await saveResult(s, payload.dest || {}, user);
        try { await host.onSaved?.(chatId, saved, s.kind, user); } catch (e) { try { api.log?.warn?.(`드라마투르그: 이야기 구성에 잇지 못했습니다 — ${e?.message || e}`); } catch {} }
        s.savedAs = saved; s.stage = 5;
        await saveSession(chatId, s, user);
        return { saved, session: s, sessions: await listSessions(chatId, user) };
      }
      case 'studioTargets': { needChat(); return { targets: await tuneTargets(chatId, user) }; }
      case 'studioApply': {
        // 수정안 적용: 그 사이 대상이 바뀌었으면 force 없이는 멈춘다. 적용 전 글은 세션에 남겨 되돌릴 수 있다.
        needChat();
        const s = mergeEdits(await loadSession(chatId, payload.id, user), payload.edits || {});
        if (s.tool !== 'tune' || !s.proposal) throw new Error('적용할 수정안이 없습니다.');
        const cur = await tuneRead(chatId, s.tuneKey, user);
        const last = (s.applied || []).at(-1);
        const base = last ? last.after : s.original;
        if (!payload.force && !same(cur.text, base)) return { changed: true, current: cur.text, session: s };
        if (same(cur.text, s.proposal.text)) throw new Error('지금 지침과 수정안이 같습니다.');
        await tuneWrite(s.tuneKey, s.proposal.text, user);
        s.applied = [...(s.applied || []), { at: Date.now(), before: cur.text, after: s.proposal.text }].slice(-10);
        s.stage = 4;
        await saveSession(chatId, s, user);
        return { session: s, sessions: await listSessions(chatId, user), applied: true };
      }
      case 'studioUndo': {
        needChat();
        const s = await loadSession(chatId, payload.id, user);
        const last = (s.applied || []).at(-1);
        if (s.tool !== 'tune' || !last) throw new Error('되돌릴 적용이 없습니다.');
        const cur = await tuneRead(chatId, s.tuneKey, user);
        if (!payload.force && !same(cur.text, last.after)) return { changed: true, current: cur.text, session: s };
        await tuneWrite(s.tuneKey, last.before, user);
        s.applied = s.applied.slice(0, -1);
        await saveSession(chatId, s, user);
        return { session: s, sessions: await listSessions(chatId, user), undone: true };
      }
      case 'studioNoteBook': {
        // 전개 점검 결과(연출 메모)를 로어북 항목으로 남긴다. 키워드가 대화에 나올 때만 들어간다.
        needChat();
        const s = mergeEdits(await loadSession(chatId, payload.id, user), payload.edits || {});
        const text = String(s.note || '').trim();
        if (!text) throw new Error('연출 메모가 비었습니다.');
        const title = String(payload.title || '').trim().slice(0, 200) || '전개 메모';
        const keys = (Array.isArray(payload.keys) ? payload.keys : String(payload.keys || '').split(/[,，]/)).map((k) => String(k).trim().slice(0, 80)).filter(Boolean).slice(0, 20);
        if (!keys.length) throw new Error('키워드를 하나 이상 적어 주세요.');
        let bookId = String(payload.bookId || '');
        if (payload.newBook) bookId = (await api.world_books.create({ name: String(payload.newBook).slice(0, 200), description: '드라마투르그 작업실에서 만듦' }, user)).id;
        if (!bookId) throw new Error('저장할 로어북을 골라 주세요.');
        const e = await api.world_books.entries.create(bookId, { key: keys, content: text, comment: title }, user);
        s.savedAs = { type: 'entry', id: e?.id || '', bookId, name: title };
        await saveSession(chatId, s, user);
        return { saved: s.savedAs, session: s, sessions: await listSessions(chatId, user) };
      }
      case 'studioSettings': {
        const st = await settings(user);
        return { guides: st.guides, defaults: DEFAULT_STUDIO_GUIDES, connectionId: st.connectionId };
      }
      case 'studioSetGuide': {
        const st = await settings(user);
        const kind = payload.kind;
        if (!(kind in DEFAULT_STUDIO_GUIDES)) throw new Error('알 수 없는 지침입니다.');
        const text = String(payload.text || '').replace(/\r\n/g, '\n').trim();
        st.guides[kind] = !text || text === DEFAULT_STUDIO_GUIDES[kind].trim() ? null : text.slice(0, 20000);
        await put('studio/settings.json', st, user);
        return { guides: st.guides };
      }
      case 'studioSetConnection': {
        const st = await settings(user);
        st.connectionId = String(payload.connectionId || '');
        await put('studio/settings.json', st, user);
        return { connectionId: st.connectionId };
      }
      default: return null;
    }
  }
  return { run };
}
