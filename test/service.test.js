import test from 'node:test';
import assert from 'node:assert/strict';
import { createService } from '../src/service.js';

function fakeApi() {
  const files = new Map();
  const blocks = {
    b1: { id: 'b1', name: '판정', content: '{{var::judgment}} rules', marker: null, enabled: true },
    b2: { id: 'b2', name: '고정', content: 'Never mention rolls or numbers in the story.', marker: null, enabled: true },
    b3: { id: 'b3', name: '인물', content: 'cast', marker: null, enabled: true },
  };
  const msgs = [
    { id: 'u1', is_user: true }, { id: 'a1', is_user: false },
  ];
  return {
    files,
    userStorage: {
      exists: async (p) => files.has(p),
      getJson: async (p, o) => (files.has(p) ? JSON.parse(files.get(p)) : o.fallback),
      setJson: async (p, v) => { files.set(p, JSON.stringify(v)); },
      delete: async (p) => files.delete(p),
    },
    presets: {
      getActive: async () => ({ preset_id: 'p1' }),
      get: async () => ({ id: 'p1', name: '테스트 프리셋' }),
      blocks: { list: async () => Object.values(blocks), get: async (_p, id) => blocks[id] || null },
    },
    chat: { getMessages: async () => msgs },
    log: { warn() {}, info() {} },
  };
}
const hist = (content, id = 'u1') => [
  { role: 'system', content: 'intro\n\nNever mention rolls or numbers in the story.' },
  { role: 'user', content, __isChatHistory: true, sourceMessageId: id },
];
const ctx = (generationType, extra = {}) => ({ chatId: 'c1', userId: 'me', generationType, presetId: 'p1', isDryRun: false, ...extra });
const diceIn = (r) => /<dice d1="(\d)" d2="(\d)" \/>/.exec(r.messages.find((m) => m.content.includes('<dice')).content).slice(1).join(',');

test('꺼진 채팅은 그대로', async () => {
  const s = createService(fakeApi());
  const m = hist('간다');
  assert.equal(await s.intercept(m, ctx('normal')), m);
});

