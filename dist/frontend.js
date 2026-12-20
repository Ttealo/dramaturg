// 드라마투르그 · 순수 함수(백엔드·화면·시험이 같이 쓴다). 루미버스 API를 부르지 않는다.

export const TIERS = { 쉬움: 2, 보통: 1, 어려움: 0, 극한: -1 };
export const EDGE_MAX = 3;
export const MOD_MIN = -3;
export const MOD_MAX = 3;
export const RESULTS = ['실패', '부분', '성공'];

// 판정식 기본값(영문, 값은 한국어). 확장 설정에서 사용자가 고칠 수 있다.
export const DEFAULT_JUDGMENT = `# Judgment (dramaturg)
Dice: use the two dice in this turn's <dice>. If no roll is needed, ignore them.
Roll only when the outcome is uncertain and either way moves the story. Dialogue, certain actions and actions without risk are not rolled.
Impossible under the world's rules: no roll, the attempt simply cannot happen (시도 불가).

Difficulty (added to the sum of the two dice)
- 쉬움 +2: little resistance; time and tools are available
- 보통 +1: ordinary resistance; a wary opponent, a locked door, one bad condition
- 어려움 0: a skilled opponent, time pressure, several bad conditions
- 극한 -1: overwhelming scale or numbers; close to impossible

Edges / snags: +1 / -1 each, at most 3 each. Only what really exists in the scene: preparation, information, terrain, gear, numbers, the opponent's state. Never count one cause twice.
Clamp the total modifier (difficulty + edges - snags) to -3..+3.

Result
- 10+ 성공: it goes as intended.
- 7-9 부분: it works, but with a cost, risk or hard choice (time, resources, incomplete information, exposure, a conditional deal, a hard choice; only what fits the scene).
- 6- 실패: the action does not happen, and the failure moves the situation (a new threat, a counterattack, an unwelcome fact, a lost chance, things getting worse, an unexpected intervention; only what fits the scene).
- Never decide the user's character's feelings or choices through the result.

Record each roll once, where the action resolves, as a pair tag:
<check act="short action" roll="d1,d2" tier="보통" edge="지형" snag="" result="성공"></check>
English attribute names, values in Korean; separate several edges or snags with ·; never put ">" inside a value.`;

export const diceLine = (d1, d2) => `<dice d1="${d1}" d2="${d2}" />`;

// 2d6 한 번. rand()는 0 이상 1 미만.
export function roll2d6(rand = Math.random) {
  const die = () => Math.min(6, Math.floor(rand() * 6) + 1);
  return { d1: die(), d2: die() };
}

// 입력이 바뀌었는지 볼 짧은 해시(FNV-1a 32비트).
export function hashText(text) {
  let h = 0x811c9dc5;
  const s = String(text ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

// 따옴표를 구분해 태그 속성을 읽는다. 값 속 ">"도 읽는다. 속성 이름은 영문·숫자·_·-·:.
export function parseTag(fullMatch, tagName) {
  const s = String(fullMatch || '');
  const open = new RegExp(`^\\s*<${tagName}\\b`, 'i').exec(s);
  if (!open) return null;
  let i = open[0].length;
  const attrs = {};
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (s[i] === '>' || (s[i] === '/' && s[i + 1] === '>')) break;
    const name = /^[A-Za-z_:][\w:.-]*/.exec(s.slice(i));
    if (!name) { i++; continue; }
    i += name[0].length;
    while (i < s.length && /\s/.test(s[i])) i++;
    if (s[i] !== '=') { attrs[name[0]] = ''; continue; }
    i++;
    while (i < s.length && /\s/.test(s[i])) i++;
    const q = s[i];
    let value = '';
    if (q === '"' || q === "'") {
      const end = s.indexOf(q, i + 1);
      value = end < 0 ? s.slice(i + 1) : s.slice(i + 1, end);
      i = end < 0 ? s.length : end + 1;
    } else {
      const m = /^[^\s>]*/.exec(s.slice(i));
      value = m[0];
      i += value.length;
    }
    attrs[name[0]] = decodeEntities(value);
  }
  return attrs;
}

function decodeEntities(v) {
  return v.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

// "지형·장비" / "지형, 장비" → 개수(최대 3)
export function countList(v) {
  const items = String(v || '').split(/[·,、\/]|\s+및\s+/).map((x) => x.trim()).filter(Boolean);
  return items;
}

export function normalizeResult(v) {
  const s = String(v || '').trim();
  if (/^(성공|success)/i.test(s)) return '성공';
  if (/^(부분|partial)/i.test(s)) return '부분';
  if (/^(실패|fail|miss)/i.test(s)) return '실패';
  return '';
}

export function parseRoll(v) {
  const m = /^\s*([1-6])\s*[,+\s]\s*([1-6])\s*$/.exec(String(v || ''));
  return m ? { d1: Number(m[1]), d2: Number(m[2]) } : null;
}

// 엔진 판정. tier가 없거나 모르는 값이면 null(계산 불가).
export function judge({ d1, d2, tier, edge, snag }) {
  if (!(tier in TIERS)) return null;
  const edges = countList(edge).slice(0, EDGE_MAX);
  const snags = countList(snag).slice(0, EDGE_MAX);
  const raw = TIERS[tier] + edges.length - snags.length;
  const mod = Math.max(MOD_MIN, Math.min(MOD_MAX, raw));
  const total = d1 + d2 + mod;
  const result = total >= 10 ? '성공' : total >= 7 ? '부분' : '실패';
  return { mod, raw, total, result, edges, snags, clamped: raw !== mod };
}

// 판정 칩 내용. rolls: 그 사용자 메시지에 굴린 주사위 기록(오래된 것 → 최신).
export function chipModel(attrs, rolls) {
  const list = Array.isArray(rolls) ? rolls : [];
  const claimed = parseRoll(attrs.roll);
  let used = null;
  let note = '';
  if (claimed) {
    used = [...list].reverse().find((r) => r.d1 === claimed.d1 && r.d2 === claimed.d2)
      || [...list].reverse().find((r) => r.d1 === claimed.d2 && r.d2 === claimed.d1) || null;
    if (!used) note = list.length ? '응답이 적은 주사위가 엔진 기록에 없음' : '엔진 주사위 기록 없음';
  } else if (list.length) {
    used = list[list.length - 1];
    note = '응답에 주사위 표기가 없어 최신 주사위로 계산';
  } else {
    note = '엔진 주사위 기록 없음';
  }
  const tier = String(attrs.tier || '').trim();
  const modelResult = normalizeResult(attrs.result);
  const calc = used ? judge({ d1: used.d1, d2: used.d2, tier, edge: attrs.edge, snag: attrs.snag }) : null;
  if (used && !calc) note = note || `난이도 「${tier || '없음'}」를 읽지 못함`;
  const mismatch = !!(calc && modelResult && calc.result !== modelResult);
  // 회차: 이 입력에서 엔진이 굴린 몇 번째 주사위인지. 다시 굴리면 늘어난다.
  const round = used ? used.n || list.lastIndexOf(used) + 1 : 0;
  const rounds = list.reduce((m, r, i) => Math.max(m, r.n || i + 1), 0);
  return {
    act: String(attrs.act || '').trim(),
    tier,
    dice: used ? [used.d1, used.d2] : null,
    round,
    rounds,
    rerolled: used?.by === 'reroll' || round > 1,
    calc,
    modelResult,
    result: calc ? calc.result : modelResult,
    mismatch,
    note,
  };
}

// 프롬프트에서 고른 블록 글을 뺀다(매크로가 없는 블록용). 대화 기록 메시지는 건드리지 않는다.
export function stripBlocks(messages, texts) {
  const needles = (texts || []).map((t) => String(t || '').trim()).filter((t) => t.length >= 8);
  if (!needles.length) return { messages, removed: 0 };
  let removed = 0;
  const out = [];
  for (const m of messages) {
    if (!m || m.__isChatHistory === true || typeof m.content !== 'string') { out.push(m); continue; }
    let c = m.content;
    for (const n of needles) {
      if (c.includes(n)) { c = c.split(n).join(''); removed++; }
    }
    if (c === m.content) { out.push(m); continue; }
    c = c.replace(/\n{3,}/g, '\n\n').trim();
    if (c) out.push({ ...m, content: c });
  }
  return { messages: out, removed };
}

// 판정 글 + 주사위를 마지막 대화 기록 메시지 바로 앞에 넣는다.
export function injectJudgment(messages, text) {
  if (!text) return { messages, at: -1 };
  const out = messages.slice();
  let at = -1;
  for (let i = out.length - 1; i >= 0; i--) if (out[i]?.__isChatHistory === true) { at = i; break; }
  if (at < 0) at = out.length;
  out.splice(at, 0, { role: 'system', content: text });
  return { messages: out, at };
}

// 이번 생성의 대상 사용자 메시지(대화 기록 중 마지막 user).
export function lastUserTurn(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.__isChatHistory === true && m.role === 'user' && typeof m.sourceMessageId === 'string' && m.sourceMessageId) {
      const content = typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.map((p) => p?.text || '').join('') : '';
      return { id: m.sourceMessageId, content };
    }
  }
  return null;
}

// ── 2단계: 컴포넌트 ─────────────────────────────────────────────────────────

export const TAG_NAME_RE = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;

// 붙여 넣은 코드의 props 기본값에서 칸 이름·기본값을 읽는다.
// 찾는 꼴: `const { a = "", b = "x" } = props` 또는 `function Tag({ a = "", b })`
// 최상위 컴포넌트가 props에서 꺼내는 부분(`const { … } = props` 또는 `function X({ … })`)
function propsPart(code) {
  const src = String(code || '');
  const m1 = /const\s*\{([\s\S]*?)\}\s*=\s*props\b/.exec(src);
  if (m1) return m1[1];
  const m2 = /function\s+[A-Za-z_$][\w$]*\s*\(\s*\{([\s\S]*?)\}\s*(?:=\s*\{\s*\})?\s*\)/.exec(src);
  return m2 ? m2[1] : null;
}

