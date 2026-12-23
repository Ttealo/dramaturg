import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyOnly, pickMessages, materialSections, studioPrompt, parseStudioJson, normResult, normFinal, roughTokens, personEntryText, mesExample, DEFAULT_STUDIO_GUIDES } from '../src/studio.js';
import { createService } from '../src/service.js';

test('본문만·범위 고르기', () => {
  assert.equal(bodyOnly('안녕\n<Ledger a="1">x</Ledger>\n🕒 오후 3시 ｜ 📍 도서관\n끝'), '안녕\n\n끝');
  const list = Array.from({ length: 30 }, (_, i) => ({ content: `m${i + 1}` }));
  assert.equal(pickMessages(list, { mode: 'last', n: 5 })[0].n, 26);
  assert.equal(pickMessages(list, { mode: 'all' }).length, 30);
  assert.deepEqual(pickMessages(list, { mode: 'range', from: 3, to: 4 }).map((m) => m.n), [3, 4]);
  assert.equal(pickMessages(list, { mode: 'last', n: 0 }).length, 0);
});

test('재료 글과 프롬프트', () => {
  const sec = materialSections({
    messages: [{ n: 1, is_user: false, name: '나레이터', content: '미나가 웃었다.\n<Ledger>x</Ledger>' }],
    memory: { items: ['미나는 사서다'], entities: [{ name: '미나', description: '사서', topFacts: ['안경'] }] },
    books: [{ id: 'b1', name: '도시', entries: [{ comment: '도서관', key: ['도서관'], content: '3층 열람실' }] }],
    state: { time: '오후 3시', place: '도서관', met: ['미나'] },
    extra: '조용한 성격',
  });
  assert.deepEqual(sec.map((s) => s.key), ['messages', 'memory', 'book:b1', 'state', 'extra']);
  assert.ok(!sec[0].text.includes('Ledger'));
  const msgs = studioPrompt({ kind: 'person', step: 'draft', target: '미나', sections: sec });
  assert.equal(msgs[0].content, DEFAULT_STUDIO_GUIDES.person);
  assert.ok(msgs[1].content.includes('<materials>') && msgs[1].content.includes('3층 열람실'));
  // 고쳐 쓰기는 재료 원문 없이 초안·사실·답만
  const rev = studioPrompt({ kind: 'person', step: 'revise', target: '미나', session: { draft: { name: '미나' }, facts: [{ text: '사서', kind: 'author' }], qa: [{ q: '말투?', a: '존댓말' }, { q: '나이?', a: '' }] } });
  assert.ok(!rev[1].content.includes('<materials>'));
  assert.ok(rev[1].content.includes('A: 존댓말') && !rev[1].content.includes('나이?'));
  assert.ok(rev[1].content.includes('[author] 사서'));
  // 방향 추천은 options 틀만
  const sug = studioPrompt({ kind: 'person', step: 'suggest', session: { draft: {} }, question: '말투?' });
  assert.ok(!sug[0].content.includes('"draft"') && sug[1].content.includes('"options"'));
});

test('응답 읽기', () => {
  const o = parseStudioJson('여기 있어요\n```json\n{"draft":{"name":"미나","description":"d","personality":"p","examples":"e","scenario":"버림"},"facts":[{"text":"사서","kind":"known","source":"msg #1"},{"text":"x","kind":"이상"}],"questions":["a","b","c","d"],"enough":true}\n```');
  const r = normResult('person', o);
  assert.deepEqual(Object.keys(r.draft), ['name', 'description', 'personality', 'intimate', 'examples']);
  assert.equal(r.facts[1].kind, 'invented');
  assert.equal(r.questions.length, 3);
  assert.equal(r.enough, true);
  assert.deepEqual(normResult('setting', { draft: { name: '도서관', keys: '도서관, 열람실' } }).draft.keys, ['도서관', '열람실']);
  assert.throws(() => parseStudioJson('없음'));
  assert.equal(mesExample('{{char}}: "응"'), '<START>\n{{char}}: "응"');
});

