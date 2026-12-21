import test from 'node:test';
import assert from 'node:assert/strict';
import { judge, parseTag, chipModel, stripBlocks, injectJudgment, lastUserTurn, roll2d6, hashText, DEFAULT_JUDGMENT } from '../src/core.js';

test('2d6 확률표: 보정 −3~+3, 36가지를 모두 센 값', () => {
  const expect = { 3: [21, 12, 3], 2: [15, 15, 6], 1: [10, 16, 10], 0: [6, 15, 15], '-1': [3, 12, 21], '-2': [1, 9, 26], '-3': [0, 6, 30] };
  // 난이도·이득·불리로 원하는 보정을 만든다
  const setups = { 3: ['쉬움', '지형', ''], 2: ['쉬움', '', ''], 1: ['보통', '', ''], 0: ['어려움', '', ''], '-1': ['극한', '', ''], '-2': ['극한', '', '부상'], '-3': ['극한', '', '부상·어둠'] };
  for (const [mod, [tier, edge, snag]] of Object.entries(setups)) {
    const count = [0, 0, 0];
    for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) {
      const r = judge({ d1: a, d2: b, tier, edge, snag });
      assert.equal(r.mod, Number(mod));
      count[['성공', '부분', '실패'].indexOf(r.result)]++;
    }
    assert.deepEqual(count, expect[mod], `보정 ${mod}`);
  }
});

test('이득·불리는 각 3개까지, 보정은 −3~+3으로 자름', () => {
  assert.equal(judge({ d1: 1, d2: 1, tier: '쉬움', edge: '지형·장비·정보·수', snag: '' }).mod, 3);
  const r = judge({ d1: 1, d2: 1, tier: '보통', edge: 'a·b·c·d', snag: '' });
  assert.equal(r.edges.length, 3);
  assert.equal(r.raw, 4);
  assert.equal(r.clamped, true);
  assert.equal(judge({ d1: 6, d2: 6, tier: '극한', edge: '', snag: 'a, b, c, d' }).mod, -3);
  assert.equal(judge({ d1: 6, d2: 6, tier: '극한', edge: '', snag: 'a, b, c' }).result, '부분');
  assert.equal(judge({ d1: 6, d2: 6, tier: '모름' }), null);
});

test('태그 읽기: 따옴표 속 > 와 → 도 읽음', () => {
  const a = parseTag('<check act="문 > 열기" roll="3,5" tier="보통" edge="지형·장비" snag="" result="성공"></check>', 'check');
  assert.equal(a.act, '문 > 열기');
  assert.equal(a.edge, '지형·장비');
  assert.equal(a.snag, '');
  assert.equal(parseTag('<check act=\'잠입 → 서재\' tier=어려움 result="부분"></check>', 'check').tier, '어려움');
  assert.equal(parseTag('<other a="1"></other>', 'check'), null);
});

test('칩: 엔진 계산과 응답 결과 비교', () => {
  const rolls = [{ d1: 2, d2: 2, at: 1 }, { d1: 3, d2: 5, at: 2 }];
  const ok = chipModel({ act: '잠입', roll: '3,5', tier: '보통', edge: '', snag: '', result: '부분' }, rolls);
  assert.deepEqual(ok.dice, [3, 5]);
  assert.equal(ok.calc.total, 9);
  assert.equal(ok.result, '부분');
  assert.equal(ok.mismatch, false);
  const bad = chipModel({ roll: '3,5', tier: '보통', result: '성공' }, rolls);
  assert.equal(bad.mismatch, true);
  // 다시 굴리기 전 주사위로 쓴 응답도 그 주사위로 계산
  const old = chipModel({ roll: '2,2', tier: '쉬움', result: '실패' }, rolls);
  assert.equal(old.calc.total, 6);
  assert.equal(old.mismatch, false);
  // 기록에 없는 주사위
  const fake = chipModel({ roll: '6,6', tier: '쉬움', result: '성공' }, rolls);
  assert.equal(fake.dice, null);
  assert.match(fake.note, /엔진 기록에 없음/);
  // roll 표기가 없으면 최신 주사위
  assert.deepEqual(chipModel({ tier: '보통', result: '부분' }, rolls).dice, [3, 5]);
});

test('블록 제외: 대화 기록은 두고, 고른 블록 글만 뺌', () => {
  const block = '## 판정\nRoll a d20 when the outcome is uncertain.';
  const msgs = [
    { role: 'system', content: `운용 규칙\n\n${block}\n\n인물 정보` },
    { role: 'system', content: block },
    { role: 'user', content: block, __isChatHistory: true, sourceMessageId: 'u1' },
  ];
  const { messages, removed } = stripBlocks(msgs, [block]);
  assert.equal(removed, 2);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].content, '운용 규칙\n\n인물 정보');
  assert.equal(messages[1].content, block);
});

