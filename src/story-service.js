import { STORY_ID_RE, normStory, activeCast, activeBooks, storyPrompt, linkPrompt, parseLoreKeys, wiPlan, cardSheet, sheetEntry, digestMessages, parseDigest, classifyMessages, parseClassify, bookKeys, mergeKeys, prefixKey, makeKey, bookTags, BOOK_TAG_KEY, LORE_TAG } from './story.js';

// 드라마투르그 · 이야기 구성 백엔드(0.6.0).
// host: { getStory(chatId,user), putStory(chatId,user,story), callModel(messages,user,maxTokens) }
// 고치는 것: 채팅 로어북 목록(드라마투르그가 붙인 것만 떼고 붙임), 로어북 정보의 세계 태그,
//           로어북 항목의 반응 키워드(C_/L_/I_ 하나를 더하기만 하고, 붙인 것은 기록해 「떼기」로 되돌림)
const CLASSIFY_BATCH = 120;

export function createStory(api, host) {
  const cacheOf = new Map(); // key → { at, v }
  const cached = async (key, ms, fn) => {
    const hit = cacheOf.get(key);
    if (hit && Date.now() - hit.at < ms) return hit.v;
    const v = await fn();
    cacheOf.set(key, { at: Date.now(), v });
    if (cacheOf.size > 300) cacheOf.clear();
    return v;
  };
  const drop = (prefix) => { for (const k of cacheOf.keys()) if (k.startsWith(prefix)) cacheOf.delete(k); };

  async function pages(fn, limit = 200, cap = 2000) {
    const out = [];
    for (let offset = 0; offset < cap; offset += limit) {
      const r = await fn(limit, offset);
      const data = Array.isArray(r?.data) ? r.data : Array.isArray(r) ? r : [];
      out.push(...data);
      if (data.length < limit || (Number.isFinite(r?.total) && out.length >= r.total)) break;
    }
    return out;
  }
  const allCards = (user) => cached(`${user}:cards`, 30000, async () => (await pages((limit, offset) => api.characters.list({ limit, offset, userId: user })))
    .map((c) => ({ id: c.id, name: c.name || '', tags: Array.isArray(c.tags) ? c.tags : [], books: Array.isArray(c.extensions?.world_book_ids) ? c.extensions.world_book_ids.filter((x) => STORY_ID_RE.test(x)) : [] })));
  const allBooks = (user) => cached(`${user}:books`, 30000, async () => (await pages((limit, offset) => api.world_books.list({ limit, offset, userId: user })))
    .map((b) => ({ id: b.id, name: b.name || '', tags: bookTags(b) })));
  const entriesOf = (bookId, user) => cached(`${user}:e:${bookId}`, 30000, async () => {
    try { return await pages((limit, offset) => api.world_books.entries.list(bookId, { limit, offset, userId: user }), 200, 3000); } catch { return []; }
  });
  const cardOf = (id, user) => cached(`${user}:card:${id}`, 60000, async () => { try { return await api.characters.get(id, user); } catch { return null; } });

  // 세계 태그로 모으기: 그 태그 카드 + 카드들에 연결된 로어북 + 세계 태그를 단 로어북
  async function scan(tag, user) {
    const [cards, books] = await Promise.all([allCards(user), allBooks(user)]);
    const tags = [...new Set([...cards.flatMap((c) => c.tags), ...books.flatMap((b) => b.tags)])].sort((a, b) => a.localeCompare(b, 'ko'));
    if (!tag) return { tags, cards: [], books: [], allCards: cards.map(({ id, name }) => ({ id, name })), allBooks: books.map(({ id, name, tags: t }) => ({ id, name, tags: t })) };
    const tc = cards.filter((c) => c.tags.includes(tag));
    const byId = new Map(books.map((b) => [b.id, b]));
    const bookIds = [...new Set([...tc.flatMap((c) => c.books), ...books.filter((b) => b.tags.includes(tag)).map((b) => b.id)])].filter((id) => byId.has(id));
    return {
      tags,
      cards: tc.map(({ id, name }) => ({ id, name })),
      books: bookIds.map((id) => ({ id, name: byId.get(id).name, tagged: byId.get(id).tags.includes(tag) })),
      allCards: cards.map(({ id, name }) => ({ id, name })),
      allBooks: books.map(({ id, name, tags: t }) => ({ id, name, tags: t })),
    };
  }

  // 태그로 다시 모은 목록을 지금 구성에 합친다(뺀 것·직접 넣은 것·블록은 남긴다).
  function mergeScan(st, found) {
    const cast = st.cast.slice();
    for (const c of found.cards) if (!cast.some((x) => x.charId === c.id)) cast.push({ charId: c.id, name: c.name, key: makeKey('C', c.name), off: false, core: false, extra: false, block: '', at: 0 });
    const books = st.books.slice();
    for (const b of found.books) if (!books.some((x) => x.id === b.id)) books.push({ id: b.id, name: b.name, off: false, extra: false });
    return normStory({ ...st, cast, books });
  }

  // 채팅 로어북: 드라마투르그가 붙인 것만 바꾼다.
  async function syncChatBooks(chatId, st, user) {
    const chat = await api.chats.get(chatId, user);
    if (!chat) throw new Error('채팅을 찾지 못했습니다.');
    const existing = Array.isArray(chat.metadata?.chat_world_book_ids) ? chat.metadata.chat_world_book_ids : [];
    const mine = new Set(st.attached);
    const userOwned = existing.filter((id) => !mine.has(id));
    const want = st.on ? activeBooks(st).map((b) => b.id) : [];
    const next = [...new Set([...userOwned, ...want])];
    const attached = want.filter((id) => !userOwned.includes(id));
    if (JSON.stringify(next) !== JSON.stringify(existing)) {
      await api.chats.update(chatId, { metadata: { ...(chat.metadata || {}), chat_world_book_ids: next } }, user);
    }
    return { ...st, attached };
  }

  // 구성을 저장할 때마다 채팅 로어북도 맞춘다(「저장」을 따로 안 눌러도 붙고 떨어지게).
  async function commit(chatId, st, user) {
    const synced = await syncChatBooks(chatId, normStory(st), user);
    await host.putStory(chatId, user, normStory(synced));
  }
  async function perBookKeys(st, user) {
    const out = {};
    for (const b of st.books) out[b.id] = bookKeys(await entriesOf(b.id, user));
    return out;
  }

  async function view(chatId, user) {
    const st = await host.getStory(chatId, user);
    return { story: st, bookKeys: await perBookKeys(st, user) };
  }

  async function save(chatId, raw, user) {
    const cur = await host.getStory(chatId, user);
    let st = normStory({ ...cur, ...raw, attached: cur.attached, keyed: cur.keyed });
    await commit(chatId, st, user);
    return view(chatId, user);
  }

  async function tagBook(bookId, tag, on, user) {
    if (!STORY_ID_RE.test(bookId) || !String(tag || '').trim()) throw new Error('로어북과 세계 태그를 골라 주세요.');
    const b = await api.world_books.get(bookId, user);
    if (!b) throw new Error('로어북을 찾지 못했습니다.');
    const tags = new Set(bookTags(b));
    if (on) tags.add(String(tag).trim()); else tags.delete(String(tag).trim());
    const metadata = { ...(b.metadata || {}) };
    if (tags.size) metadata[BOOK_TAG_KEY] = [...tags]; else delete metadata[BOOK_TAG_KEY];
    await api.world_books.update(bookId, { metadata }, user);
    drop(`${user}:books`);
    return { tags: [...tags] };
  }

  // 최초 정리하기: 블록 없는 카드(또는 고른 카드)만 모델 1회 + 키워드 없는 로어북 항목 나누기
  async function digest(chatId, { ids = null, books = true } = {}, user) {
    let st = await host.getStory(chatId, user);
    const cast = activeCast(st);
    const target = ids ? cast.filter((c) => ids.includes(c.charId)) : cast.filter((c) => !c.block);
    const report = { cards: 0, keys: 0, calls: 0 };
    if (target.length) {
      const cards = [];
      for (const c of target) {
        const card = await cardOf(c.charId, user);
        if (card) cards.push({ id: c.charId, name: card.name || c.name, core: c.core, description: card.description, personality: card.personality, scenario: card.scenario });
      }
      const others = cast.filter((c) => !target.includes(c)).map((c) => c.name);
      if (cards.length) {
        const text = await host.callModel(digestMessages(cards, { names: others, rel: true }), user, 4000, chatId);
        report.calls++;
        const { blocks, rel } = parseDigest(text, cards.map((c) => c.id));
        st = { ...st, cast: st.cast.map((c) => (blocks[c.charId] ? { ...c, block: blocks[c.charId], at: Date.now() } : c)) };
        if (rel) {
          const old = st.rel.split('\n').map((l) => l.trim()).filter(Boolean);
          st.rel = [...old, ...rel.split('\n').filter((l) => !old.includes(l.trim()))].join('\n');
        }
        report.cards = Object.keys(blocks).length;
      }
    }
    if (books) {
      const keyed = st.keyed.slice();
      for (const b of activeBooks(st)) {
        const todo = (await entriesOf(b.id, user)).filter((e) => !e.disabled && !e.constant && !prefixKey(e.key));
        for (let i = 0; i < todo.length; i += CLASSIFY_BATCH) {
          const batch = todo.slice(i, i + CLASSIFY_BATCH);
          const text = await host.callModel(classifyMessages(batch), user, 3000, chatId);
          report.calls++;
          for (const r of parseClassify(text, batch.map((e) => e.id))) {
            const e = batch.find((x) => x.id === r.id);
            await api.world_books.entries.update(e.id, { key: [...(e.key || []), r.key] }, user);
            keyed.push({ entryId: e.id, bookId: b.id, key: r.key });
            report.keys++;
          }
        }
        drop(`${user}:e:${b.id}`);
      }
      st = { ...st, keyed };
    }
    st = normStory(st);
    await commit(chatId, st, user);
    return { ...(await view(chatId, user)), report };
  }

  // 붙인 키워드 떼기(로어북 하나 또는 전부)
  async function unkey(chatId, bookId, user) {
    const st = await host.getStory(chatId, user);
    const keep = [], done = [];
    for (const k of st.keyed) {
      if (bookId && k.bookId !== bookId) { keep.push(k); continue; }
      try {
        const e = await api.world_books.entries.get(k.entryId, user);
        if (e) await api.world_books.entries.update(k.entryId, { key: (e.key || []).filter((x) => x !== k.key) }, user);
        done.push(k);
      } catch { keep.push(k); }
      drop(`${user}:e:${k.bookId}`);
    }
    await commit(chatId, normStory({ ...st, keyed: keep }), user);
    return { ...(await view(chatId, user)), removed: done.length };
  }

  // 키워드 직접 고치기(항목 하나)
  async function setEntryKey(chatId, { bookId, entryId, kind, name }, user) {
    const e = await api.world_books.entries.get(entryId, user);
    if (!e) throw new Error('항목을 찾지 못했습니다.');
    const key = kind ? makeKey(kind, name) : '';
    const old = prefixKey(e.key);
    const keys = (e.key || []).filter((x) => x !== old);
    if (key) keys.push(key);
    await api.world_books.entries.update(entryId, { key: keys }, user);
    const st = await host.getStory(chatId, user);
    const keyed = st.keyed.filter((k) => k.entryId !== entryId);
    if (key) keyed.push({ entryId, bookId, key });
    await commit(chatId, normStory({ ...st, keyed }), user);
    drop(`${user}:e:${bookId}`);
    return view(chatId, user);
  }
  async function bookEntries(bookId, user) {
    return (await entriesOf(bookId, user)).filter((e) => !e.disabled).map((e) => ({ id: e.id, comment: e.comment || '', key: prefixKey(e.key), keys: (e.key || []).filter((k) => k !== prefixKey(e.key)).slice(0, 4), constant: !!e.constant }));
  }

  // 작업실에서 저장한 결과를 이야기 구성에 잇는다.
  async function onStudioSaved(chatId, saved, kind, user) {
    const st = await host.getStory(chatId, user);
    if (!st.on || !saved?.id) return;
    if (saved.type === 'card') {
      if (st.cast.some((c) => c.charId === saved.id)) return;
      await commit(chatId, normStory({ ...st, cast: [...st.cast, { charId: saved.id, name: saved.name, extra: true }] }), user);
      drop(`${user}:cards`);
      return;
    }
    if (saved.type === 'entry' && saved.bookId) {
      const key = makeKey(kind === 'person' ? 'C' : saved.group === 'L' ? 'L' : 'I', saved.name);
      const e = await api.world_books.entries.get(saved.id, user);
      if (e && key && !prefixKey(e.key)) await api.world_books.entries.update(saved.id, { key: [...(e.key || []), key] }, user);
      let next = { ...st, keyed: key ? [...st.keyed, { entryId: saved.id, bookId: saved.bookId, key }] : st.keyed };
      if (!st.books.some((b) => b.id === saved.bookId)) {
        let name = '';
        try { name = (await api.world_books.get(saved.bookId, user))?.name || ''; } catch {}
        next = { ...next, books: [...st.books, { id: saved.bookId, name, extra: true }] };
      }
      await commit(chatId, next, user);
      drop(`${user}:e:${saved.bookId}`);
    }
  }

  // 프롬프트에 넣을 두 글
  async function promptParts(chatId, user) {
    const st = await host.getStory(chatId, user);
    if (!st.on) return null;
    const keys = mergeKeys(st, await perBookKeys(st, user));
    return { story: storyPrompt(st), link: linkPrompt(keys, st.link) };
  }

  // 로어북 가로채기: 직전 응답 lore 태그 키워드 → 카드 원본 + C_/L_/I_ 항목만 켜기
  async function worldInfo(ctx) {
    try {
      const chatId = ctx?.chatId, user = ctx?.userId;
      if (!STORY_ID_RE.test(chatId || '') || typeof user !== 'string' || !user) return undefined;
      const st = await host.getStory(chatId, user);
      if (!st.on) return undefined;
      const msgs = Array.isArray(ctx.messages) ? ctx.messages : [];
      let keys = [];
      for (let i = msgs.length - 1; i >= 0; i--) {
        const m = msgs[i];
        if (m?.role === 'assistant' && !m.is_user) { keys = parseLoreKeys(m.content); break; }
      }
      const want = new Set(keys);
      const plan = wiPlan(ctx.entries, activeBooks(st).map((b) => b.id), keys);
      const tpl = (ctx.entries || []).find((e) => !e.constant) || null;
      const additionalEntries = [];
      for (const c of activeCast(st)) {
        if (!want.has(c.key)) continue;
        const card = await cardOf(c.charId, user);
        if (card) additionalEntries.push(sheetEntry(`card-${c.charId}`, c.key, cardSheet(card), tpl));
      }
      if (!plan.forced.length && !plan.disabled.length && !additionalEntries.length) return undefined;
      return { forced: plan.forced, disabled: plan.disabled, additionalEntries };
    } catch (error) {
      try { api.log?.warn?.(`드라마투르그: 이야기 구성 로어북을 적용하지 못했습니다 — ${error?.message || error}`); } catch {}
      return undefined;
    }
  }

  async function run(payload, user) {
    const chatId = payload.chatId;
    const needChat = () => { if (!STORY_ID_RE.test(chatId || '')) throw new Error('채팅을 먼저 열어 주세요.'); };
    switch (payload.type) {
      case 'storyLoad': { needChat(); const v = await view(chatId, user); return { ...v, scan: await scan(v.story.tag, user) }; }
      case 'storyScan': {
        needChat();
        const found = await scan(String(payload.tag || ''), user);
        if (!payload.apply) return { scan: found };
        const st = mergeScan({ ...(await host.getStory(chatId, user)), tag: String(payload.tag || '') }, found);
        await commit(chatId, st, user);
        return { ...(await view(chatId, user)), scan: found };
      }
      case 'storySave': { needChat(); return save(chatId, payload.story || {}, user); }
      case 'storyTagBook': { const r = await tagBook(payload.bookId, payload.tag, payload.on !== false, user); return { ...r, ...(STORY_ID_RE.test(chatId || '') ? { scan: await scan(String(payload.tag || ''), user) } : {}) }; }
      case 'storyDigest': { needChat(); return digest(chatId, { ids: Array.isArray(payload.ids) ? payload.ids : null, books: payload.books !== false }, user); }
      case 'storyUnkey': { needChat(); return unkey(chatId, payload.bookId || null, user); }
      case 'storyEntries': { return { entries: await bookEntries(payload.bookId, user) }; }
      case 'storySetKey': { needChat(); return setEntryKey(chatId, payload, user); }
      case 'storyCard': {
        if (!STORY_ID_RE.test(payload.charId || '')) throw new Error('카드를 골라 주세요.');
        const c = await cardOf(payload.charId, user);
        if (!c) throw new Error('카드를 찾지 못했습니다.');
        return { card: { name: c.name || '', description: c.description || '', personality: c.personality || '', scenario: c.scenario || '', system_prompt: c.system_prompt || '' } };
      }
      case 'storyPreview': { needChat(); return { parts: await promptParts(chatId, user) }; }
      default: return null;
    }
  }

  return { run, worldInfo, promptParts, onStudioSaved, LORE_TAG };
}