function fakeApi() {
  const files = new Map();
  const calls = [];
  const created = { chars: [], entries: [], books: [] };
  const replies = [];
  return {
    files, calls, created, replies,
    userStorage: {
      getJson: async (p, o) => (files.has(p) ? JSON.parse(files.get(p)) : o.fallback),
      setJson: async (p, v) => { files.set(p, JSON.stringify(v)); },
      delete: async (p) => files.delete(p),
      exists: async (p) => files.has(p),
    },
    chats: { get: async () => ({ id: 'c1', character_id: 'ch1', metadata: { chat_world_book_ids: ['wb2'], dramaturg: { cast: [{ name: '미나' }], state: { time: '오후 3시', place: '도서관', met: ['미나'] } } } }) },
    characters: {
      get: async () => ({ id: 'ch1', name: '나레이터', description: '세계', personality: '', extensions: { world_book_ids: ['wb1'] } }),
      create: async (x) => { created.chars.push(x); return { id: 'new1', ...x }; },
    },
    world_books: {
      getGlobal: async () => [],
      get: async (id) => ({ id, name: id === 'wb1' ? '도시' : '채팅책' }),
      list: async () => ({ data: [{ id: 'wb1', name: '도시' }, { id: 'wb2', name: '채팅책' }] }),
      create: async (x) => { created.books.push(x); return { id: 'wb9', ...x }; },
      entries: {
        list: async (id) => ({ data: id === 'wb1' ? [{ id: 'e1', comment: '도서관', key: ['도서관'], content: '3층 열람실' }, { id: 'e2', comment: '시장', key: ['시장'], content: '북문' }] : [] }),
        create: async (bid, x) => { created.entries.push({ bid, ...x }); return { id: 'ne1' }; },
      },
    },
    memories: { cortex: { query: async (q) => { calls.push(['memory', q.queryText]); return { memories: [{ content: '미나는 안경을 쓴다' }], entityContext: [{ name: '미나', description: '사서', topFacts: [] }] }; } } },
    connections: { list: async () => [{ id: 'cn1', name: '기본', model: 'm', is_default: true }] },
    chat: { getMessages: async () => [{ is_user: true, content: '안녕' }, { is_user: false, name: '나레이터', content: '미나가 책을 건넸다.' }] },
    generate: { quiet: async (req) => { calls.push(['gen', req]); return { content: replies.shift() || '{}' }; } },
    presets: { getActive: async () => null },
    log: { warn() {}, info() {} },
  };
}

