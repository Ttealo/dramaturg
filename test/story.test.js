import test from 'node:test';
import assert from 'node:assert/strict';
import { normStory, storyPrompt, linkPrompt, parseLoreKeys, wiPlan, parseDigest, parseClassify, bookKeys, mergeKeys, makeKey, sheetEntry, cardSheet, nameChar } from '../src/story.js';
import { createService } from '../src/service.js';

test('키워드 이름: 공백과 못 쓰는 글자를 뺀다', () => {
  assert.equal(makeKey('C', '하얀 까마귀'), 'C_하얀까마귀');
  assert.equal(makeKey('L', '등대 탑|대기실'), 'L_등대탑대기실');
  assert.equal(makeKey('X', '서진'), '');
});

test('이야기 블록: 나레이터·문체·주역/조연·관계, 프리셋 문체면 문체 빠짐', () => {
  const st = normStory({
    on: true,
    narrator: { charId: 'n1', story: '안개 낀 항구 추리극', style: '건조한 삼인칭' },
    cast: [
      { charId: 'n1', name: '나레이터', block: '- 나레이터: {}' },
      { charId: 'a', name: '서진', core: true, block: '- 서진: { 29 · M }' },
      { charId: 'b', name: '미나', block: '- 미나: { 38 · F }' },
      { charId: 'c', name: '빠짐', off: true, block: '- 빠짐' },
      { charId: 'd', name: '블록없음' },
    ],
    rel: '- 서진 ↔ 미나: 옛 동료',
  });
  const p = storyPrompt(st);
  assert.match(p, /<story>\n안개 낀 항구 추리극\n<\/story>/);
  assert.match(p, /<style>\n건조한 삼인칭\n<\/style>/);
  assert.match(p, /## Core\n- 서진: \{ 29 · M \}\n\n## Cast\n- 미나: \{ 38 · F \}\n- 블록없음/);
  assert.match(p, /# Relationship\n- 서진 ↔ 미나: 옛 동료/);
  assert.doesNotMatch(p, /빠짐|나레이터: \{\}/);
  st.narrator.presetStyle = true;
  assert.doesNotMatch(storyPrompt(st), /<style>/);
  assert.equal(storyPrompt({ ...st, on: false }), '');
});

test('연결란: 목록이 있을 때만, 지어낸 키워드는 뺌', () => {
  assert.equal(linkPrompt({ C: [], L: [], I: [] }), '');
  const t = linkPrompt({ C: ['C_서진', 'C_서진', '서진'], L: ['L_대기실'], I: [] }, 4);
  assert.match(t, /up to 4 keys/);
  assert.match(t, /C_ \(people\): C_서진\n/);
  assert.match(t, /L_ \(places\): L_대기실$/);
  assert.doesNotMatch(t, /I_ \(/);
});

test('lore 태그: 마지막 것의 키워드만', () => {
  const text = '본문 <lore keys="C_보른"></lore> … <lore keys="C_서진|L_대기실|엉터리| I_계약서 "></lore>';
  assert.deepEqual(parseLoreKeys(text), ['C_서진', 'L_대기실', 'I_계약서']);
  assert.deepEqual(parseLoreKeys('없음'), []);
});

test('로어북 가로채기 계획: 고른 로어북의 접두 키워드 항목만 거른다', () => {
  const entries = [
    { id: 'e1', world_book_id: 'w', key: ['서진', 'C_서진'] },
    { id: 'e2', world_book_id: 'w', key: ['대기실', 'L_대기실'] },
    { id: 'e3', world_book_id: 'w', key: ['규칙'] },
    { id: 'e4', world_book_id: 'w', key: ['I_세계'], constant: true },
    { id: 'e5', world_book_id: 'other', key: ['C_남'] },
  ];
  assert.deepEqual(wiPlan(entries, ['w'], ['C_서진']), { forced: ['e1'], disabled: ['e2'] });
});

test('정리 결과 읽기: 아는 id만, 관계는 - 줄만', () => {
  const text = '@@a 서진\n- 서진: { 29 · M | 흉터 }\n\n@@zz\n- 모름\n@@rel\n- 서진 ↔ 미나: 옛 동료\n잡담';
  assert.deepEqual(parseDigest(text, ['a', 'b']), { blocks: { a: '- 서진: { 29 · M | 흉터 }' }, rel: '- 서진 ↔ 미나: 옛 동료' });
  assert.deepEqual(parseClassify('e1 | C | 서진\ne2 | L | 등대 탑\ne9 | I | 없는id\ne1 | I | 중복', ['e1', 'e2']), [
    { id: 'e1', kind: 'C', key: 'C_서진' }, { id: 'e2', kind: 'L', key: 'L_등대탑' },
  ]);
});

test('키워드 블록과 합치기', () => {
  const k = bookKeys([{ key: ['C_서진'] }, { key: ['x', 'L_대기실'] }, { key: ['y'] }, { key: ['I_세계'], constant: true }, { key: ['C_끔'], disabled: true }]);
  assert.deepEqual([k.C, k.L, k.I, k.none, k.constant, k.total], [['C_서진'], ['L_대기실'], [], 1, 1, 4]);
  const st = normStory({ on: true, cast: [{ charId: 'a', name: '보른' }], books: [{ id: 'w' }, { id: 'v', off: true }] });
  assert.deepEqual(mergeKeys(st, { w: k, v: { C: ['C_숨김'], L: [], I: [] } }), { C: ['C_보른', 'C_서진'], L: ['L_대기실'], I: [] });
});

test('카드 원본 항목: 앱 항목 꼴을 모두 채움', () => {
  const e = sheetEntry('card-a', 'C_서진', cardSheet({ name: '서진', description: '설명', personality: '' }), { position: 1, depth: 2 });
  assert.equal(e.constant, true);
  assert.deepEqual(e.key, ['C_서진']);
  assert.equal(e.position, 1);
  assert.match(e.content, /^\[서진 — full sheet\]\n\nDescription:\n설명$/);
  for (const k of ['scan_depth', 'role', 'automation_id']) assert.ok(k in e);
});

test('카드 원본: 금지 규칙을 싣고 {{char}}를 그 인물 이름으로', () => {
  const t = cardSheet({ name: '[시험] 서진', description: '{{char}} = 기사. {{user}}의 호위', personality: '<BOT>: $& "네."', post_history_instructions: '{{original}}\nNever lets {{ Char }} beg.', scenario: '{{charName}}의 방' });
  assert.ok(t.includes('Rules for this character:\nNever lets 서진 beg.'));
  assert.ok(t.includes('서진 = 기사. {{user}}의 호위') && t.includes('서진: $& "네."') && t.includes('서진의 방'));
  assert.ok(!/\{\{\s*(char|original)/i.test(t));
  assert.ok(!cardSheet({ name: '서진', description: 'x', post_history_instructions: ' ' }).includes('Rules for'));
  assert.ok(cardSheet({ name: '서진', scenario: '가'.repeat(13000), post_history_instructions: 'Never x.' }).includes('Never x.'), '시나리오가 길어도 규칙은 안 잘림');
  assert.equal(nameChar('{{char}} {{charDescription}}', 'A$1'), 'A$1 {{charDescription}}');
  assert.equal(nameChar('{{char}}', ''), '{{char}}');
});

// ── 서비스 흐름 ──────────────────────────────────────────────────────────────
function storyApi() {
  const files = new Map();
  const chats = { c1: { id: 'c1', metadata: { chat_world_book_ids: ['mine'] } } };
  const books = { w1: { id: 'w1', name: '항구 도시', metadata: {} }, w2: { id: 'w2', name: '조직', metadata: { dramaturg_tags: ['항구도시'] } }, w3: { id: 'w3', name: '남', metadata: {} } };
  const entries = {
    w1: [{ id: 'e1', world_book_id: 'w1', key: ['서진'], content: '서진 자세히', comment: '서진' }, { id: 'e2', world_book_id: 'w1', key: ['규칙'], constant: true, content: '세계 규칙' }],
    w2: [{ id: 'e3', world_book_id: 'w2', key: ['조합', 'I_조합'], content: '상인 조합' }],
    w3: [],
  };
  const cards = [
    { id: 'a', name: '서진', tags: ['항구도시'], description: '탐정', personality: '냉정', extensions: { world_book_ids: ['w1'] } },
    { id: 'b', name: '보른', tags: ['항구도시'], description: '상인', extensions: {} },
    { id: 'z', name: '남', tags: ['다른'], extensions: { world_book_ids: ['w3'] } },
  ];
  const calls = [];
  const api = {
    files, calls, chatStore: chats, bookStore: books, entries,
    userStorage: {
      exists: async (p) => files.has(p),
      getJson: async (p, o) => (files.has(p) ? JSON.parse(files.get(p)) : o.fallback),
      setJson: async (p, v) => { files.set(p, JSON.stringify(v)); },
      delete: async (p) => files.delete(p),
    },
    chats: { get: async (id) => chats[id] || null, update: async (id, input) => { chats[id] = { ...chats[id], ...input }; return chats[id]; } },
    characters: { list: async () => ({ data: cards, total: cards.length }), get: async (id) => cards.find((c) => c.id === id) || null },
    world_books: {
      list: async () => ({ data: Object.values(books), total: 3 }),
      get: async (id) => books[id] || null,
      update: async (id, input) => { books[id] = { ...books[id], ...input }; return books[id]; },
      entries: {
        list: async (id) => ({ data: entries[id] || [], total: (entries[id] || []).length }),
        get: async (id) => Object.values(entries).flat().find((e) => e.id === id) || null,
        update: async (id, input) => { const e = Object.values(entries).flat().find((x) => x.id === id); Object.assign(e, input); return e; },
      },
    },
    generate: {
      quiet: async (req) => {
        calls.push(req);
        const sys = req.messages[0].content;
        if (sys.startsWith('You condense')) return '@@a 서진\n- 서진: { 29 · M · 탐정 }\n@@b\n- 보른: { 36 · M · 상인 }\n@@rel\n- 서진 ↔ 보른: 경쟁';
        return 'e1 | C | 서진';
      },
    },
    log: { warn() {}, info() {} },
  };
  return api;
}
const run = (s, type, extra = {}) => s.run({ type, chatId: 'c1', ...extra }, 'me');

test('이야기 구성: 태그로 모으기 → 저장(채팅 로어북) → 정리(블록·키워드) → 프롬프트 → 로어북 가로채기', async () => {
  const api = storyApi();
  const s = createService(api);
  let r = await run(s, 'storyScan', { tag: '항구도시', apply: true });
  assert.deepEqual(r.story.cast.map((c) => [c.name, c.key]), [['서진', 'C_서진'], ['보른', 'C_보른']]);
  assert.deepEqual(r.story.books.map((b) => b.id), ['w1', 'w2']);
  assert.ok(r.scan.tags.includes('다른'));

  r = await run(s, 'storySave', { story: { ...r.story, on: true, narrator: { story: '안개 낀 항구 추리극', style: '건조한 삼인칭' }, books: r.story.books.map((b) => (b.id === 'w2' ? { ...b, off: true } : b)) } });
  assert.deepEqual(api.chatStore.c1.metadata.chat_world_book_ids, ['mine', 'w1']);
  assert.deepEqual(r.story.attached, ['w1']);

  r = await run(s, 'storyDigest');
  assert.equal(r.report.cards, 2);
  assert.equal(r.report.keys, 1);
  assert.deepEqual(api.entries.w1[0].key, ['서진', 'C_서진']);
  assert.match(r.story.cast[0].block, /29 · M · 탐정/);
  assert.equal(r.story.rel, '- 서진 ↔ 보른: 경쟁');
  assert.equal(api.calls.length, 2);

  // 프롬프트: 이야기는 첫 대화 기록 앞, 연결은 끝쪽, 지난 lore 태그는 마지막 것만
  const msgs = [
    { role: 'system', content: 'preset' },
    { role: 'assistant', content: '옛 응답 <lore keys="C_보른"></lore>', __isChatHistory: true, sourceMessageId: 'a0' },
    { role: 'user', content: '입력', __isChatHistory: true, sourceMessageId: 'u1' },
    { role: 'assistant', content: '응답 <lore keys="C_서진"></lore>', __isChatHistory: true, sourceMessageId: 'a1' },
    { role: 'user', content: '다음', __isChatHistory: true, sourceMessageId: 'u2' },
  ];
  const out = await s.intercept(msgs, { chatId: 'c1', userId: 'me', generationType: 'normal' });
  const names = out.breakdown.map((b) => [b.name, out.messages[b.messageIndex].content.slice(0, 12)]);
  assert.deepEqual(names.map((x) => x[0]), ['드라마투르그 · 이야기', '드라마투르그 · 연결']);
  assert.equal(out.breakdown[0].messageIndex, 1);
  assert.match(out.messages[1].content, /<story>\n안개 낀 항구 추리극[\s\S]*<characters>[\s\S]*- 서진: \{ 29 · M · 탐정 \}/);
  const link = out.messages[out.breakdown[1].messageIndex].content;
  assert.match(link, /C_ \(people\): C_서진, C_보른/);
  assert.doesNotMatch(link, /I_조합/); // 뺀 로어북
  assert.doesNotMatch(out.messages.find((m) => m.sourceMessageId === 'a0').content, /lore/);
  assert.match(out.messages.find((m) => m.sourceMessageId === 'a1').content, /C_서진/);

  // 로어북 가로채기
  const wi = await s.worldInfo({ chatId: 'c1', userId: 'me', entries: api.entries.w1.concat(api.entries.w2), messages: [{ role: 'assistant', is_user: false, content: '응답 <lore keys="C_서진|C_보른"></lore>' }, { role: 'user', is_user: true, content: '다음' }] });
  assert.deepEqual(wi.forced, ['e1']);
  assert.deepEqual(wi.disabled, []);
  assert.deepEqual(wi.additionalEntries.map((e) => e.key[0]), ['C_서진', 'C_보른']);
  assert.match(wi.additionalEntries[0].content, /Description:\n탐정/);

  // 떼기와 끄기
  r = await run(s, 'storyUnkey');
  assert.deepEqual(api.entries.w1[0].key, ['서진']);
  assert.equal(r.removed, 1);
  await run(s, 'storySave', { story: { ...r.story, on: false } });
  assert.deepEqual(api.chatStore.c1.metadata.chat_world_book_ids, ['mine']);
  assert.equal(await s.worldInfo({ chatId: 'c1', userId: 'me', entries: [], messages: [] }), undefined);
});

test('로어북 세계 태그 달기·떼기', async () => {
  const api = storyApi();
  const s = createService(api);
  await run(s, 'storyTagBook', { bookId: 'w3', tag: '항구도시' });
  assert.deepEqual(api.bookStore.w3.metadata.dramaturg_tags, ['항구도시']);
  const r = await run(s, 'storyScan', { tag: '항구도시' });
  assert.ok(r.scan.books.some((b) => b.id === 'w3' && b.tagged));
  await run(s, 'storyTagBook', { bookId: 'w3', tag: '항구도시', on: false });
  assert.equal(api.bookStore.w3.metadata.dramaturg_tags, undefined);
});

test('켠 뒤 「태그로 불러오기」만 해도 채팅 로어북이 붙는다', async () => {
  const api = storyApi();
  const s = createService(api);
  await run(s, 'storySave', { story: { on: true } });
  await run(s, 'storyScan', { tag: '항구도시', apply: true });
  assert.deepEqual(api.chatStore.c1.metadata.chat_world_book_ids, ['mine', 'w1', 'w2']);
});

test('키워드 이름: 대괄호 꼬리표와 괄호 글자를 뺀다', () => {
  assert.equal(makeKey('C', '[시험] 하윤'), 'C_하윤');
  assert.equal(makeKey('C', '【주연】 서진 '), 'C_서진');
  assert.equal(makeKey('I', '「원전의 왕」'), 'I_원전의왕');
  assert.equal(makeKey('C', '[보른]'), 'C_보른');
  assert.equal(normStory({ cast: [{ charId: 'a1', name: '[시험] 하윤', key: 'C_[시험]하윤' }] }).cast[0].key, 'C_하윤');
});

test('작업실에서 저장한 장소는 L_, 정보는 I_ 키워드로 잇는다', async () => {
  const api = storyApi();
  api.world_books.entries.create = async (bookId, input) => { const e = { id: `n${api.entries[bookId].length}`, world_book_id: bookId, ...input }; api.entries[bookId].push(e); return e; };
  const s = createService(api);
  await run(s, 'storySave', { story: { on: true } });
  for (const [name, group, key] of [['회색 등대', 'L', 'L_회색등대'], ['등대 화재', 'I', 'I_등대화재']]) {
    const { session } = await run(s, 'studioNew', { edits: { kind: 'setting', target: name, final: { name, group, keys: [name], content: 'type=x' } } });
    await run(s, 'studioSave', { id: session.id, dest: { to: 'book', bookId: 'w3' } });
    assert.deepEqual(api.entries.w3.at(-1).key, [name, key]);
  }
});
