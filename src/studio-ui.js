import { lineDiff } from './core.js';
// 드라마투르그 작업실 · 화면. 오른쪽 도킹 패널 + 입력창 「부가 기능」 버튼 + 설정 탭의 작업실 칸.
const STUDIO_CSS = `
.dst{display:flex;flex-direction:column;height:100%;min-height:0;font-size:13px;color:var(--lumiverse-text);background:var(--lumiverse-fill-subtle)}
.dst *{box-sizing:border-box}
.dst-head{display:flex;gap:6px;align-items:center;padding:8px 10px;border-bottom:1px solid var(--lumiverse-border);flex-wrap:wrap}
.dst-head .dst-sp{flex:1}
.dst-tabs{display:flex;gap:4px;padding:6px 10px 0}
.dst-tab{padding:6px 10px;border-radius:8px 8px 0 0;border:1px solid transparent;color:var(--lumiverse-text-muted);background:none;font:inherit;cursor:pointer}
.dst-tab.on{background:var(--lumiverse-fill);border-color:var(--lumiverse-border);border-bottom-color:var(--lumiverse-fill);color:var(--lumiverse-text);font-weight:600}
.dst-tab:disabled{opacity:.55;cursor:default}
.dst-body{flex:1;min-height:0;overflow:auto;background:var(--lumiverse-fill);border-top:1px solid var(--lumiverse-border);margin-top:-1px;padding:10px;display:flex;flex-direction:column;gap:9px}
.dst-foot{display:flex;gap:8px;align-items:center;padding:8px 10px;border-top:1px solid var(--lumiverse-border)}
.dst-foot .dst-mu{flex:1}
.dst-mu{color:var(--lumiverse-text-muted);font-size:12px;line-height:1.5}
.dst-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.dst-card{border:1px solid var(--lumiverse-border);border-radius:var(--lumiverse-radius,8px);padding:9px;background:var(--lumiverse-fill-subtle);display:flex;flex-direction:column;gap:6px}
.dst-card>h4{margin:0;font-size:13px;display:flex;gap:6px;align-items:center}
.dst-card>h4 .dst-r{margin-left:auto;font-weight:400;font-size:12px;color:var(--lumiverse-text-muted)}
.dst-btn{padding:6px 10px;border:1px solid var(--lumiverse-border);border-radius:var(--lumiverse-radius,6px);background:var(--lumiverse-fill);color:var(--lumiverse-text);cursor:pointer;font:inherit;white-space:nowrap}
.dst-btn.pr{background:var(--lumiverse-primary,#6b5cff);border-color:transparent;color:#fff}
.dst-btn.sm{padding:3px 8px;font-size:12px}
.dst-btn:disabled{opacity:.5;cursor:default}
.dst input[type=text],.dst input[type=number],.dst select,.dst textarea{background:var(--lumiverse-fill);color:var(--lumiverse-text);border:1px solid var(--lumiverse-border);border-radius:var(--lumiverse-radius,6px);padding:5px 8px;font:inherit;min-width:0}
.dst textarea{width:100%;resize:vertical;min-height:64px;line-height:1.5}
.dst input[type=checkbox],.dst input[type=radio]{margin:0 4px 0 0;accent-color:var(--lumiverse-primary,#6b5cff)}
.dst label{display:inline-flex;align-items:center}
.dst-steps{display:flex;gap:3px;align-items:center;flex-wrap:wrap;font-size:12px}
.dst-st{padding:2px 8px;border-radius:99px;border:1px solid var(--lumiverse-border);color:var(--lumiverse-text-muted);background:none;font:inherit;cursor:pointer}
.dst-st.on{background:var(--lumiverse-primary,#6b5cff);border-color:transparent;color:#fff}
.dst-st.done{color:#2f9e6b;border-color:#2f9e6b88}
.dst-st:disabled{opacity:.45;cursor:default}
.dst-arr{color:var(--lumiverse-border)}
.dst-chip{font-size:11px;padding:1px 7px;border-radius:99px;border:1px solid currentColor;white-space:nowrap}
.dst-known{color:#2f9e6b}.dst-inv{color:#c98a1b}.dst-auth{color:var(--lumiverse-primary,#8b7cff)}
.dst-fact{display:flex;gap:6px;align-items:flex-start;padding:4px 2px}
.dst-fact .dst-t{flex:1;min-width:0;line-height:1.5}
.dst-src{font-size:11px;color:var(--lumiverse-text-muted)}
.dst-q{border-left:3px solid var(--lumiverse-primary,#6b5cff);padding:6px 10px;border-radius:0 6px 6px 0;background:color-mix(in srgb,var(--lumiverse-primary,#6b5cff) 12%,transparent)}
.dst-opt{text-align:left;white-space:normal;line-height:1.45}
.dst-msg{padding:7px 10px;border-radius:6px;font-size:12px;line-height:1.5;border:1px solid var(--lumiverse-border)}
.dst-msg.err{color:var(--lumiverse-danger,#e5484d);border-color:currentColor}
.dst-msg.ok{color:#2f9e6b;border-color:currentColor}
.dst-ok{color:#2f9e6b;font-size:12px}
.dst-entries{max-height:220px;overflow:auto;padding:4px 0 4px 20px;display:flex;flex-direction:column;gap:2px}
.dst-diff{font-family:var(--lumiverse-font-mono,ui-monospace,monospace);font-size:12px;line-height:1.5;border:1px solid var(--lumiverse-border);border-radius:6px;overflow:auto;max-height:360px;background:var(--lumiverse-fill)}
.dst-diff div{white-space:pre-wrap;padding:0 8px;min-height:1.5em}
.dst-diff .del{background:color-mix(in srgb,#e5484d 16%,transparent);text-decoration:line-through;text-decoration-color:#e5484d88}
.dst-diff .add{background:color-mix(in srgb,#2f9e6b 18%,transparent)}
.dst-diff .eq{color:var(--lumiverse-text-muted)}
.dst-diff .gap{color:var(--lumiverse-text-muted);font-style:italic;text-align:center}
.dst-big{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:28px 10px;text-align:center}
`;

function stEl(tag, props = {}, children = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k === 'style') n.setAttribute('style', v);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  for (const c of [].concat(children)) if (c !== null && c !== undefined && c !== false) n.append(c);
  return n;
}
const stBtn = (text, onclick, o = {}) => stEl('button', { type: 'button', class: `dst-btn${o.pr ? ' pr' : ''}${o.sm ? ' sm' : ''}`, text, disabled: !!o.disabled, title: o.title, onclick });
const stAdd = (p, ...k) => p.append(...k.filter((x) => x !== null && x !== undefined && x !== false));
const stNum = (n) => Number(n || 0).toLocaleString('ko-KR');
const roughTokens = (text) => { const s = String(text || ''); const ko = (s.match(/[\uAC00-\uD7A3\u3131-\u318E]/g) || []).length; return Math.round(ko / 1.6 + (s.length - ko) / 4); };
const STEPS = ['① 재료', '② 초안', '③ 확인', '④ 질문', '⑤ 완성'];
const CHECK_STEPS = ['① 재료', '② 진단', '③ 주고받기', '④ 반영'];
const TUNE_STEPS = ['① 대상', '② 수정안', '③ 주고받기', '④ 적용'];
const FOCUS_LABELS = { drag: '늘어짐', ooc: '인물이 캐릭터를 벗어남', conflict: '설정 충돌', stuck: '다음 전개 막힘' };