test('작업실 흐름: 세션 → 재기 → 초안 → 고쳐 쓰기 → 저장', async () => {
  const api = fakeApi();
  const s = createService(api);
  const init = await s.run({ type: 'studioInit', chatId: 'c1' }, 'me');
  assert.deepEqual(init.books.map((b) => [b.id, b.from]), [['wb1', '캐릭터 카드'], ['wb2', '채팅']]);
  assert.deepEqual(init.cast, ['미나']);
  assert.equal(init.connections[0].id, 'cn1');
  assert.equal(init.messageCount, 2);

  const edits = { target: '미나', materials: { recent: { mode: 'last', n: 20 }, bodyOnly: true, memory: { on: true, topK: 5 }, books: { wb1: { on: true, entries: ['e1'] } }, state: true }, extra: '조용함', connectionId: 'cn1' };
  const m = await s.run({ type: 'studioMeasure', chatId: 'c1', edits }, 'me');
  assert.deepEqual(m.sections.map((x) => x.key), ['messages', 'memory', 'book:wb1', 'state', 'extra']);
  assert.ok(m.total > 0);
  assert.equal(api.calls.filter((c) => c[0] === 'gen').length, 0, '재기는 모델을 부르지 않는다');

  const { session } = await s.run({ type: 'studioNew', chatId: 'c1', edits }, 'me');
  api.replies.push(JSON.stringify({ draft: { name: '미나', description: '사서', personality: '조용', examples: '{{char}}: "쉿."' }, facts: [{ text: '사서', kind: 'known', source: 'memory' }], questions: ['말투는?', '나이는?'], enough: false }));
  const d = await s.run({ type: 'studioRun', chatId: 'c1', id: session.id, step: 'draft' }, 'me');
  const gen = api.calls.find((c) => c[0] === 'gen')[1];
  assert.equal(gen.connection_id, 'cn1');
  assert.ok(gen.messages[1].content.includes('3층 열람실') && !gen.messages[1].content.includes('북문'), '고른 항목만');
  assert.equal(d.session.stage, 3);
  assert.equal(d.session.qa.length, 2);
  assert.ok(d.sentChars > 0);

  // 답하고 고쳐 쓰기
  api.replies.push(JSON.stringify({ draft: { name: '미나', description: '사서, 25세', personality: '조용', examples: '{{char}}: "쉿."' }, facts: [{ text: '도서관 사서', kind: 'known' }], questions: ['나이는?', '가족은?'], enough: true }));
  const qa = [{ q: '말투는?', a: '존댓말' }, { q: '나이는?', a: '', skipped: true }];
  const r = await s.run({ type: 'studioRun', chatId: 'c1', id: session.id, step: 'revise', edits: { qa, facts: [{ text: '사서', kind: 'author' }] } }, 'me');
  assert.equal(r.session.draft.description, '사서, 25세');
  assert.deepEqual(r.session.facts.map((f) => f.kind), ['author', 'known'], '작가가 정한 사실은 모델이 빠뜨려도 남김');
  assert.deepEqual(r.session.qa.map((x) => x.q), ['말투는?', '나이는?', '가족은?'], '이미 물은 질문은 다시 안 넣음');
  assert.equal(r.session.versions.length, 1);

  // 압축본 없이는 저장 못 함
  await assert.rejects(s.run({ type: 'studioSave', chatId: 'c1', id: session.id, dest: { to: 'card' } }, 'me'), /압축본/);
  // 영문 압축: 압축 지침으로, 재료 원문 없이, 예시 대화는 고를 때만
  const fin = { name: '미나', description: '# 미나 / 25 / female\ncore=quiet / strict', personality: 'speech=polite\n  - "쉿."', post_history: 'Never raises her voice.', dialogue: '' };
  api.replies.push(JSON.stringify(fin));
  const c = await s.run({ type: 'studioRun', chatId: 'c1', id: session.id, step: 'compress', edits: { finalDialogue: false } }, 'me');
  const cg = api.calls.filter((x) => x[0] === 'gen').at(-1)[1];
  assert.equal(cg.messages[0].content, DEFAULT_STUDIO_GUIDES.personFinal);
  assert.ok(cg.messages[1].content.includes('Leave dialogue empty') && !cg.messages[1].content.includes('<materials>'));
  assert.equal(c.session.final.post_history, 'Never raises her voice.');
  assert.equal(c.session.finalDraft, JSON.stringify(c.session.draft));
  // 카드로 저장: 압축본 그대로
  const sv = await s.run({ type: 'studioSave', chatId: 'c1', id: session.id, dest: { to: 'card' } }, 'me');
  assert.equal(sv.saved.type, 'card');
  const ch = api.created.chars[0];
  assert.equal(ch.description, fin.description);
  assert.equal(ch.post_history_instructions, 'Never raises her voice.');
  assert.equal(ch.mes_example, '');
  assert.ok(!('scenario' in ch) && !('first_mes' in ch));
  // 새 로어북에 설정 항목으로
  const { session: s2 } = await s.run({ type: 'studioNew', chatId: 'c1', edits: { kind: 'setting', target: '열람실', draft: { name: '열람실', keys: ['열람실'], content: '조용한 곳' }, final: { name: '열람실', keys: ['열람실', '3층'], content: 'type=reading room\nrules=silence' } } }, 'me');
  const sv2 = await s.run({ type: 'studioSave', chatId: 'c1', id: s2.id, dest: { to: 'book', newBook: '새 책' } }, 'me');
  assert.equal(sv2.saved.bookId, 'wb9');
  assert.equal(sv2.saved.group, 'I', '분류가 없으면 정보');
  assert.deepEqual(api.created.entries[0].key, ['열람실', '3층']);
  assert.equal(api.created.entries[0].content, 'type=reading room\nrules=silence');
  const list = await s.run({ type: 'studioInit', chatId: 'c1' }, 'me');
  assert.equal(list.sessions.length, 2);
  await s.run({ type: 'studioDelete', chatId: 'c1', id: s2.id }, 'me');
  assert.equal((await s.run({ type: 'studioInit', chatId: 'c1' }, 'me')).sessions.length, 1);
});

