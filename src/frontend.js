import { parseTag, chipModel } from './core.js';

// 드라마투르그 · 화면. 설정 탭(켜기·블록 제외·판정식)과 <check> 판정 칩.
const CSS = `
.dmt-root{padding:12px;display:flex;flex-direction:column;gap:12px;font-size:13px;color:var(--lumiverse-text)}
.dmt-root h3{margin:0;font-size:13px;font-weight:600}
.dmt-muted{color:var(--lumiverse-text-muted);font-size:12px;line-height:1.5}
.dmt-sec{display:flex;flex-direction:column;gap:6px;padding:10px;border:1px solid var(--lumiverse-border);border-radius:var(--lumiverse-radius,8px);background:var(--lumiverse-fill-subtle)}
.dmt-root textarea{width:100%;box-sizing:border-box;min-height:260px;padding:6px 8px;background:var(--lumiverse-fill);border:1px solid var(--lumiverse-border);border-radius:var(--lumiverse-radius,6px);color:var(--lumiverse-text);font:12px/1.5 ui-monospace,monospace;resize:vertical}
.dmt-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.dmt-btn{padding:6px 10px;border:1px solid var(--lumiverse-border);border-radius:var(--lumiverse-radius,6px);background:var(--lumiverse-fill);color:var(--lumiverse-text);cursor:pointer;font:inherit}
.dmt-btn.dmt-primary{background:var(--lumiverse-primary,#6b5cff);border-color:transparent;color:#fff}
.dmt-btn:disabled{opacity:.5;cursor:default}
.dmt-switch{display:flex;gap:8px;align-items:center;font-weight:600}
.dmt-block{display:flex;gap:6px;align-items:flex-start;padding:3px 0}
.dmt-block small{color:var(--lumiverse-text-muted)}
.dmt-status{padding:8px 10px;border-radius:var(--lumiverse-radius,6px);background:var(--lumiverse-fill);font-size:12px}
.dmt-status.dmt-err{color:var(--lumiverse-danger,#e5484d)}
.dmt-root textarea.dmt-locked{opacity:.75;cursor:default}
.dmt-badge{font-size:11px;padding:1px 8px;border-radius:99px;border:1px solid currentColor;color:var(--lumiverse-text-muted);white-space:nowrap}
.dmt-badge-custom{color:var(--lumiverse-primary,#6b5cff)}
.dmt-badge-edit{color:#c98a1b}
`;

// 칩은 그림자 영역 안에 그리므로 앱 스타일과 따로 둔다.
const CHIP_CSS = `
:host{display:block}
.chip{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center;margin:6px 0;padding:6px 10px;border-radius:8px;
  border:1px solid var(--lumiverse-border,#8884);background:var(--lumiverse-fill-subtle,#8881);font:12.5px/1.45 system-ui,sans-serif;color:var(--lumiverse-text,inherit)}
.act{font-weight:600}
.num{font-variant-numeric:tabular-nums;color:var(--lumiverse-text-muted,#888)}
.res{font-weight:700;padding:0 7px;border-radius:99px;border:1px solid currentColor}
.res.s{color:#2f9e6b}.res.p{color:#c98a1b}.res.f{color:#d9534f}
.warn{color:#d9534f;font-size:12px}
.round{font-size:11.5px;color:var(--lumiverse-text-muted,#888);font-variant-numeric:tabular-nums}
.round.re{color:#c98a1b}
.note{color:var(--lumiverse-text-muted,#888);font-size:11.5px;width:100%}
button{margin-left:auto;font:11.5px system-ui,sans-serif;padding:2px 8px;border-radius:6px;border:1px solid var(--lumiverse-border,#8886);background:transparent;color:inherit;cursor:pointer}
`;

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  for (const c of [].concat(children)) if (c) node.append(c);
  return node;
}
const btn = (text, onclick, opts = {}) => el('button', { class: `dmt-btn${opts.primary ? ' dmt-primary' : ''}`, type: 'button', text, disabled: !!opts.disabled, onclick });

const KEY_PREFIX = 'dmt-check-';
const keyHash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