export function setupStudio(ctx, { call, getChatId, onNotes, onChanged }) {
  const removeStyle = typeof ctx.dom?.addStyle === 'function' ? ctx.dom.addStyle(STUDIO_CSS) : null;
  let panel = null, panelError = '';
  try {
    panel = ctx.ui.requestDockPanel({ edge: 'right', title: '드라마투르그 작업실', size: 440, minSize: 340, maxSize: 780, resizable: true, startCollapsed: true });
  } catch (e) { panelError = e?.message || String(e); }
  const root = stEl('div', { class: 'dst' });
  if (!removeStyle) root.append(stEl('style', { text: STUDIO_CSS }));
  panel?.root.append(root);

  let info = null;        // studioInit 결과
  let sess = null;        // 지금 세션
  let view = 1;           // 보고 있는 단계
  let busy = '';          // 모델 기다리는 중이면 안내 글
  let msg = null;         // { text, err }
  let measure = null;     // 보낼 양
  let opts = {};          // 질문별 추천 { [i]: { kind, list } }
  let openBooks = new Set();
  let editFact = -1;
  let dest = { to: 'card', bookId: '', newBook: '' };
  let loadedFor = '';
  let tool = 'make';      // make(새 인물·설정) | check(전개 점검) | tune(지침 손보기)
  let showTarget = false;
  let noteMode = 'once';
  let noteBook = { bookId: '', newBook: '', title: '', keys: '' };

  const say = (text, err = false) => { msg = text ? { text, err } : null; };
  const chatId = () => getChatId();

  async function load(force = false) {
    const cid = chatId();
    if (!cid) { info = null; sess = null; render(); return; }
    if (!force && loadedFor === cid && info) { render(); return; }
    loadedFor = cid;
    const r = await call('studioInit');
    if (!r.ok) { say(r.error, true); info = null; render(); return; }
    info = r;
    sess = null; view = 1; opts = {}; measure = null;
    const first = (r.sessions || []).find((x) => (x.tool || 'make') === tool);
    if (first && !first.savedAs) await openSession(first.id, false);
    render();
    if (!sess) remeasure();
  }
  async function openSession(id, draw = true) {
    const r = await call('studioGet', { id });
    if (!r.ok) { say(r.error, true); if (draw) render(); return; }
    sess = r.session; opts = {}; editFact = -1;
    tool = ['check', 'tune'].includes(sess.tool) ? sess.tool : 'make';
    view = tool === 'tune' ? (sess.proposal ? ((sess.applied || []).length ? 4 : Math.max(2, Math.min(3, sess.stage || 2))) : 1) : tool === 'check' ? (sess.diag ? Math.max(2, Math.min(3, sess.stage || 2)) : 1) : sess.draft ? Math.max(3, Math.min(5, sess.stage || 3)) : 1;
    if (sess.savedAs) view = 5;
    if (draw) { render(); if (view === 1) remeasure(); }
  }
  // 아직 세션이 없을 때 쓰는 빈 틀
  const blank = () => ({ tool, tuneKey: '', tuneLabel: '', problem: '', attach: 3, proposal: null, applied: [], focus: [], focusText: '', diag: null, talk: [], note: '', kind: 'person', target: '', extra: '', connectionId: info?.defaultConnection || '', materials: { recent: { mode: 'last', n: 20 }, bodyOnly: true, memory: { on: !!info?.hasMemory, topK: 8, query: '' }, books: {}, state: true, card: false }, facts: [], qa: [], versions: [] });
  const cur = () => sess || (sess = { ...blank(), unsaved: true });
  const editsOf = (s) => ({ kind: s.kind, target: s.target, extra: s.extra, connectionId: s.connectionId, materials: s.materials, draft: s.draft, facts: s.facts, qa: s.qa, stage: s.stage, final: s.final, finalDialogue: s.finalDialogue, focus: s.focus, focusText: s.focusText, note: s.note, tuneKey: s.tuneKey, problem: s.problem, attach: s.attach, ...(s.proposal ? { proposal: { text: s.proposal.text } } : {}) });

  // 세션 저장(입력 멈춘 뒤 0.6초)
  let saveTimer = null;
  const persist = (now = false) => {
    clearTimeout(saveTimer);
    const go = async (force) => {
      const s = sess;
      if (!s) return;
      if (s.unsaved) {
        // 자동 저장으로는 빈 작업을 만들지 않는다(대상 이름·진단이 생기거나 버튼을 누를 때 만든다)
        if (!force && (s.tool === 'tune' ? !s.proposal : s.tool === 'check' ? !s.diag : !String(s.target || '').trim() && !s.draft)) return;
        const r = await call('studioNew', { tool: s.tool, edits: editsOf(s) });
        if (r.ok) { Object.assign(s, r.session, { unsaved: false }); info.sessions = r.sessions; }
      } else {
        const r = await call('studioUpdate', { id: s.id, edits: editsOf(s) });
        if (r.ok) info.sessions = r.sessions;
      }
    };
    if (now) return go(true);
    saveTimer = setTimeout(go, 600);
    return null;
  };
  let measureTimer = null, measureSeq = 0;
  const remeasure = () => {
    clearTimeout(measureTimer);
    measureTimer = setTimeout(async () => {
      const seq = ++measureSeq;
      const s = cur();
      const r = await call('studioMeasure', { edits: { target: s.target, extra: s.extra, materials: s.materials } });
      if (seq !== measureSeq) return;
      measure = r.ok ? r : { error: r.error };
      if (view === 1) render();
    }, 400);
  };

  async function runStep(step, extra = {}) {
    const s = cur();
    if (step === 'draft' && !String(s.target || '').trim()) { say('만들 대상의 이름을 적어 주세요.', true); render(); return null; }
    await persist(true);
    if (step === 'propose' && !s.tuneKey) { say('고칠 지침을 골라 주세요.', true); render(); return null; }
    busy = step === 'propose' ? '수정안을 만드는 중… (모델 1회)' : step === 'diagnose' ? '이야기를 진단하는 중… (모델 1회)' : step === 'talk' ? '드라마투르그가 답하는 중… (모델 1회)' : step === 'draft' ? '초안을 쓰는 중… (모델 1회)' : step === 'compress' ? '영문 압축본을 만드는 중… (모델 1회)' : step === 'revise' ? '답을 반영해 초안을 고치는 중… (모델 1회)' : '방향을 찾는 중… (모델 1회)';
    if (step === 'draft') view = 2;
    if (step === 'diagnose' || step === 'propose') view = 2;
    say(''); render();
    const r = await call('studioRun', { id: s.id, step, edits: editsOf(s), ...extra });
    busy = '';
    if (!r.ok) { const stopped = String(r.error || '').startsWith('멈췄습니다'); say(stopped ? r.error : `모델 호출이 실패했습니다: ${r.error}`, !stopped); if (step === 'draft' || (step === 'diagnose' && !s.diag) || (step === 'propose' && !s.proposal)) view = 1; render(); return null; }
    if (step === 'diagnose' || step === 'talk' || step === 'propose') {
      sess = r.session;
      view = step === 'talk' ? 3 : 2;
      say(`${step === 'diagnose' ? '진단을 받았습니다' : step === 'propose' ? '수정안을 받았습니다' : '답을 받았습니다'} · 보낸 양 ${stNum(r.sentChars)}자`);
    }
    info.sessions = r.sessions;
    if (step === 'draft' || step === 'revise' || step === 'compress') {
      sess = r.session; opts = {}; editFact = -1;
      if (step === 'draft') view = 3;
      if (step === 'compress') view = 5;
      say(`${step === 'draft' ? '초안을 만들었습니다' : step === 'compress' ? '압축본을 만들었습니다' : '초안을 고쳤습니다'} · 보낸 양 ${stNum(r.sentChars)}자`);
    }
    render();
    return r;
  }

  // 그리기 ---------------------------------------------------------------------
  function render() {
    root.replaceChildren();
    const cid = chatId();
    // 머리: 제목·연결
    const head = stEl('div', { class: 'dst-head' }, [stEl('b', { text: '🎭 작업실' }), stEl('span', { class: 'dst-sp' })]);
    if (info) {
      const s = sess || blank();
      const def = info.connections.find((c) => c.isDefault);
      const sel = stEl('select', { title: '이 작업에 쓸 모델 연결', onchange: (e) => { cur().connectionId = e.target.value; persist(); render(); } },
        [stEl('option', { value: '', text: `기본 연결${def ? ` (${def.name})` : ''}` }), ...info.connections.map((c) => stEl('option', { value: c.id, text: `${c.name}${c.model ? ` · ${c.model}` : ''}` }))]);
      sel.value = s.connectionId || '';
      stAdd(head, stEl('span', { class: 'dst-mu', text: '연결' }), sel);
    }
    root.append(head);
    root.append(stEl('div', { class: 'dst-tabs' }, [
      stEl('button', { class: `dst-tab${tool === 'make' ? ' on' : ''}`, type: 'button', text: '✦ 새 인물·설정', disabled: !!busy, onclick: () => switchTool('make') }),
      stEl('button', { class: `dst-tab${tool === 'check' ? ' on' : ''}`, type: 'button', text: '◎ 전개 점검', disabled: !!busy, onclick: () => switchTool('check') }),
      stEl('button', { class: `dst-tab${tool === 'tune' ? ' on' : ''}`, type: 'button', text: '✎ 지침 손보기', disabled: !!busy, onclick: () => switchTool('tune') }),
    ]));
    const body = stEl('div', { class: 'dst-body' });
    root.append(body);
    if (!cid) { stAdd(body, stEl('div', { class: 'dst-big dst-mu', text: '채팅을 열면 작업실을 쓸 수 있습니다.' })); return; }
    if (!info) { stAdd(body, stEl('div', { class: 'dst-big dst-mu', text: msg?.err ? msg.text : '불러오는 중…' })); return; }

    // 세션 줄
    const sessSel = stEl('select', { onchange: async (e) => { if (e.target.value === '') { newWork(); return; } await openSession(e.target.value); } },
      [stEl('option', { value: '', text: '＋ 새로 시작' }), ...(info.sessions || []).filter((x) => (x.tool || 'make') === tool).map((x) => stEl('option', { value: x.id, text: x.tool === 'tune' ? `${x.target || '(대상 없음)'} · ${x.applied ? `적용 ${x.applied}번` : x.stage >= 2 ? '수정안' : '대상'} · ${ago(x.updatedAt)}` : x.tool === 'check' ? `${x.target || '전체 점검'} · ${x.stage >= 2 ? `대화 ${x.talks || 0}번` : '재료'} · ${ago(x.updatedAt)}` : `${x.target || '(이름 없음)'} · ${x.kind === 'setting' ? '설정' : '인물'} · ${x.savedAs ? '저장됨' : x.stage >= 3 ? `질문 ${x.asked}개 답함` : '재료'} · ${ago(x.updatedAt)}` }))]);
    sessSel.value = sess && !sess.unsaved ? sess.id : '';
    stAdd(body, stEl('div', { class: 'dst-row' }, [stEl('span', { class: 'dst-mu', text: '작업' }), sessSel,
      sess && !sess.unsaved ? stBtn('지우기', async () => {
        if (!(await confirm('작업 지우기', tool === 'tune' ? '이 손보기 기록을 지웁니다. 이미 적용한 지침은 그대로이고, 이 기록이 없어지면 되돌리기도 할 수 없습니다.' : tool === 'check' ? '이 점검 기록을 지웁니다. 이미 넣은 연출 메모는 그대로입니다.' : `「${sess.target || '이름 없음'}」 작업 기록을 지웁니다. 저장한 카드·로어북은 그대로입니다.`))) return;
        const r = await call('studioDelete', { id: sess.id });
        if (r.ok) { info.sessions = r.sessions; newWork(); }
      }, { sm: true }) : null]));

    // 진행 막대
    const s = cur();
    const isCheck = tool === 'check', isTune = tool === 'tune';
    const reach = isTune ? (s.proposal ? 4 : 1) : isCheck ? (s.diag ? 4 : 1) : s.draft ? 5 : 1;
    stAdd(body, stEl('div', { class: 'dst-steps' }, (isTune ? TUNE_STEPS : isCheck ? CHECK_STEPS : STEPS).flatMap((t, i) => {
      const n = i + 1;
      const b = stEl('button', { type: 'button', class: `dst-st${n === view ? ' on' : n < view ? ' done' : ''}`, text: t, disabled: !!busy || (!isCheck && !isTune && n === 2) || n > reach, onclick: () => { view = n; render(); if (n === 1) remeasure(); } });
      return i ? [stEl('span', { class: 'dst-arr', text: '›' }), b] : [b];
    })));
    if (msg) stAdd(body, stEl('div', { class: `dst-msg ${msg.err ? 'err' : 'ok'}`, text: msg.text }));

    const foot = stEl('div', { class: 'dst-foot' });
    if (busy) { stAdd(body, stEl('div', { class: 'dst-big' }, [stEl('div', { text: '⏳' }), stEl('div', { text: busy }), stEl('div', { class: 'dst-mu', text: '응답이 오면 다음 단계로 넘어갑니다. 패널을 닫아도 계속됩니다. 「멈추기」를 누르면 이 호출을 취소하고 작업은 그대로 둡니다.' })])); stAdd(foot, stEl('span', { class: 'dst-mu', text: '모델 응답 기다리는 중…' }), stBtn('멈추기', async (e) => { e.target.disabled = true; e.target.textContent = '멈추는 중…'; const sid = sess?.id; if (sid) await call('studioStop', { id: sid }); }, { title: '이 호출을 취소합니다. 받은 것은 버리고 작업은 그대로 둡니다.' })); root.append(foot); return; }
    if (isTune) [viewTuneTarget, viewTuneProposal, viewTuneTalk, viewTuneApply][view - 1](body, foot, s);
    else if (view === 1) viewMaterials(body, foot, s);
    else if (isCheck && view === 2) viewDiag(body, foot, s);
    else if (isCheck && view === 3) viewTalk(body, foot, s);
    else if (isCheck && view === 4) viewApply(body, foot, s);
    else if (view === 3) viewFacts(body, foot, s);
    else if (view === 4) viewQuestions(body, foot, s);
    else if (view === 5) viewFinal(body, foot, s);
    root.append(foot);
  }

  function switchTool(t) { if (t === tool) return; tool = t; showTarget = false; const first = (info?.sessions || []).find((x) => (x.tool || 'make') === t && !x.savedAs); if (first) openSession(first.id); else newWork(); }
  function newWork() { sess = null; view = 1; opts = {}; editFact = -1; say(''); dest = { to: 'card', bookId: '', newBook: '' }; render(); remeasure(); }
  const ago = (t) => { const m = Math.round((Date.now() - (t || 0)) / 60000); return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 1440)}일 전`; };
  const confirm = async (title, message, confirmLabel) => (typeof ctx.ui?.showConfirm === 'function'
    ? (await ctx.ui.showConfirm({ title, message, confirmLabel }).catch(() => null))?.confirmed === true : true);
  const card = (title, right, children) => stEl('div', { class: 'dst-card' }, [stEl('h4', {}, [].concat(title, right ? stEl('span', { class: 'dst-r', text: right }) : null)), ...[].concat(children)]);
  const secChars = (key) => { const x = measure?.sections?.find((y) => y.key === key || (key === 'book' && y.key.startsWith('book:'))); return x ? `≈ ${stNum(x.chars)}자` : ''; };
  const change = (fn, re = true) => (e) => { fn(e); persist(); if (re) remeasure(); };

  // ① 재료 --------------------------------------------------------------------
  function viewMaterials(body, foot, s) {
    const m = s.materials;
    const kind = (k, t) => stEl('label', {}, [stEl('input', { type: 'radio', name: 'dst-kind', checked: s.kind === k, onchange: change(() => { s.kind = k; render(); }, false) }), t]);
    const target = stEl('input', { type: 'text', value: s.target || '', placeholder: s.kind === 'setting' ? '장소·세력·물건 이름' : '인물 이름', list: 'dst-cast', style: 'flex:1', oninput: change((e) => { s.target = e.target.value; }) });
    if (s.tool === 'check') {
      const f = new Set(s.focus || []);
      stAdd(body, card('무엇을 볼까요', '고르지 않으면 전체', [
        stEl('div', { class: 'dst-row' }, Object.entries(FOCUS_LABELS).map(([k, t]) => stEl('label', {}, [stEl('input', { type: 'checkbox', checked: f.has(k), onchange: change((e) => { if (e.target.checked) f.add(k); else f.delete(k); s.focus = [...f]; }, false) }), t]))),
        stEl('textarea', { value: s.focusText || '', placeholder: '직접 적기: 요즘 걸리는 점, 가고 싶은 방향…', style: 'min-height:50px', oninput: change((e) => { s.focusText = e.target.value; }, false) }),
      ]));
    } else stAdd(body, card('무엇을 만들까요', '', [
      stEl('div', { class: 'dst-row' }, [kind('person', '인물 (캐릭터 카드)'), kind('setting', '설정 (로어북 항목)')]),
      stEl('div', { class: 'dst-row' }, [stEl('span', { class: 'dst-mu', text: '대상' }), target,
        stEl('datalist', { id: 'dst-cast' }, (info.cast || []).map((n) => stEl('option', { value: n })))]),
      info.cast?.length ? stEl('div', { class: 'dst-row' }, [stEl('span', { class: 'dst-mu', text: '만난 인물' }), ...info.cast.map((n) => stBtn(n, () => { s.target = n; persist(); remeasure(); render(); }, { sm: true }))]) : null,
    ]));

    // 최근 대화
    const r = m.recent || (m.recent = { mode: 'last', n: 20 });
    const mode = stEl('select', { onchange: change((e) => { r.mode = e.target.value; render(); }) }, [['last', '최근 몇 개'], ['all', '처음부터 전부'], ['range', '번호로 고르기'], ['none', '안 씀']].map(([v, t]) => stEl('option', { value: v, text: t })));
    mode.value = r.mode;
    const num = (key, def, w = 70) => stEl('input', { type: 'number', min: 1, value: String(r[key] ?? def), style: `width:${w}px`, oninput: change((e) => { r[key] = Number(e.target.value); }) });
    stAdd(body, card('📜 최근 대화', secChars('messages'), [
      stEl('div', { class: 'dst-row' }, [mode, r.mode === 'last' ? num('n', 20) : null, r.mode === 'last' ? stEl('span', { class: 'dst-mu', text: '개' }) : null,
        r.mode === 'range' ? num('from', 1) : null, r.mode === 'range' ? stEl('span', { class: 'dst-mu', text: '~' }) : null, r.mode === 'range' ? num('to', info.messageCount || 1) : null,
        stEl('span', { class: 'dst-mu', text: `(전체 ${stNum(info.messageCount)}개)` })]),
      r.mode !== 'none' ? stEl('label', {}, [stEl('input', { type: 'checkbox', checked: m.bodyOnly !== false, onchange: change((e) => { m.bodyOnly = e.target.checked; }) }), '기록장 태그·HUD 줄 빼고 본문만']) : null,
    ]));

    // 장기 기억
    const mem = m.memory || (m.memory = { on: false, topK: 8, query: '' });
    stAdd(body, card([stEl('input', { type: 'checkbox', checked: !!mem.on, disabled: !info.hasMemory, onchange: change((e) => { mem.on = e.target.checked; render(); }) }), '🧠 장기 기억'], secChars('memory'), [
      !info.hasMemory ? stEl('div', { class: 'dst-mu', text: '이 앱에서는 장기 기억을 읽을 수 없습니다.' }) : stEl('div', { class: 'dst-row' }, [
        stEl('span', { class: 'dst-mu', text: '찾을 말' }), stEl('input', { type: 'text', value: mem.query || '', placeholder: s.target || '비우면 대상 이름', style: 'width:130px', disabled: !mem.on, oninput: change((e) => { mem.query = e.target.value; }) }),
        stEl('span', { class: 'dst-mu', text: '개수' }), stEl('input', { type: 'number', min: 1, max: 30, value: String(mem.topK ?? 8), style: 'width:60px', disabled: !mem.on, oninput: change((e) => { mem.topK = Number(e.target.value); }) })]),
      measure?.memoryError ? stEl('div', { class: 'dst-mu', text: `장기 기억을 읽지 못했습니다: ${measure.memoryError}` }) : null,
    ]));

    // 로어북
    const books = m.books || (m.books = {});
    const bookRows = info.books.length ? info.books.flatMap((b) => {
      const sel = books[b.id] || { on: false, entries: null };
      const picked = Array.isArray(sel.entries) ? new Set(sel.entries) : null;
      const count = picked ? picked.size : b.entries.length;
      const open = openBooks.has(b.id);
      const row = stEl('div', { class: 'dst-row' }, [
        stEl('label', {}, [stEl('input', { type: 'checkbox', checked: !!sel.on, onchange: change((e) => { books[b.id] = { ...sel, on: e.target.checked }; render(); }) }), `${b.name}`]),
        stEl('span', { class: 'dst-mu', text: `${b.from} · ${sel.on ? `${count}/${b.entries.length}항목` : `${b.entries.length}항목`}` }),
        sel.on && b.entries.length ? stBtn(open ? '항목 접기' : '항목 고르기', () => { if (open) openBooks.delete(b.id); else openBooks.add(b.id); render(); }, { sm: true }) : null,
      ]);
      if (!open || !sel.on) return [row];
      const set = (ids) => { books[b.id] = { on: true, entries: ids.length === b.entries.length ? null : ids }; persist(); remeasure(); render(); };
      const list = stEl('div', { class: 'dst-entries' }, [
        stEl('div', { class: 'dst-row' }, [stBtn('모두', () => set(b.entries.map((e) => e.id)), { sm: true }), stBtn('모두 빼기', () => set([]), { sm: true })]),
        ...b.entries.map((e) => stEl('label', {}, [stEl('input', { type: 'checkbox', checked: !picked || picked.has(e.id), onchange: (ev) => {
          const ids = new Set(picked || b.entries.map((x) => x.id));
          if (ev.target.checked) ids.add(e.id); else ids.delete(e.id);
          set(b.entries.map((x) => x.id).filter((id) => ids.has(id)));
        } }), stEl('span', { text: `${e.title} ` }), stEl('span', { class: 'dst-mu', text: `${stNum(e.chars)}자` })])),
      ]);
      return [row, list];
    }) : [stEl('div', { class: 'dst-mu', text: '이 채팅에 걸린 로어북이 없습니다(캐릭터 카드·채팅·전체 적용 로어북을 찾습니다).' })];
    stAdd(body, card('📚 로어북', secChars('book'), bookRows));

    stAdd(body, card('✍ 내가 더 주는 설정', '', [stEl('textarea', { value: s.extra || '', placeholder: '원하는 방향, 꼭 넣을 것, 빼야 할 것… (이 글은 끝까지 지켜집니다)', oninput: change((e) => { s.extra = e.target.value; }) })]));
    stAdd(body, card('그 밖의 재료', '', [
      stEl('label', {}, [stEl('input', { type: 'checkbox', checked: !!m.state, onchange: change((e) => { m.state = e.target.checked; }) }), '🕒 지금 상태(시간·장소·만난 인물)']),
      info.character ? stEl('label', {}, [stEl('input', { type: 'checkbox', checked: !!m.card, onchange: change((e) => { m.card = e.target.checked; }) }), `🪪 이 채팅의 캐릭터 카드 「${info.character.name}」`]) : null,
    ]));

    const total = measure?.total;
    const over = total > (measure?.max || Infinity);
    stAdd(foot, stEl('span', { class: 'dst-mu', text: measure?.error ? `잴 수 없음: ${measure.error}` : total == null ? '보낼 양을 재는 중…' : over ? `너무 깁니다: ${stNum(total)}자 (최대 ${stNum(measure.max)}자)` : `보낼 양 ≈ ${stNum(total)}자 + 지침 · 모델 1회` }),
      s.tool === 'check' && s.diag ? stBtn('진단 보기', () => { view = 2; render(); }) : null,
      s.tool === 'check' ? stBtn(s.diag ? '다시 진단' : '진단 받기', async () => {
        if (s.diag && !(await confirm('다시 진단', '이 재료로 새로 진단합니다. 지금 진단과 주고받은 대화는 지워집니다.', '다시 진단'))) return;
        runStep('diagnose');
      }, { pr: true, disabled: over }) : null,
      s.tool !== 'check' && s.draft ? stBtn('초안 보기', () => { view = 3; render(); }) : null,
      s.tool === 'check' ? null : stBtn(s.draft ? '재료로 다시 쓰기' : '초안 만들기', async () => {
        if (s.draft && !(await confirm('초안 다시 쓰기', '지금 초안은 이전 판으로 남기고, 이 재료로 처음부터 다시 씁니다. 답한 질문은 그대로 둡니다.', '다시 쓰기'))) return;
        runStep('draft');
      }, { pr: true, disabled: over || !String(s.target || '').trim() }));
  }

  // 전개 점검 ② 진단 ------------------------------------------------------------
  const notePreview = (s, editable) => {
    const ta = stEl('textarea', { value: s.note || '', readOnly: !editable, style: 'min-height:70px;font-size:12px', placeholder: '(비어 있음)', oninput: (e) => { s.note = e.target.value; persist(); } });
    return card('연출 메모 초안 (영문 · 모델에게 넣는 글)', '', [ta, stEl('div', { class: 'dst-mu', text: editable ? '직접 고쳐도 됩니다. 「④ 반영」에서 넣기 전까지는 프롬프트에 들어가지 않습니다.' : '주고받기에 따라 드라마투르그가 고쳐 둡니다. 「④ 반영」에서 고치고 넣습니다.' })]);
  };
  function viewDiag(body, foot, s) {
    const d = s.diag || {};
    if (s.materialNote) stAdd(body, stEl('div', { class: 'dst-mu', text: `쓴 재료: ${s.materialNote}` }));
    stAdd(body, card('지금 이야기', '', [stEl('div', { style: 'white-space:pre-wrap;line-height:1.55', text: d.summary || '(요약 없음)' })]));
    stAdd(body, card('걸리는 점', `${(d.issues || []).length}개`, (d.issues || []).length ? d.issues.map((x, i) => stEl('div', { class: 'dst-fact' }, [
      stEl('span', { class: 'dst-chip dst-inv', text: String(i + 1) }),
      stEl('div', { class: 'dst-t' }, [stEl('div', { text: x.text }), x.refs ? stEl('div', { class: 'dst-src', text: `근거: ${x.refs}` }) : null]),
    ])) : [stEl('div', { class: 'dst-mu', text: '특별히 걸리는 점이 없다고 봤습니다.' })]));
    stAdd(body, card('다음 전개 후보', '', (d.options || []).map((o) => stEl('div', { class: 'dst-card', style: 'background:var(--lumiverse-fill)' }, [
      stEl('b', { text: o.title || '(제목 없음)' }),
      stEl('div', { style: 'line-height:1.5', text: o.text }),
      stEl('div', { class: 'dst-row' }, [stBtn('이 방향으로 이야기하기', () => { talkDraft = `「${o.title}」 방향으로 가고 싶어요. `; view = 3; render(); }, { sm: true })]),
    ]))));
    stAdd(body, notePreview(s, false));
    stAdd(foot, stEl('span', { class: 'dst-mu', text: '여기서는 모델을 부르지 않습니다' }),
      stBtn('주고받기', () => { view = 3; render(); }),
      stBtn('반영으로', () => { view = 4; render(); }, { pr: true }));
  }

  // 전개 점검 ③ 주고받기 ---------------------------------------------------------
  let talkDraft = '';
  function viewTalk(body, foot, s) {
    const talk = s.talk || [];
    if (!talk.length) stAdd(body, stEl('div', { class: 'dst-mu', text: '진단을 보고 하고 싶은 말을 적어 주세요. 후보를 고르거나, 섞거나, 다른 방향을 말해도 됩니다. 말할 때마다 모델 1회이며 재료 원문은 다시 보내지 않습니다.' }));
    for (const t of talk) {
      const mine = t.role === 'author';
      stAdd(body, stEl('div', { class: mine ? 'dst-msg' : 'dst-q', style: `white-space:pre-wrap;line-height:1.55;${mine ? 'align-self:flex-end;max-width:88%;background:var(--lumiverse-fill-subtle)' : ''}`, text: `${mine ? '나' : '🎭 드라마투르그'}\n${t.text}` }));
    }
    const ta = stEl('textarea', { value: talkDraft, placeholder: '예: 2번이 좋은데 너무 급해요. 한두 장면 뒤에 터지게 해 주세요.', oninput: (e) => { talkDraft = e.target.value; } });
    stAdd(body, ta);
    stAdd(body, notePreview(s, false));
    stAdd(foot, stEl('span', { class: 'dst-mu', text: '보내면 모델 1회' }),
      stBtn('진단 보기', () => { view = 2; render(); }),
      stBtn('반영으로', () => { view = 4; render(); }),
      stBtn('보내기', async () => {
        const text = ta.value.trim();
        if (!text) { say('할 말을 적어 주세요.', true); render(); return; }
        const r = await runStep('talk', { message: text });
        if (r) { talkDraft = ''; render(); }
      }, { pr: true }));
    setTimeout(() => { body.scrollTop = body.scrollHeight; }, 0);
  }

  // 전개 점검 ④ 반영 -------------------------------------------------------------
  function viewApply(body, foot, s) {
    stAdd(body, notePreview(s, true));
    const radio = (v, t, sub) => stEl('label', { style: 'align-items:flex-start;gap:2px' }, [stEl('input', { type: 'radio', name: 'dst-note', checked: noteMode === v, onchange: () => { noteMode = v; render(); } }), stEl('span', {}, [stEl('div', { text: t }), stEl('div', { class: 'dst-mu', text: sub })])]);
    stAdd(body, card('어디에 쓸까요', '', [
      radio('once', '다음 응답 1회', '다음 사용자 입력의 응답에만 들어갑니다(다시 생성 포함). 그다음 입력에서 사라집니다. 이미 있던 1회 메모는 바뀝니다.'),
      radio('keep', '이 채팅 지속 메모', '끌 때까지 매 응답에 들어갑니다. 설정 탭 「이 채팅 → 연출 메모」에서 보고 끄고 지웁니다.'),
      radio('book', '로어북 항목으로 저장', '키워드가 대화에 나올 때만 들어갑니다. 특정 인물·장소·사건에 묶인 방향일 때 좋습니다. 로어북에서 고치고 지웁니다.'),
      noteMode === 'book' ? bookFields() : null,
      stEl('div', { class: 'dst-mu', text: '넣지 않으려면 그냥 닫으면 됩니다. 점검 기록은 남습니다.' }),
    ]));
    stAdd(foot, stEl('span', { class: 'dst-mu', text: '모델을 부르지 않습니다' }),
      stBtn('주고받기', () => { view = 3; render(); }),
      stBtn(noteMode === 'book' ? '저장' : '넣기', async () => {
        const text = String(s.note || '').trim();
        if (!text) { say('연출 메모가 비었습니다.', true); render(); return; }
        if (noteMode === 'book') return saveNoteBook(s, text);
        if (!(await confirm('연출 메모 넣기', `${noteMode === 'keep' ? '이 채팅 지속 메모로' : '다음 응답 1회 메모로'} 넣습니다.\n\n${text}`, '넣기'))) return;
        await persist(true);
        const r = await call('noteAdd', { mode: noteMode, text });
        if (!r.ok) { say(`넣지 못했습니다: ${r.error}`, true); render(); return; }
        onNotes?.(r.chatNotes);
        say(noteMode === 'keep' ? '지속 메모로 넣었습니다. 끌 때까지 매 응답에 들어갑니다.' : '1회 메모로 넣었습니다. 다음 응답에 들어갑니다.');
        render();
      }, { pr: true }));
  }

  // 지침 손보기 ① 대상 -----------------------------------------------------------
  const diffView = (a, b) => {
    const d = lineDiff(a, b);
    const box = stEl('div', { class: 'dst-diff' });
    const near = new Set();
    d.forEach((x, i) => { if (x.t !== ' ') for (let k = i - 2; k <= i + 2; k++) near.add(k); });
    let gap = 0;
    const flush = () => { if (gap) { stAdd(box, stEl('div', { class: 'gap', text: `… 같은 줄 ${gap}개` })); gap = 0; } };
    d.forEach((x, i) => {
      if (x.t === ' ' && !near.has(i)) { gap++; return; }
      flush();
      stAdd(box, stEl('div', { class: x.t === '-' ? 'del' : x.t === '+' ? 'add' : 'eq', text: `${x.t === ' ' ? '  ' : x.t + ' '}${x.s}` }));
    });
    flush();
    const n = { del: d.filter((x) => x.t === '-').length, add: d.filter((x) => x.t === '+').length };
    return { box, n };
  };
  const targetOf = (key) => (info.targets || []).find((x) => x.key === key);
  function viewTuneTarget(body, foot, s) {
    const groups = [];
    for (const t of info.targets || []) { let g = groups.find((x) => x.name === t.group); if (!g) groups.push(g = { name: t.group, items: [] }); g.items.push(t); }
    const sel = stEl('select', { style: 'flex:1', disabled: !!s.proposal, onchange: async (e) => { s.tuneKey = e.target.value; showTarget = false; persist(); render(); } },
      [stEl('option', { value: '', text: '고칠 지침 고르기…' }), ...groups.map((g) => stEl('optgroup', { label: g.name }, g.items.map((t) => stEl('option', { value: t.key, text: `${t.label} · ${stNum(t.chars)}자` }))))]);
    sel.value = s.tuneKey || '';
    const t = targetOf(s.tuneKey);
    const peek = stEl('div', {});
    if (t && showTarget) {
      peek.append(stEl('div', { class: 'dst-mu', text: '불러오는 중…' }));
      call('studioTargets').then((r) => { const x = r.ok && r.targets.find((y) => y.key === s.tuneKey); peek.replaceChildren(stEl('textarea', { readOnly: true, value: x ? x.text : '(찾지 못함)', style: 'min-height:160px;font-size:12px' })); });
    }
    stAdd(body, card('무엇을 고칠까요', '', [
      stEl('div', { class: 'dst-row' }, [sel]),
      s.proposal ? stEl('div', { class: 'dst-mu', text: '수정안을 받은 뒤에는 대상을 바꿀 수 없습니다. 다른 지침은 「＋ 새로 시작」에서 고르세요.' }) : stEl('div', { class: 'dst-mu', text: '판정식, 묶음의 지침·형식 줄(이 채팅에서 쓰는 묶음이 위), 작업실 지침을 고칠 수 있습니다.' }),
      t ? stBtn(showTarget ? '지금 글 접기' : '지금 글 보기', () => { showTarget = !showTarget; render(); }, { sm: true }) : null, peek,
    ]));
    stAdd(body, card('무엇이 문제인가요', '', [stEl('textarea', { value: s.problem || '', placeholder: '예: 응답이 매번 사용자 캐릭터 행동까지 써요 / 기록장 태그를 자꾸 빼먹어요 / 너무 장황해요', oninput: change((e) => { s.problem = e.target.value; }, false) })]));
    const att = stEl('select', { onchange: change((e) => { s.attach = Number(e.target.value); }, false) }, [0, 1, 3, 5].map((v) => stEl('option', { value: String(v), text: v ? `최근 응답 ${v}개 (+ 그 앞 입력)` : '안 붙임' })));
    att.value = String(s.attach ?? 3);
    stAdd(body, card('예로 붙일 응답', '', [stEl('div', { class: 'dst-row' }, [att]), stEl('div', { class: 'dst-mu', text: '문제가 보이는 실제 응답을 같이 보내면 원인을 더 정확히 찾습니다. 형식 줄을 고칠 때는 태그도 그대로 보냅니다.' })]));
    stAdd(foot, stEl('span', { class: 'dst-mu', text: t ? `${stNum(t.chars)}자 + 붙인 응답 · 모델 1회` : '고칠 지침을 고르세요' }),
      s.proposal ? stBtn('수정안 보기', () => { view = 2; render(); }) : null,
      stBtn(s.proposal ? '다시 받기' : '수정안 받기', async () => {
        if (s.proposal && !(await confirm('수정안 다시 받기', '지금 수정안과 주고받은 대화를 지우고 새로 받습니다.', '다시 받기'))) return;
        runStep('propose');
      }, { pr: true, disabled: !s.tuneKey || (!!s.proposal && (s.applied || []).length > 0) }));
  }

  // 지침 손보기 ② 수정안 ------------------------------------------------------------
  const proposalBox = (s) => {
    const p = s.proposal || {};
    const { box, n } = diffView(s.original, p.text);
    const edit = stEl('details', {}, [stEl('summary', { class: 'dst-mu', style: 'cursor:pointer', text: '수정안 직접 고치기' }),
      stEl('textarea', { value: p.text || '', style: 'min-height:200px;font-size:12px;margin-top:6px', oninput: (e) => { p.text = e.target.value; persist(); } }),
      stBtn('비교 다시 그리기', () => render(), { sm: true })]);
    return card('바뀌는 곳', n.del || n.add ? `− ${n.del}줄 · ＋ ${n.add}줄` : '바뀐 곳 없음', [box, edit]);
  };
  function viewTuneProposal(body, foot, s) {
    const p = s.proposal || {};
    stAdd(body, stEl('div', { class: 'dst-mu', text: s.tuneLabel }));
    stAdd(body, card('원인', '', [stEl('div', { style: 'white-space:pre-wrap;line-height:1.55', text: p.reason || '(설명 없음)' })]));
    if ((p.changes || []).length) stAdd(body, card('바꾼 점', `${p.changes.length}개`, p.changes.map((c, i) => stEl('div', { class: 'dst-fact' }, [stEl('span', { class: 'dst-chip dst-auth', text: String(i + 1) }), stEl('div', { class: 'dst-t' }, [stEl('div', { text: c.what }), c.why ? stEl('div', { class: 'dst-src', text: c.why }) : null])]))));
    stAdd(body, proposalBox(s));
    stAdd(foot, stEl('span', { class: 'dst-mu', text: '여기서는 모델을 부르지 않습니다' }), stBtn('주고받기', () => { view = 3; render(); }), stBtn('적용으로', () => { view = 4; render(); }, { pr: true }));
  }
  function viewTuneTalk(body, foot, s) {
    const talk = s.talk || [];
    if (!talk.length) stAdd(body, stEl('div', { class: 'dst-mu', text: '수정안을 보고 원하는 걸 말해 주세요. 「더 짧게」「이 줄은 그대로」「두 번째 바꾼 점은 빼 줘」처럼요. 말할 때마다 모델 1회이며 붙인 응답은 다시 보내지 않습니다.' }));
    for (const t of talk) {
      const mine = t.role === 'author';
      stAdd(body, stEl('div', { class: mine ? 'dst-msg' : 'dst-q', style: `white-space:pre-wrap;line-height:1.55;${mine ? 'align-self:flex-end;max-width:88%;background:var(--lumiverse-fill-subtle)' : ''}`, text: `${mine ? '나' : '🎭 드라마투르그'}\n${t.text}` }));
    }
    const ta = stEl('textarea', { value: talkDraft, placeholder: '예: 좋은데 두 줄로 줄여 줘요. 첫 줄은 그대로 두고요.', oninput: (e) => { talkDraft = e.target.value; } });
    stAdd(body, ta);
    stAdd(body, proposalBox(s));
    stAdd(foot, stEl('span', { class: 'dst-mu', text: '보내면 모델 1회' }), stBtn('수정안 보기', () => { view = 2; render(); }), stBtn('적용으로', () => { view = 4; render(); }),
      stBtn('보내기', async () => {
        const text = ta.value.trim();
        if (!text) { say('할 말을 적어 주세요.', true); render(); return; }
        const r = await runStep('talk', { message: text });
        if (r) { talkDraft = ''; render(); }
      }, { pr: true }));
  }

  // 지침 손보기 ④ 적용 ---------------------------------------------------------------
  async function applyCall(type, s, force = false) {
    await persist(true);
    const r = await call(type, { id: s.id, edits: editsOf(s), force });
    if (!r.ok) { say(`${type === 'studioApply' ? '적용' : '되돌리기'}하지 못했습니다: ${r.error}`, true); render(); return; }
    if (r.changed) {
      const ok = await confirm('지침이 그 사이 바뀌었습니다', `고칠 대상이 수정안을 받은 뒤(또는 적용한 뒤) 다른 곳에서 바뀌었습니다. 그래도 ${type === 'studioApply' ? '수정안으로 덮어쓸까요' : '적용 전 글로 되돌릴까요'}? 지금 글은 사라집니다.`, '그래도 진행');
      if (ok) return applyCall(type, s, true);
      return;
    }
    sess = r.session; info.sessions = r.sessions;
    say(r.applied ? '적용했습니다. 다음 응답부터 바뀐 지침이 쓰입니다.' : '적용 전으로 되돌렸습니다.');
    onChanged?.();
    const t = await call('studioTargets');
    if (t.ok) info.targets = t.targets.map((x) => ({ key: x.key, group: x.group, label: x.label, chars: [...String(x.text || '')].length }));
    render();
  }
  function viewTuneApply(body, foot, s) {
    const applied = s.applied || [];
    const last = applied.at(-1);
    stAdd(body, stEl('div', { class: 'dst-mu', text: s.tuneLabel }));
    if (last && last.after === s.proposal?.text) stAdd(body, stEl('div', { class: 'dst-msg ok', text: `이 수정안을 적용해 두었습니다 (${new Date(last.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}).` }));
    stAdd(body, proposalBox(s));
    if (applied.length) stAdd(body, card('적용 기록', `${applied.length}번`, [
      ...applied.map((a, i) => stEl('div', { class: 'dst-mu', text: `${i + 1}. ${new Date(a.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · ${stNum([...a.before].length)}자 → ${stNum([...a.after].length)}자` })),
      stEl('div', { class: 'dst-mu', text: '「되돌리기」는 마지막 적용부터 하나씩 그 전 글로 돌립니다.' }),
    ]));
    stAdd(foot, stEl('span', { class: 'dst-mu', text: '적용 전에 한 번 더 묻습니다' }),
      last ? stBtn('되돌리기', async () => {
        if (!(await confirm('되돌리기', `마지막 적용을 취소하고 그 전 글(${stNum([...last.before].length)}자)로 돌립니다.`, '되돌리기'))) return;
        applyCall('studioUndo', s);
      }) : null,
      stBtn('주고받기', () => { view = 3; render(); }),
      stBtn('적용', async () => {
        const { n } = diffView(last ? last.after : s.original, s.proposal?.text);
        if (!n.del && !n.add) { say('지금 지침과 수정안이 같습니다.', true); render(); return; }
        if (!(await confirm('지침 적용', `「${s.tuneLabel}」을 수정안으로 바꿉니다(− ${n.del}줄 · ＋ ${n.add}줄). 지금 글은 이 기록에 남아 되돌릴 수 있습니다.`, '적용'))) return;
        applyCall('studioApply', s);
      }, { pr: true }));
  }

  // 전개 점검 ④ · 로어북 항목으로 저장
  const bookFields = () => {
    const books = info.allBooks || [];
    const sel = stEl('select', { onchange: (e) => { noteBook.bookId = e.target.value; render(); } }, [stEl('option', { value: '', text: '로어북 고르기…' }), ...books.map((b) => stEl('option', { value: b.id, text: b.name })), stEl('option', { value: '__new', text: '＋ 새 로어북' })]);
    sel.value = noteBook.bookId;
    return stEl('div', { style: 'display:flex;flex-direction:column;gap:5px;padding-left:20px' }, [
      stEl('div', { class: 'dst-row' }, [sel, noteBook.bookId === '__new' ? stEl('input', { type: 'text', value: noteBook.newBook, placeholder: '새 로어북 이름', oninput: (e) => { noteBook.newBook = e.target.value; } }) : null]),
      stEl('div', { class: 'dst-row' }, [stEl('span', { class: 'dst-mu', text: '항목 이름' }), stEl('input', { type: 'text', value: noteBook.title, placeholder: '예: 의뢰인의 비밀', style: 'flex:1', oninput: (e) => { noteBook.title = e.target.value; } })]),
      stEl('div', { class: 'dst-row' }, [stEl('span', { class: 'dst-mu', text: '키워드' }), stEl('input', { type: 'text', value: noteBook.keys, placeholder: '쉼표로 나눔 · 예: 의뢰인, 여관', style: 'flex:1', oninput: (e) => { noteBook.keys = e.target.value; } })]),
    ]);
  };
  async function saveNoteBook(s, text) {
    const keys = noteBook.keys.split(/[,，]/).map((x) => x.trim()).filter(Boolean);
    if (!keys.length) { say('키워드를 하나 이상 적어 주세요.', true); render(); return; }
    const isNew = noteBook.bookId === '__new';
    if (!noteBook.bookId) { say('저장할 로어북을 골라 주세요.', true); render(); return; }
    const newBook = isNew ? (noteBook.newBook.trim() || '전개 메모') : '';
    const name = isNew ? `「${newBook}」(새로 만듦)` : `「${(info.allBooks || []).find((b) => b.id === noteBook.bookId)?.name}」`;
    if (!(await confirm('로어북에 저장', `로어북 ${name}에 항목 「${noteBook.title.trim() || '전개 메모'}」로 저장합니다. 키워드: ${keys.join(', ')}\n\n${text}`, '저장'))) return;
    await persist(true);
    const r = await call('studioNoteBook', { id: s.id, edits: editsOf(s), bookId: isNew ? '' : noteBook.bookId, newBook, title: noteBook.title, keys });
    if (!r.ok) { say(`저장하지 못했습니다: ${r.error}`, true); render(); return; }
    sess = r.session; info.sessions = r.sessions;
    if (isNew) { info.allBooks = [...(info.allBooks || []), { id: r.saved.bookId, name: newBook }]; noteBook.bookId = r.saved.bookId; }
    say(`로어북 항목으로 저장했습니다: 「${r.saved.name}」. 키워드가 대화에 나오면 들어갑니다.`);
    render();
  }

  // ③ 확인 --------------------------------------------------------------------
  function viewFacts(body, foot, s) {
    if (s.materialNote) stAdd(body, stEl('div', { class: 'dst-mu', text: `쓴 재료: ${s.materialNote}` }));
    const facts = s.facts || [];
    const row = (f, i) => {
      const chip = f.kind === 'known' ? ['확인', 'dst-known'] : f.kind === 'author' ? ['내가 정함', 'dst-auth'] : ['지어냄', 'dst-inv'];
      if (editFact === i) {
        const ta = stEl('textarea', { value: f.text, style: 'min-height:48px' });
        return stEl('div', { class: 'dst-fact' }, [stEl('span', { class: `dst-chip ${chip[1]}`, text: chip[0] }), stEl('div', { class: 'dst-t' }, [ta,
          stEl('div', { class: 'dst-row' }, [stBtn('확인', () => { f.text = ta.value.trim(); if (!f.text) facts.splice(i, 1); editFact = -1; persist(); render(); }, { sm: true, pr: true }), stBtn('취소', () => { if (!f.text) facts.splice(i, 1); editFact = -1; render(); }, { sm: true })])])]);
      }
      return stEl('div', { class: 'dst-fact' }, [stEl('span', { class: `dst-chip ${chip[1]}`, text: chip[0] }),
        stEl('div', { class: 'dst-t' }, [stEl('div', { text: f.text }), f.source ? stEl('div', { class: 'dst-src', text: `근거: ${f.source}` }) : null]),
        f.kind === 'invented' ? stBtn('내가 정할게', () => { f.kind = 'author'; f.source = 'author'; editFact = i; render(); }, { sm: true, title: '이 내용을 직접 정합니다. 다음 초안부터 그대로 지킵니다.' }) : null,
        stBtn('✎', () => { editFact = i; render(); }, { sm: true, title: '고치기' }),
        stBtn('✕', () => { facts.splice(i, 1); persist(); render(); }, { sm: true, title: '지우기' })]);
    };
    const known = facts.map((f, i) => [f, i]).filter(([f]) => f.kind !== 'invented');
    const inv = facts.map((f, i) => [f, i]).filter(([f]) => f.kind === 'invented');
    stAdd(body, card('이렇게 이해했습니다', `${facts.length}줄`, [
      stEl('div', { class: 'dst-mu', text: '틀린 줄은 고치거나 지우세요. 지어낸 줄은 「내가 정할게」로 직접 정할 수 있습니다. 바꾼 내용은 다음 초안 고칠 때 반영됩니다.' }),
      stEl('div', { class: 'dst-mu', text: '재료에서 확인된 것 · 내가 정한 것' }),
      ...(known.length ? known.map(([f, i]) => row(f, i)) : [stEl('div', { class: 'dst-mu', text: '(없음)' })]),
      stEl('div', { class: 'dst-mu', text: '드라마투르그가 지어낸 것' }),
      ...(inv.length ? inv.map(([f, i]) => row(f, i)) : [stEl('div', { class: 'dst-mu', text: '(없음)' })]),
      stBtn('＋ 사실 더 적기', () => { facts.push({ text: '', kind: 'author', source: 'author' }); s.facts = facts; editFact = facts.length - 1; render(); }, { sm: true }),
    ]));
    stAdd(body, draftPeek(s));
    stAdd(foot, stEl('span', { class: 'dst-mu', text: '여기서는 모델을 부르지 않습니다.' }), stBtn('질문으로', () => { s.stage = Math.max(s.stage || 3, 4); view = 4; persist(); render(); }, { pr: true }));
  }

  const draftPeek = (s) => {
    const d = s.draft || {};
    const det = stEl('details', {}, [stEl('summary', { class: 'dst-mu', style: 'cursor:pointer', text: `지금 초안 보기 · ${d.name || ''}` })]);
    const lines = s.kind === 'setting' ? [['키워드', (d.keys || []).join(', ')], ['본문', d.content]] : [['설명', d.description], ['성격', d.personality], ['성인 칸', d.intimate], ['말투 예시', d.examples]].filter(([k, v]) => k !== '성인 칸' || v);
    for (const [k, v] of lines) stAdd(det, stEl('div', { class: 'dst-mu', style: 'margin-top:6px;font-weight:600', text: k }), stEl('div', { style: 'white-space:pre-wrap;font-size:12px', text: v || '(비어 있음)' }));
    return stEl('div', { class: 'dst-card' }, [det]);
  };

  // ④ 질문 --------------------------------------------------------------------
  function viewQuestions(body, foot, s) {
    const qa = s.qa || (s.qa = []);
    const open = qa.map((x, i) => [x, i]).filter(([x]) => !x.a && !x.skipped);
    const done = qa.filter((x) => x.a || x.skipped);
    stAdd(body, stEl('div', { class: 'dst-row' }, [stEl('b', { text: '몇 가지 질문' }), stEl('span', { class: 'dst-sp', style: 'flex:1' }),
      s.enough ? stEl('span', { class: 'dst-ok', text: '✓ 이 정도면 압축해도 충분해요' }) : stEl('span', { class: 'dst-mu', text: `답한 질문 ${done.length}개` })]));
    if (!open.length) stAdd(body, stEl('div', { class: 'dst-card' }, [stEl('div', { class: 'dst-mu', text: '지금 남은 질문이 없습니다. 「더 물어봐」를 누르면 지금 초안에서 약한 곳을 다시 찾아 묻습니다(모델 1회).' })]));
    const drafts = new Map();
    for (const [x, i] of open) {
      const ta = stEl('textarea', { value: x.draftA || '', placeholder: '편하게 적어 주세요. 비워 두고 「건너뛰기」하면 드라마투르그가 정합니다.', oninput: (e) => { x.draftA = e.target.value; } });
      drafts.set(i, ta);
      const o = opts[i];
      stAdd(body, stEl('div', { class: 'dst-card' }, [
        stEl('div', { class: 'dst-q', text: x.q }), ta,
        stEl('div', { class: 'dst-row' }, [
          stBtn('💡 방향 추천', async () => { const r = await runStep('suggest', { question: x.q }); if (r) { opts[i] = { kind: '방향', list: r.options }; render(); } }, { sm: true, title: '이 질문에 갈 수 있는 방향 3개(모델 1회)' }),
          stBtn('✨ 내 답 다듬기', async () => { if (!ta.value.trim()) { say('먼저 대강이라도 적어 주세요.', true); render(); return; } const r = await runStep('enhance', { question: x.q, answer: ta.value }); if (r) { opts[i] = { kind: '다듬은 답', list: r.options }; render(); } }, { sm: true, title: '적은 답을 3가지로 다듬기(모델 1회)' }),
          stEl('span', { style: 'flex:1' }),
          stBtn('건너뛰기', () => { x.skipped = true; x.draftA = ''; persist(); render(); }, { sm: true }),
        ]),
        o ? stEl('div', { style: 'display:flex;flex-direction:column;gap:4px' }, [stEl('div', { class: 'dst-mu', text: `${o.kind} · 눌러서 답 칸에 넣기` }),
          ...o.list.map((t) => stEl('button', { type: 'button', class: 'dst-btn sm dst-opt', text: t, onclick: () => { x.draftA = t; delete opts[i]; render(); } }))]) : null,
      ]));
    }
    if (done.length) {
      const det = stEl('details', {}, [stEl('summary', { class: 'dst-mu', style: 'cursor:pointer', text: `지난 질문 ${done.length}개` })]);
      for (const x of done) stAdd(det, stEl('div', { class: 'dst-mu', style: 'margin-top:4px', text: `Q. ${x.q} → ${x.skipped ? '(건너뜀)' : x.a}` }));
      stAdd(body, stEl('div', { class: 'dst-card' }, [det]));
    }
    stAdd(body, draftPeek(s));
    const answerAll = () => { for (const [x, i] of open) { const v = drafts.get(i)?.value.trim(); if (v) { x.a = v; x.skipped = false; } delete x.draftA; } };
    stAdd(foot, stEl('span', { class: 'dst-mu', text: open.length ? '답한 만큼 초안을 고칩니다 · 모델 1회' : '모델 1회' }),
      stBtn('완성으로', () => { answerAll(); s.stage = 5; view = 5; persist(); render(); }),
      stBtn(open.length ? '답하고 초안 고치기' : '더 물어봐', () => { answerAll(); s.stage = 4; runStep('revise'); }, { pr: true }));
  }

  // ⑤ 완성: 한국어 작업 초안 → 영문 압축본(저장되는 것) --------------------------
  function viewFinal(body, foot, s) {
    const d = s.draft || (s.draft = {});
    const isP = s.kind !== 'setting';
    if (s.savedAs) stAdd(body, stEl('div', { class: 'dst-msg ok', text: `저장했습니다: ${s.savedAs.type === 'card' ? '캐릭터 카드' : '로어북 항목'} 「${s.savedAs.name}」. 고쳐서 한 번 더 저장하면 새로 하나 더 만듭니다.` }));
    const field = (obj, label, key, { multi = true, h = 90, onEdit } = {}) => {
      const v = key === 'keys' ? (obj.keys || []).join(', ') : obj[key] || '';
      const cnt = stEl('span', { class: 'dst-r', text: `${stNum([...v].length)}자` });
      const set = (val) => { obj[key] = key === 'keys' ? val.split(/[,，]/).map((x) => x.trim()).filter(Boolean) : val; onEdit?.(); persist(); };
      const input = multi
        ? stEl('textarea', { value: v, style: `min-height:${h}px`, oninput: (e) => { set(e.target.value); cnt.textContent = `${stNum([...e.target.value].length)}자`; } })
        : stEl('input', { type: 'text', value: v, oninput: (e) => set(e.target.value) });
      return stEl('div', { style: 'display:flex;flex-direction:column;gap:3px' }, [stEl('div', { class: 'dst-row dst-mu' }, [stEl('b', { text: label }), stEl('span', { style: 'flex:1' }), multi ? cnt : null]), input]);
    };

    // 작업 초안(한국어): 접어 두고 필요할 때 고친다
    const stale = () => !!s.final && s.finalDraft !== JSON.stringify(s.draft);
    const staleNote = stEl('div', { class: 'dst-msg err', text: '작업 초안이 압축 뒤에 바뀌었습니다. 「다시 압축」하면 반영됩니다.', style: stale() ? '' : 'display:none' });
    const markStale = () => { staleNote.style.display = stale() ? '' : 'none'; };
    const work = stEl('details', {}, [stEl('summary', { style: 'cursor:pointer;font-weight:600', text: `작업 초안 (한국어) · ${d.name || ''}` })]);
    const wf = isP
      ? [field(d, '이름', 'name', { multi: false, onEdit: markStale }), field(d, '설명', 'description', { h: 120, onEdit: markStale }), field(d, '성격', 'personality', { onEdit: markStale }), field(d, '성인 칸 (성인일 때만)', 'intimate', { h: 60, onEdit: markStale }), field(d, '말투 예시', 'examples', { h: 70, onEdit: markStale })]
      : [field(d, '이름', 'name', { multi: false, onEdit: markStale }), field(d, '키워드 (쉼표로 나눔)', 'keys', { multi: false, onEdit: markStale }), field(d, '본문', 'content', { h: 120, onEdit: markStale })];
    stAdd(work, stEl('div', { style: 'display:flex;flex-direction:column;gap:8px;margin-top:8px' }, wf));
    if (s.versions?.length) {
      const vs = stEl('select', {}, [stEl('option', { value: '', text: `이전 판 ${s.versions.length}개…` }), ...s.versions.map((v, i) => stEl('option', { value: String(i), text: `${i + 1}판 · ${new Date(v.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}` }))].reverse());
      stAdd(work, stEl('div', { class: 'dst-row', style: 'margin-top:8px' }, [stEl('span', { class: 'dst-mu', text: '되돌리기' }), vs, stBtn('이 판으로', async () => {
        const v = s.versions[Number(vs.value)];
        if (!v || !(await confirm('이전 판으로', '작업 초안을 고른 판으로 바꿉니다. 지금 글은 이전 판으로 남습니다.', '바꾸기'))) return;
        s.versions.push({ at: Date.now(), draft: s.draft }); s.draft = v.draft; persist(); render();
      }, { sm: true })]));
    }
    stAdd(body, stEl('div', { class: 'dst-card' }, [work]));

    // 압축본(영문): 저장되는 것
    const f = s.final;
    const target = isP ? '목표 300~450' : '목표 80~200';
    const tokOf = () => (isP ? roughTokens([f.description, f.personality, f.post_history].join('\n')) : roughTokens(f.content));
    const tok = stEl('span', { class: 'dst-r', text: f ? `≈ ${stNum(tokOf())}토큰 · ${target}` : target });
    const retok = () => { tok.textContent = `≈ ${stNum(tokOf())}토큰 · ${target}`; };
    const finalBox = [];
    if (!f) {
      finalBox.push(stEl('div', { class: 'dst-mu', text: `작업 초안을 ${isP ? '압축 카드 양식(영문, 말투 예시 대사만 한국어)' : '압축 항목 양식(영문, 키워드는 한국어)'}으로 다시 씁니다. 저장은 이 압축본으로 합니다. 재료 원문은 다시 보내지 않습니다.` }));
    } else {
      finalBox.push(staleNote);
      if (isP) finalBox.push(field(f, '이름', 'name', { multi: false }), field(f, 'description', 'description', { h: 200, onEdit: retok }), field(f, 'personality', 'personality', { h: 140, onEdit: retok }), field(f, '금지 규칙 (post-history)', 'post_history', { h: 50, onEdit: retok }));
      else {
        const group = stEl('select', { onchange: (e) => { f.group = e.target.value; persist(); } }, [stEl('option', { value: 'L', text: '장소 (L_)' }), stEl('option', { value: 'I', text: '정보 (I_) · 조직, 물건, 규칙, 사건' })]);
        group.value = f.group === 'L' ? 'L' : 'I';
        finalBox.push(stEl('div', { class: 'dst-row' }, [stEl('span', { class: 'dst-mu', text: '이야기 구성 분류' }), group]));
      }
      if (!isP) finalBox.push(field(f, '이름', 'name', { multi: false }), field(f, '키워드 (한국어, 쉼표로 나눔)', 'keys', { multi: false }), field(f, 'content', 'content', { h: 150, onEdit: retok }));
      if (isP && (s.finalDialogue || f.dialogue)) finalBox.push(field(f, '예시 대화 (mes_example)', 'dialogue', { h: 100 }));
    }
    if (isP) finalBox.push(stEl('label', {}, [stEl('input', { type: 'checkbox', checked: !!s.finalDialogue, onchange: (e) => { s.finalDialogue = e.target.checked; persist(); } }), '압축할 때 예시 대화(mes_example)도 만들기 · 기본은 말투 예시만']));
    stAdd(body, card([f ? '압축본 · 저장될 내용' : '압축본', tok], '', finalBox));

    // 저장할 곳
    const books = info.allBooks || [];
    if (!isP && dest.to === 'card') dest.to = 'book';
    const radio = (v, t) => stEl('label', {}, [stEl('input', { type: 'radio', name: 'dst-dest', checked: dest.to === v, onchange: () => { dest.to = v; render(); } }), t]);
    const bookSel = stEl('select', { onchange: (e) => { dest.bookId = e.target.value; render(); } }, [stEl('option', { value: '', text: '로어북 고르기…' }), ...books.map((b) => stEl('option', { value: b.id, text: b.name })), stEl('option', { value: '__new', text: '＋ 새 로어북' })]);
    bookSel.value = dest.bookId;
    if (f) stAdd(body, card('저장할 곳', '', [
      isP ? radio('card', '새 캐릭터 카드') : null,
      radio('book', isP ? '로어북 인물 항목' : '로어북 항목'),
      dest.to === 'book' ? stEl('div', { class: 'dst-row', style: 'padding-left:20px' }, [bookSel,
        dest.bookId === '__new' ? stEl('input', { type: 'text', value: dest.newBook, placeholder: '새 로어북 이름', oninput: (e) => { dest.newBook = e.target.value; } }) : null]) : null,
      stEl('div', { class: 'dst-mu', text: isP ? (dest.to === 'card' ? '카드: description · personality · post-history(금지 규칙)' + (s.finalDialogue ? ' · 예시 대화' : '') + '. 시나리오·첫 메시지는 비웁니다.' : '항목 하나에 description · personality · 금지 규칙을 이어 붙입니다. 키워드는 이름.') : '키워드가 대화에 나오면 본문이 들어갑니다.' }),
    ]));

    stAdd(foot, stEl('span', { class: 'dst-mu', text: f ? '저장 전에 한 번 더 묻습니다' : '모델 1회' }), stBtn('질문으로', () => { view = 4; render(); }),
      stBtn(f ? '다시 압축' : '압축본 만들기', async () => {
        if (f && !(await confirm('다시 압축', '작업 초안으로 압축본을 새로 만듭니다. 압축본에서 손으로 고친 내용은 사라집니다.', '다시 압축'))) return;
        runStep('compress');
      }, { pr: !f }),
      f ? stBtn('저장', async () => {
        if (!String(f.name || '').trim()) { say('이름을 적어 주세요.', true); render(); return; }
        const to = dest.to === 'card' && isP ? 'card' : 'book';
        const newBook = dest.bookId === '__new' ? (dest.newBook.trim() || `${f.name} 설정`) : '';
        if (to === 'book' && !dest.bookId) { say('저장할 로어북을 골라 주세요.', true); render(); return; }
        const where = to === 'card' ? '새 캐릭터 카드' : `로어북 「${newBook || books.find((b) => b.id === dest.bookId)?.name}」${newBook ? '(새로 만듦)' : ''}의 항목`;
        const warn = stale() ? '\n작업 초안이 압축 뒤에 바뀌었지만, 저장은 지금 압축본으로 합니다.' : '';
        if (!(await confirm('저장', `「${f.name}」 압축본을 ${where}로 저장합니다.${warn}`, '저장'))) return;
        await persist(true);
        const r = await call('studioSave', { id: s.id, edits: editsOf(s), dest: { to, bookId: dest.bookId === '__new' ? '' : dest.bookId, newBook } });
        if (!r.ok) { say(`저장하지 못했습니다: ${r.error}`, true); render(); return; }
        sess = r.session; info.sessions = r.sessions;
        if (newBook) { info.allBooks = [...books, { id: r.saved.bookId, name: newBook }]; dest.bookId = r.saved.bookId; }
        say('');
        render();
      }, { pr: true }) : null);
  }

  // 여는 길 --------------------------------------------------------------------
  const open = (t) => { if (['check', 'make', 'tune'].includes(t)) { if (t !== tool) { tool = t; sess = null; loadedFor = ''; } } if (panel) { panel.expand?.(); load(); } else ctx.ui.showConfirm?.({ title: '작업실을 열 수 없습니다', message: `도킹 패널을 만들지 못했습니다(권한 「ui_panels」 확인). ${panelError}` }); };
  let action = null;
  try {
    action = ctx.ui.registerInputBarAction?.({ id: 'dramaturg-studio', label: '드라마투르그 작업실', subtitle: '인물·설정 만들기' });
    action?.onClick(open);
  } catch {}
  const offVis = panel?.onVisibilityChange?.((v) => { if (v) load(); });
  render();

  // 설정 탭의 작업실 칸: 연결 기본값과 도구별 지침(잠금·고쳐 쓰기)
  function settingsSection() {
    const box = stEl('div', { style: 'display:flex;flex-direction:column;gap:6px' });
    let st = null, edit = null;
    const draw = () => {
      box.replaceChildren();
      stAdd(box, stEl('div', { class: 'dmt-row' }, [stBtn('작업실 열기', open, { pr: true }), stEl('span', { class: 'dmt-muted', text: panel ? '오른쪽 패널로 열립니다. 입력창 「부가 기능」에도 있습니다.' : `패널을 만들 수 없습니다: ${panelError}` })]));
      if (!st) { stAdd(box, stEl('div', { class: 'dmt-muted', text: '불러오는 중…' })); return; }
      const conn = stEl('select', { onchange: async (e) => { const r = await call('studioSetConnection', { connectionId: e.target.value }); if (r.ok) st.connectionId = r.connectionId; } },
        [stEl('option', { value: '', text: '기본 연결' }), ...(info?.connections || []).map((c) => stEl('option', { value: c.id, text: `${c.name}${c.model ? ` · ${c.model}` : ''}` }))]);
      conn.value = st.connectionId || '';
      stAdd(box, stEl('div', { class: 'dmt-row' }, [stEl('span', { class: 'dmt-muted', text: '새 작업의 기본 연결' }), conn]));
      const GUIDE_LABEL = { person: '인물 · 작업 초안(한국어)', personFinal: '인물 · 압축(영문 카드)', setting: '설정 · 작업 초안(한국어)', settingFinal: '설정 · 압축(영문 항목)', check: '전개 점검 · 진단', checkTalk: '전개 점검 · 주고받기', tune: '지침 손보기 · 수정안', tuneTalk: '지침 손보기 · 주고받기' };
      for (const kind of Object.keys(GUIDE_LABEL)) {
        const custom = st.guides[kind] !== null;
        const saved = st.guides[kind] ?? st.defaults[kind];
        const editing = edit?.kind === kind;
        const ta = stEl('textarea', { value: editing ? edit.text : saved, readOnly: !editing, class: editing ? '' : 'dmt-locked', oninput: (e) => { edit.text = e.target.value; } });
        const actions = editing
          ? [stBtn('저장', async () => { const r = await call('studioSetGuide', { kind, text: ta.value }); if (r.ok) { st.guides = r.guides; edit = null; draw(); } }, { pr: true }), stBtn('취소', () => { edit = null; draw(); })]
          : [stBtn('고쳐 쓰기', () => { edit = { kind, text: saved }; draw(); }), custom ? stBtn('기본값으로 되돌리기', async () => { const r = await call('studioSetGuide', { kind, text: '' }); if (r.ok) { st.guides = r.guides; draw(); } }) : null];
        stAdd(box, stEl('div', { class: 'dmt-label', text: `${GUIDE_LABEL[kind]} 지침 · ${editing ? '고치는 중' : custom ? '고친 지침 사용 중' : '기본 · 잠김'}` }), ta, stEl('div', { class: 'dmt-row' }, actions));
      }
      stAdd(box, stEl('div', { class: 'dmt-muted', text: '작업실 지침은 작업실 버튼을 누를 때만 모델에 보냅니다. 평소 응답 프롬프트에는 들어가지 않습니다. 출력 틀(JSON) 줄은 지우지 마세요.' }));
    };
    draw();
    (async () => { const r = await call('studioSettings'); if (r.ok) { st = r; if (!info && chatId()) { const i = await call('studioInit'); if (i.ok) info = i; } draw(); } })();
    return box;
  }

  return {
    onChat() { loadedFor = ''; info = null; sess = null; msg = null; if (panel && !panel.isCollapsed?.()) load(); else render(); },
    open,
    settingsSection,
    destroy() { clearTimeout(saveTimer); clearTimeout(measureTimer); offVis?.(); action?.destroy?.(); panel?.destroy?.(); removeStyle?.(); },
  };
}