export function propsFromCode(code) {
  const body = propsPart(code);
  if (!body) return [];
  const out = [];
  for (const raw of splitTop(body)) {
    const part = raw.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '').trim();
    if (!part || part.startsWith('...') || /^children\b/.test(part)) continue;
    const m = /^([A-Za-z_$][\w$]*)\s*(?::\s*[A-Za-z_$][\w$]*)?\s*(?:=\s*([\s\S]+))?$/.exec(part);
    if (!m) continue;
    let def = '';
    const v = (m[2] || '').trim();
    const q = /^(["'`])([\s\S]*)\1$/.exec(v);
    if (q) def = q[2];
    else if (/^-?\d+(\.\d+)?$/.test(v)) def = v;
    out.push({ name: m[1], def });
  }
  return out;
}

function splitTop(s) {
  const parts = [];
  let depth = 0, quote = '', cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) { cur += c; if (c === '\\') { cur += s[++i] || ''; continue; } if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'" || c === '`') { quote = c; cur += c; continue; }
    if ('([{'.includes(c)) depth++;
    if (')]}'.includes(c)) depth--;
    if (c === ',' && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) parts.push(cur);
  return parts;
}

const attrEscape = (v) => String(v).replace(/"/g, '&quot;').replace(/>/g, '→');

// 코드가 태그 안쪽 글(props.children)을 쓰는지
// 안쪽 작은 컴포넌트의 children은 세지 않는다.
export const usesBody = (code) => /\bprops\.children\b/.test(String(code || '')) || /(^|[,{\s])children\b/.test(propsPart(code) || '');

// 빈 값 형식 줄(쌍태그). 기본값이 있으면 그 값을 보여 준다. 본문을 쓰는 컴포넌트는 태그 사이에 자리 표시.
export function formatLine(tag, props, body = false) {
  const attrs = (props || []).map((p) => ` ${p.name}="${attrEscape(p.def || '')}"`).join('');
  return `<${tag}${attrs}>${body ? '본문' : ''}</${tag}>`;
}

// 프롬프트에 넣을 묶음 안내. 들어가는 것은 형식 줄과 지침뿐(JSX 코드는 화면에서만 쓴다).
// sets: [{ name, header, components: [{ tag, kind: 'ledger'|'card', formatLine }], guides: [text] }]
// header가 켜져 있으면 컴포넌트마다 「기록장: 응답 끝에 하나 / 카드: 장면이 부를 때만」 안내를 붙인다.
export const TAG_RULE = 'Tags are rendered by the app: always a pair tag <X ...></X> (never self-closing), English tag and attribute names, values in Korean, never ">" or a double quote inside a value (use →), never inside a code block. Keep attribute names and order.';
export function componentPrompt(sets) {
  const parts = [];
  for (const set of sets || []) {
    const comps = (set?.components || []).filter((c) => c && TAG_NAME_RE.test(c.tag));
    const guides = (set?.guides || []).map((g) => String(g || '').trim()).filter(Boolean);
    if (!comps.length && !guides.length) continue;
    const sec = [`## ${String(set.name || '').trim() || 'Components'}`];
    for (const c of comps) {
      const line = c.formatLine || formatLine(c.tag, []);
      if (set.header === false) sec.push(line);
      else sec.push(c.kind === 'card'
        ? `### ${c.tag} (card: only when the scene calls for it, anywhere in the response)\n${line}`
        : `### ${c.tag} (ledger: exactly one at the very end of every response; carry over the previous one and update only what this response established)\n${line}`);
    }
    sec.push(...guides);
    parts.push(sec.join('\n\n'));
  }
  if (!parts.length) return '';
  return ['# Output components (dramaturg)', TAG_RULE, ...parts].join('\n\n');
}

// 대화 기록 속 기록장 태그는 최근 keep개 응답 것만 남긴다(프롬프트에서만. 저장된 메시지는 그대로).
export function trimLedgers(messages, tags, keep = 5) {
  const names = (tags || []).filter((t) => TAG_NAME_RE.test(t));
  if (!names.length || keep < 0) return messages;
  const re = new RegExp(`<(${names.join('|')})\\b[^>]*>[\\s\\S]*?</\\1\\s*>`, 'gi');
  const has = (m) => m?.__isChatHistory === true && m.role === 'assistant' && typeof m.content === 'string' && (re.lastIndex = 0, re.test(m.content));
  let seen = 0;
  const out = messages.slice();
  for (let i = out.length - 1; i >= 0; i--) {
    if (!has(out[i])) continue;
    seen++;
    if (seen <= keep) continue;
    re.lastIndex = 0;
    const content = out[i].content.replace(re, '').replace(/\n{3,}/g, '\n\n').trim();
    out[i] = { ...out[i], content };
  }
  return out;
}

// 글 속에서 <tag …>…</tag>(또는 <tag … />)를 모두 찾는다. 따옴표 안의 >는 건너뛴다. 예시 호출 미리 보기용.
export function findTags(text, tag) {
  const src = String(text || '');
  if (!TAG_NAME_RE.test(tag)) return [];
  const open = new RegExp(`<${tag}(?![\\w-])((?:"[^"]*"|'[^']*'|[^'">])*?)(/?)>`, 'gi');
  const out = [];
  let m;
  while ((m = open.exec(src))) {
    const start = m.index;
    const selfClosing = m[2] === '/';
    let end = open.lastIndex;
    let inner = '';
    if (!selfClosing) {
      const close = new RegExp(`</${tag}\\s*>`, 'gi');
      close.lastIndex = end;
      const c = close.exec(src);
      if (!c) { out.push({ fullMatch: src.slice(start, end), inner: '', selfClosing: false, unclosed: true }); continue; }
      inner = src.slice(end, c.index);
      end = close.lastIndex;
      open.lastIndex = end;
    }
    const fullMatch = src.slice(start, end);
    out.push({ fullMatch, inner, selfClosing, unclosed: false });
  }
  return out;
}

// ── 응답 분량 ───────────────────────────────────────────────────────────────
// 본문 글자 수(공백 포함): 컴포넌트 태그·판정 칩·남은 태그를 뺀다.
export function proseLength(text) {
  const s = String(text || '')
    .replace(/<([A-Za-z][\w-]*)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return [...s].length;
}

export function normLength(v) {
  if (!v || typeof v !== 'object') return null;
  const min = Math.floor(Number(v.min)), max = Math.floor(Number(v.max));
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 100 || max < min || max > 20000) return null;
  return { min, max };
}

// 직전 응답이 짧았으면(목표 하한의 85% 미만) 한 줄을 더 붙인다.
export function lengthPrompt(len, lastLength = null) {
  if (!len) return '';
  const lines = [
    '# Response length (dramaturg)',
    `Write ${len.min}–${len.max} characters of narrative prose in this response (Korean characters, spaces included). Component tags, HUD and status lines do not count.`,
    `Reach at least ${len.min}: develop the scene with action, sensory detail, inner thought and dialogue. Do not pad with summary, repetition or recap. Do not go past ${len.max}; end at a natural beat.`,
  ];
  if (Number.isFinite(lastLength) && lastLength < len.min * 0.85) {
    lines.push(`The previous response had only about ${lastLength} characters of prose, well under the target. Write a fuller scene this time.`);
  }
  return lines.join('\n');
}

// 대화 기록 중 마지막 응답(assistant)의 글.
export function lastAssistantText(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.__isChatHistory === true && m.role === 'assistant') {
      return typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.map((p) => p?.text || '').join('') : '';
    }
  }
  return null;
}

// ── 3단계: 상태 읽기 ─────────────────────────────────────────────────────────
// 묶음마다 어디서 시간·장소·인물을 읽을지 정한다.
//   read = { tag, time: { from: 'hud'|'attr', key }, place: { … }, cast: { from: 'attr', key } }
//   hud: 응답 본문(태그 밖)에서 표시 기호(예: 📅 🕒) 뒤의 글을 ｜ | 또는 줄 끝까지. 기호 여러 개면 이어 붙인다.
//   attr: 기록장 태그(tag)의 그 칸. 칸이 없으면 앞 값을 잇고, 일부러 비운 칸은 비운다.
//   cast: 기록장 칸을 | 로 나누고 각 항목의 ; 앞 첫 칸을 이름으로.
const READ_FROM = ['hud', 'attr'];
function normSource(v, allow = READ_FROM) {
  if (!v || typeof v !== 'object' || !allow.includes(v.from)) return null;
  const key = String(v.key || '').trim().slice(0, 80);
  if (!key) return null;
  if (v.from === 'attr' && !/^[A-Za-z_][\w-]*$/.test(key)) return null;
  return { from: v.from, key };
}
export function normRead(v) {
  if (!v || typeof v !== 'object') return null;
  const out = {
    tag: TAG_NAME_RE.test(String(v.tag || '')) ? String(v.tag) : '',
    time: normSource(v.time),
    place: normSource(v.place),
    cast: normSource(v.cast, ['attr']),
  };
  if (!out.time && !out.place && !out.cast) return null;
  if (!out.tag && [out.time, out.place, out.cast].some((x) => x?.from === 'attr')) return null;
  return out;
}

const hudMarks = (key) => key.split(/\s+/).filter(Boolean);
export function hudValue(text, key) {
  const body = String(text || '')
    .replace(/<([A-Za-z][\w-]*)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/g, '')
    .replace(/<[^>]*>/g, '');
  const parts = [];
  for (const mark of hudMarks(key)) {
    const at = body.indexOf(mark);
    if (at < 0) continue;
    const rest = body.slice(at + mark.length);
    const v = rest.split(/[｜|\r\n]/)[0].replace(/\s+/g, ' ').trim();
    if (v) parts.push(v);
  }
  return parts.length ? parts.join(' ') : undefined;
}

export const castNames = (v) => String(v || '').split('|').map((x) => x.split(';')[0].replace(/\s+/g, ' ').trim()).filter((x) => x && x.length <= 40);

// 응답 하나에서 읽은 값. 못 찾은 값은 undefined(앞 값을 잇는다), 일부러 비운 칸은 ''.
export function readTurn(content, read) {
  const out = {};
  if (!read) return out;
  let attrs = null;
  if (read.tag) {
    const found = findTags(content, read.tag).filter((t) => !t.unclosed);
    if (found.length) attrs = parseTag(found[found.length - 1].fullMatch, read.tag) || null;
  }
  for (const k of ['time', 'place', 'cast']) {
    const src = read[k];
    if (!src) continue;
    const v = src.from === 'hud' ? hudValue(content, src.key) : attrs && Object.prototype.hasOwnProperty.call(attrs, src.key) ? String(attrs[src.key]) : undefined;
    if (v === undefined) continue;
    out[k] = k === 'cast' ? castNames(v) : v.trim().slice(0, 200);
  }
  return out;
}

// 대화(시간순, { id, role, content })를 처음부터 접어 지금 상태를 낸다.
export function foldState(messages, read) {
  const st = { time: '', place: '', cast: [], met: [], src: { time: '', place: '', cast: '' }, turns: 0 };
  if (!read) return st;
  const seen = new Set();
  for (const m of messages || []) {
    if (!m || m.role !== 'assistant') continue;
    const r = readTurn(typeof m.content === 'string' ? m.content : '', read);
    if (!Object.keys(r).length) continue;
    st.turns++;
    if (r.time !== undefined) { st.time = r.time; st.src.time = m.id || ''; }
    if (r.place !== undefined) { st.place = r.place; st.src.place = m.id || ''; }
    if (r.cast !== undefined) {
      st.cast = r.cast; st.src.cast = m.id || '';
      for (const n of r.cast) if (!seen.has(n)) { seen.add(n); st.met.push(n); }
    }
  }
  return st;
}