test('압축 지침: 영문·성인 칸', () => {
  const g = DEFAULT_STUDIO_GUIDES.personFinal;
  assert.ok(g.includes('except quoted speech lines, which stay in Korean'));
  assert.ok(g.includes('intimate=(adults only) body traits / how their temperament plays out in intimate scenes / aftercare'));
  assert.ok(g.includes('stated as 18 or older; otherwise leave the line out'));
  assert.ok(DEFAULT_STUDIO_GUIDES.settingFinal.includes('keys stay in Korean'));
  const p = studioPrompt({ kind: 'person', step: 'compress', guide: g, session: { draft: { name: '미나' } }, dialogue: true });
  assert.ok(p[1].content.includes('Also write dialogue'));
  assert.equal(normFinal('person', { description: 'd', extra: 'x' }).post_history, '');
  assert.equal(normFinal('setting', { name: '등대', group: 'l' }).group, 'L');
  assert.equal(normFinal('setting', { name: '조합', group: 'L|I' }).group, 'I');
  assert.equal(personEntryText({ name: '미나', description: '{{char}} = 사서' }), '미나 = 사서');
  assert.ok(DEFAULT_STUDIO_GUIDES.settingFinal.includes('"group":"L|I"'));
  assert.equal(personEntryText({ description: 'a', personality: 'b', post_history: 'Never c.' }), 'a\nb\nNever c.');
  assert.ok(roughTokens('hello world') < roughTokens('안녕하세요반가워요'));
});

test('작업실 지침·연결 설정', async () => {
  const s = createService(fakeApi());
  await s.run({ type: 'studioSetGuide', kind: 'person', text: DEFAULT_STUDIO_GUIDES.person }, 'me');
  assert.equal((await s.run({ type: 'studioSettings' }, 'me')).guides.person, null, '기본과 같으면 기본 사용');
  await s.run({ type: 'studioSetGuide', kind: 'person', text: 'my guide' }, 'me');
  assert.equal((await s.run({ type: 'studioSettings' }, 'me')).guides.person, 'my guide');
  await s.run({ type: 'studioSetConnection', connectionId: 'cn1' }, 'me');
  const { session } = await s.run({ type: 'studioNew', chatId: 'c1' }, 'me');
  assert.equal(session.connectionId, 'cn1', '새 세션은 기본 연결을 따름');
  await assert.rejects(s.run({ type: 'studioRun', chatId: 'c1', id: session.id, step: 'revise' }, 'me'), /초안/);
});

