import { VIEWERS_TAG } from './core.js';

// 드라마투르그 · 시청자 채팅 떠 있는 창.
// 응답 속 <viewers> 태그는 메시지에서 떼어 내고(태그 인터셉터), 마지막 응답의 것을 화면 오른쪽 아래 창에 흘려 보여 준다.
const VW_CSS = `
:host{all:initial}
/* 자리·크기는 사용자 CSS에서 --dramaturg-viewers-* 로 바꿀 수 있다 */
.box{position:fixed;right:var(--dramaturg-viewers-right,16px);bottom:var(--dramaturg-viewers-bottom,96px);z-index:2147483000;width:var(--dramaturg-viewers-width,300px);box-sizing:border-box;max-width:calc(100vw - 32px);display:flex;flex-direction:column;
  background:var(--lumiverse-bg-elevated,var(--lumiverse-fill,#1d1d22));color:var(--lumiverse-text,#eee);border:1px solid var(--lumiverse-border,#444);
  border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.35);font:13px/1.45 system-ui,sans-serif;overflow:hidden}
.head{display:flex;align-items:center;gap:6px;padding:7px 10px;background:var(--lumiverse-fill-subtle,rgba(255,255,255,.04));border-bottom:1px solid var(--lumiverse-border,#444);cursor:pointer;user-select:none}
.head b{flex:1;font-size:12px;font-weight:600}
.live{font-size:10px;font-weight:700;color:#fff;background:#e5484d;border-radius:4px;padding:0 5px}
.head button{border:0;background:transparent;color:inherit;font:14px/1 system-ui;cursor:pointer;padding:2px 6px;border-radius:6px;opacity:.75}
.head button:hover{opacity:1;background:rgba(127,127,127,.18)}
.list{display:flex;flex-direction:column;gap:3px;padding:8px 10px;max-height:var(--dramaturg-viewers-list,300px);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:rgba(127,127,127,.45) transparent}
.ln{word-break:break-word;animation:in .25s ease-out both}
.ln .nm{font-weight:600;margin-right:6px}
.don{margin:3px 0;padding:6px 8px;border-radius:8px;background:linear-gradient(90deg,rgba(255,180,0,.22),rgba(255,120,0,.12));border:1px solid rgba(255,170,0,.45)}
.don .amt{display:block;font-size:11px;font-weight:700;color:#f5a400}
.mini{position:fixed;right:var(--dramaturg-viewers-right,16px);bottom:var(--dramaturg-viewers-mini-bottom,var(--dramaturg-viewers-bottom,96px));z-index:2147483000;border:1px solid var(--lumiverse-border,#444);border-radius:99px;padding:5px 11px;cursor:pointer;
  background:var(--lumiverse-bg-elevated,var(--lumiverse-fill,#1d1d22));color:var(--lumiverse-text,#eee);font:12px/1.2 system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.3)}
@keyframes in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
`;

const hue = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) % 360; return h; };
const won = (n) => `${Number(n).toLocaleString('ko-KR')}원`;

export function setupViewers(ctx, { call, getChatId }) {
  let host = null, shadow = null, minimized = window.innerWidth < 700 /* 좁은 화면은 본문을 가리지 않게 접어서 시작 */, dismissed = null, timer = null, current = null, drawSeq = 0;
  const keyOf = (v) => `${v.messageId}:${v.swipe}`;

  function ensure() {
    if (host?.isConnected) return;
    host = document.createElement('div');
    host.setAttribute('data-dramaturg-viewers', '');
    shadow = host.attachShadow({ mode: 'open' });
    document.body.append(host);
  }
  function hide() { clearTimeout(timer); drawSeq++; host?.remove(); host = null; shadow = null; }
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function line(x) {
    const nm = mk('span', 'nm', x.name || '익명');
    nm.style.color = `hsl(${hue(x.name || '익명')} 70% 62%)`;
    if (x.amount > 0) {
      const d = mk('div', 'ln don');
      d.append(mk('span', 'amt', `💰 ${won(x.amount)} 후원`), nm, mk('span', '', x.text));
      return d;
    }
    const d = mk('div', 'ln');
    if (x.name) d.append(nm);
    d.append(mk('span', '', x.text));
    return d;
  }

  function draw(v, animate) {
    ensure();
    const seq = ++drawSeq;
    const style = mk('style', '', VW_CSS);
    host.setAttribute('data-state', minimized ? 'mini' : 'open');
    if (minimized) {
      const pill = mk('div', 'mini', `📺 시청자 채팅 ${v.lines.length}`);
      pill.title = '펼치기';
      pill.onclick = () => { minimized = false; draw(v, false); };
      shadow.replaceChildren(style, pill);
      return;
    }
    const box = mk('div', 'box');
    const head = mk('div', 'head');
    const min = mk('button', '', '–'); min.title = '접기';
    const close = mk('button', '', '×'); close.title = '닫기(다음 시청자 채팅 때 다시 뜹니다)';
    head.append(mk('span', 'live', 'LIVE'), mk('b', '', '시청자 채팅'), min, close);
    min.onclick = (e) => { e.stopPropagation(); minimized = true; draw(v, false); };
    close.onclick = (e) => { e.stopPropagation(); dismissed = keyOf(v); hide(); };
    head.onclick = () => { minimized = true; draw(v, false); };
    const list = mk('div', 'list');
    box.append(head, list);
    shadow.replaceChildren(style, box);
    if (!animate) { for (const x of v.lines) list.append(line(x)); list.scrollTop = list.scrollHeight; return; }
    // 방송 채팅처럼 한 줄씩 흘린다.
    let i = 0;
    const step = () => {
      if (seq !== drawSeq || i >= v.lines.length) return;
      list.append(line(v.lines[i++]));
      list.scrollTop = list.scrollHeight;
      timer = setTimeout(step, 380 + Math.random() * 420);
    };
    step();
  }

  // force: 설정 화면의 「마지막 시청자 채팅 보기」. 끈 채팅·닫은 창도 다시 연다.
  async function refresh(force = false) {
    const id = getChatId();
    if (!id) { hide(); return { ok: true, viewers: null }; }
    const r = await call('viewersLatest', { chatId: id });
    if (id !== getChatId()) return r;
    if (!r.ok || !r.viewers || (!force && !r.on)) { if (!force) hide(); return r; }
    const k = keyOf(r.viewers);
    if (!force && dismissed === k) return r;
    if (force) { dismissed = null; minimized = false; }
    const same = current && keyOf(current) === k && host?.isConnected;
    current = r.viewers;
    if (!same || force) draw(r.viewers, !same);
    return r;
  }
  let queued = null;
  const queue = (ms = 700) => { clearTimeout(queued); queued = setTimeout(() => refresh().catch(() => {}), ms); };

  const offTag = ctx.messages.registerTagInterceptor({ tagName: VIEWERS_TAG, removeFromMessage: true }, (p) => {
    if (p?.chatId && p.chatId === getChatId()) queue();
  });
  const offGen = ctx.events.on?.('GENERATION_ENDED', () => queue(500));

  return {
    show: () => refresh(true),
    onChat: () => { dismissed = null; current = null; hide(); },
    destroy: () => { clearTimeout(queued); offTag?.(); offGen?.(); hide(); },
  };
}
