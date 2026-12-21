// 드라마투르그 · 이야기 구성 화면(0.6.0). 설정 탭 맨 위 칸 하나.
// 고친 내용은 「저장」 때 보낸다. 모델을 부르는 일(최초 정리하기·다시 정리)은 먼저 저장하고 부른다.
import { KINDS, makeKey } from './story.js';

function sEl(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'style') node.setAttribute('style', v);
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  for (const c of [].concat(children)) if (c) node.append(c);
  return node;
}
const sBtn = (text, onclick, opts = {}) => sEl('button', { class: `dmt-btn${opts.primary ? ' dmt-primary' : ''}`, type: 'button', text, disabled: !!opts.disabled, title: opts.title, onclick });
const sClone = (v) => JSON.parse(JSON.stringify(v));

export function setupStory({ call, getChatId, onStatus, ask = async () => true }) {
  const box = sEl('div', { class: 'dmt-story' });
  let data = null;      // { story, bookKeys, scan }
  let draft = null;     // 고치는 중인 story
  let orig = '';
  let busy = '';
  let openCard = '';    // 블록을 펼친 카드
  let openBook = '';    // 항목을 펼친 로어북
  let entries = {};     // bookId → 항목 목록
  let preview = null;   // { story, link }
  const dirty = () => JSON.stringify(draft) !== orig;
  const say = (text, error = false) => onStatus?.(text, error);

  async function load() {
    if (!getChatId()) { data = null; draw(); return; }
    const r = await call('storyLoad');
    if (!r.ok) { say(r.error, true); return; }
    take(r);
  }
  function take(r, keepDraft = false) {
    data = { ...(data || {}), ...r, scan: r.scan || data?.scan };
    if (!keepDraft || !draft) { draft = sClone(r.story); orig = JSON.stringify(draft); }
    draw();
  }
  async function save(quiet = false) {
    const r = await call('storySave', { story: draft });
    if (!r.ok) { say(r.error, true); return false; }
    take(r);
    if (!quiet) say('이야기 구성을 저장했습니다. 다음 응답부터 들어갑니다.');
    return true;
  }
  async function act(label, fn) {
    if (busy) return;
    busy = label; draw();
    try { await fn(); } finally { busy = ''; draw(); }
  }
  const saveFirst = async () => (dirty() ? save(true) : true);

  function draw() {
    box.replaceChildren();
    if (!getChatId()) { box.append(sEl('div', { class: 'dmt-muted', text: '채팅을 열면 이 채팅의 이야기 구성이 보입니다.' })); return; }
    if (!draft) { box.append(sEl('div', { class: 'dmt-muted', text: '불러오는 중…' })); return; }
    const st = draft;
    const scan = data.scan || { tags: [], allCards: [], allBooks: [] };
    const ch = () => draw();

    box.append(sEl('div', { class: 'dmt-muted', text: '스토리그룹처럼 나레이터·세계관·캐릭터를 이 채팅에 묶습니다. 진행 규칙은 프리셋이 맡고, 여기서는 이야기·문체·출연진(압축 CAST)과 로어북 연결만 넣습니다. 응답 끝에 모델이 다음 턴에 쓸 키워드(C_인물·L_장소·I_정보)를 적으면, 다음 응답에 그 카드 원본과 로어북 항목이 들어갑니다.' }));
    box.append(sEl('label', { class: 'dmt-switch' }, [
      sEl('input', { type: 'checkbox', checked: st.on, onchange: (e) => { st.on = e.target.checked; ch(); } }),
      sEl('span', { text: '이 채팅에서 이야기 구성 사용' }),
    ]));

    // ① 세계 태그
    const tagSel = sEl('select', {}, [sEl('option', { value: '', text: '(세계 태그 고르기)' }), ...scan.tags.map((t) => sEl('option', { value: t, text: t, selected: t === st.tag }))]);
    box.append(sEl('div', { class: 'dmt-label', text: '① 세계 태그' }), sEl('div', { class: 'dmt-row' }, [
      tagSel,
      sBtn('태그로 불러오기', () => act('scan', async () => {
        if (!tagSel.value) { say('세계 태그를 골라 주세요.', true); return; }
        if (!(await saveFirst())) return;
        const r = await call('storyScan', { tag: tagSel.value, apply: true });
        if (!r.ok) { say(r.error, true); return; }
        take(r);
        say(`「${tagSel.value}」 태그의 카드 ${r.scan.cards.length}장과 로어북 ${r.scan.books.length}권을 넣었습니다. 이미 있던 것과 뺀 것은 그대로 둡니다.`);
      }), { primary: true, disabled: !!busy }),
    ]), sEl('div', { class: 'dmt-muted', text: '그 태그가 붙은 캐릭터 카드 전부, 그 카드들에 연결된 로어북, 세계 태그를 단 로어북이 모두 들어옵니다. 필요 없는 것은 아래에서 빼세요.' }));

    // ② 나레이터
    const narrSel = sEl('select', { onchange: (e) => { st.narrator.charId = e.target.value; ch(); } }, [
      sEl('option', { value: '', text: '(나레이터 카드 없음)' }),
      ...st.cast.map((c) => sEl('option', { value: c.charId, text: c.name, selected: c.charId === st.narrator.charId })),
    ]);
    box.append(sEl('div', { class: 'dmt-label', text: '② 나레이터 (선택) — 스토리와 문체 담당' }), sEl('div', { class: 'dmt-row' }, [
      narrSel,
      sBtn('카드 설명으로 채우기', () => act('card', async () => {
        if (!st.narrator.charId) { say('나레이터 카드를 먼저 고르세요.', true); return; }
        const r = await call('storyCard', { charId: st.narrator.charId });
        if (!r.ok) { say(r.error, true); return; }
        const c = r.card;
        st.narrator.story = [c.description, c.scenario].map((x) => String(x || '').trim()).filter(Boolean).join('\n\n');
        st.narrator.style = [c.personality, c.system_prompt].map((x) => String(x || '').trim()).filter(Boolean).join('\n\n');
        say('카드 설명을 스토리 칸에, 성격·시스템 프롬프트를 문체 칸에 넣었습니다. 나눠 다듬은 뒤 저장하세요.');
      }), { disabled: !!busy || !st.narrator.charId }),
    ]));
    box.append(sEl('div', { class: 'dmt-muted', text: '나레이터로 고른 카드는 출연진에서 빠집니다. 스토리 = 장르·핵심 갈등·사건 종류·관계 원칙(<story>), 문체 = 시점·서술 태도·문장(<style>).' }));
    box.append(sEl('textarea', { class: 'dmt-short', value: st.narrator.story, placeholder: '스토리: 장르, 핵심 질문, 일어날 법한 사건, 관계가 움직이는 원칙', oninput: (e) => { st.narrator.story = e.target.value; } }));
    box.append(sEl('label', { class: 'dmt-switch', style: 'font-weight:400' }, [
      sEl('input', { type: 'checkbox', checked: st.narrator.presetStyle, onchange: (e) => { st.narrator.presetStyle = e.target.checked; ch(); } }),
      sEl('span', { text: '문체는 프리셋 것 쓰기 (아래 문체 칸을 넣지 않음)' }),
    ]));
    if (!st.narrator.presetStyle) box.append(sEl('textarea', { class: 'dmt-short', value: st.narrator.style, placeholder: '문체: 시점, 서술자의 태도, 문장 리듬, 피할 것', oninput: (e) => { st.narrator.style = e.target.value; } }));

    // ③ 캐릭터
    const cast = st.cast.filter((c) => c.charId !== st.narrator.charId);
    const on = cast.filter((c) => !c.off);
    box.append(sEl('div', { class: 'dmt-label', text: `③ 캐릭터 (${on.length}명 사용 · 블록 ${on.filter((c) => c.block).length}개)` }));
    for (const c of cast) {
      const row = sEl('div', { class: `dmt-item${c.off ? '' : ' dmt-on'}`, style: c.off ? 'opacity:.55' : '' }, [
        sEl('b', { text: c.name || '(이름 없음)' }),
        sEl('span', { class: 'dmt-badge', text: c.key }),
        sEl('label', { class: 'dmt-muted', title: '주역은 CAST에서 긴 꼴로 정리합니다' }, [sEl('input', { type: 'checkbox', checked: c.core, onchange: (e) => { c.core = e.target.checked; } }), sEl('span', { text: ' 주역' })]),
        sEl('span', { class: `dmt-badge${c.block ? ' dmt-badge-custom' : ''}`, text: c.block ? '블록 있음' : '블록 없음' }),
        sEl('span', { class: 'dmt-grow' }),
        sBtn(openCard === c.charId ? '블록 접기' : '블록 보기', () => { openCard = openCard === c.charId ? '' : c.charId; ch(); }),
        sBtn('다시 정리', () => act('one', async () => {
          if (!(await saveFirst())) return;
          const r = await call('storyDigest', { ids: [c.charId], books: false });
          if (!r.ok) { say(r.error, true); return; }
          take(r); say(`「${c.name}」 블록을 다시 만들었습니다(모델 ${r.report.calls}회).`);
        }), { disabled: !!busy || c.off, title: '이 카드 블록만 모델 1회로 다시 만듭니다' }),
        sBtn(c.off ? '넣기' : '빼기', () => { c.off = !c.off; ch(); }),
      ]);
      box.append(row);
      if (openCard === c.charId) box.append(sEl('textarea', { class: 'dmt-short', value: c.block, placeholder: `- ${c.name}: { 나이 · 성별 · 자리 | 외모 | 성격 | … }`, oninput: (e) => { c.block = e.target.value; } }));
    }
    const addCard = sEl('select', {}, [sEl('option', { value: '', text: '(다른 카드 추가)' }), ...scan.allCards.filter((x) => !st.cast.some((c) => c.charId === x.id)).map((x) => sEl('option', { value: x.id, text: x.name }))]);
    box.append(sEl('div', { class: 'dmt-row' }, [addCard, sBtn('추가', () => {
      const x = scan.allCards.find((k) => k.id === addCard.value);
      if (!x) return;
      st.cast.push({ charId: x.id, name: x.name, key: makeKey('C', x.name), off: false, core: false, extra: true, block: '', at: 0 });
      ch();
    })]));
    box.append(sEl('div', { class: 'dmt-label', text: '관계' }), sEl('textarea', { class: 'dmt-short', value: st.rel, placeholder: '- 서진 ↔ 미나: 옛 동료 (최초 정리하기가 카드에 적힌 관계로 채웁니다)', oninput: (e) => { st.rel = e.target.value; } }));

    // ④ 로어북
    const books = st.books;
    box.append(sEl('div', { class: 'dmt-label', text: `④ 로어북 (${books.filter((b) => !b.off).length}권 사용)` }));
    for (const b of books) {
      const k = data.bookKeys?.[b.id];
      const tagged = (scan.allBooks.find((x) => x.id === b.id)?.tags || []).includes(st.tag);
      const sum = k ? [`C ${k.C.length}`, `L ${k.L.length}`, `I ${k.I.length}`, k.none ? `키워드 없음 ${k.none}` : '', k.constant ? `항상 ${k.constant}` : ''].filter(Boolean).join(' · ') : '';
      box.append(sEl('div', { class: `dmt-item${b.off ? '' : ' dmt-on'}`, style: b.off ? 'opacity:.55' : '' }, [
        sEl('b', { text: b.name || b.id }),
        st.tag ? sEl('span', { class: `dmt-badge${tagged ? ' dmt-badge-custom' : ''}`, text: tagged ? `세계 태그 ${st.tag}` : '태그 없음' }) : null,
        sEl('span', { class: 'dmt-muted dmt-grow', text: sum }),
        sBtn(openBook === b.id ? '항목 접기' : '항목 보기', () => act('entries', async () => {
          if (openBook === b.id) { openBook = ''; return; }
          const r = await call('storyEntries', { bookId: b.id });
          if (!r.ok) { say(r.error, true); return; }
          entries[b.id] = r.entries; openBook = b.id;
        }), { disabled: !!busy }),
        st.tag ? sBtn(tagged ? '태그 떼기' : '태그 달기', () => act('tag', async () => {
          const r = await call('storyTagBook', { bookId: b.id, tag: st.tag, on: !tagged });
          if (!r.ok) { say(r.error, true); return; }
          data.scan = r.scan || data.scan;
          say(tagged ? `「${b.name}」에서 세계 태그를 뗐습니다.` : `「${b.name}」에 세계 태그 「${st.tag}」를 달았습니다. 다음에 이 태그로 불러오면 함께 들어옵니다.`);
        }), { disabled: !!busy, title: '로어북 정보에 세계 태그를 저장합니다(루미버스 화면에는 안 보임)' }) : null,
        sBtn('키워드 떼기', () => act('unkey', async () => {
          if (!(await ask('붙인 키워드 떼기', `「${b.name}」에 드라마투르그가 붙인 C_/L_/I_ 키워드를 모두 뗍니다. 원래 키워드는 그대로입니다.`))) return;
          if (!(await saveFirst())) return;
          const r = await call('storyUnkey', { bookId: b.id });
          if (!r.ok) { say(r.error, true); return; }
          take(r); entries = {}; openBook = ''; say(`키워드 ${r.removed}개를 뗐습니다.`);
        }), { disabled: !!busy || !st.keyed.some((x) => x.bookId === b.id) }),
        sBtn(b.off ? '넣기' : '빼기', () => { b.off = !b.off; ch(); }),
      ]));
      if (openBook === b.id) box.append(entryList(b));
    }
    const addBook = sEl('select', {}, [sEl('option', { value: '', text: '(다른 로어북 추가)' }), ...scan.allBooks.filter((x) => !books.some((b) => b.id === x.id)).map((x) => sEl('option', { value: x.id, text: x.name }))]);
    box.append(sEl('div', { class: 'dmt-row' }, [addBook, sBtn('추가', () => {
      const x = scan.allBooks.find((k) => k.id === addBook.value);
      if (!x) return;
      books.push({ id: x.id, name: x.name, off: false, extra: true });
      ch();
    })]));
    box.append(sEl('div', { class: 'dmt-muted', text: '쓰는 로어북은 이 채팅의 로어북에 붙입니다(드라마투르그가 붙인 것만 떼고 붙입니다). C_/L_/I_ 키워드가 있는 항목은 이 채팅에서 그 키워드가 불릴 때만 켜지고, 「항상 켜짐」과 키워드 없는 항목은 평소대로입니다. 다른 채팅에는 영향이 없습니다.' }));

    // ⑤ 연결란
    box.append(sEl('div', { class: 'dmt-label', text: '⑤ 연결란' }), sEl('div', { class: 'dmt-row' }, [
      sEl('span', { text: '응답마다 키워드 최대' }),
      sEl('input', { type: 'number', min: 1, max: 12, value: st.link, style: 'width:64px', oninput: (e) => { st.link = Number(e.target.value) || 5; } }),
      sEl('span', { class: 'dmt-muted', text: '개 — 응답 끝 <lore keys="…"></lore>는 화면에 안 보입니다.' }),
    ]));

    // 버튼
    const missing = on.filter((c) => !c.block).length;
    box.append(sEl('div', { class: 'dmt-row', style: 'margin-top:6px' }, [
      sBtn(busy === 'digest' ? '정리하는 중…' : '최초 정리하기', () => act('digest', async () => {
        const nb = books.filter((b) => !b.off).length;
        if (!(await ask('최초 정리하기', `블록이 없는 캐릭터 ${missing}명을 압축하고(모델 1회), 로어북 ${nb}권에서 키워드 없는 항목을 C_/L_/I_로 나눠 키워드를 더합니다(로어북마다 모델 1회 이상). 원래 키워드는 그대로 둡니다. 진행할까요?`))) return;
        if (!(await saveFirst())) return;
        const r = await call('storyDigest', {});
        if (!r.ok) { say(r.error, true); return; }
        take(r); entries = {};
        say(`정리했습니다: 캐릭터 블록 ${r.report.cards}개, 키워드 ${r.report.keys}개 (모델 ${r.report.calls}회).`);
      }), { primary: true, disabled: !!busy || !st.on, title: st.on ? '' : '먼저 「이야기 구성 사용」을 켜세요' }),
      sBtn('저장', () => act('save', () => save()), { primary: dirty(), disabled: !!busy }),
      sBtn('프롬프트 미리 보기', () => act('preview', async () => {
        if (!(await saveFirst())) return;
        const r = await call('storyPreview');
        if (!r.ok) { say(r.error, true); return; }
        preview = r.parts || { story: '', link: '' };
      }), { disabled: !!busy }),
      dirty() ? sEl('span', { class: 'dmt-muted', text: '저장 안 한 내용 있음' }) : null,
    ]));
    if (preview) box.append(
      sEl('div', { class: 'dmt-label', text: '드라마투르그 · 이야기 (첫 대화 기록 앞)' }), sEl('textarea', { class: 'dmt-locked', readOnly: true, value: preview.story || '(이야기 구성이 꺼져 있거나 비었습니다)', style: 'min-height:200px' }),
      sEl('div', { class: 'dmt-label', text: '드라마투르그 · 연결 (끝쪽)' }), sEl('textarea', { class: 'dmt-locked dmt-short', readOnly: true, value: preview.link || '(쓸 키워드가 없습니다)' }),
      sBtn('미리 보기 닫기', () => { preview = null; ch(); }),
    );
  }

  // 로어북 항목별 키워드 고치기
  function entryList(b) {
    const list = entries[b.id] || [];
    const wrap = sEl('div', { class: 'dmt-sec', style: 'max-height:360px;overflow:auto' });
    if (!list.length) wrap.append(sEl('div', { class: 'dmt-muted', text: '항목이 없습니다.' }));
    for (const e of list) {
      const cur = e.key ? e.key[0] : '';
      const kind = sEl('select', {}, [sEl('option', { value: '', text: '없음' }), ...Object.entries(KINDS).map(([k, v]) => sEl('option', { value: k, text: `${k}_ ${v}`, selected: k === cur }))]);
      const name = sEl('input', { type: 'text', value: e.key ? e.key.slice(2) : '', placeholder: '이름', style: 'width:120px' });
      wrap.append(sEl('div', { class: 'dmt-row' }, [
        sEl('span', { class: 'dmt-grow', text: `${e.comment || '(제목 없음)'}${e.keys.length ? ` · ${e.keys.join(', ')}` : ''}${e.constant ? ' · 항상 켜짐' : ''}` }),
        kind, name,
        sBtn('적용', () => act('key', async () => {
          if (!(await saveFirst())) return;
          const r = await call('storySetKey', { bookId: b.id, entryId: e.id, kind: kind.value, name: name.value || e.comment });
          if (!r.ok) { say(r.error, true); return; }
          take(r);
          const again = await call('storyEntries', { bookId: b.id });
          if (again.ok) entries[b.id] = again.entries;
          say(kind.value ? `「${e.comment}」에 ${makeKey(kind.value, name.value || e.comment)}를 붙였습니다.` : `「${e.comment}」의 키워드를 뗐습니다.`);
        }), { disabled: !!busy || e.constant, title: e.constant ? '항상 켜짐 항목은 키워드 없이도 늘 들어갑니다' : '' }),
      ]));
    }
    return wrap;
  }

  return {
    element: box,
    load,
    onChat: () => { data = null; draft = null; preview = null; openCard = ''; openBook = ''; entries = {}; load().catch(() => {}); },
    summary: () => (draft?.on ? `켜짐 · 캐릭터 ${draft.cast.filter((c) => !c.off && c.charId !== draft.narrator.charId).length} · 로어북 ${draft.books.filter((b) => !b.off).length}` : '꺼짐'),
    isOn: () => draft?.on === true,
  };
}