export function setup(ctx) {
  const tab = ctx.ui.registerDrawerTab({
    id: 'dramaturg', title: '드라마투르그', shortName: '드라마',
    description: '엔진 주사위(2d6)와 판정 칩, 프리셋 블록 제외',
    keywords: ['dramaturg', 'dice', 'judgment', '드라마투르그', '주사위', '판정'],
    headerTitle: '드라마투르그',
  });
  const removeStyle = typeof ctx.dom?.addStyle === 'function' ? ctx.dom.addStyle(CSS) : null;
  if (!removeStyle) tab.root.append(el('style', { text: CSS }));
  const root = el('div', { class: 'dmt-root' });
  tab.root.append(root);

  let chatId = null;
  try { chatId = ctx.getActiveChat?.()?.chatId || null; } catch {}
  let data = null;
  let judgmentDraft = null;
  let status = { text: '', error: false };
  let seq = 0;
  const pending = new Map(); // requestId → resolve

  const call = (type, extra = {}) => new Promise((resolve) => {
    const requestId = `${Date.now().toString(36)}-${++seq}`;
    pending.set(requestId, resolve);
    ctx.sendToBackend({ requestId, type, chatId, ...extra });
  });
  const offBackend = ctx.onBackendMessage((reply) => {
    const r = pending.get(reply?.requestId);
    if (!r) return;
    pending.delete(reply.requestId);
    r(reply);
  });

  // 설정 탭 -------------------------------------------------------------------
  async function load() {
    const r = await call('load');
    if (!r.ok) { status = { text: r.error, error: true }; render(); return; }
    data = r;
    judgmentDraft = null;
    render();
  }

  function render() {
    root.replaceChildren();
    if (!chatId) { root.append(el('div', { class: 'dmt-muted', text: '채팅을 열면 설정이 보입니다.' })); return; }
    if (!data) { root.append(el('div', { class: 'dmt-muted', text: '불러오는 중…' })); return; }

    const toggle = el('input', { type: 'checkbox', checked: data.enabled, onchange: async (e) => {
      const r = await call('setEnabled', { enabled: e.target.checked });
      status = r.ok ? { text: r.enabled ? '이 채팅에서 켰습니다.' : '이 채팅에서 껐습니다.', error: false } : { text: r.error, error: true };
      if (r.ok) data.enabled = r.enabled;
      render();
    } });
    root.append(el('div', { class: 'dmt-sec' }, [
      el('label', { class: 'dmt-switch' }, [toggle, el('span', { text: '이 채팅에서 드라마투르그 켜기' })]),
      el('div', { class: 'dmt-muted', text: '켜면 사용자 입력마다 엔진이 2d6을 굴려 판정식과 함께 프롬프트에 넣습니다. 스와이프·다시 생성은 같은 주사위를 씁니다.' }),
    ]));

    // 블록 제외
    const sec = el('div', { class: 'dmt-sec' }, [el('h3', { text: '프리셋 블록 제외 (항시)' })]);
    if (!data.preset) {
      sec.append(el('div', { class: 'dmt-muted', text: data.presetError ? `프리셋을 읽지 못했습니다: ${data.presetError}` : '이 채팅에 쓰는 프리셋이 없습니다.' }));
    } else {
      sec.append(el('div', { class: 'dmt-muted', text: `프리셋 「${data.preset.name || data.preset.id}」. 고른 블록은 드라마투르그가 켜진 채팅에서 늘 빠집니다. 프리셋 자체는 바뀌지 않습니다.` }));
      const chosen = new Set(data.excluded);
      for (const b of data.blocks) {
        const cb = el('input', { type: 'checkbox', checked: chosen.has(b.id), onchange: async (e) => {
          if (e.target.checked) chosen.add(b.id); else chosen.delete(b.id);
          const r = await call('setExclude', { presetId: data.preset.id, blockIds: [...chosen] });
          status = r.ok ? { text: '블록 제외를 저장했습니다.', error: false } : { text: r.error, error: true };
          if (r.ok) data.excluded = r.excluded;
          render();
        } });
        sec.append(el('label', { class: 'dmt-block' }, [cb, el('span', {}, [
          document.createTextNode(b.name || '(이름 없음)'),
          el('small', { text: `  ${b.enabled ? '' : '꺼짐 · '}${b.macro ? '매크로 · ' : ''}${b.size}자` }),
        ])]));
      }
    }
    root.append(sec);

    // 판정식: 평소에는 잠겨 있다. 「고쳐 쓰기」를 눌러야 고칠 수 있고, 바뀐 게 있을 때만 저장할 수 있다.
    const custom = data.judgment !== null;
    const saved = data.judgment ?? data.defaultJudgment;
    const editing = judgmentDraft !== null;
    const norm = (t) => String(t || '').replace(/\r\n/g, '\n').trim();
    const changed = editing && norm(judgmentDraft) !== norm(saved);
    const ta = el('textarea', {
      value: editing ? judgmentDraft : saved,
      class: editing ? 'dmt-editing' : 'dmt-locked',
      oninput: (e) => { judgmentDraft = e.target.value; saveBtn.disabled = norm(judgmentDraft) === norm(saved); },
    });
    ta.readOnly = !editing;
    if (!editing) ta.setAttribute('readonly', ''); else ta.removeAttribute('readonly');
    const saveBtn = btn('저장', async () => {
      const r = await call('setJudgment', { judgment: ta.value });
      if (r.ok) {
        const wasDefault = r.judgment === null;
        status = { text: wasDefault ? '기본 판정식과 같아서 「기본 사용」으로 저장했습니다.' : '고친 판정식을 저장했습니다. 이제 이 판정식을 씁니다.', error: false };
        data.judgment = r.judgment; judgmentDraft = null;
      } else status = { text: r.error, error: true };
      render();
    }, { primary: true, disabled: !changed });
    const actions = editing
      ? [saveBtn, btn('취소', () => { judgmentDraft = null; status = { text: '', error: false }; render(); })]
      : [btn('고쳐 쓰기', () => { judgmentDraft = saved; render(); })];
    if (!editing && custom) actions.push(btn('기본값으로 되돌리기', async () => {
      const ok = typeof ctx.ui?.showConfirm === 'function'
        ? (await ctx.ui.showConfirm({ title: '기본 판정식으로 되돌리기', message: '고친 판정식을 지우고 기본 판정식을 씁니다. 고친 글은 남지 않습니다.' }).catch(() => null))?.confirmed === true
        : true;
      if (!ok) return;
      const r = await call('setJudgment', { judgment: '' });
      status = r.ok ? { text: '기본 판정식으로 되돌렸습니다.', error: false } : { text: r.error, error: true };
      if (r.ok) { data.judgment = null; judgmentDraft = null; }
      render();
    }));
    const mode = editing ? '고치는 중' : custom ? '고친 판정식 사용 중' : '기본 판정식 사용 중 · 잠김';
    root.append(el('div', { class: 'dmt-sec' }, [
      el('div', { class: 'dmt-row' }, [el('h3', { text: '판정식' }), el('span', { class: `dmt-badge${editing ? ' dmt-badge-edit' : custom ? ' dmt-badge-custom' : ''}`, text: mode })]),
      el('div', { class: 'dmt-muted', text: '매 입력마다 이 글과 <dice> 한 줄이 마지막 대화 기록 바로 앞에 들어갑니다. 칩 계산은 2d6 · 난이도 쉬움+2/보통+1/어려움0/극한−1 · 이득·불리 각 최대 3 · 보정 −3~+3 규칙으로 합니다(글을 고쳐도 칩 계산은 그대로).' }),
      el('div', { class: 'dmt-muted', text: custom
        ? '고친 판정식을 쓰는 중이라, 확장이 기본 판정식을 바꿔도 따라가지 않습니다.'
        : '기본 판정식은 확장이 업데이트되면 함께 바뀝니다. 고치려면 「고쳐 쓰기」를 누르세요.' }),
      ta,
      el('div', { class: 'dmt-row' }, actions),
    ]));

    if (status.text) root.append(el('div', { class: `dmt-status${status.error ? ' dmt-err' : ''}`, text: status.text }));
  }

  // 판정 칩 -------------------------------------------------------------------
  const slots = new Map(); // key → { chatId, messageId, fullMatch }
  const diceCache = new Map(); // `${chatId}:${messageId}` → Promise<{rolls}>
  const offTag = ctx.messages.registerTagInterceptor({
    tagName: 'check',
    removeFromMessage: true,
    displaySlot: (p) => {
      if (!p.chatId || !p.messageId) return null;
      const key = `${KEY_PREFIX}${keyHash(`${p.messageId}|${p.displaySwipeIndex}|${p.fullMatch}`)}`;
      slots.set(key, { chatId: p.chatId, messageId: p.messageId, fullMatch: p.fullMatch });
      return { key, aspectRatio: 10 };
    },
  }, () => {});

  const diceOf = (cid, mid, fresh = false) => {
    const k = `${cid}:${mid}`;
    if (fresh || !diceCache.has(k)) diceCache.set(k, call('dice', { chatId: cid, messageId: mid }));
    return diceCache.get(k);
  };

  async function mount(span) {
    const key = span.getAttribute('data-spindle-tag-display-key');
    const info = slots.get(key);
    if (!info) return;
    span.style.aspectRatio = 'auto';
    span.style.height = 'auto';
    const shadow = span.shadowRoot ?? span.attachShadow({ mode: 'open' });
    if (shadow.__dmtKey === key) return;
    shadow.__dmtKey = key;
    const attrs = parseTag(info.fullMatch, 'check') || {};
    const draw = (rolls, busy = false) => {
      const m = chipModel(attrs, rolls);
      const cls = m.result === '성공' ? 's' : m.result === '부분' ? 'p' : 'f';
      const parts = [el('span', { text: '🎲' })];
      if (m.act) parts.push(el('span', { class: 'act', text: m.act }));
      if (m.dice && m.calc) {
        const mod = m.calc.mod >= 0 ? `+${m.calc.mod}` : `${m.calc.mod}`;
        const bits = [m.tier, ...m.calc.edges.map((x) => `+${x}`), ...m.calc.snags.map((x) => `−${x}`)].filter(Boolean).join(' ');
        parts.push(el('span', { class: 'num', text: `${m.dice[0]}+${m.dice[1]} ${mod} = ${m.calc.total}  (${bits}${m.calc.clamped ? ', 보정 자름' : ''})` }));
      } else if (m.dice) {
        parts.push(el('span', { class: 'num', text: `${m.dice[0]}+${m.dice[1]}` }));
      }
      if (m.result) parts.push(el('span', { class: `res ${cls}`, text: m.result }));
      // 엔진 회차: 이 입력에서 몇 번째로 굴린 주사위인지. 다시 굴린 흔적을 남긴다.
      if (m.round) parts.push(el('span', { class: m.rerolled ? 'round re' : 'round', title: `이 입력에서 엔진이 굴린 ${m.rounds}번 중 ${m.round}번째 주사위`, text: m.rounds > 1 ? `엔진 ${m.round}회차 / ${m.rounds}` : '엔진 1회차' }));
      if (m.mismatch) parts.push(el('span', { class: 'warn', text: `⚠ 응답은 「${m.modelResult}」` }));
      parts.push(el('button', { type: 'button', text: busy ? '굴리는 중…' : '주사위 다시', disabled: busy, title: '이 입력의 주사위를 새로 굴립니다. 다음 스와이프부터 새 주사위를 씁니다.', onclick: reroll }));
      if (m.note) parts.push(el('span', { class: 'note', text: m.note }));
      shadow.replaceChildren(el('style', { text: CHIP_CSS }), el('div', { class: 'chip' }, parts));
    };
    const reroll = async () => {
      draw([], true);
      const r = await call('reroll', { chatId: info.chatId, messageId: info.messageId });
      if (r.ok) diceCache.set(`${info.chatId}:${info.messageId}`, Promise.resolve(r));
      draw(r.ok ? r.rolls : []);
    };
    draw([], false);
    const r = await diceOf(info.chatId, info.messageId);
    if (shadow.__dmtKey === key) draw(r.ok ? r.rolls : []);
  }

  const scan = () => {
    for (const span of document.querySelectorAll(`span[data-spindle-tag-display][data-spindle-tag-display-key^="${KEY_PREFIX}"]`)) {
      if (span.shadowRoot?.__dmtKey === span.getAttribute('data-spindle-tag-display-key')) continue;
      mount(span).catch(() => {});
    }
  };
  let scanQueued = false;
  const observer = new MutationObserver(() => {
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(() => { scanQueued = false; scan(); });
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // 채팅 전환·생성 끝 ------------------------------------------------------------
  const offSwitch = ctx.events.on('CHAT_SWITCHED', (p) => {
    chatId = p?.chatId || null;
    data = null; status = { text: '', error: false };
    diceCache.clear();
    render();
    if (chatId) load();
  });
  const offGen = ctx.events.on?.('GENERATION_ENDED', () => { diceCache.clear(); setTimeout(scan, 300); });
  tab.onActivate?.(() => { if (chatId) load(); });

  render();
  if (chatId) load();

  return () => {
    observer.disconnect();
    offTag?.(); offBackend?.(); offSwitch?.(); offGen?.();
    removeStyle?.();
  };
}