test('판정 글은 마지막 대화 기록 바로 앞, 대상은 마지막 사용자 메시지', () => {
  const msgs = [
    { role: 'system', content: 'preset' },
    { role: 'assistant', content: 'a', __isChatHistory: true, sourceMessageId: 'a1' },
    { role: 'user', content: '서재로 간다', __isChatHistory: true, sourceMessageId: 'u2' },
    { role: 'system', content: 'post-history' },
  ];
  const { messages, at } = injectJudgment(msgs, 'J');
  assert.equal(at, 2);
  assert.equal(messages[2].content, 'J');
  assert.equal(messages[3].sourceMessageId, 'u2');
  assert.deepEqual(lastUserTurn(msgs), { id: 'u2', content: '서재로 간다' });
});

test('주사위·해시·기본 판정식', () => {
  for (let i = 0; i < 200; i++) {
    const { d1, d2 } = roll2d6();
    assert.ok(d1 >= 1 && d1 <= 6 && d2 >= 1 && d2 <= 6);
  }
  assert.deepEqual(roll2d6(() => 0.9999999), { d1: 6, d2: 6 });
  assert.equal(hashText('a'), hashText('a'));
  assert.notEqual(hashText('a'), hashText('b'));
  assert.match(DEFAULT_JUDGMENT, /-3\.\.\+3/);
  assert.match(DEFAULT_JUDGMENT, /at most 3 each/);
});

test('칩 회차: 몇 번째로 굴린 주사위인지, 다시 굴린 흔적', () => {
  const rolls = [{ d1: 6, d2: 5, n: 1, by: 'input' }, { d1: 1, d2: 1, n: 2, by: 'reroll' }, { d1: 2, d2: 4, n: 3, by: 'reroll' }];
  const a = chipModel({ roll: '6,5', tier: '보통', result: '성공' }, rolls);
  assert.equal(a.round, 1); assert.equal(a.rounds, 3); assert.equal(a.rerolled, false);
  const b = chipModel({ roll: '2,4', tier: '보통', result: '부분' }, rolls);
  assert.equal(b.round, 3); assert.equal(b.rerolled, true);
  // 번호 없는 예전 기록은 순서로
  assert.equal(chipModel({ roll: '1,1', tier: '보통' }, [{ d1: 6, d2: 5 }, { d1: 1, d2: 1 }]).round, 2);
});

import { propsFromCode, formatLine, componentPrompt, trimLedgers, usesBody, findTags, proseLength, normLength, lengthPrompt, normRead, readTurn, foldState, hudValue, stateMeta } from '../src/core.js';

test('형식 줄: props 기본값에서 칸 이름·기본값을 읽음', () => {
  const a = propsFromCode('function StatusPanel(props = {}) {\n const {\n uName = "",\n uState = "양호", // 상태\n purity = 0,\n ...rest } = props; }');
  assert.deepEqual(a, [{ name: 'uName', def: '' }, { name: 'uState', def: '양호' }, { name: 'purity', def: '0' }]);
  const b = propsFromCode("function Card({ title = 'a,b', body }) { return null }");
  assert.deepEqual(b, [{ name: 'title', def: 'a,b' }, { name: 'body', def: '' }]);
  assert.equal(formatLine('StatusPanel', a), '<StatusPanel uName="" uState="양호" purity="0"></StatusPanel>');
  assert.equal(formatLine('X', [{ name: 'a', def: '1>2' }]), '<X a="1→2"></X>');
});