test('전개 점검: 진단 → 주고받기 → 연출 메모 1회·지속', async () => {
  const api = fakeApi();
  const s = createService(api);
  const { session } = await s.run({ type: 'studioNew', chatId: 'c1', tool: 'check', edits: { focus: ['stuck', 'x'], focusText: '루즈해요', materials: { recent: { mode: 'last', n: 5 }, bodyOnly: true, memory: { on: false }, books: {}, state: true } } }, 'me');
  assert.equal(session.tool, 'check');
  assert.deepEqual(session.focus, ['stuck']);
  api.replies.push(JSON.stringify({ summary: '도서관 장면', issues: [{ text: '긴장이 없다', refs: 'msg #2' }], options: [{ title: '화재 경보', text: '3층에서 경보' }, { title: '편지', text: '책 사이 편지' }], note: 'Introduce a fire alarm on the 3rd floor.' }));
  const d = await s.run({ type: 'studioRun', chatId: 'c1', id: session.id, step: 'diagnose' }, 'me');
  const g1 = api.calls.filter((c) => c[0] === 'gen').at(-1)[1];
  assert.ok(g1.messages[1].content.includes('<materials>') && g1.messages[1].content.includes('unclear where the story goes next') && g1.messages[1].content.includes('루즈해요'));
  assert.equal(d.session.diag.options.length, 2);
  assert.equal(d.session.note, 'Introduce a fire alarm on the 3rd floor.');
  const list = (await s.run({ type: 'studioInit', chatId: 'c1' }, 'me')).sessions;
  assert.equal(list[0].target, '다음 전개 막힘 · 루즈해요');

  api.replies.push(JSON.stringify({ reply: '좋아요, 한 장면 늦추죠.', note: 'Foreshadow smoke first; the alarm rings one scene later.' }));
  const t = await s.run({ type: 'studioRun', chatId: 'c1', id: session.id, step: 'talk', message: '조금 늦게요' }, 'me');
  const g2 = api.calls.filter((c) => c[0] === 'gen').at(-1)[1];
  assert.ok(!g2.messages[1].content.includes('<materials>') && g2.messages[1].content.includes('<diagnosis>') && g2.messages[1].content.endsWith('Author: 조금 늦게요'));
  assert.deepEqual(t.session.talk.map((x) => x.role), ['author', 'dramaturg']);
  assert.equal(t.session.note, 'Foreshadow smoke first; the alarm rings one scene later.');

  // 1회 메모: 첫 생성에서 입력에 묶이고, 다시 생성에도 들어가고, 새 입력에서 사라짐
  await s.run({ type: 'noteAdd', chatId: 'c1', mode: 'once', text: 'ONCE NOTE' }, 'me');
  const k = await s.run({ type: 'noteAdd', chatId: 'c1', mode: 'keep', text: 'KEEP NOTE' }, 'me');
  assert.equal(k.chatNotes.keep.length, 1);
  const hist = (id) => [{ role: 'system', content: 'sys' }, { role: 'user', content: 'hi', __isChatHistory: true, sourceMessageId: id }];
  const ctx = { chatId: 'c1', userId: 'me', generationType: 'normal' };
  const text = (r) => (r.messages || r).map((m) => m.content).join('\n');
  const r1 = await s.intercept(hist('m1'), ctx);
  assert.ok(text(r1).includes('ONCE NOTE') && text(r1).includes('KEEP NOTE'));
  assert.ok(r1.breakdown.some((b) => b.name === '드라마투르그 · 연출 메모'));
  assert.ok(text(await s.intercept(hist('m1'), ctx)).includes('ONCE NOTE'), '다시 생성에는 남음');
  const r3 = await s.intercept(hist('m2'), ctx);
  assert.ok(!text(r3).includes('ONCE NOTE') && text(r3).includes('KEEP NOTE'), '새 입력에서 1회 메모는 사라짐');
  const off = await s.run({ type: 'noteEdit', chatId: 'c1', id: k.chatNotes.keep[0].id, on: false }, 'me');
  assert.equal(off.chatNotes.keep[0].on, false);
  assert.ok(!text(await s.intercept(hist('m3'), ctx)).includes('KEEP NOTE'), '끈 메모는 안 들어감');
  const loaded = await s.run({ type: 'load', chatId: 'c1' }, 'me');
  assert.equal(loaded.chatNotes.once, null);
  await s.run({ type: 'noteEdit', chatId: 'c1', id: k.chatNotes.keep[0].id, remove: true }, 'me');
  assert.equal((await s.run({ type: 'load', chatId: 'c1' }, 'me')).chatNotes.keep.length, 0);
});

