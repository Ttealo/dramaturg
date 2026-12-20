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
  await s.run({ type: 'setEnabled', chatId: 'c1', enabled: true }, 'me');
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
  await s.run({ type: 'setEnabled', chatId: 'c1', enabled: true }, 'me');
  await s.intercept(hist('간다'), ctx('normal', { isDryRun: true }));
  assert.equal(api.files.has('dice/c1.json'), false);
});

test('블록 제외: 매크로 블록은 매크로 단계에서, 일반 블록은 조립된 글에서', async () => {
  const api = fakeApi();
  const s = createService(api);
  await s.run({ type: 'setExclude', presetId: 'p1', blockIds: ['b1', 'b2'] }, 'me');
  const mctx = (id, chat = 'c1') => ({ phase: 'prompt', userId: 'me', template: 'x', env: { promptBlock: { id }, chat: { id: chat } } });
  assert.equal(await s.macro(mctx('b1')), undefined, '꺼진 채팅에서는 안 뺌');
  await s.run({ type: 'setEnabled', chatId: 'c1', enabled: true }, 'me');
  assert.deepEqual(await s.macro(mctx('b1')), { text: '', volatile: true });
  assert.equal(await s.macro(mctx('b3')), undefined);
  assert.equal(await s.macro({ ...mctx('b1'), phase: 'display' }), undefined);
  const r = await s.intercept(hist('간다'), ctx('normal'));
  assert.equal(r.messages[0].content, 'intro');
});

test('설정 불러오기와 칩용 주사위·다시 굴리기', async () => {
  const api = fakeApi();
  const s = createService(api);
  await s.run({ type: 'setEnabled', chatId: 'c1', enabled: true }, 'me');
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
  await s.run({ type: 'setEnabled', chatId: 'c1', enabled: true }, 'me');
  await s.intercept(hist('간다'), ctx('normal'));
  await s.run({ type: 'reroll', chatId: 'c1', messageId: 'a1' }, 'me');
  const rr = await s.run({ type: 'reroll', chatId: 'c1', messageId: 'a1' }, 'me');
  assert.deepEqual(rr.rolls.map((r) => [r.n, r.by]), [[1, 'input'], [2, 'reroll'], [3, 'reroll']]);
  const { DEFAULT_JUDGMENT } = await import('../src/core.js');
  assert.equal((await s.run({ type: 'setJudgment', judgment: DEFAULT_JUDGMENT.replace(/\n/g, '\r\n') + '\n' }, 'me')).judgment, null);
  assert.equal((await s.run({ type: 'setJudgment', judgment: 'custom' }, 'me')).judgment, 'custom');
});