test('묶음 안내: 기록장·카드 구분, 머리말 끄기, 지침 포함', () => {
  const t = componentPrompt([
    { name: '세계 A', header: true, components: [
      { tag: 'Ledger', kind: 'ledger', formatLine: '<Ledger a=""></Ledger>' },
      { tag: 'Card', kind: 'card', formatLine: '<Card name=""></Card>' }], guides: ['a: who'] },
    { name: '세계 B', header: false, components: [{ tag: 'Plain', kind: 'card', formatLine: '<Plain></Plain>' }], guides: [] },
  ]);
  assert.match(t, /^# Output components/);
  assert.match(t, /### Ledger \(ledger: exactly one at the very end/);
  assert.match(t, /### Card \(card: only when/);
  assert.match(t, /a: who/);
  assert.match(t, /## 세계 B\n\n<Plain><\/Plain>/);
  assert.equal(componentPrompt([]), '');
  assert.equal(componentPrompt([{ name: 'x', components: [], guides: [] }]), '');
});

test('기록장은 최근 n개 응답 것만 프롬프트에 남김', () => {
  const led = (i) => ({ role: 'assistant', __isChatHistory: true, content: `본문${i}\n<StatusPanel uName="${i}"></StatusPanel>` });
  const msgs = [];
  for (let i = 1; i <= 7; i++) { msgs.push({ role: 'user', __isChatHistory: true, content: `u${i}` }); msgs.push(led(i)); }
  msgs.push({ role: 'system', content: '<StatusPanel uName="형식"></StatusPanel>' });
  const out = trimLedgers(msgs, ['StatusPanel'], 5);
  const kept = out.filter((m) => m.role === 'assistant' && m.content.includes('<StatusPanel')).length;
  assert.equal(kept, 5);
  assert.equal(out[1].content, '본문1');
  assert.equal(out[3].content, '본문2');
  assert.match(out[5].content, /uName="3"/);
  assert.match(out[out.length - 1].content, /형식/, '대화 기록이 아닌 글은 그대로');
  assert.equal(trimLedgers(msgs, ['StatusPanel'], 0).filter((m) => m.role === 'assistant' && m.content.includes('<StatusPanel')).length, 0);
});

test('본문(children)은 속성이 아니라 태그 사이 자리로', () => {
  const code = 'function Feed(props = {}) { const { kind = "a", title = "", children } = props; return children }';
  const p = propsFromCode(code);
  assert.deepEqual(p.map((x) => x.name), ['kind', 'title']);
  assert.equal(formatLine('Feed', p, usesBody(code)), '<Feed kind="a" title="">본문</Feed>');
});

test('안쪽 컴포넌트의 children은 본문으로 안 셈', () => {
  const code = 'function Panel(props = {}) { const { a = "" } = props; const Box = ({ title, children }) => children; return null }';
  assert.equal(usesBody(code), false);
  assert.equal(usesBody('function P(props = {}) { return props.children }'), true);
  assert.equal(usesBody('function P({ title, children }) { return children }'), true);
});

test('예시 호출에서 태그 찾기: 쌍태그·자기 닫는 태그·값 속 >', () => {
  const ex = 'ex: <Feed kind="a" title="1 > 2">본문 | 둘째</Feed>\n<Feed kind="b" />\n<FeedX a=""></FeedX>\n<Feed kind="c">끝 없음';
  const r = findTags(ex, 'Feed');
  assert.equal(r.length, 3);
  assert.equal(r[0].inner, '본문 | 둘째');
  assert.equal(parseTag(r[0].fullMatch, 'Feed').title, '1 > 2');
  assert.equal(r[1].selfClosing, true);
  assert.equal(r[2].unclosed, true);
});

test('응답 분량: 본문 글자 수와 프롬프트', () => {
  assert.equal(proseLength('가나 다\n\n<Panel a="1">숨김</Panel><check v="x"/>라'), 6);
  assert.equal(normLength({ min: 2000, max: 2500 }).max, 2500);
  assert.equal(normLength({ min: 3000, max: 2500 }), null);
  assert.equal(normLength({ min: 50, max: 2500 }), null);
  const p = lengthPrompt({ min: 2000, max: 2500 }, 600);
  assert.match(p, /2000–2500/);
  assert.match(p, /only about 600/);
  assert.doesNotMatch(lengthPrompt({ min: 2000, max: 2500 }, 1900), /previous/);
  assert.equal(lengthPrompt(null), '');
  // 길었으면 줄이라는 한 줄(상한 103% 초과만)
  const over = lengthPrompt({ min: 2000, max: 2500 }, 2606);
  assert.match(over, /about 2606 characters of prose, over the 2500 limit/);
  assert.doesNotMatch(over, /fuller scene/);
  assert.doesNotMatch(lengthPrompt({ min: 2000, max: 2500 }, 2560), /previous/, '3% 안쪽은 그대로');
});

test('상태 읽기: HUD 표시와 기록장 칸, 이어받기·비우기', () => {
  const read = normRead({ tag: 'Panel', time: { from: 'hud', key: '📅 🕒' }, place: { from: 'hud', key: '📍' }, cast: { from: 'attr', key: 'relations' } });
  const hud = '📖 1화｜📅2026년 5월 2일(토)｜🕒18:02 🌙｜📍도서관, 3층 열람실\n\n본문 📍가짜는 태그 안';
  assert.equal(hudValue(hud, '📅 🕒'), '2026년 5월 2일(토) 18:02 🌙');
  assert.equal(hudValue('<Panel a="📍속">x</Panel>본문', '📍'), undefined, '태그 안은 안 읽음');
  const msgs = [
    { id: 'a1', role: 'assistant', content: hud + '\n<Panel relations="리아;👀인지;0|  보른 ;적대"></Panel>' },
    { id: 'u2', role: 'user', content: '📍사용자 글은 안 읽음' },
    { id: 'a2', role: 'assistant', content: '📅2026년 5월 2일(토)｜🕒19:10\n<Panel uName="x"></Panel>' },
    { id: 'a3', role: 'assistant', content: '장면만, HUD 없음' },
    { id: 'a4', role: 'assistant', content: '<Panel relations=""></Panel>' },
  ];
  const st = foldState(msgs, read);
  assert.equal(st.time, '2026년 5월 2일(토) 19:10');
  assert.equal(st.src.time, 'a2');
  assert.equal(st.place, '도서관, 3층 열람실', '장소 없는 응답은 앞 값을 이음');
  assert.deepEqual(st.cast, [], '일부러 비운 칸은 비움');
  assert.deepEqual(st.met, ['리아', '보른'], '만난 인물은 남음');
  assert.equal(st.turns, 3);
  const meta = stateMeta(read, st, [{ id: 'd:미나', name: '미나' }]);
  assert.deepEqual(meta.cast.map((c) => c.name), ['미나', '리아', '보른']);
  assert.equal(normRead({ time: { from: 'attr', key: 'now' } }), null, '칸에서 읽으려면 태그가 있어야 함');
  assert.equal(normRead({ tag: 'P' }), null);
  assert.deepEqual(readTurn('x', null), {});
});