test('연기 수위: 고른 축만, 맨 마지막, 모델별 보정, 0.4.2 사칭 방지 이어받기', async () => {
  const api = fakeApi();
  api.connections.list = async () => [{ id: 'cn1', name: '기본', model: 'model-a', is_default: true }, { id: 'cn2', name: '다른', model: 'model-b' }];
  const s = createService(api);
  const hist = [{ role: 'system', content: 'sys' }, { role: 'assistant', content: 'a', __isChatHistory: true }, { role: 'user', content: 'hi', __isChatHistory: true, sourceMessageId: 'm1' }];
  const ctx = { chatId: 'c1', userId: 'me', generationType: 'normal', connectionId: 'cn2' };
  assert.equal(await s.intercept(hist, ctx), hist, '안 정하면 그대로');
  const on = await s.run({ type: 'setChat', chatId: 'c1', stance: { imp: 3, people: 3 } }, 'me');
  assert.deepEqual(on.chatStance, { imp: 3, world: null, people: 3, role: null });
  await s.run({ type: 'noteAdd', chatId: 'c1', mode: 'keep', text: 'KEEP' }, 'me');
  let r = await s.intercept(hist, ctx);
  const at = r.messages.findIndex((m) => String(m.content).includes('<stance>'));
  const txt = r.messages[at].content;
  assert.equal(r.messages[at + 1].content, 'hi', '사용자 입력 바로 앞');
  assert.ok(r.messages.findIndex((m) => String(m.content).includes('KEEP')) < at);
  assert.ok(txt.includes('Level 3 · indirect') && txt.includes('<character_attitude>') && !txt.includes('<world_bias>') && !txt.includes('<user_role>'));
  assert.ok(!txt.includes('{{user}}'));
  assert.ok(r.breakdown.some((b) => b.name === '드라마투르그 · 연기 수위' && b.messageIndex === at));
  // 모델별 보정: model-b의 인물 −2 → 중립(3)이 의심(1)로
  const mb = await s.run({ type: 'setModelBias', model: 'model-b', world: 0, people: -2 }, 'me');
  assert.deepEqual(mb.modelBias, { 'model-b': { world: 0, people: -2 } });
  r = await s.intercept(hist, ctx);
  assert.ok(r.messages.find((m) => String(m.content).includes('<stance>')).content.includes('Level 1 · suspicious'));
  r = await s.intercept(hist, { ...ctx, connectionId: 'cn1' });
  assert.ok(r.messages.find((m) => String(m.content).includes('<stance>')).content.includes('Level 3 · neutral'), '다른 모델엔 보정 없음');
  // 유저 취급 모브, 세계 악몽
  await s.run({ type: 'setChat', chatId: 'c1', stance: { world: 1, role: 4, imp: null } }, 'me');
  const t2 = (await s.intercept(hist, ctx)).messages.find((m) => String(m.content).includes('<stance>')).content;
  assert.ok(t2.includes('nightmare') && t2.includes('Background character') && !t2.includes('<user_portrayal>'));
  assert.equal(await s.intercept(hist, { ...ctx, generationType: 'impersonate' }), hist);
  const loaded = await s.run({ type: 'load', chatId: 'c1' }, 'me');
  assert.deepEqual(loaded.models, ['model-a', 'model-b']);
  assert.deepEqual(loaded.chatStance, { imp: null, world: 1, people: 3, role: 4 });
  await s.run({ type: 'setModelBias', model: 'model-b', world: 0, people: 0 }, 'me');
  assert.deepEqual((await s.run({ type: 'load', chatId: 'c1' }, 'me')).modelBias, {});
});

test('연기 수위: 0.4.2에서 사칭 방지를 켠 채팅은 간접 묘사로', async () => {
  const api = fakeApi();
  await api.userStorage.setJson('chats/c9.json', { judgment: false, sets: [], agency: true });
  const s = createService(api);
  assert.deepEqual((await s.run({ type: 'load', chatId: 'c9' }, 'me')).chatStance, { imp: 3, world: null, people: null, role: null });
});

test('줄 비교', async () => {
  const { lineDiff } = await import('../src/core.js');
  assert.deepEqual(lineDiff('a\nb\nc', 'a\nB\nc\nd').map((x) => x.t + x.s), [' a', '-b', '+B', ' c', '+d']);
  assert.deepEqual(lineDiff('x', 'x').map((x) => x.t), [' ']);
});

