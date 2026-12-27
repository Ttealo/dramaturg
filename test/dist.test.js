import test from 'node:test';
import assert from 'node:assert/strict';

// 빌드된 dist를 직접 불러와 본다(소스 테스트만으로는 빌드 목록 누락·이름 충돌을 못 잡는다).
test('dist/backend.js: 불러오기·시작·등록·이야기 구성 요청', async () => {
  const { start } = await import('../dist/backend.js');
  const reg = {};
  let handler = null;
  const sent = [];
  const files = new Map();
  const api = {
    registerInterceptor: (fn) => { reg.interceptor = fn; return () => {}; },
    registerMacroInterceptor: (fn) => { reg.macro = fn; },
    registerWorldInfoInterceptor: (fn) => { reg.worldInfo = fn; },
    onFrontendMessage: (fn) => { handler = fn; return () => {}; },
    sendToFrontend: (m) => sent.push(m),
    on: () => () => {},
    userStorage: {
      exists: async (p) => files.has(p),
      getJson: async (p, o) => (files.has(p) ? JSON.parse(files.get(p)) : o.fallback),
      setJson: async (p, v) => { files.set(p, JSON.stringify(v)); },
    },
    characters: { list: async () => ({ data: [], total: 0 }) },
    world_books: { list: async () => ({ data: [], total: 0 }) },
    log: { info() {}, warn() {} },
  };
  start(api);
  assert.equal(typeof reg.interceptor, 'function');
  assert.equal(typeof reg.worldInfo, 'function');
  await handler({ requestId: 'r1', type: 'storyLoad', chatId: 'c1' }, 'me');
  assert.equal(sent[0].ok, true, sent[0].error);
  assert.equal(sent[0].story.on, false);
});

test('dist/frontend.js: 불러오기', async () => {
  const m = await import('../dist/frontend.js');
  assert.equal(typeof m.setup, 'function');
});

test('현재 채팅: 다른 탭·기기의 전환 값보다 이 화면의 채팅을 쓴다', async () => {
  const { currentChatId } = await import('../dist/frontend.js');
  const at = (chatId) => ({ getActiveChat: () => ({ chatId, characterId: null }) });
  assert.equal(currentChatId(at('here'), null), 'here');      // 다른 곳에서 홈으로 나감
  assert.equal(currentChatId(at('here'), 'other'), 'here');   // 다른 곳에서 다른 채팅을 엶
  assert.equal(currentChatId(at(null), 'other'), null);       // 이 화면은 홈
  assert.equal(currentChatId({}, 'c1'), 'c1');                // 알려 주지 않는 앱
  assert.equal(currentChatId({ getActiveChat() { throw new Error('off'); } }, 'c1'), 'c1');
});
