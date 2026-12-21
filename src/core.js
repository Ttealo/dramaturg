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

// ── 사칭 방지: 사용자 캐릭터의 영역을 응답 직전에 다시 못 박는다 ──────────────────
// 인터셉터 뒤에는 매크로가 풀리지 않으므로 {{user}} 대신 「사용자 턴을 쓰는 인물」로 가리킨다.
export const AGENCY_PROMPT = `<user_agency>
[U] = the user's character, the one written in the user turns. Only the user writes [U]. You run every other character, the world, events and outcomes.
[U] domain = dialogue + thoughts + emotions + intentions + judgments + decisions + voluntary actions + time skips
allowed_on_U = physical results of actions and events + involuntary bodily reflexes (flinch, sharp breath, trembling, coughing)
- You may use anything stated in or directly implied by [U]'s latest input, including the mood it shows.
- Do not describe how something feels to [U] (pain, warmth, fear, attraction) unless the input states it, a sexual scene is in progress, or an established in-story effect is pressing on [U]. Even then, show the pressure, never [U]'s response to it.
- NEVER write [U]'s dialogue, thoughts, decisions, or voluntary actions that the input does not support.
- Do not extend [U]'s declared action beyond its natural completion. Stop where [U] can react.
- Characters may read [U] from visible cues in their own words. Their reading can be wrong and never becomes fact.
</user_agency>`;