test('지침 손보기: 대상 → 수정안 → 주고받기 → 적용 → 되돌리기', async () => {
  const api = fakeApi();
  const s = createService(api);
  const saved = await s.run({ type: 'saveSet', set: { name: '기본 묶음', components: [{ tag: 'Hud', code: 'export default function Hud({hp}){return null}' }], guides: [{ name: '문체', text: 'Write in Korean.\nKeep it short.' }] } }, 'me');
  const setId = saved.set.id, gId = saved.set.guides[0].id, kId = saved.set.components[0].id;
  await s.run({ type: 'setChat', chatId: 'c1', sets: [setId] }, 'me');
  const init = await s.run({ type: 'studioInit', chatId: 'c1' }, 'me');
  const keys = init.targets.map((t) => t.key);
  assert.ok(keys.includes('judgment') && keys.includes(`guide:${setId}:${gId}`) && keys.includes(`format:${setId}:${kId}`) && keys.includes('studio:tune'));
  assert.ok(init.targets.find((t) => t.key === `guide:${setId}:${gId}`).group.includes('이 채팅'));
  const key = `guide:${setId}:${gId}`;
  const { session } = await s.run({ type: 'studioNew', chatId: 'c1', tool: 'tune', edits: { tuneKey: key, problem: '응답이 너무 길어요', attach: 2 } }, 'me');
  assert.equal(session.tool, 'tune');
  api.replies.push(JSON.stringify({ reason: '길이 기준이 없음', changes: [{ what: '분량 줄 추가', why: '짧게' }], text: 'Write in Korean.\nKeep it under 800 characters.' }));
  const p = await s.run({ type: 'studioRun', chatId: 'c1', id: session.id, step: 'propose' }, 'me');
  const g1 = api.calls.filter((c) => c[0] === 'gen').at(-1)[1];
  assert.ok(g1.messages[0].content.includes('instruction tuning') && g1.messages[1].content.includes('Keep it short.') && g1.messages[1].content.includes('응답이 너무 길어요') && g1.messages[1].content.includes('<recent_replies>'));
  assert.equal(p.session.original, 'Write in Korean.\nKeep it short.');
  assert.equal(p.session.proposal.text, 'Write in Korean.\nKeep it under 800 characters.');
  assert.ok(p.session.tuneLabel.includes('문체'));
  api.replies.push(JSON.stringify({ reply: '숫자를 바꿨어요', changes: [], text: 'Write in Korean.\nKeep it under 600 characters.' }));
  const t = await s.run({ type: 'studioRun', chatId: 'c1', id: session.id, step: 'talk', message: '600자로' }, 'me');
  assert.equal(t.session.proposal.text.endsWith('600 characters.'), true);
  assert.equal(t.session.proposal.changes[0].what, '분량 줄 추가', '바뀐 점이 비면 앞의 것을 둔다');
  const a = await s.run({ type: 'studioApply', chatId: 'c1', id: session.id }, 'me');
  assert.equal(a.applied, true);
  let lib = await s.run({ type: 'components' }, 'me');
  assert.equal(lib.sets[0].guides[0].text, 'Write in Korean.\nKeep it under 600 characters.');
  assert.equal(lib.sets[0].components[0].id, kId, '컴포넌트는 그대로');
  // 그 사이 손으로 바뀌면 멈춘다
  await s.run({ type: 'saveSet', set: { ...lib.sets[0], components: lib.sets[0].components.map((k) => ({ ...k, formatLine: k.rawFormat })), guides: [{ ...lib.sets[0].guides[0], text: '손으로 고침' }] } }, 'me');
  const u1 = await s.run({ type: 'studioUndo', chatId: 'c1', id: session.id }, 'me');
  assert.equal(u1.changed, true);
  assert.equal(u1.current, '손으로 고침');
  const u2 = await s.run({ type: 'studioUndo', chatId: 'c1', id: session.id, force: true }, 'me');
  assert.equal(u2.undone, true);
  lib = await s.run({ type: 'components' }, 'me');
  assert.equal(lib.sets[0].guides[0].text, 'Write in Korean.\nKeep it short.');
  // 판정식·작업실 지침·형식 줄도 같은 길로
  const j = await s.run({ type: 'studioNew', chatId: 'c1', tool: 'tune', edits: { tuneKey: 'judgment', attach: 0 } }, 'me');
  api.replies.push(JSON.stringify({ reason: 'r', changes: [], text: '# My judgment' }));
  await s.run({ type: 'studioRun', chatId: 'c1', id: j.session.id, step: 'propose' }, 'me');
  assert.ok(!api.calls.filter((c) => c[0] === 'gen').at(-1)[1].messages[1].content.includes('<recent_replies>'), '첨부 0이면 응답 안 보냄');
  await s.run({ type: 'studioApply', chatId: 'c1', id: j.session.id }, 'me');
  assert.equal((await s.run({ type: 'load', chatId: 'c1' }, 'me')).judgment, '# My judgment');
  const f = await s.run({ type: 'studioNew', chatId: 'c1', tool: 'tune', edits: { tuneKey: `format:${setId}:${kId}`, attach: 0 } }, 'me');
  api.replies.push(JSON.stringify({ reason: 'r', changes: [], text: '<Hud hp="0-100"/> once at the end' }));
  await s.run({ type: 'studioRun', chatId: 'c1', id: f.session.id, step: 'propose' }, 'me');
  await s.run({ type: 'studioApply', chatId: 'c1', id: f.session.id }, 'me');
  assert.equal((await s.run({ type: 'components' }, 'me')).sets[0].components[0].formatLine, '<Hud hp="0-100"/> once at the end');
  const w = await s.run({ type: 'studioNew', chatId: 'c1', tool: 'tune', edits: { tuneKey: 'studio:check', attach: 0 } }, 'me');
  api.replies.push(JSON.stringify({ reason: 'r', changes: [], text: '# custom check' }));
  await s.run({ type: 'studioRun', chatId: 'c1', id: w.session.id, step: 'propose' }, 'me');
  await s.run({ type: 'studioApply', chatId: 'c1', id: w.session.id }, 'me');
  assert.equal((await s.run({ type: 'studioSettings' }, 'me')).guides.check, '# custom check');
  const list = (await s.run({ type: 'studioInit', chatId: 'c1' }, 'me')).sessions;
  assert.ok(list.some((x) => x.tool === 'tune' && x.target.includes('판정식') && x.applied === 1));
});