// 채팅 메타데이터 dramaturg: 다른 확장(폰 확장 등)이 읽는다.
//   { v: 1, read, cast: [{ id, name, aliases }], state: { time, place, met, src } }
export function stateMeta(read, st, prevCast = []) {
  const names = [...new Set([...(prevCast || []).map((c) => c?.name).filter(Boolean), ...st.met])].slice(0, 60);
  return {
    v: 1,
    read,
    cast: names.map((name) => ({ id: `d:${name}`, name, aliases: [] })),
    state: { time: st.time, place: st.place, met: st.met.slice(0, 60), src: st.src },
  };
}


// 드라마투르그 · 화면. 설정 탭(켜기·블록 제외·판정식)과 <check> 판정 칩.
const CSS = `
.dmt-root{padding:12px;display:flex;flex-direction:column;gap:12px;font-size:13px;color:var(--lumiverse-text)}
.dmt-root h3{margin:0;font-size:13px;font-weight:600}
.dmt-muted{color:var(--lumiverse-text-muted);font-size:12px;line-height:1.5}
.dmt-sec{display:flex;flex-direction:column;gap:6px;padding:10px;border:1px solid var(--lumiverse-border);border-radius:var(--lumiverse-radius,8px);background:var(--lumiverse-fill-subtle)}
.dmt-root textarea{width:100%;box-sizing:border-box;min-height:260px;padding:6px 8px;background:var(--lumiverse-fill);border:1px solid var(--lumiverse-border);border-radius:var(--lumiverse-radius,6px);color:var(--lumiverse-text);font:12px/1.5 ui-monospace,monospace;resize:vertical}
.dmt-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.dmt-btn{white-space:nowrap;padding:6px 10px;border:1px solid var(--lumiverse-border);border-radius:var(--lumiverse-radius,6px);background:var(--lumiverse-fill);color:var(--lumiverse-text);cursor:pointer;font:inherit}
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
.dmt-root input[type=text],.dmt-root input[type=number],.dmt-root select{box-sizing:border-box;padding:5px 8px;background:var(--lumiverse-fill);border:1px solid var(--lumiverse-border);border-radius:var(--lumiverse-radius,6px);color:var(--lumiverse-text);font:inherit}
.dmt-root textarea.dmt-code{min-height:200px}
.dmt-root textarea.dmt-short{min-height:90px}
.dmt-item{display:flex;gap:6px;align-items:center;flex-wrap:wrap;padding:6px 8px;border:1px solid var(--lumiverse-border);border-radius:var(--lumiverse-radius,6px);background:var(--lumiverse-fill)}
.dmt-item b{font-family:ui-monospace,monospace}
.dmt-grow{flex:1 1 auto}
.dmt-warn{padding:8px 10px;border-radius:var(--lumiverse-radius,6px);border:1px solid var(--lumiverse-warning,#c98a1b);font-size:12px;line-height:1.5}
.dmt-preview{border:1px dashed var(--lumiverse-border);border-radius:var(--lumiverse-radius,6px);padding:6px;min-height:40px}
.dmt-label{font-size:12px;font-weight:600;margin-top:4px}
.dmt-sticky{position:sticky;top:0;z-index:3;display:flex;gap:8px;align-items:center;box-shadow:0 2px 8px rgba(0,0,0,.18);border:1px solid var(--lumiverse-border)}
.dmt-sticky .dmt-btn{margin-left:auto;padding:2px 8px}
.dmt-status.dmt-good{color:#2f9e6b}
.dmt-fold{border:1px solid var(--lumiverse-border);border-radius:var(--lumiverse-radius,8px);background:var(--lumiverse-fill-subtle)}
.dmt-fold>summary{list-style:none;cursor:pointer;padding:9px 10px;display:flex;gap:8px;align-items:center;font-weight:600;user-select:none}
.dmt-fold>summary::-webkit-details-marker{display:none}
.dmt-fold>summary::before{content:'▸';width:10px;color:var(--lumiverse-text-muted)}
.dmt-fold[open]>summary::before{content:'▾'}
.dmt-fold[open]>summary{border-bottom:1px solid var(--lumiverse-border)}
.dmt-fold-sum{margin-left:auto;font-weight:400;font-size:12px;color:var(--lumiverse-text-muted);text-align:right}
.dmt-fold-body{display:flex;flex-direction:column;gap:6px;padding:10px}
.dmt-fold .dmt-fold{background:var(--lumiverse-fill)}
.dmt-sum-ok{color:#2f9e6b}.dmt-sum-off{color:#c98a1b}
.dmt-group{font-size:12px;font-weight:700;margin-top:8px}
.dmt-group small{display:block;font-weight:400;color:var(--lumiverse-text-muted);margin-top:1px}
.dmt-empty{padding:8px 10px;border:1px dashed var(--lumiverse-border);border-radius:var(--lumiverse-radius,6px);color:var(--lumiverse-text-muted);font-size:12px;line-height:1.5}
.dmt-item.dmt-on{border-color:var(--lumiverse-primary,#6b5cff);box-shadow:inset 3px 0 0 var(--lumiverse-primary,#6b5cff)}
.dmt-num{min-width:22px;height:22px;border-radius:99px;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;background:var(--lumiverse-primary,#6b5cff);color:#fff}
.dmt-badge-ok{color:#2f9e6b}
.dmt-chips{display:flex;gap:6px;flex-wrap:wrap}
.dmt-chip{font-size:12px;padding:3px 9px;border-radius:99px;border:1px solid var(--lumiverse-border);background:var(--lumiverse-fill)}
.dmt-chip.ok{color:#2f9e6b;border-color:#2f9e6b88}.dmt-chip.off{color:#c98a1b;border-color:#c98a1b88}
.dmt-divider{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--lumiverse-text-muted);margin-top:6px}
.dmt-divider::after{content:'';flex:1;border-top:1px solid var(--lumiverse-border)}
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
    else if (k === 'style') node.setAttribute('style', v);
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  for (const c of [].concat(children)) if (c) node.append(c);
  return node;
}
const btn = (text, onclick, opts = {}) => el('button', { class: `dmt-btn${opts.primary ? ' dmt-primary' : ''}`, type: 'button', text, disabled: !!opts.disabled, onclick });

const KEY_PREFIX = 'dmt-check-';
const CMP_PREFIX = 'dmt-cmp-';
const RUNTIME_PATH = 'runtime.js';
const b64ToBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
function bytesToB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
const keyHash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

export function setup(ctx) {
  const tab = ctx.ui.registerDrawerTab({
    id: 'dramaturg', title: '드라마투르그', shortName: '드라마',
    description: '엔진 주사위(2d6) 판정, 묶음(JSX 화면 + 지침), 프리셋 블록 제외',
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
  let setDraft = null, setOrig = '';   // 고치는 중인 묶음
  let jsxDraft = null, jsxOrig = '';   // 고치는 중인 보관함 JSX
  let openItem = '';                    // 묶음 편집에서 펼친 항목 (k0, g1 …)
  let previewSetId = '';                // 목록에서 미리 보는 묶음
  let lastPreview = null;               // 지금 그려진 미리 보기 칸
  let cmpPreviewOff = null; // 미리 보기 지우는 함수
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
    applySets(r.sets || []);
    files = r.files || files;
    render();
  }

  // 접는 칸: 열림 상태는 다시 그려도 유지한다.
  const openSec = new Map();
  const fold = (id, title, sum, body, { open = false, force = false, sumClass = '' } = {}) => {
    const d = el('details', { class: 'dmt-fold' });
    d.open = force || (openSec.has(id) ? openSec.get(id) : open);
    d.addEventListener('toggle', () => openSec.set(id, d.open));
    d.append(
      el('summary', {}, [el('span', { text: title }), sum ? el('span', { class: `dmt-fold-sum${sumClass ? ` ${sumClass}` : ''}`, text: sum }) : null]),
      el('div', { class: 'dmt-fold-body' }, [].concat(body).filter(Boolean)),
    );
    return d;
  };
  const scrollTop = () => { try { (root.closest('[class*=scroll], [style*=overflow]') || root.parentElement)?.scrollTo?.({ top: 0, behavior: 'smooth' }); } catch {} };

  function render() {
    cmpPreviewOff?.(); cmpPreviewOff = null;
    root.replaceChildren();
    if (!chatId) { root.append(el('div', { class: 'dmt-muted', text: '채팅을 열면 설정이 보입니다.' })); return; }
    if (!data) { root.append(el('div', { class: 'dmt-muted', text: '불러오는 중…' })); return; }

    // 결과 알림은 맨 위에 붙여 둔다(아래로 내려가 있어도 보이게).
    if (status.text) root.append(el('div', { class: `dmt-status dmt-sticky ${status.error ? 'dmt-err' : 'dmt-good'}` }, [
      el('span', { text: `${status.error ? '⚠' : '✓'} ${status.text}` }),
      btn('닫기', () => { status = { text: '', error: false }; render(); }),
    ]));

    renderChat();
    root.append(el('div', { class: 'dmt-divider', text: '보관함 · 모든 채팅이 함께 씀' }));
    renderSets();
    renderLibrary();
    renderFiles();
  }

  // 판정식 칸(판정 접는 칸 안에 들어감)
  function judgmentBody() {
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
      : [btn('고쳐 쓰기', () => { judgmentDraft = saved; openSec.set('formula', true); render(); })];
    if (!editing && custom) actions.push(btn('기본값으로 되돌리기', async () => {
      if (!(await confirmBox('기본 판정식으로 되돌리기', '고친 판정식을 지우고 기본 판정식을 씁니다. 고친 글은 남지 않습니다.'))) return;
      const r = await call('setJudgment', { judgment: '' });
      status = r.ok ? { text: '기본 판정식으로 되돌렸습니다.', error: false } : { text: r.error, error: true };
      if (r.ok) { data.judgment = null; judgmentDraft = null; }
      render();
    }));
    const mode = editing ? '고치는 중' : custom ? '고친 판정식 사용 중' : '기본 판정식 · 잠김';
    return fold('formula', '판정식', mode, [
      el('div', { class: 'dmt-muted', text: '매 입력마다 이 글과 <dice> 한 줄이 마지막 대화 기록 바로 앞에 들어갑니다. 칩 계산은 2d6 · 난이도 쉬움+2/보통+1/어려움0/극한−1 · 이득·불리 각 최대 3 · 보정 −3~+3 규칙으로 합니다(글을 고쳐도 칩 계산은 그대로).' }),
      el('div', { class: 'dmt-muted', text: custom
        ? '고친 판정식을 쓰는 중이라, 확장이 기본 판정식을 바꿔도 따라가지 않습니다.'
        : '기본 판정식은 확장이 업데이트되면 함께 바뀝니다. 고치려면 「고쳐 쓰기」를 누르세요.' }),
      ta,
      el('div', { class: 'dmt-row' }, actions),
    ], { force: editing, sumClass: editing ? 'dmt-sum-off' : '' });
  }

  // 프리셋 블록 제외 칸(판정 접는 칸 안에 들어감)
  function blocksBody() {
    if (!data.preset) {
      return fold('blocks', '프리셋 블록 제외', '프리셋 없음', [el('div', { class: 'dmt-muted', text: data.presetError ? `프리셋을 읽지 못했습니다: ${data.presetError}` : '이 채팅에 쓰는 프리셋이 없습니다.' })]);
    }
    const chosen = new Set(data.excluded);
    const rows = data.blocks.map((b) => {
      const cb = el('input', { type: 'checkbox', checked: chosen.has(b.id), onchange: async (e) => {
        if (e.target.checked) chosen.add(b.id); else chosen.delete(b.id);
        const r = await call('setExclude', { presetId: data.preset.id, blockIds: [...chosen] });
        status = r.ok ? { text: '블록 제외를 저장했습니다.', error: false } : { text: r.error, error: true };
        if (r.ok) data.excluded = r.excluded;
        render();
      } });
      return el('label', { class: 'dmt-block' }, [cb, el('span', {}, [
        document.createTextNode(b.name || '(이름 없음)'),
        el('small', { text: `  ${b.enabled ? '' : '꺼짐 · '}${b.macro ? '매크로 · ' : ''}${b.size}자` }),
      ])]);
    });
    return fold('blocks', '프리셋 블록 제외', `${chosen.size}개 뺌`, [
      el('div', { class: 'dmt-muted', text: `프리셋 「${data.preset.name || data.preset.id}」. 체크한 블록은 「판정 사용」이 켜진 채팅에서 늘 빠집니다. 프리셋 자체는 바뀌지 않습니다.` }),
      ...rows,
    ]);
  }

  const done = (r, okText) => { status = r.ok ? { text: okText, error: false } : { text: r.error, error: true }; return r.ok; };
  const confirmBox = async (title, message) => (typeof ctx.ui?.showConfirm === 'function'
    ? (await ctx.ui.showConfirm({ title, message }).catch(() => null))?.confirmed === true : true);
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const fnName = (code) => /function\s+([A-Za-z][\w$]*)\s*\(/.exec(String(code || ''))?.[1] || '';
  const download = (name, text, type = 'application/json') => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = el('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  const safeFile = (s) => String(s || 'dramaturg').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
  async function pickText(accept) {
    if (typeof ctx.uploads?.pickFile !== 'function') throw new Error('파일 고르기를 쓸 수 없습니다.');
    const picked = await ctx.uploads.pickFile({ accept, multiple: false, maxSizeBytes: 4 * 1024 * 1024 });
    const f = picked?.[0];
    return f ? { name: f.name, text: new TextDecoder().decode(f.bytes) } : null;
  }
  const libJsx = (id) => (data.jsxList || []).find((j) => j.id === id);
  // 화면 편집용: 컴포넌트의 지금 코드·태그·자동 형식 줄
  const compView = (k) => {
    const code = k.source === 'link' ? libJsx(k.jsxId)?.code || '' : k.code;
    const tag = k.source === 'link' ? libJsx(k.jsxId)?.tag || '' : k.tag;
    const auto = TAG_NAME_RE.test(tag) ? formatLine(tag, propsFromCode(code), usesBody(code)) : '';
    const examples = k.examples || (k.source === 'link' ? libJsx(k.jsxId)?.examples || '' : '');
    return { code, tag, auto, examples, formatLine: k.formatLine || auto };
  };
  // 미리 보기: 예시 호출의 태그를 하나씩 그린다. 예시가 없으면 형식 줄로.
  // getItems() → [{ tag, code, formatLine, examples, title? }]
  const previewBox = (getItems, hint = '「미리 보기」를 누르면 예시 호출을 그려 봅니다. 예시가 없으면 형식 줄로 그립니다.') => {
    const idle = () => [el('span', { class: 'dmt-muted', text: hint || '미리 보기를 닫았습니다.' })];
    const box = el('div', { class: 'dmt-preview' }, idle());
    const run = async () => {
      // 미리 보기는 한 번에 하나만: 앞의 것은 내리고 안내 글로 되돌린다.
      cmpPreviewOff?.(); cmpPreviewOff = null;
      if (lastPreview && lastPreview.box !== box && lastPreview.box.isConnected) lastPreview.box.replaceChildren(...lastPreview.idle());
      lastPreview = { box, idle };
      const offs = [];
      cmpPreviewOff = () => { for (const off of offs) { try { off(); } catch {} } };
      box.replaceChildren();
      const items = getItems().filter(Boolean);
      if (!items.length) { box.append(el('span', { class: 'dmt-muted', text: '그릴 컴포넌트가 없습니다.' })); return; }
      for (const comp of items) {
        if (!TAG_NAME_RE.test(comp.tag)) { box.append(el('div', { class: 'dmt-muted', text: '태그 이름이 없는 컴포넌트는 건너뜁니다.' })); continue; }
        let calls = findTags(comp.examples, comp.tag);
        const fromFormat = !calls.length;
        if (fromFormat) calls = findTags(comp.formatLine || formatLine(comp.tag, propsFromCode(comp.code), usesBody(comp.code)), comp.tag);
        box.append(el('div', { class: 'dmt-label', text: `${comp.title ? `${comp.title} · ` : ''}<${comp.tag}> ${fromFormat ? '형식 줄(빈 값)' : `예시 ${calls.length}개`}` }));
        for (const c of calls) {
          if (c.selfClosing) box.append(el('div', { class: 'dmt-warn', text: '자기 닫는 태그(<… />)입니다. 미리 보기에는 그리지만, 실제 응답에서는 앱이 잡지 못합니다. <태그 …></태그>로 바꾸세요.' }));
          if (c.unclosed) { box.append(el('div', { class: 'dmt-warn', text: `닫는 태그 </${comp.tag}>가 없는 예시가 있습니다.` })); continue; }
          const props = parseTag(c.fullMatch, comp.tag) || {};
          const host = el('div', { style: 'margin:4px 0 10px' });
          box.append(host);
          try { offs.push(await renderInto(host.attachShadow({ mode: 'open' }), { ...comp, id: `preview-${comp.tag}`, updatedAt: `p${comp.code.length}:${keyHash(comp.code)}` }, props, c.inner)); }
          catch (e) { host.replaceWith(el('div', { class: 'dmt-err', text: `「${comp.tag}」 미리 보기 실패: ${e?.message || e}` })); }
        }
      }
    };
    return { box, run };
  };

  // 이 채팅 ---------------------------------------------------------------------
  const setCounts = (s) => `컴포넌트 ${s.components.filter((k) => k.enabled !== false).length} · 지침 ${s.guides.filter((g) => g.enabled !== false).length}`;
  // 이 채팅의 묶음 목록을 바꾸고 저장한다. 어디서 불러도 같은 결과.
  async function saveChatSets(order, msg) {
    const r = await call('setChat', { sets: order });
    if (done(r, msg)) { data.chatSets = r.chatSets; if ('chatState' in r) data.chatState = r.chatState; }
    render();
    return r.ok;
  }
  const addToChat = (s) => saveChatSets([...(data.chatSets || []), s.id], `「${s.name}」을 이 채팅에 넣었습니다. 「이 채팅에서 쓰는 묶음」에 ${(data.chatSets || []).length + 1}번으로 들어갔습니다.`);

  function renderChat() {
    const sets = data.sets || [];
    const byId = new Map(sets.map((x) => [x.id, x]));
    const chosen = (data.chatSets || []).filter((id) => byId.has(id));
    const on = new Set(chosen);
    const cs = data.chatState;
    const linked = !!cs?.read;
    const len = data.chatLength;

    // 한눈에 보기
    const chip = (text, cls) => el('span', { class: `dmt-chip ${cls || ''}`, text });
    const overview = el('div', { class: 'dmt-sec' }, [
      el('h3', { text: '이 채팅 설정' }),
      el('div', { class: 'dmt-chips' }, [
        chip(`판정 ${data.chatJudgment ? '켜짐' : '꺼짐'}`, data.chatJudgment ? 'ok' : ''),
        chip(chosen.length ? `묶음 ${chosen.length}개 사용 중` : '묶음 없음', chosen.length ? 'ok' : 'off'),
        chip(linked ? '다른 확장과 연결됨' : '연결 안 됨', linked ? 'ok' : 'off'),
        chip(len ? `분량 ${len.min}~${len.max}자` : '분량 안 정함', len ? 'ok' : ''),
      ]),
      el('div', { class: 'dmt-muted', text: '여기 위쪽 칸들은 지금 열린 채팅에만 적용됩니다. 아래 「보관함」은 모든 채팅이 함께 쓰는 묶음·JSX를 보관만 하는 곳이라, 보관함에 있어도 이 채팅에 넣어야 쓰입니다.' }),
    ]);
    root.append(overview);

    // 묶음: 쓰는 것 / 넣을 수 있는 것
    const usedRows = chosen.map((id, n) => {
      const s = byId.get(id);
      const comps = s.components.filter((k) => k.enabled && !k.broken);
      const move = (d) => { const o = chosen.slice(); [o[n], o[n + d]] = [o[n + d], o[n]]; saveChatSets(o, '순서를 바꿨습니다.'); };
      return el('div', { class: 'dmt-item dmt-on' }, [
        el('span', { class: 'dmt-num', text: String(n + 1) }),
        el('b', { text: s.name }),
        s.read ? el('span', { class: 'dmt-badge dmt-badge-ok', text: '상태 읽기' }) : null,
        el('span', { class: 'dmt-muted dmt-grow', text: `${comps.map((k) => `<${k.tag}>`).join(' ') || '컴포넌트 없음'} · 지침 ${s.guides.filter((x) => x.enabled).length}` }),
        btn('↑', () => move(-1), { disabled: n === 0 }),
        btn('↓', () => move(1), { disabled: n === chosen.length - 1 }),
        btn('빼기', () => saveChatSets(chosen.filter((x) => x !== id), `「${s.name}」을 이 채팅에서 뺐습니다. 보관함에는 남아 있습니다.`)),
      ]);
    });
    const rest = sets.filter((x) => !on.has(x.id));
    const restRows = rest.map((s) => el('div', { class: 'dmt-item' }, [
      el('b', { text: s.name }),
      s.read ? el('span', { class: 'dmt-badge dmt-badge-ok', text: '상태 읽기' }) : null,
      el('span', { class: 'dmt-muted dmt-grow', text: setCounts(s) }),
      btn('＋ 이 채팅에 넣기', () => addToChat(s), { primary: true }),
    ]));
    // 켠 묶음끼리 같은 태그가 있으면 알림(앞 묶음 것을 씀)
    const seen = new Map(); const dup = [];
    for (const id of chosen) { const s = byId.get(id); for (const k of s.components.filter((x) => x.enabled)) {
      const t = k.tag.toLowerCase();
      if (seen.has(t)) dup.push(`${k.tag}(${seen.get(t)} · ${s.name})`); else seen.set(t, s.name);
    } }
    root.append(fold('chatSets', '이 채팅에서 쓰는 묶음', chosen.length ? `${chosen.length}개 사용 중` : '아직 없음', [
      el('div', { class: 'dmt-group', text: `✔ 사용 중 (${chosen.length})` }, [el('small', { text: '위 번호부터 들어가고, 같은 태그는 위쪽 묶음 것으로 그립니다.' })]),
      ...(usedRows.length ? usedRows : [el('div', { class: 'dmt-empty', text: rest.length ? '이 채팅에는 아직 넣은 묶음이 없습니다. 바로 아래 「넣을 수 있는 묶음」에서 「＋ 이 채팅에 넣기」를 누르세요.' : '이 채팅에는 아직 넣은 묶음이 없습니다.' })]),
      dup.length ? el('div', { class: 'dmt-warn', text: `같은 태그가 두 묶음에 있습니다: ${dup.join(', ')}. 화면에는 위쪽 묶음 것으로 그리고, 형식 줄은 둘 다 들어갑니다.` }) : null,
      el('div', { class: 'dmt-group', text: `＋ 넣을 수 있는 묶음 (${rest.length})` }, [el('small', { text: '보관함에는 있지만 이 채팅에는 아직 안 쓰는 묶음' })]),
      ...(restRows.length ? restRows : [el('div', { class: 'dmt-empty', text: sets.length ? '보관함의 묶음을 모두 이 채팅에 넣었습니다.' : '보관함에 묶음이 없습니다. 아래 「묶음 보관함」에서 새로 만들거나 파일에서 가져오세요.' })]),
    ], { open: true, sumClass: chosen.length ? 'dmt-sum-ok' : 'dmt-sum-off' }));

    // 연결(상태 읽기)
    const readSet = chosen.map((id) => byId.get(id)).find((x) => x?.read);
    const st = cs?.state || {};
    const linkBody = [];
    if (linked) {
      linkBody.push(el('div', { class: 'dmt-muted', text: `「${readSet?.name || '?'}」 묶음의 상태 읽기로 응답에서 시간·장소·인물을 읽어 채팅에 적어 둡니다. 다른 확장(폰 확장 등)이 이 값을 씁니다. 프롬프트에는 들어가지 않습니다.` }));
      const line = (label, v) => el('div', { class: 'dmt-row' }, [el('span', { style: 'width:64px;font-weight:600', text: label }), el('span', { class: v ? '' : 'dmt-muted', text: v || '아직 못 읽음' })]);
      linkBody.push(line('🕒 시간', st.time), line('📍 장소', st.place), line('👥 인물', st.met?.length ? st.met.join(', ') : ''));
      linkBody.push(el('div', { class: 'dmt-row' }, [
        el('span', { class: 'dmt-muted dmt-grow', text: '응답이 올 때마다 저절로 다시 읽습니다.' }),
        btn('지금 다시 읽기', async () => { const r = await call('refreshState'); if (done(r, '상태를 다시 읽었습니다.')) data.chatState = r.chatState; render(); }),
      ]));
    } else {
      const withRead = sets.filter((x) => x.read && !on.has(x.id)).map((x) => `「${x.name}」`);
      linkBody.push(el('div', { class: 'dmt-warn', text: withRead.length
        ? `상태 읽기가 정해진 묶음 ${withRead.join(', ')}이(가) 이 채팅에 들어 있지 않습니다. 위 「넣을 수 있는 묶음」에서 「＋ 이 채팅에 넣기」를 누르면 연결됩니다.`
        : '이 채팅의 묶음에 「상태 읽기」가 없어 시간·장소·인물을 다른 확장(폰 등)과 연결하지 않습니다. 보관함에서 묶음을 열어 「상태 읽기」를 채우세요.' }));
    }
    const linkSum = linked ? [st.time && '시간', st.place && '장소', st.met?.length && `인물 ${st.met.length}`].filter(Boolean).join(' · ') || '연결됨 · 아직 읽은 값 없음' : '연결 안 됨';
    root.append(fold('link', '연결 (시간·장소·인물)', linked ? `연결됨 · ${linkSum}` : linkSum, linkBody, { open: !linked, sumClass: linked ? 'dmt-sum-ok' : 'dmt-sum-off' }));

    // 판정
    const judg = el('input', { type: 'checkbox', checked: data.chatJudgment, onchange: async (e) => {
      const r = await call('setChat', { judgment: e.target.checked });
      if (done(r, r.chatJudgment ? '이 채팅에서 판정을 씁니다.' : '이 채팅에서 판정을 쓰지 않습니다.')) data.chatJudgment = r.chatJudgment;
      render();
    } });
    root.append(fold('judgment', '판정 (엔진 2d6)', `${data.chatJudgment ? '켜짐' : '꺼짐'} · ${data.judgment !== null ? '고친 판정식' : '기본 판정식'}`, [
      el('label', { class: 'dmt-switch' }, [judg, el('span', { text: '이 채팅에서 판정 사용' })]),
      el('div', { class: 'dmt-muted', text: '켜면 입력마다 엔진이 2d6을 굴려 판정식과 함께 넣고, 「프리셋 블록 제외」도 적용합니다. 끄면 주사위·판정식·블록 제외가 모두 빠집니다. 판정식과 블록 제외는 모든 채팅이 함께 씁니다.' }),
      blocksBody(),
      judgmentBody(),
    ], { sumClass: data.chatJudgment ? 'dmt-sum-ok' : '' }));

    // 응답 분량 · 기록장
    const lenOn = el('input', { type: 'checkbox', checked: !!len });
    const lmin = el('input', { type: 'number', min: 100, max: 20000, step: 100, value: String(len?.min ?? 2000), style: 'width:90px' });
    const lmax = el('input', { type: 'number', min: 100, max: 20000, step: 100, value: String(len?.max ?? 2500), style: 'width:90px' });
    const saveLen = async () => {
      const r = await call('setChat', { length: lenOn.checked ? { min: Number(lmin.value), max: Number(lmax.value) } : null });
      if (done(r, r.chatLength ? `이 채팅의 응답 분량을 ${r.chatLength.min}~${r.chatLength.max}자로 맞춥니다.` : '이 채팅의 응답 분량을 정하지 않습니다.')) data.chatLength = r.chatLength;
      render();
    };
    lenOn.onchange = saveLen;
    const keep = el('input', { type: 'number', min: 0, max: 50, value: String(data.ledgerKeep ?? 5), style: 'width:70px' });
    root.append(fold('output', '응답 분량 · 기록장', `${len ? `${len.min}~${len.max}자` : '분량 안 정함'} · 기록장 최근 ${data.ledgerKeep ?? 5}개`, [
      el('div', { class: 'dmt-group', text: '응답 분량' }, [el('small', { text: '이 채팅만' })]),
      el('label', { class: 'dmt-switch' }, [lenOn, el('span', { text: '응답 분량 정하기' })]),
      len ? el('div', { class: 'dmt-row' }, [lmin, el('span', { class: 'dmt-muted', text: '~' }), lmax, el('span', { class: 'dmt-muted', text: '자' }), btn('저장', saveLen)]) : null,
      el('div', { class: 'dmt-muted', text: '본문 글자 수(공백 포함, 태그·HUD 제외)를 사용자 입력 바로 앞에 알려 줍니다. 직전 응답이 하한보다 많이 짧았으면 한 줄을 더 붙입니다. 모델의 최대 출력 토큰이 작으면 중간에 끊기니 프리셋에서 넉넉히(한국어 2,500자면 4,000 이상) 잡아 두세요.' }),
      el('div', { class: 'dmt-group', text: '기록장 남기기' }, [el('small', { text: '모든 채팅 공통' })]),
      el('div', { class: 'dmt-row' }, [
        el('span', { class: 'dmt-muted', text: '기록장은 최근' }), keep, el('span', { class: 'dmt-muted', text: '개 응답 것만 프롬프트에' }),
        btn('저장', async () => {
          const r = await call('setLedgerKeep', { keep: keep.value });
          if (done(r, `기록장은 최근 ${r.ledgerKeep}개 응답 것만 프롬프트에 남깁니다.`)) data.ledgerKeep = r.ledgerKeep;
          render();
        }),
      ]),
      el('div', { class: 'dmt-muted', text: '프롬프트에는 형식 줄과 지침만 들어갑니다. JSX 코드는 화면에서 태그를 그릴 때만 씁니다. 그보다 오래된 기록장 태그는 프롬프트에서만 빠지고, 저장된 메시지는 그대로입니다.' }),
    ]));
  }

  // 묶음 ------------------------------------------------------------------------
  function renderSets() {
    const sets = data.sets || [];
    const sec = el('div', { style: 'display:flex;flex-direction:column;gap:6px' }, [
      el('div', { class: 'dmt-muted', text: '한 묶음에 기록장·카드 JSX와 지침 여러 개를 함께 둡니다. 여기는 보관만 하는 곳입니다. 이 채팅에서 쓰려면 「＋ 이 채팅에 넣기」를 누르세요(위 「이 채팅에서 쓰는 묶음」에도 같은 버튼이 있습니다).' })]);
    const chatOrder = data.chatSets || [];
    for (const s of sets) {
      const pos = chatOrder.indexOf(s.id);
      sec.append(el('div', { class: `dmt-item${pos >= 0 ? ' dmt-on' : ''}` }, [
        el('b', { text: s.name }),
        pos >= 0
          ? el('span', { class: 'dmt-badge dmt-badge-custom', text: `이 채팅 ${pos + 1}번 사용 중` })
          : el('span', { class: 'dmt-badge', text: '이 채팅엔 안 넣음' }),
        s.read ? el('span', { class: 'dmt-badge dmt-badge-ok', text: '상태 읽기' }) : null,
        el('span', { class: 'dmt-muted dmt-grow', text: `${s.components.map((k) => k.tag).join(' · ') || '컴포넌트 없음'} / 지침 ${s.guides.length}` }),
        pos < 0 ? btn('＋ 이 채팅에 넣기', () => addToChat(s), { primary: true }) : null,
        btn('열기', async () => {
          if (setDraft && !(await leaveSetDraft())) return;
          setDraft = clone({ id: s.id, name: s.name, header: s.header, components: s.components.map((k) => ({ id: k.id, tag: k.tag, kind: k.kind, source: k.source, code: k.source === 'link' ? '' : k.code, jsxId: k.jsxId || '', formatLine: k.rawFormat || '', examples: k.rawExamples || '', enabled: k.enabled })), guides: s.guides, read: s.read || null });
          setOrig = JSON.stringify(setDraft); openItem = ''; previewSetId = ''; render();
        }),
        btn(previewSetId === s.id ? '미리 보기 닫기' : '미리 보기', () => { cmpPreviewOff?.(); cmpPreviewOff = null; previewSetId = previewSetId === s.id ? '' : s.id; render(); }),
        btn('내보내기', async () => {
          const r = await call('exportSet', { id: s.id });
          if (!r.ok) { done(r); render(); return; }
          download(`${safeFile(s.name)}.dramaturg.json`, JSON.stringify(r.file, null, 2));
          done(r, `「${s.name}」을 파일로 내보냈습니다(연결된 JSX 포함).`); render();
        }),
        btn('지우기', async () => {
          if (!(await confirmBox(`「${s.name}」 지우기`, '묶음을 지웁니다. 보관함의 JSX는 남습니다. 이 묶음을 쓰던 채팅에서도 빠집니다.'))) return;
          const r = await call('deleteSet', { id: s.id });
          if (done(r, `「${s.name}」을 지웠습니다.`)) { Object.assign(data, { sets: r.sets, jsxList: r.jsxList }); data.chatSets = (data.chatSets || []).filter((id) => id !== s.id); if (setDraft?.id === s.id) setDraft = null; await refreshComponents(); }
          render();
        }),
      ]));
    }
    const pvSet = sets.find((x) => x.id === previewSetId);
    if (pvSet) {
      const pv = previewBox(() => pvSet.components.filter((k) => k.enabled && !k.broken).map((k) => ({ ...k })), '');
      sec.append(el('div', { class: 'dmt-label', text: `「${pvSet.name}」 미리 보기 (사용 중인 컴포넌트, 예시 호출 기준)` }), pv.box);
      queueMicrotask(pv.run);
    }
    if (!setDraft) {
      sec.append(el('div', { class: 'dmt-row' }, [
        btn('새 묶음', () => { setDraft = { name: '', header: true, components: [], guides: [] }; setOrig = JSON.stringify(setDraft); openItem = ''; previewSetId = ''; render(); }, { primary: true }),
        btn('파일에서 가져오기', async () => {
          try {
            const f = await pickText(['.json', 'application/json']);
            if (!f) return;
            const file = JSON.parse(f.text);
            // 같은 이름이 있으면 그 자리에 덮어쓸지 묻는다(덮어쓰면 그 묶음을 쓰던 채팅에 그대로 남음).
            const name = String(file?.set?.name || '').trim();
            const same = (data.sets || []).find((x) => x.name === name);
            let replaceId = '';
            if (same) {
              const inChat = (data.chatSets || []).includes(same.id);
              const over = await ctx.ui.showConfirm({ title: `「${name}」 묶음이 이미 있습니다`, message: `파일 내용으로 덮어쓸까요?${inChat ? ' 이 채팅에서 쓰는 묶음이라, 덮어써도 이 채팅에 그대로 남습니다.' : ''} 덮어쓰지 않으면 「${name} (가져옴)」으로 따로 가져올지 다시 묻습니다.`, confirmLabel: '덮어쓰기', cancelLabel: '덮어쓰지 않기' }).catch(() => null);
              if (over?.confirmed) replaceId = same.id;
              else if (!(await ctx.ui.showConfirm({ title: '따로 가져오기', message: `「${name} (가져옴)」이라는 새 묶음으로 가져올까요? 새 묶음은 이 채팅에 자동으로 들어가지 않습니다.`, confirmLabel: '따로 가져오기', cancelLabel: '그만두기' }).catch(() => null))?.confirmed) return;
            }
            const r = await call('importSet', { file, replaceId });
            if (done(r, replaceId ? `「${r.set?.name}」을 파일 내용으로 덮어썼습니다.` : `「${r.set?.name}」을 보관함에 가져왔습니다.`)) {
              Object.assign(data, { sets: r.sets, jsxList: r.jsxList });
              await refreshComponents();
              const inChat = (data.chatSets || []).includes(r.set.id);
              if (inChat) {
                const st = await call('refreshState'); if (st.ok) data.chatState = st.chatState;
                status.text += ' 이 채팅에서 쓰는 묶음이라 바로 반영됩니다.';
              } else if ((await ctx.ui.showConfirm({ title: '이 채팅에도 넣을까요?', message: `「${r.set.name}」은 보관함에만 들어갔습니다. 지금 이 채팅에서 쓰려면 넣어야 합니다.`, confirmLabel: '이 채팅에 넣기', cancelLabel: '보관만 하기' }).catch(() => null))?.confirmed) {
                await addToChat(r.set); scrollTop(); return;
              } else status.text += ' 보관함에만 있습니다. 이 채팅에서 쓰려면 「＋ 이 채팅에 넣기」를 누르세요.';
            }
          } catch (e) { status = { text: `가져오지 못했습니다: ${e?.message || e}`, error: true }; }
          render();
        }),
      ]));
    } else sec.append(renderSetEditor());
    root.append(fold('lib-sets', `묶음 보관함 (${sets.length})`, `이 채팅 사용 ${(data.chatSets || []).filter((id) => sets.some((x) => x.id === id)).length}개${setDraft ? ' · 고치는 중' : ''}`, [sec], { force: !!setDraft || !!previewSetId }));
  }

  async function leaveSetDraft() {
    if (!setDraft || JSON.stringify(setDraft) === setOrig) return true;
    return confirmBox('고친 내용 버리기', '저장하지 않은 묶음 내용이 있습니다. 버리고 닫을까요?');
  }

  function renderSetEditor() {
    const d = setDraft;
    const box = el('div', { class: 'dmt-sec' });
    const saveBtn = btn('저장', async () => {
      const r = await call('saveSet', { set: d });
      if (done(r, `「${r.set?.name}」 묶음을 저장했습니다.`)) {
        Object.assign(data, { sets: r.sets, jsxList: r.jsxList });
        setDraft = null; cmpPreviewOff?.(); cmpPreviewOff = null;
        await refreshComponents();
        // 이 채팅에서 쓰는 묶음이면 상태를 다시 읽는다(상태 읽기 설정이 바뀌었을 수 있음).
        if ((data.chatSets || []).includes(r.set?.id)) { const st = await call('refreshState'); if (st.ok) data.chatState = st.chatState; }
      }
      render();
    }, { primary: true });
    const dirty = () => { saveBtn.disabled = JSON.stringify(d) === setOrig; };
    const move = (arr, i, dir) => { const j = i + dir; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; render(); };

    box.append(
      el('div', { class: 'dmt-label', text: d.id ? '묶음 고치기' : '새 묶음' }),
      el('input', { type: 'text', value: d.name, placeholder: '묶음 이름 (예: 세계 이름)', oninput: (e) => { d.name = e.target.value; dirty(); } }),
      el('label', { class: 'dmt-block' }, [el('input', { type: 'checkbox', checked: d.header !== false, onchange: (e) => { d.header = e.target.checked; dirty(); } }),
        el('span', { text: '자동 머리말: 컴포넌트마다 「기록장 = 응답 끝에 하나 / 카드 = 장면이 부를 때만」을 붙임. 위치를 지침에서 따로 정하면 끄세요.' })]),
      el('div', { class: 'dmt-warn', text: '직접 쓰거나 믿는 코드만 넣으세요. JSX는 앱 화면 안에서 이 확장의 권한으로 실행됩니다.' }),
    );

    // 컴포넌트
    box.append(el('div', { class: 'dmt-label', text: `컴포넌트 ${d.components.length}` }));
    d.components.forEach((k, i) => {
      const v = compView(k);
      const open = openItem === `k${i}`;
      const kind = el('select', { onchange: (e) => { k.kind = e.target.value; dirty(); } }, [
        el('option', { value: 'ledger', text: '기록장', selected: k.kind !== 'card' }), el('option', { value: 'card', text: '카드', selected: k.kind === 'card' })]);
      const row = el('div', { class: 'dmt-item' }, [
        el('input', { type: 'checkbox', checked: k.enabled !== false, title: '사용', onchange: (e) => { k.enabled = e.target.checked; dirty(); } }),
        el('b', { text: v.tag || '(태그 없음)' }), kind,
        el('span', { class: 'dmt-muted dmt-grow', text: k.source === 'link' ? `보관함: ${libJsx(k.jsxId)?.name || '없음!'}` : `직접 · ${k.code.length}자` }),
        btn(open ? '접기' : '펼치기', () => { openItem = open ? '' : `k${i}`; render(); }),
        btn('↑', () => move(d.components, i, -1)), btn('↓', () => move(d.components, i, 1)),
        btn('빼기', () => { d.components.splice(i, 1); openItem = ''; render(); }),
      ]);
      box.append(row);
      if (!open) return;
      const det = el('div', { class: 'dmt-sec' });
      const src = el('select', { onchange: (e) => {
        const val = e.target.value;
        if (val === 'inline') { if (k.source === 'link') { const j = libJsx(k.jsxId); k.code = j?.code || ''; k.tag = j?.tag || k.tag; } k.source = 'inline'; k.jsxId = ''; }
        else { k.source = 'link'; k.jsxId = val; }
        render();
      } }, [el('option', { value: 'inline', text: '묶음 안에 직접 붙여 넣기', selected: k.source !== 'link' }),
        ...(data.jsxList || []).map((j) => el('option', { value: j.id, text: `보관함: ${j.name} <${j.tag}>`, selected: k.source === 'link' && k.jsxId === j.id }))]);
      det.append(el('div', { class: 'dmt-label', text: 'JSX' }), src);
      const fline = el('textarea', { class: 'dmt-short', value: k.formatLine || '', placeholder: `비워 두면 코드에서 자동: ${v.auto}`, oninput: (e) => { k.formatLine = e.target.value; dirty(); } });
      if (k.source !== 'link') {
        const tag = el('input', { type: 'text', value: k.tag, placeholder: '태그 이름 (코드의 함수 이름)', oninput: (e) => { k.tag = e.target.value.trim(); dirty(); } });
        const code = el('textarea', { class: 'dmt-code', value: k.code, placeholder: 'function 태그이름(props = {}) { … } 를 그대로 붙여 넣기', oninput: (e) => {
          k.code = e.target.value;
          if (!k.tag) { k.tag = fnName(k.code); tag.value = k.tag; }
          fline.placeholder = `비워 두면 코드에서 자동: ${compView(k).auto}`;
          dirty();
        } });
        det.append(el('div', { class: 'dmt-label', text: '태그 이름 (영문)' }), tag, el('div', { class: 'dmt-label', text: '코드' }), code);
      } else det.append(el('div', { class: 'dmt-muted', text: '보관함의 코드를 씁니다. 보관함에서 고치면 이 묶음에도 바로 반영됩니다.' }));
      const pv = previewBox(() => [compView(k)]);
      const libEx = k.source === 'link' ? libJsx(k.jsxId)?.examples || '' : '';
      det.append(
        el('div', { class: 'dmt-label', text: '형식 줄 (프롬프트에 들어감)' }), fline,
        el('div', { class: 'dmt-row' }, [btn('자동으로 되돌리기', () => { k.formatLine = ''; fline.value = ''; dirty(); })]),
        el('div', { class: 'dmt-label', text: '예시 호출 (미리 보기용 · 프롬프트에 안 들어감)' }),
        el('textarea', { class: 'dmt-short', value: k.examples || '', placeholder: libEx ? '비워 두면 보관함의 예시를 씁니다.' : `<${v.tag || '태그'} …>…</${v.tag || '태그'}> 를 여러 개 적어도 됩니다. 설명 글이 섞여도 태그만 골라 그립니다.`, oninput: (e) => { k.examples = e.target.value; dirty(); } }),
        el('div', { class: 'dmt-row' }, [btn('미리 보기', pv.run)]),
        pv.box,
      );
      box.append(det);
    });
    box.append(el('div', { class: 'dmt-row' }, [
      btn('컴포넌트 추가 (직접)', () => { d.components.push({ tag: '', kind: 'card', source: 'inline', code: '', jsxId: '', formatLine: '', examples: '', enabled: true }); openItem = `k${d.components.length - 1}`; render(); }),
      ...((data.jsxList || []).length ? [btn('보관함에서 연결', () => { const j = data.jsxList[0]; d.components.push({ tag: j.tag, kind: 'card', source: 'link', code: '', jsxId: j.id, formatLine: '', examples: '', enabled: true }); openItem = `k${d.components.length - 1}`; render(); })] : []),
    ]));

    // 지침
    box.append(el('div', { class: 'dmt-label', text: `지침 ${d.guides.length} (사용 체크한 것만, 순서대로 들어감)` }));
    d.guides.forEach((g, i) => {
      const open = openItem === `g${i}`;
      box.append(el('div', { class: 'dmt-item' }, [
        el('input', { type: 'checkbox', checked: g.enabled !== false, title: '사용', onchange: (e) => { g.enabled = e.target.checked; dirty(); } }),
        el('input', { type: 'text', value: g.name, class: 'dmt-grow', placeholder: '지침 이름', oninput: (e) => { g.name = e.target.value; dirty(); } }),
        el('span', { class: 'dmt-muted', text: `${g.text.length}자` }),
        btn(open ? '접기' : '펼치기', () => { openItem = open ? '' : `g${i}`; render(); }),
        btn('↑', () => move(d.guides, i, -1)), btn('↓', () => move(d.guides, i, 1)),
        btn('파일로', () => download(`${safeFile(g.name || '지침')}.md`, g.text, 'text/markdown')),
        btn('빼기', () => { d.guides.splice(i, 1); openItem = ''; render(); }),
      ]));
      if (open) box.append(el('textarea', { value: g.text, placeholder: '칸마다 무엇을 어떻게 쓰는지. 영문 권장, 값은 한국어.', oninput: (e) => { g.text = e.target.value; dirty(); } }));
    });
    const others = (data.sets || []).filter((s) => s.id !== d.id).flatMap((s) => s.guides.map((g) => ({ s, g })));
    const copySel = others.length ? el('select', { onchange: (e) => {
      const o = others[Number(e.target.value)];
      if (o) { d.guides.push({ name: o.g.name, text: o.g.text, enabled: true }); openItem = ''; render(); }
    } }, [el('option', { value: '', text: '다른 묶음의 지침 복사…', selected: true }), ...others.map((o, i) => el('option', { value: String(i), text: `${o.s.name} · ${o.g.name}` }))]) : null;
    box.append(el('div', { class: 'dmt-row' }, [
      btn('지침 추가', () => { d.guides.push({ name: '', text: '', enabled: true }); openItem = `g${d.guides.length - 1}`; render(); }),
      btn('파일에서 불러오기', async () => {
        try {
          const f = await pickText(['.md', '.txt', 'text/plain', 'text/markdown']);
          if (f) { d.guides.push({ name: f.name.replace(/\.[^.]+$/, ''), text: f.text, enabled: true }); openItem = `g${d.guides.length - 1}`; }
        } catch (e) { status = { text: `불러오지 못했습니다: ${e?.message || e}`, error: true }; }
        render();
      }),
      copySel,
    ]));

    // 상태 읽기: 시간·장소·인물을 어디서 읽을지. 다른 확장(폰 확장 등)이 채팅 메타데이터로 읽는다.
    {
      const ledgers = d.components.filter((k) => k.kind !== 'card').map((k) => compView(k).tag).filter((t) => TAG_NAME_RE.test(t));
      const r = d.read || {};
      const sb = el('div', { style: 'margin-top:12px;padding-top:8px;border-top:1px solid rgba(127,127,127,.25)' }, [el('div', { class: 'dmt-label', text: '상태 읽기 (선택)' }),
        el('div', { class: 'dmt-muted', text: '응답에서 지금 시간·장소·만난 인물을 읽어 채팅에 적어 둡니다. 다른 확장(폰 확장 등)이 이 값으로 시계와 인물을 맞출 수 있습니다. 프롬프트에는 들어가지 않습니다.' })]);
      const update = (patch) => { d.read = { ...(d.read || {}), ...patch }; dirty(); };
      const tagSel = el('select', { onchange: (e) => update({ tag: e.target.value }) },
        [el('option', { value: '', text: '(기록장 고르기)' }), ...ledgers.map((t) => el('option', { value: t, text: t }))]);
      tagSel.value = ledgers.includes(r.tag) ? r.tag : '';
      sb.append(el('div', { class: 'dmt-row' }, [el('span', { class: 'dmt-muted', text: '칸을 읽을 기록장' }), tagSel]));
      const row = (key, label, kinds, ph) => {
        const cur = r[key] || { from: '', key: '' };
        const input = el('input', { type: 'text', value: cur.key || '', placeholder: ph[cur.from] || '', style: 'flex:1;min-width:120px', oninput: (e) => update({ [key]: { from: sel.value, key: e.target.value } }) });
        const sel = el('select', { onchange: (e) => { input.placeholder = ph[e.target.value] || ''; input.disabled = !e.target.value; update({ [key]: e.target.value ? { from: e.target.value, key: input.value } : null }); } },
          [el('option', { value: '', text: '안 읽음' }), ...kinds.map(([v, t]) => el('option', { value: v, text: t }))]);
        sel.value = cur.from || '';
        input.disabled = !sel.value;
        sb.append(el('div', { class: 'dmt-row' }, [el('span', { style: 'width:64px', text: label }), sel, input]));
      };
      const both = [['hud', '본문 HUD 표시'], ['attr', '기록장 칸']];
      row('time', '시간', both, { hud: '표시 기호, 여러 개면 띄어서 (예: 📅 🕒)', attr: '칸 이름 (예: now)' });
      row('place', '장소', both, { hud: '표시 기호 (예: 📍)', attr: '칸 이름 (예: place)' });
      row('cast', '인물', [['attr', '기록장 칸']], { attr: '칸 이름 (예: relations) · | 로 나눈 항목의 ; 앞 첫 칸이 이름' });
      sb.append(el('div', { class: 'dmt-muted', text: 'HUD는 응답 본문(태그 밖)에서 기호 뒤의 글을 ｜ 또는 줄 끝까지 읽습니다. 못 찾은 값은 앞 응답 것을 잇고, 기록장 칸을 일부러 비우면 비웁니다.' }));
      box.append(sb);
    }
    const setPv = previewBox(() => d.components.filter((k) => k.enabled !== false).map((k) => compView(k)), '「묶음 미리 보기」는 사용 중인 컴포넌트를 모두 예시 호출로 그립니다(저장 전 내용 기준).');
    box.append(el('div', { class: 'dmt-row' }, [btn('묶음 미리 보기', setPv.run)]), setPv.box);
    box.append(el('div', { class: 'dmt-row' }, [saveBtn, btn('닫기', async () => {
      if (!(await leaveSetDraft())) return;
      setDraft = null; cmpPreviewOff?.(); cmpPreviewOff = null; render();
    })]));
    dirty();
    return box;
  }

  // JSX 보관함 --------------------------------------------------------------------
  function renderLibrary() {
    const list = data.jsxList || [];
    const sec = el('div', { style: 'display:flex;flex-direction:column;gap:6px' }, [
      el('div', { class: 'dmt-muted', text: '여러 묶음이 함께 쓰는 JSX를 따로 둡니다. 여기서 고치면 연결된 묶음 모두에 반영됩니다.' })]);
    for (const j of list) {
      sec.append(el('div', { class: 'dmt-item' }, [
        el('b', { text: j.name }), el('span', { class: 'dmt-muted dmt-grow', text: `<${j.tag}> · ${j.code.length}자 · ${j.usedBy.length ? `쓰는 묶음: ${j.usedBy.join(', ')}` : '쓰는 묶음 없음'}` }),
        btn('고치기', () => { jsxDraft = clone(j); jsxOrig = JSON.stringify(jsxDraft); render(); }),
        btn('지우기', async () => {
          if (!(await confirmBox(`「${j.name}」 지우기`, '보관함에서 지웁니다. 되돌릴 수 없습니다.'))) return;
          const r = await call('deleteJsx', { id: j.id });
          if (done(r, `「${j.name}」을 지웠습니다.`)) Object.assign(data, { sets: r.sets, jsxList: r.jsxList });
          render();
        }),
      ]));
    }
    if (!jsxDraft) sec.append(el('div', { class: 'dmt-row' }, [btn('새 JSX', () => { jsxDraft = { name: '', tag: '', code: '', examples: '' }; jsxOrig = JSON.stringify(jsxDraft); render(); })]));
    else {
      const d = jsxDraft;
      const saveBtn = btn('저장', async () => {
        const r = await call('saveJsx', { jsx: d });
        if (done(r, `「${r.jsx?.name}」을 보관함에 저장했습니다.`)) { Object.assign(data, { sets: r.sets, jsxList: r.jsxList }); jsxDraft = null; await refreshComponents(); }
        render();
      }, { primary: true });
      const dirty = () => { saveBtn.disabled = JSON.stringify(d) === jsxOrig; };
      const tag = el('input', { type: 'text', value: d.tag, placeholder: '태그 이름 (코드의 함수 이름)', oninput: (e) => { d.tag = e.target.value.trim(); dirty(); } });
      const name = el('input', { type: 'text', value: d.name, placeholder: '보관함 이름 (예: StatusPanel v2, 비우면 태그 이름)', oninput: (e) => { d.name = e.target.value; dirty(); } });
      const pv = previewBox(() => [{ tag: d.tag, code: d.code, formatLine: '', examples: d.examples || '' }]);
      sec.append(el('div', { class: 'dmt-sec' }, [
        el('div', { class: 'dmt-warn', text: '직접 쓰거나 믿는 코드만 넣으세요. JSX는 앱 화면 안에서 이 확장의 권한으로 실행됩니다.' }),
        el('div', { class: 'dmt-label', text: '이름' }), name,
        el('div', { class: 'dmt-label', text: '태그 이름 (영문)' }), tag,
        el('div', { class: 'dmt-label', text: '코드' }),
        el('textarea', { class: 'dmt-code', value: d.code, placeholder: 'function 태그이름(props = {}) { … }', oninput: (e) => { d.code = e.target.value; if (!d.tag) { d.tag = fnName(d.code); tag.value = d.tag; } dirty(); } }),
        el('div', { class: 'dmt-label', text: '예시 호출 (미리 보기용 · 프롬프트에 안 들어감)' }),
        el('textarea', { class: 'dmt-short', value: d.examples || '', placeholder: '이 JSX를 연결한 묶음이 따로 예시를 안 적으면 이 예시를 씁니다.', oninput: (e) => { d.examples = e.target.value; dirty(); } }),
        el('div', { class: 'dmt-row' }, [saveBtn, btn('미리 보기', pv.run), btn('닫기', async () => {
          if (JSON.stringify(d) !== jsxOrig && !(await confirmBox('고친 내용 버리기', '저장하지 않은 내용이 있습니다. 버리고 닫을까요?'))) return;
          jsxDraft = null; cmpPreviewOff?.(); cmpPreviewOff = null; render();
        })]),
        pv.box,
      ]));
      dirty();
    }
    root.append(fold('lib-jsx', `JSX 보관함 (${list.length})`, jsxDraft ? '고치는 중' : '여러 묶음이 함께 쓰는 JSX', [sec], { force: !!jsxDraft }));
  }

  function renderFiles() {
    const files = data.files || [];
    const sec = el('div', { style: 'display:flex;flex-direction:column;gap:6px' }, [
      el('div', { class: 'dmt-muted', text: '이미지·JSON 등. 컴포넌트에서 asset("이름")은 주소, data("이름")은 JSON 내용을 돌려줍니다. 프롬프트에는 들어가지 않습니다. 파일마다 4MB까지.' })]);
    for (const f of files) {
      sec.append(el('div', { class: 'dmt-item' }, [
        el('b', { text: f.name }), el('span', { class: 'dmt-muted dmt-grow', text: `${f.mime || '?'} · ${fmtSize(f.size)}` }),
        btn('지우기', async () => {
          const r = await call('fileDelete', { name: f.name });
          if (done(r, `「${f.name}」를 지웠습니다.`)) { fileCache.delete(f.name); await refreshComponents(); }
          render();
        }),
      ]));
    }
    sec.append(el('div', { class: 'dmt-row' }, [btn('파일 올리기', async () => {
      let picked = [];
      try {
        if (typeof ctx.uploads?.pickFile === 'function') picked = await ctx.uploads.pickFile({ multiple: true, maxSizeBytes: 4 * 1024 * 1024 });
      } catch (e) { status = { text: `파일을 고르지 못했습니다: ${e?.message || e}`, error: true }; render(); return; }
      for (const f of picked || []) {
        const r = await call('fileUpload', { name: f.name, mime: f.mimeType, b64: bytesToB64(f.bytes) });
        done(r, `「${f.name}」를 올렸습니다.`);
        fileCache.delete(f.name);
      }
      await refreshComponents();
      render();
    })]));
    root.append(fold('lib-files', `첨부 파일 (${files.length})`, '이미지·JSON', [sec]));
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

  // 컴포넌트 ------------------------------------------------------------------
  let components = [];      // 그릴 컴포넌트(모든 묶음을 펼친 것) { id, tag, code, updatedAt, setId }
  let files = [];
  const tagOffs = new Map(); // 태그 이름(소문자) → 등록 해제 함수
  const cmpSlots = new Map(); // key → { comp, fullMatch, content }
  const compiled = new Map(); // `${id}:${updatedAt}` → { Component } | { error }
  const fileCache = new Map(); // 이름 → Promise<{ url, json }>
  const mounted = new Map();   // span → 지우는 함수
  let runtimeP = null;
  const runtime = () => {
    if (!runtimeP) {
      runtimeP = typeof ctx.assets?.loadModule === 'function'
        ? ctx.assets.loadModule(RUNTIME_PATH)
        : Promise.reject(new Error('이 루미버스는 확장 파일 불러오기(frontend-assets-v1)를 지원하지 않습니다.'));
      runtimeP.catch(() => { runtimeP = null; });
    }
    return runtimeP;
  };

  const loadFile = (name) => {
    if (!fileCache.has(name)) {
      fileCache.set(name, call('fileGet', { name }).then((r) => {
        if (!r.ok) throw new Error(r.error);
        const bytes = b64ToBytes(r.b64);
        const url = URL.createObjectURL(new Blob([bytes], { type: r.mime || 'application/octet-stream' }));
        let json;
        if (/json/i.test(r.mime) || /\.json$/i.test(r.name)) { try { json = JSON.parse(new TextDecoder().decode(bytes)); } catch {} }
        return { url, json };
      }));
    }
    return fileCache.get(name);
  };
  const filesReady = new Map(); // 이름 → { url, json } (불러온 것만)
  const preloadFiles = async () => {
    await Promise.all(files.map(async (f) => {
      if (filesReady.has(f.name)) return;
      try { filesReady.set(f.name, await loadFile(f.name)); } catch {}
    }));
  };

  const sendMessage = async (text) => {
    const c = ctx.composer;
    if (!c || typeof c.setText !== 'function') throw new Error('입력창 API(composer-v1)를 쓸 수 없습니다.');
    c.setText(String(text ?? ''));
    try {
      if (typeof c.send !== 'function') throw new Error('보내기 API가 없습니다');
      await c.send();
    } catch (e) {
      throw new Error(`입력창에 넣었습니다. 보내기를 직접 눌러 주세요 (${e?.code || e?.message || e})`);
    }
  };

  async function compileComp(comp) {
    const k = `${comp.id || comp.tag}:${comp.updatedAt}`;
    if (!compiled.has(k)) {
      const rt = await runtime();
      try {
        const { make } = rt.compile(comp.code, comp.tag);
        const Component = make({
          sendMessage: (t) => { sendMessage(t).catch((e) => { status = { text: `보내지 못했습니다: ${e?.message || e}`, error: true }; render(); }); },
          asset: (name) => filesReady.get(name)?.url || '',
          data: (name) => filesReady.get(name)?.json,
        });
        if (typeof Component !== 'function') throw new Error(`코드 안에 ${comp.tag} 함수가 없습니다.`);
        compiled.set(k, { Component });
      } catch (e) { compiled.set(k, { error: e }); }
    }
    return { rt: await runtime(), entry: compiled.get(k) };
  }

  async function renderInto(shadow, comp, props, content) {
    await preloadFiles();
    const { rt, entry } = await compileComp(comp);
    if (entry.error) {
      shadow.replaceChildren(el('div', { style: 'padding:8px 10px;border:1px solid #d9534f;border-radius:8px;color:#d9534f;font:12px/1.5 system-ui', text: `「${comp.tag}」 컴포넌트 오류: ${entry.error?.message || entry.error}` }));
      return () => {};
    }
    return rt.mount(shadow, { Component: entry.Component, props: { ...props, children: content } });
  }

  // 묶음 목록 → 그릴 목록. 태그가 겹치면 이 채팅에서 켠 묶음 것을 먼저 쓴다.
  function applySets(sets) {
    components = sets.flatMap((x) => x.components.filter((k) => !k.broken && TAG_NAME_RE.test(k.tag))
      .map((k) => ({ id: `${x.id}:${k.id}`, tag: k.tag, code: k.code, updatedAt: k.updatedAt, setId: x.id })));
    syncTagInterceptors();
  }
  const pickComp = (t) => {
    const all = components.filter((x) => x.tag.toLowerCase() === t);
    const order = data?.chatSets || [];
    const rank = (x) => { const i = order.indexOf(x.setId); return i < 0 ? 1e6 : i; };
    return all.sort((a, b) => rank(a) - rank(b))[0];
  };

  function syncTagInterceptors() {
    const want = new Map(components.map((c) => [c.tag.toLowerCase(), c]));
    for (const [t, off] of tagOffs) if (!want.has(t)) { try { off(); } catch {} tagOffs.delete(t); }
    for (const [t, c] of want) {
      if (tagOffs.has(t)) continue;
      const off = ctx.messages.registerTagInterceptor({
        tagName: c.tag,
        removeFromMessage: true,
        displaySlot: (p) => {
          if (!p.chatId || !p.messageId) return null;
          const comp = pickComp(t);
          if (!comp) return null;
          const key = `${CMP_PREFIX}${keyHash(`${comp.id}|${comp.updatedAt}|${p.messageId}|${p.displaySwipeIndex}|${p.fullMatch}`)}`;
          cmpSlots.set(key, { comp, fullMatch: p.fullMatch, content: p.content });
          return { key, aspectRatio: 4 };
        },
      }, () => {});
      tagOffs.set(t, off);
    }
  }

  async function refreshComponents() {
    const r = await call('components');
    if (!r.ok) return;
    files = r.files || [];
    for (const name of [...filesReady.keys()]) if (!files.some((f) => f.name === name)) filesReady.delete(name);
    if (data) { data.sets = r.sets; data.files = files; }
    applySets(r.sets || []);
  }

  async function mountCmp(span) {
    const key = span.getAttribute('data-spindle-tag-display-key');
    const info = cmpSlots.get(key);
    if (!info) return;
    const shadow = span.shadowRoot ?? span.attachShadow({ mode: 'open' });
    if (shadow.__dmtKey === key) return;
    shadow.__dmtKey = key;
    // 표시 칸은 비율이 고정이라, 내용 높이를 따르도록 푼다(원문 속성이 그대로면 앱이 되돌리지 않음).
    span.style.aspectRatio = 'auto';
    span.style.height = 'auto';
    mounted.get(span)?.();
    shadow.replaceChildren();
    const props = parseTag(info.fullMatch, info.comp.tag) || {};
    try {
      const off = await renderInto(shadow, info.comp, props, info.content);
      if (shadow.__dmtKey === key) mounted.set(span, off); else off();
    } catch (e) {
      shadow.replaceChildren(el('div', { style: 'padding:8px 10px;border:1px solid #d9534f;border-radius:8px;color:#d9534f;font:12px/1.5 system-ui', text: `「${info.comp.tag}」를 그리지 못했습니다: ${e?.message || e}` }));
    }
  }

  const scan = () => {
    for (const span of document.querySelectorAll(`span[data-spindle-tag-display][data-spindle-tag-display-key^="${KEY_PREFIX}"]`)) {
      if (span.shadowRoot?.__dmtKey === span.getAttribute('data-spindle-tag-display-key')) continue;
      mount(span).catch(() => {});
    }
    for (const span of document.querySelectorAll(`span[data-spindle-tag-display][data-spindle-tag-display-key^="${CMP_PREFIX}"]`)) {
      if (span.shadowRoot?.__dmtKey === span.getAttribute('data-spindle-tag-display-key')) continue;
      mountCmp(span).catch(() => {});
    }
    // 화면에서 사라진 컴포넌트는 React를 내린다.
    for (const [span, off] of mounted) if (!span.isConnected) { try { off(); } catch {} mounted.delete(span); }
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
  refreshComponents().then(scan).catch(() => {});

  return () => {
    observer.disconnect();
    offTag?.(); offBackend?.(); offSwitch?.(); offGen?.();
    for (const off of tagOffs.values()) { try { off(); } catch {} }
    for (const off of mounted.values()) { try { off(); } catch {} }
    cmpPreviewOff?.();
    for (const p of fileCache.values()) p.then((f) => URL.revokeObjectURL(f.url)).catch(() => {});
    removeStyle?.();
  };
}