test('켜진 채팅: 주사위·판정식 주입, 스와이프는 같은 주사위, 입력이 바뀌면 새 주사위', async () => {
  const api = fakeApi();
  const s = createService(api);
  await s.run({ type: 'setChat', chatId: 'c1', judgment: true }, 'me');
  const r1 = await s.intercept(hist('서재로 간다'), ctx('normal'));
  assert.equal(r1.breakdown[0].name, '드라마투르그 · 판정');
  assert.match(r1.messages[1].content, /# Judgment \(dramaturg\)/);
  const d = diceIn(r1);
  for (let i = 0; i < 5; i++) assert.equal(diceIn(await s.intercept(hist('서재로 간다'), ctx('swipe'))), d);
  const rec = JSON.parse(api.files.get('dice/c1.json'));
  assert.equal(rec.u1.rolls.length, 1);
  await s.intercept(hist('서재로 몰래 간다'), ctx('regenerate'));
  assert.equal(JSON.parse(api.files.get('dice/c1.json')).u1.rolls.length, 1, '입력이 바뀌면 기록을 새로');
  // 대신 쓰기는 손대지 않음
  const m = hist('x');
  assert.equal(await s.intercept(m, ctx('impersonate')), m);
});

test('미리보기(dry run)는 주사위를 저장하지 않음', async () => {
  const api = fakeApi();
  const s = createService(api);
  await s.run({ type: 'setChat', chatId: 'c1', judgment: true }, 'me');
  await s.intercept(hist('간다'), ctx('normal', { isDryRun: true }));
  assert.equal(api.files.has('dice/c1.json'), false);
});

test('블록 제외: 매크로 블록은 매크로 단계에서, 일반 블록은 조립된 글에서', async () => {
  const api = fakeApi();
  const s = createService(api);
  await s.run({ type: 'setExclude', presetId: 'p1', blockIds: ['b1', 'b2'] }, 'me');
  const mctx = (id, chat = 'c1') => ({ phase: 'prompt', userId: 'me', template: 'x', env: { promptBlock: { id }, chat: { id: chat } } });
  assert.equal(await s.macro(mctx('b1')), undefined, '꺼진 채팅에서는 안 뺌');
  await s.run({ type: 'setChat', chatId: 'c1', judgment: true }, 'me');
  assert.deepEqual(await s.macro(mctx('b1')), { text: '', volatile: true });
  assert.equal(await s.macro(mctx('b3')), undefined);
  assert.equal(await s.macro({ ...mctx('b1'), phase: 'display' }), undefined);
  const r = await s.intercept(hist('간다'), ctx('normal'));
  assert.equal(r.messages[0].content, 'intro');
});

test('설정 불러오기와 칩용 주사위·다시 굴리기', async () => {
  const api = fakeApi();
  const s = createService(api);
  await s.run({ type: 'setChat', chatId: 'c1', judgment: true }, 'me');
  const load = await s.run({ type: 'load', chatId: 'c1' }, 'me');
  assert.equal(load.preset.name, '테스트 프리셋');
  assert.equal(load.blocks.length, 3);
  assert.equal(load.blocks[0].macro, true);
  await s.intercept(hist('간다'), ctx('normal'));
  const dice = await s.run({ type: 'dice', chatId: 'c1', messageId: 'a1' }, 'me');
  assert.equal(dice.userMessageId, 'u1');
  assert.equal(dice.rolls.length, 1);
  const rr = await s.run({ type: 'reroll', chatId: 'c1', messageId: 'a1' }, 'me');
  assert.equal(rr.rolls.length, 2);
  const after = diceIn(await s.intercept(hist('간다'), ctx('swipe')));
  assert.equal(after, `${rr.rolls[1].d1},${rr.rolls[1].d2}`, '다시 굴린 뒤 스와이프는 새 주사위');
});

test('회차 번호는 굴릴 때마다 늘고, 기본과 같은 판정식은 기본으로 저장', async () => {
  const api = fakeApi();
  const s = createService(api);
  await s.run({ type: 'setChat', chatId: 'c1', judgment: true }, 'me');
  await s.intercept(hist('간다'), ctx('normal'));
  await s.run({ type: 'reroll', chatId: 'c1', messageId: 'a1' }, 'me');
  const rr = await s.run({ type: 'reroll', chatId: 'c1', messageId: 'a1' }, 'me');
  assert.deepEqual(rr.rolls.map((r) => [r.n, r.by]), [[1, 'input'], [2, 'reroll'], [3, 'reroll']]);
  const { DEFAULT_JUDGMENT } = await import('../src/core.js');
  assert.equal((await s.run({ type: 'setJudgment', judgment: DEFAULT_JUDGMENT.replace(/\n/g, '\r\n') + '\n' }, 'me')).judgment, null);
  assert.equal((await s.run({ type: 'setJudgment', judgment: 'custom' }, 'me')).judgment, 'custom');
});

test('0.1의 켜기 기록은 판정 사용으로 읽힘', async () => {
  const api = fakeApi();
  api.files.set('chats/c1.json', JSON.stringify({ enabled: true }));
  const s = createService(api);
  const load = await s.run({ type: 'load', chatId: 'c1' }, 'me');
  assert.equal(load.chatJudgment, true);
  assert.deepEqual(load.chatSets, []);
});

const LEDGER = 'function Ledger(props = {}) { const { uName = "", uState = "양호" } = props; return null }';
const FEED = 'function Feed(props = {}) { const { kind = "sns", title = "", children } = props; return children }';

test('묶음: 저장·채팅에 여러 개·판정 끄고 형식만·기록장 자르기', async () => {
  const api = fakeApi();
  const s = createService(api);
  await assert.rejects(s.run({ type: 'saveSet', set: { name: '', components: [] } }, 'me'), /이름/);
  await assert.rejects(s.run({ type: 'saveSet', set: { name: 'x', components: [{ tag: '한글' }] } }, 'me'), /영문/);
  await assert.rejects(s.run({ type: 'saveSet', set: { name: 'x', components: [{ tag: 'A', code: '' }, { tag: 'a', code: '' }] } }, 'me'), /두 번/);
  // 보관함 JSX와 연결
  const { jsx } = await s.run({ type: 'saveJsx', jsx: { tag: 'Feed', code: FEED, examples: '<Feed title="LIB EXAMPLE CALL">x</Feed>' } }, 'me');
  const r1 = await s.run({ type: 'saveSet', set: {
    name: '세계 A',
    components: [{ tag: 'Ledger', kind: 'ledger', code: LEDGER, examples: '<Ledger uName="EXAMPLE CALL"></Ledger>' }, { source: 'link', jsxId: jsx.id, kind: 'card' }],
    guides: [{ name: '기록장 지침', text: 'uState: 2 words', enabled: true }, { name: '꺼둔 지침', text: 'OFF TEXT', enabled: false }],
  } }, 'me');
  const setA = r1.set;
  assert.equal(setA.components[0].formatLine, '<Ledger uName="" uState="양호"></Ledger>');
  assert.equal(setA.components[1].tag, 'Feed');
  assert.equal(setA.components[1].formatLine, '<Feed kind="sns" title="">본문</Feed>');
  assert.match(setA.components[0].examples, /EXAMPLE CALL/);
  assert.match(setA.components[1].examples, /LIB EXAMPLE CALL/, '연결된 컴포넌트는 보관함 예시를 씀');
  assert.deepEqual(r1.jsxList[0].usedBy, ['세계 A']);
  await assert.rejects(s.run({ type: 'deleteJsx', id: jsx.id }, 'me'), /세계 A/);
  const setB = (await s.run({ type: 'saveSet', set: { name: '세계 B', header: false, components: [], guides: [{ name: 'B 지침', text: 'B RULES' }] } }, 'me')).set;
  await assert.rejects(s.run({ type: 'saveSet', set: { name: '세계 A' } }, 'me'), /이미/);

  // 판정 끔 + 묶음 둘
  await s.run({ type: 'setChat', chatId: 'c1', judgment: false, sets: [setA.id, setB.id, 'nope'] }, 'me');
  await s.run({ type: 'setLedgerKeep', keep: 1 }, 'me');
  const many = [
    { role: 'assistant', content: 'a<Ledger uName="1"></Ledger>', __isChatHistory: true, sourceMessageId: 'x1' },
    { role: 'assistant', content: 'b<Ledger uName="2"></Ledger><Feed kind="sns">글</Feed>', __isChatHistory: true, sourceMessageId: 'x2' },
    ...hist('간다'),
  ];
  let r = await s.intercept(many, ctx('normal'));
  assert.deepEqual(r.breakdown.map((b) => b.name), ['드라마투르그 · 형식'], '판정이 꺼지면 주사위 없음');
  assert.ok(!r.messages.some((m) => m.content.includes('<dice')));
  assert.ok(r.messages.some((m) => m.content.includes('Never mention rolls')), '판정을 끄면 블록 제외도 안 함');
  const fmt = r.messages[r.breakdown[0].messageIndex].content;
  assert.match(fmt, /## 세계 A[\s\S]*### Ledger \(ledger[\s\S]*<Ledger uName="" uState="양호"><\/Ledger>[\s\S]*### Feed \(card[\s\S]*uState: 2 words/);
  assert.doesNotMatch(fmt, /OFF TEXT/);
  assert.doesNotMatch(fmt, /function Ledger/, 'JSX 코드는 프롬프트에 안 들어감');
  assert.doesNotMatch(fmt, /EXAMPLE CALL/, '예시 호출은 프롬프트에 안 들어감');
  assert.match(fmt, /## 세계 B\n\nB RULES/);
  assert.equal(r.messages.find((m) => m.sourceMessageId === 'x1').content, 'a');
  assert.match(r.messages.find((m) => m.sourceMessageId === 'x2').content, /uName="2"[\s\S]*<Feed/);

  // 보관함 JSX를 고치면 연결된 묶음의 형식 줄이 따라감
  await s.run({ type: 'saveJsx', jsx: { id: jsx.id, tag: 'Feed', code: FEED.replace('title = ""', 'title = "", place = ""') } }, 'me');
  r = await s.intercept(hist('간다'), ctx('normal'));
  assert.match(r.messages[r.breakdown[0].messageIndex].content, /<Feed kind="sns" title="" place="">본문<\/Feed>/);

  // 판정도 켜면 둘 다
  await s.run({ type: 'setChat', chatId: 'c1', judgment: true }, 'me');
  r = await s.intercept(hist('간다'), ctx('normal'));
  assert.deepEqual(r.breakdown.map((b) => b.name), ['드라마투르그 · 판정', '드라마투르그 · 형식']);

  // 내보내기 → 가져오기: 같은 JSX는 다시 만들지 않음
  const { file } = await s.run({ type: 'exportSet', id: setA.id }, 'me');
  assert.equal(file.jsx.length, 1);
  const imp = await s.run({ type: 'importSet', file: JSON.parse(JSON.stringify(file)) }, 'me');
  assert.equal(imp.set.name, '세계 A (가져옴)');
  assert.equal(imp.jsxList.length, 1);
  assert.notEqual(imp.set.id, setA.id);

  // 같은 이름 덮어쓰기: id·이름이 그대로라 채팅에서 빠지지 않는다
  await s.run({ type: 'setChat', chatId: 'c1', sets: [setA.id] }, 'me');
  const edited = JSON.parse(JSON.stringify(file));
  edited.set.guides = [{ name: '새 지침', text: 'new', enabled: true }];
  const rep = await s.run({ type: 'importSet', file: edited, replaceId: setA.id }, 'me');
  assert.equal(rep.set.id, setA.id);
  assert.equal(rep.set.name, '세계 A');
  assert.equal(rep.set.guides[0].name, '새 지침');
  assert.equal(rep.sets.length, 3);
  const after = await s.run({ type: 'load', chatId: 'c1' }, 'me');
  assert.ok(after.chatSets.includes(setA.id));

  // 지우면 채팅에서도 빠짐
  await s.run({ type: 'deleteSet', id: setB.id }, 'me');
  const load = await s.run({ type: 'load', chatId: 'c1' }, 'me');
  assert.deepEqual(load.chatSets, [setA.id]);
  assert.equal(load.sets.length, 2);
});

test('첨부 파일', async () => {
  const api = fakeApi();
  const bin = new Map();
  api.userStorage.writeBinary = async (p, b) => { bin.set(p, b); };
  api.userStorage.readBinary = async (p) => bin.get(p);
  const s = createService(api);
  const b64 = Buffer.from('{"a":1}').toString('base64');
  await s.run({ type: 'fileUpload', name: 'table.json', mime: 'application/json', b64 }, 'me');
  const got = await s.run({ type: 'fileGet', name: 'table.json' }, 'me');
  assert.equal(Buffer.from(got.b64, 'base64').toString(), '{"a":1}');
  await assert.rejects(s.run({ type: 'fileUpload', name: '../x', b64 }, 'me'), /쓸 수 없는/);
  await s.run({ type: 'fileDelete', name: 'table.json' }, 'me');
  assert.equal((await s.run({ type: 'components' }, 'me')).files.length, 0);
});

test('응답 분량만 켠 채팅: 분량 글만 사용자 입력 바로 앞에', async () => {
  const s = createService(fakeApi());
  await assert.rejects(s.run({ type: 'setChat', chatId: 'c9', length: { min: 3000, max: 100 } }, 'me'));
  const r = await s.run({ type: 'setChat', chatId: 'c9', length: { min: 2000, max: 2500 } }, 'me');
  assert.deepEqual(r.chatLength, { min: 2000, max: 2500 });
  const msgs = [
    { role: 'user', content: '처음', __isChatHistory: true, sourceMessageId: 'u1' },
    { role: 'assistant', content: '짧은 응답'.repeat(20), __isChatHistory: true, sourceMessageId: 'a1' },
    { role: 'user', content: '다음', __isChatHistory: true, sourceMessageId: 'u2' },
  ];
  const out = await s.intercept(msgs, { chatId: 'c9', userId: 'me', generationType: 'normal' });
  assert.equal(out.breakdown.length, 1);
  assert.equal(out.breakdown[0].name, '드라마투르그 · 분량');
  assert.equal(out.messages[out.breakdown[0].messageIndex + 1].content, '다음');
  assert.match(out.messages[out.breakdown[0].messageIndex].content, /only about 100/);
  const off = await s.run({ type: 'setChat', chatId: 'c9', length: null }, 'me');
  assert.equal(off.chatLength, null);
  assert.equal(await s.intercept(msgs, { chatId: 'c9', userId: 'me', generationType: 'normal' }), msgs);
});

test('상태 읽기: 묶음 저장 검사, 채팅 메타데이터 쓰기·지우기', async () => {
  const api = fakeApi();
  const chats = new Map([['c5', { id: 'c5', metadata: { other: 1 } }]]);
  let writes = 0;
  api.chats = { get: async (id) => chats.get(id) || null, update: async (id, patch) => { writes++; chats.set(id, { ...chats.get(id), ...patch }); } };
  const stored = [
    { id: 'a0', role: 'assistant', content: '📅3월 1일｜🕒09:00｜📍집\n<Panel relations="리아;친구"></Panel>' },
    { id: 'u1', role: 'user', content: '나간다' },
  ];
  api.chat.getMessages = async () => stored;
  const s = createService(api);
  const PANEL = 'function Panel(props = {}) { const { relations = "" } = props; return null }';
  const read = { tag: 'Panel', time: { from: 'hud', key: '📅 🕒' }, place: { from: 'hud', key: '📍' }, cast: { from: 'attr', key: 'relations' } };
  await assert.rejects(s.run({ type: 'saveSet', set: { name: 'X', components: [], read } }, 'me'), /컴포넌트가 아닙니다/);
  const { set } = await s.run({ type: 'saveSet', set: { name: 'A', components: [{ tag: 'Panel', kind: 'ledger', code: PANEL }], read } }, 'me');
  assert.equal(set.read.tag, 'Panel');

  const r = await s.run({ type: 'setChat', chatId: 'c5', sets: [set.id] }, 'me');
  assert.equal(r.chatState.state.time, '3월 1일 09:00');
  assert.equal(chats.get('c5').metadata.other, 1, '다른 메타데이터는 그대로');
  assert.deepEqual(chats.get('c5').metadata.dramaturg.cast, [{ id: 'd:리아', name: '리아', aliases: [] }]);

  // 생성 때: 대화 기록에서 다시 계산. 새 인물은 더해지고, 앞에 만난 인물은 남는다.
  const hist = [
    { role: 'assistant', content: stored[0].content, __isChatHistory: true, sourceMessageId: 'a0' },
    { role: 'assistant', content: '🕒10:30｜📍시장\n<Panel relations="보른;상인"></Panel>', __isChatHistory: true, sourceMessageId: 'a1' },
    { role: 'user', content: '산다', __isChatHistory: true, sourceMessageId: 'u2' },
  ];
  await s.intercept(hist, { chatId: 'c5', userId: 'me', generationType: 'normal' });
  const md = chats.get('c5').metadata.dramaturg;
  assert.equal(md.state.time, '10:30');
  assert.equal(md.state.place, '시장');
  assert.equal(md.state.src.place, 'a1');
  assert.deepEqual(md.cast.map((x) => x.name), ['리아', '보른']);
  const n = writes;
  await s.intercept(hist, { chatId: 'c5', userId: 'me', generationType: 'normal' });
  assert.equal(writes, n, '같으면 다시 안 씀');
  await s.intercept(hist, { chatId: 'c5', userId: 'me', generationType: 'normal', isDryRun: true });
  assert.equal(writes, n, '미리 보기(dry run)에서는 안 씀');

  await s.run({ type: 'setChat', chatId: 'c5', sets: [] }, 'me');
  assert.equal('dramaturg' in chats.get('c5').metadata, false, '묶음을 빼면 지움');
  assert.equal(chats.get('c5').metadata.other, 1);
});

test('시청자 채팅: n턴마다 지침, 지난 응답의 채팅은 빼고, 마지막 응답에서 읽기', async () => {
  const api = fakeApi();
  const s = createService(api);
  const turns = (n) => {
    const out = [{ role: 'system', content: 'intro' }];
    for (let i = 1; i <= n; i++) {
      out.push({ role: 'user', content: `입력 ${i}`, __isChatHistory: true, sourceMessageId: `u${i}` });
      if (i < n) out.push({ role: 'assistant', content: `장면 ${i}\n<viewers>\n시청자${i}: ㅋㅋ\n</viewers>`, __isChatHistory: true, sourceMessageId: `a${i}` });
    }
    return out;
  };
  // 꺼져 있어도 지난 채팅은 프롬프트에서 뺀다
  const off = await s.intercept(turns(2), ctx('normal'));
  const offList = Array.isArray(off) ? off : off.messages;
  assert.ok(!offList.some((m) => /<viewers/.test(m.content)), '지난 채팅 뺌');
  assert.equal(offList.find((m) => m.sourceMessageId === 'a1').content, '장면 1');

  const set = await s.run({ type: 'setChat', chatId: 'c1', viewers: { every: 2 } }, 'me');
  assert.deepEqual(set.chatViewers, { every: 2 });
  const has = (r) => (Array.isArray(r) ? r : r.messages).some((m) => /# Viewer chat/.test(m.content));
  assert.equal(has(await s.intercept(turns(3), ctx('normal'))), false, '3턴째는 아님');
  const r4 = await s.intercept(turns(4), ctx('normal'));
  assert.equal(has(r4), true, '4턴째 지침');
  const vt = r4.messages.find((m) => /# Viewer chat/.test(m.content)).content;
  assert.match(vt, /30% romance-fantasy dopamine chasers/);
  assert.match(vt, /20% spice hunters/);
  assert.match(vt, /under 18, nobody sexualizes them/);
  assert.ok(r4.breakdown.some((b) => b.name === '드라마투르그 · 시청자 채팅'));
  assert.equal(has(await s.intercept(turns(4), ctx('continue'))), false, '이어 쓰기 제외');
  // 지침은 사용자 입력 바로 앞
  const list = r4.messages;
  const at = list.findIndex((m) => /# Viewer chat/.test(m.content));
  assert.equal(list[at + 1].sourceMessageId, 'u4');

  // 마지막 응답에서 읽기
  api.chat.getMessages = async () => [
    { id: 'u1', is_user: true, content: '간다' },
    { id: 'a9', is_user: false, swipe_id: 1, content: '장면\n<viewers>\n밤샘러: 와 미쳤다\n$5,000 큰손: 다음 화 가자\n- 그냥 한 줄\n</viewers>' },
  ];
  const v = await s.run({ type: 'viewersLatest', chatId: 'c1' }, 'me');
  assert.equal(v.on, true);
  assert.equal(v.viewers.messageId, 'a9');
  assert.deepEqual(v.viewers.lines, [
    { name: '밤샘러', text: '와 미쳤다', amount: 0 },
    { name: '큰손', text: '다음 화 가자', amount: 5000 },
    { name: '', text: '그냥 한 줄', amount: 0 },
  ]);
  assert.equal((await s.run({ type: 'setChat', chatId: 'c1', viewers: null }, 'me')).chatViewers, null);
});

test('쓸 수 없는 태그 이름은 저장·보관함·가져오기에서 막는다', async () => {
  const s = createService(fakeApi());
  const set = (tag) => ({ name: `묶음 ${tag}`, components: [{ tag, kind: 'card', source: 'inline', code: 'function A() { return null; }' }], guides: [] });
  for (const tag of ['My-Tag', '1Tag', '상태창', '']) {
    await assert.rejects(s.run({ type: 'saveSet', set: set(tag) }, 'me'), /1번째 컴포넌트: 태그 이름은 영문/, tag);
    await assert.rejects(s.run({ type: 'saveJsx', jsx: { tag, code: 'x' } }, 'me'), /태그 이름은 영문/, tag);
  }
  for (const tag of ['check', 'Dice', 'lore', 'Viewers']) {
    await assert.rejects(s.run({ type: 'saveSet', set: set(tag) }, 'me'), /드라마투르그가 쓰는 이름/, tag);
    await assert.rejects(s.run({ type: 'saveJsx', jsx: { tag, code: 'x' } }, 'me'), /드라마투르그가 쓰는 이름/, tag);
  }
  await assert.rejects(s.run({ type: 'importSet', file: { format: 'dramaturg-set', set: set('My-Tag') } }, 'me'), /태그 이름은 영문/);
  assert.equal((await s.run({ type: 'saveSet', set: set('My_Tag2') }, 'me')).set.components[0].tag, 'My_Tag2');
});