test('지침 손보기: 모델이 머리말까지 따라 쓰면 걷어 낸다', async () => {
  const { normTune, tunePrompt } = await import('../src/studio.js');
  assert.equal(normTune({ text: 'name: 판정식\n---\n# Judgment\nline' }).text, '# Judgment\nline');
  assert.equal(normTune({ text: '<instruction>\n# A\n</instruction>' }).text, '# A');
  assert.equal(normTune({ text: '# A\n---\nB' }).text, '# A\n---\nB', '본문 속 ---는 그대로');
  assert.equal(normTune({ text: '' }, 'old').text, 'old');
  const m = tunePrompt({ step: 'propose', target: { label: '판정 · 판정식', text: '# A' } });
  assert.ok(m[1].content.includes('<instruction>\n# A\n</instruction>') && m[1].content.indexOf('판정 · 판정식') < m[1].content.indexOf('<instruction>'));
});

test('전개 점검: 메모의 {{user}}는 말로 바꿔 넣고, 로어북 항목으로도 저장한다', async () => {
  const { notePrompt } = await import('../src/studio.js');
  const p = notePrompt(["Prompt {{user}}'s first choice. {{char}} waits."]);
  assert.ok(!p.includes('{{') && p.includes("the user's character's first choice") && p.includes('the main character waits'));
  const api = fakeApi();
  const s = createService(api);
  const { session } = await s.run({ type: 'studioNew', chatId: 'c1', tool: 'check', edits: { note: 'An employer hides a secret.' } }, 'me');
  await assert.rejects(s.run({ type: 'studioNoteBook', chatId: 'c1', id: session.id, bookId: 'wb1', keys: '' }, 'me'), /키워드/);
  const r = await s.run({ type: 'studioNoteBook', chatId: 'c1', id: session.id, bookId: 'wb1', title: '의뢰인의 비밀', keys: '의뢰인, 여관' }, 'me');
  assert.deepEqual(api.created.entries.at(-1), { bid: 'wb1', key: ['의뢰인', '여관'], content: 'An employer hides a secret.', comment: '의뢰인의 비밀' });
  assert.equal(r.saved.name, '의뢰인의 비밀');
  await s.run({ type: 'studioNoteBook', chatId: 'c1', id: session.id, newBook: '전개 메모', keys: ['의뢰인'] }, 'me');
  assert.equal(api.created.books.at(-1).name, '전개 메모');
  assert.equal(api.created.entries.at(-1).bid, 'wb9');
  // 1회·지속 메모는 그대로
  assert.equal((await s.run({ type: 'load', chatId: 'c1' }, 'me')).chatNotes.once, null);
});

test('작업실 멈추기: 도는 호출을 취소하고 작업은 그대로 둔다', async () => {
  const api = fakeApi();
  let seen = null;
  api.generate.quiet = (req) => new Promise((res, rej) => {
    seen = req.signal;
    req.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  });
  const s = createService(api);
  const { session } = await s.run({ type: 'studioNew', chatId: 'c1', edits: { target: '미나', materials: { recent: { mode: 'none' }, memory: { on: false }, books: {} } } }, 'me');
  const p = s.run({ type: 'studioRun', chatId: 'c1', id: session.id, step: 'draft' }, 'me');
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(seen && !seen.aborted, '신호가 모델 호출에 넘어감');
  assert.deepEqual(await s.run({ type: 'studioStop', chatId: 'c1', id: session.id }, 'me'), { stopped: true });
  await assert.rejects(p, /멈췄습니다/);
  const after = await s.run({ type: 'studioGet', chatId: 'c1', id: session.id }, 'me');
  assert.equal(after.session.draft, null, '초안은 그대로(없음)');
  assert.deepEqual(await s.run({ type: 'studioStop', chatId: 'c1', id: session.id }, 'me'), { stopped: false }, '도는 게 없으면 false');
});
