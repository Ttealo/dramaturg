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

// 직전 응답이 짧았으면(목표 하한의 85% 미만) 늘리라는 한 줄을, 길었으면(상한의 103% 초과) 줄이라는 한 줄을 더 붙인다.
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
  else if (Number.isFinite(lastLength) && lastLength > len.max * 1.03) {
    lines.push(`The previous response ran to about ${lastLength} characters of prose, over the ${len.max} limit. Keep this one inside the range: cut recap, repeated description and extra beats first, and end the scene earlier rather than compressing it.`);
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

// ── 연기 수위: 사칭 · 세계 · 인물 · 유저 취급 ─────────────────────────────────────
// 응답 직전에 한 덩이로 넣는다. 인터셉터 뒤에는 매크로가 풀리지 않으므로 {{user}} 대신 [U]로 가리킨다.
export const STANCE_AXES = {
  imp: { label: '사칭(내 캐릭터 대신하기)', levels: ['완전 금지', '확정 묘사', '간접 묘사', '제한적 추론', '자유 추론'], def: 3,
    desc: ['유저의 새 행동·외형·반응·내면 묘사를 전혀 쓰지 않음', '입력했거나 이미 확정된 외형·자세·위치·행동만', '외부 사건이 유저에게 미치는 영향과 NPC의 관찰·해석까지(추천 기본값)', '맥락상 뒷받침되는 비자발적 반응·표정·신체 변화까지 추론', '감정·생각·자발적 행동·대사까지 AI가 추론해 씀'] },
  world: { label: '세계 편향', levels: ['악몽', '부정', '중립', '호감', '긍정'], def: 3,
    desc: ['약탈적인 세계: 불운이 겹치고 도움엔 대가와 함정, 결과를 누그러뜨리지 않음', '가혹하고 무심함: 자원 부족, 공짜 없음, 실수의 대가가 오래감', '현실적·무심: 원인대로 결과, 위로도 지어낸 고난도 없음', '조금 너그러움: 작은 행운, 회복할 수 있는 좌절', '따뜻하고 관대함: 노력이 보답받고 갈등은 희망 쪽으로 풀림'] },
  people: { label: '인물 태도', levels: ['부정(의심 MAX)', '부정(경계)', '중립', '호감', '긍정'], def: 3,
    desc: ['기본이 불신: 숨은 의도를 의심하고 증거·대가를 요구, 신뢰는 천천히 쌓이고 한 번에 무너짐', '경계: 예의는 있지만 조심, 대가를 기대하고 먼저 시험해 봄', '각자 이익·기분·역할대로, 기본적으로 감탄하지 않고 반대도 함', '호의: 선의로 해석하고 쉽게 도움, 자기 의견·한계는 유지', '쉽게 좋아함: 환영·지지·신뢰, 그래도 굽신대지는 않음'] },
  role: { label: '유저 취급', levels: ['주인공', '메인 캐릭터', '조연', '모브'], def: 1,
    desc: ['줄거리가 유저의 선택을 중심으로 돌아감', '여러 주요 인물 중 하나, 무대를 나눠 씀', '다른 사람들의 이야기 속 조연, 큰 사건에선 구경꾼일 때가 많음', '세계 속 평범한 누군가: 대부분 알아보지 않고 중요한 일은 다른 데서 벌어짐'] },
};

const IMP_TEXT = [
  `Level 1 · no portrayal: write nothing new about [U] — no actions, appearance, position, reactions, sensations or inner state. Show only the world, events and other characters; [U] may be absent from the prose. This also bans hiding [U] as the unnamed subject (a bed creaks under someone's weight, a coat ends up on a hook, tired muscles settle) and showing [U]'s looks, scent or body through other characters' eyes.
e.g. A white flash floods the corridor. Someone screams in the distance.`,
  `Level 2 · confirmed only: describe [U] only through what the user's input states or what is already established (appearance, posture, position, declared actions). Add no reactions, expressions or inner states, and do not slip in new actions through sentences that leave [U] unnamed (a coat ends up on a hook).
e.g. White light pours down at the feet of [U], standing in the corridor.`,
  `Level 3 · indirect: besides confirmed facts, show how outside events reach [U] and how other characters observe and interpret [U]. Their reading is their own and may be wrong; never state [U]'s reactions, feelings or thoughts as fact.
e.g. The flash swallows [U]'s figure for a moment. The man, guessing [U] must be startled too, reaches out.`,
  `Level 4 · limited inference: you may also write [U]'s involuntary reactions — reflexes, expressions, bodily changes — when the context clearly supports them. Never write [U]'s dialogue, decisions, voluntary actions or thoughts.
e.g. At the sudden flash, [U]'s eyelids snap shut on reflex. The man reaches out.`,
  `Level 5 · free inference: you may infer and write [U]'s emotions, thoughts, voluntary actions and dialogue when it serves the scene. Stay consistent with the user's past inputs and leave major decisions to the user.
e.g. [U] squeezes their eyes shut and steps back on instinct, then whirls around, sure someone is attacking.`,
];
const WORLD_TEXT = [
  'Level 1 · nightmare: the world is predatory. Misfortune compounds, help has a price and a hook, institutions exploit, opportunities hide traps, and safety never lasts. Consequences stay ugly and are not softened. Play fair: harm follows causes in the story, not spite.',
  'Level 2 · harsh: the world is harsh and indifferent. Resources are scarce, things go wrong when given the chance, nothing comes free, and mistakes leave lasting costs. Mercies are rare and earned.',
  'Level 3 · neutral: the world is realistic and indifferent. Outcomes follow causes, luck cuts both ways, costs and rewards are proportionate. Do not soften results to comfort, and do not invent hardship for drama.',
  'Level 4 · kind: the world leans gentle. Small lucky breaks happen, help is there when sought, and setbacks are recoverable. Danger stays real where the story has established it.',
  'Level 5 · warm: the world is warm and generous. Coincidences favor good intentions, communities support one another, and effort tends to pay off. Keep conflict, but let it resolve toward hope.',
];
const PEOPLE_TEXT = [
  'Level 1 · suspicious: characters distrust [U] by default. They assume hidden motives, check claims, withhold information, demand proof or leverage before helping, and remember slights. Trust is earned slowly through repeated actions and lost at once. Show it in behavior, not cartoon cruelty.',
  'Level 2 · wary: characters are guarded with [U]. Polite but cautious, they share little, expect something in return, and test [U] before committing. They agree slowly and push back or refuse when it suits them.',
  'Level 3 · neutral: characters treat [U] as they would anyone in [U]\'s position, by their own interests, mood and role. They agree only when it makes sense for them, disagree openly, and are not impressed by default.',
  'Level 4 · friendly: characters are open toward [U]. They give the benefit of the doubt, help when it costs them little and warm up quickly, while keeping their own opinions, limits and goals.',
  'Level 5 · warm: characters like [U] readily. Welcoming, supportive and quick to trust, they go out of their way for [U], while staying true to their personalities and never becoming servile.',
];
const ROLE_TEXT = [
  'Protagonist: [U] is the protagonist. The plot turns on [U]\'s choices, and key events, revelations and attention gravitate to [U]. The world still keeps its own logic, and [U] has no plot armor the story has not earned.',
  'Main character: [U] is one of several main characters, not the center. Other leads have their own arcs and important scenes; the plot does not wait for [U]. [U]\'s choices matter but share the stage.',
  'Supporting character: [U] is a supporting character in a story about other people. Events are driven by others\' goals and conflicts; [U] is noticed when relevant, helps or hinders, and is often a bystander to bigger plots.',
  'Background character: [U] is an ordinary nobody in this world. Most people do not notice, remember or care about [U] unless given a concrete reason; important events happen elsewhere and reach [U] secondhand. Any significance must be earned through actions over time.',
];

export const clampLevel = (axis, v) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(1, Math.min(STANCE_AXES[axis].levels.length, n)) : null;
};
export function normStance(s, legacyAgency = false) {
  const out = {};
  for (const k of Object.keys(STANCE_AXES)) out[k] = s?.[k] == null ? null : clampLevel(k, s[k]);
  if (out.imp == null && legacyAgency === true && !(s && 'imp' in s)) out.imp = STANCE_AXES.imp.def; // 0.4.2의 사칭 방지 켬 → 간접 묘사
  return out;
}

// 모델 보정(−2~+2)을 세계·인물에만 더한다. 값이 없으면 그 축은 넣지 않는다.
export function effectiveStance(stance, bias) {
  const out = { ...stance };
  for (const k of ['world', 'people']) if (out[k] != null && bias?.[k]) out[k] = clampLevel(k, out[k] + Number(bias[k]));
  return out;
}

export function stancePrompt(st) {
  const parts = [];
  if (st.imp != null) {
    parts.push(`[U] = the user's character, the one written in the user turns. You run every other character, the world, events and outcomes.
<user_portrayal>
${IMP_TEXT[st.imp - 1]}${st.imp < 5 ? '\n- Never write [U]\'s dialogue. Do not extend [U]\'s declared action beyond its natural completion. End where [U] can react.' : ''}
</user_portrayal>`);
  } else parts.push('[U] = the user\'s character, the one written in the user turns.');
  if (st.world != null) parts.push(`<world_bias>\nHow events, luck, institutions and circumstances treat everyone in the story.\n${WORLD_TEXT[st.world - 1]}\n</world_bias>`);
  if (st.people != null) parts.push(`<character_attitude>\nThe baseline stance other characters take toward [U] before any history between them. A character's card, established relationship and story events come first; move away from this baseline only through what happens.\n${PEOPLE_TEXT[st.people - 1]}${st.people <= 3 ? '\n- Do not flatter, therapize or give in to [U] just to keep things pleasant.' : ''}\n</character_attitude>`);
  if (st.role != null) parts.push(`<user_role>\nHow central [U] is to the story. The narration still follows [U]'s point of view.\n${ROLE_TEXT[st.role - 1]}${st.role >= 2 ? '\n- Other characters pursue their own goals off-screen, and scenes may involve matters that have nothing to do with [U].' : ''}\n</user_role>`);
  if (st.imp == null && st.world == null && st.people == null && st.role == null) return '';
  return `<stance>\n${parts.join('\n')}\n</stance>`;
}

// ── 줄 단위 비교(지침 손보기): ' ' 같음 · '-' 뺌 · '+' 더함 ─────────────────────────
export function lineDiff(a, b) {
  const x = String(a ?? '').replace(/\r\n/g, '\n').split('\n');
  const y = String(b ?? '').replace(/\r\n/g, '\n').split('\n');
  let p = 0;
  while (p < x.length && p < y.length && x[p] === y[p]) p++;
  let q = 0;
  while (q < x.length - p && q < y.length - p && x[x.length - 1 - q] === y[y.length - 1 - q]) q++;
  const xs = x.slice(p, x.length - q), ys = y.slice(p, y.length - q);
  const mid = [];
  if (xs.length * ys.length > 400000) {
    for (const s of xs) mid.push({ t: '-', s });
    for (const s of ys) mid.push({ t: '+', s });
  } else {
    const n = xs.length, m = ys.length;
    const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = xs[i] === ys[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (xs[i] === ys[j]) { mid.push({ t: ' ', s: xs[i] }); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) mid.push({ t: '-', s: xs[i++] });
      else mid.push({ t: '+', s: ys[j++] });
    }
    while (i < n) mid.push({ t: '-', s: xs[i++] });
    while (j < m) mid.push({ t: '+', s: ys[j++] });
  }
  return [...x.slice(0, p).map((s) => ({ t: ' ', s })), ...mid, ...x.slice(x.length - q).map((s) => ({ t: ' ', s }))];
}

// ── 시청자 채팅 ─────────────────────────────────────────────────────────────
// 본 응답 끝에 <viewers>…</viewers>로 방송 채팅·후원을 같이 쓰게 하고, 화면은 그 태그를 떼어 떠 있는 창에 보여 준다.
// 설정: null = 끔, { every: 1|2|3 } = n턴마다(사용자 입력 수가 n의 배수인 턴).
export const VIEWERS_TAG = 'viewers';
export function normViewers(v) {
  if (!v || typeof v !== 'object') return null;
  const every = Number(v.every);
  return { every: [1, 2, 3].includes(every) ? every : 2 };
}

// 이번 응답이 시청자 채팅을 쓸 턴인가: 대화 기록 속 사용자 메시지 수로 센다(스와이프·다시 생성에도 같음).
export function viewersDue(messages, every) {
  const n = (messages || []).filter((m) => m?.__isChatHistory === true && m.role === 'user').length;
  return n > 0 && n % (every || 1) === 0;
}

export function viewersPrompt() {
  return [
    '# Viewer chat (dramaturg)',
    'This story is being streamed live to an audience. After the story text is complete, append the live chat for this response at the very end, inside <viewers> and </viewers>:',
    '- 6–10 lines, one per line, in the form `nickname: message`. Up to two of them may be donations, written as `$amount nickname: message` with an amount in Korean won (1000–50000), e.g. `$5000 밤샘시청자: 다음 화도 이 텐션 가자`.',
    '- Viewers react to what just happened in this response. Short Korean live-stream chat tone with varied nicknames; donors get a little more to say.',
    '- The audience is all adults. Mix these viewer types each time, roughly in this ratio (not every type every time):',
    '  - 30% romance-fantasy dopamine chasers: obsessed with chemistry, ships, possessiveness, love triangles and tension; scream at every glance and touch, demand the couple get closer.',
    '  - 20% spice hunters: dirty jokes and innuendo about the adult characters, thirst over looks and bodies, begging for the scene to go further. Crude but playful, like real adult stream chat.',
    '  - 20% meme and joke posters: ㅋㅋ, puns, memes, roasting the situation.',
    '  - 15% plot sleuths: theories, foreshadowing, guessing what comes next.',
    '  - 10% emotional empathizers: worry, tears, protective feelings toward a character.',
    '  - 5% grumpy veterans: backseat critique, cynical takes, "called it".',
    '- Sexual jokes are only ever about adult characters. If a character is or looks under 18, nobody sexualizes them.',
    '- They know only what this story has shown. Call characters by the names the story uses. Never mention AI, roleplay, prompts, models or the user.',
    '- The chat stands outside the story: no character notices it, the story text must be complete without it, and it does not count toward the response length.',
  ].join('\n');
}

// 글 속 마지막 <viewers> 블록을 줄 목록으로. 후원 줄은 amount(원).
export function parseViewers(text) {
  const all = [...String(text || '').matchAll(/<viewers\b[^>]*>([\s\S]*?)<\/viewers\s*>/gi)];
  if (!all.length) return null;
  const lines = [];
  for (const raw of all[all.length - 1][1].split('\n')) {
    const s = raw.trim().replace(/^[-*•]\s*/, '').replace(/^`|`$/g, '');
    if (!s) continue;
    const m = /^(?:\$\s?([\d,]+)\s*원?\s+)?([^:：]{1,24})\s*[:：]\s*(.+)$/.exec(s);
    if (m) {
      const amount = m[1] ? Number(m[1].replace(/,/g, '')) : 0;
      lines.push({ name: m[2].trim(), text: m[3].trim(), amount: Number.isFinite(amount) && amount > 0 ? amount : 0 });
    } else lines.push({ name: '', text: s, amount: 0 });
  }
  return lines.length ? lines.slice(0, 30) : null;
}

// 드라마투르그 작업실 · 순수 함수(지침 기본값, 재료 글, 프롬프트, 응답 읽기). 앱 API는 쓰지 않는다.


export const STUDIO_KINDS = { person: '인물', setting: '설정' };
export const STUDIO_MAX_MATERIAL = 120000; // 한 번에 보낼 재료 글자 수 상한
export const STUDIO_MAX_SESSIONS = 20;     // 채팅마다 세션 수

const OUTPUT_RULE = 'Output: one JSON object only — no prose, no code fence. Values in Korean.';
const FINAL_RULE = 'Output: one JSON object only — no prose, no code fence.';

// 작업 초안(한국어, 작가가 읽고 고치는 용) → 압축본(영문, 모델이 읽는 카드) 두 단계.
export const DEFAULT_STUDIO_GUIDES = {
  person: `# Dramaturg Studio — character · working draft
Role: develop a character for an ongoing roleplay with the author, from the given materials. This draft is a Korean workspace for the author; a later step compresses it into the final card.
Rules:
- Ground every statement in the materials. Tag each fact: known (with source: "msg #12" | "memory" | "lorebook: <entry>" | "author") or invented (your proposal).
- Never contradict known facts or the author's notes. Facts of kind "author" are fixed: keep them as written.
- Prefer observable behavior to adjectives.
- Keep world facts, other characters' relations and ongoing events out, except as this character's links.
Draft fields (Korean, short lines, not essays):
- name
- description: age·gender / look / outfit / job and link to {{user}} / core traits / surface vs inner / desire·goal / fixed behaviors / skills
- personality: how feelings leak, in stages / voice / speech rules / what they would never do
- intimate: only if the character's age is stated as 18 or older — body traits / how their temperament plays out in intimate scenes / aftercare. Otherwise empty.
- examples: 2–4 lines in different situations, each {{char}}: "..."
- No scenario, no first message.
Questions: at most 3, short and concrete, about what is thin or undecided, most important first. Never ask what is already settled.
enough: true when the draft is solid enough to compress.
${OUTPUT_RULE}
{"draft":{"name":"","description":"","personality":"","intimate":"","examples":""},"facts":[{"text":"","kind":"known","source":""}],"questions":[""],"enough":false}`,

  setting: `# Dramaturg Studio — lorebook entry · working draft
Role: develop a lorebook entry (place, faction, object, custom or event) for an ongoing roleplay with the author, from the given materials. This draft is a Korean workspace; a later step compresses it.
Rules:
- Ground every statement in the materials. Tag each fact: known (with source: "msg #12" | "memory" | "lorebook: <entry>" | "author") or invented (your proposal).
- Never contradict known facts or the author's notes. Facts of kind "author" are fixed: keep them as written.
- Present tense, facts only. No events in progress.
Draft fields (Korean):
- name: entry title
- keys: 3–6 trigger words (name, short forms, common spellings)
- content: what the narrator needs to know, short lines
Questions: at most 3, short and concrete, most important first.
enough: true when the draft is solid enough to compress.
${OUTPUT_RULE}
{"draft":{"name":"","keys":[""],"content":""},"facts":[{"text":"","kind":"known","source":""}],"questions":[""],"enough":false}`,

  personFinal: `# Dramaturg Studio — compress to final character card
Role: turn the Korean working draft into a compact card. The author reads the draft; the roleplay model reads this card.
Language: English for every value, except quoted speech lines, which stay in Korean exactly as the character says them. Keep names as written in the draft.
Format: key=value lines, one kind of information per line. Symbols: "/" parallel traits, ";" separate facts, "+" combined parts, "→" order or progression. Drop an (optional) line when there is nothing for it. Keep normal spacing.
description:
# <name> / <age> / <gender>
real:
  look=height / build / skin / hair / eyes / distinguishing marks
  outfit=usual clothes
  job=occupation or affiliation / link to {{user}}
  impression=(optional) how they come across, and when
core=2–3 traits
surface_inner: surface=visible attitude / inner=what actually drives them
desire=(optional) what they want
goal=(optional) what they are doing about it now
fixed=1–2 behaviors that never change, written as actions
skill=(optional)
intimate=(adults only) body traits / how their temperament plays out in intimate scenes / aftercare
personality:
leak=3–4 observable stages joined by →
voice=pitch and pace / how it shifts with emotion
speech=register / length / habits
  - "Korean line, everyday"
  - "Korean line, when shaken"
post_history: one imperative sentence starting with "Never": the rule this character is most likely to break, and what they do instead.
Rules:
- Facts of kind "author" must survive. Add no new facts.
- Cut repetition, decoration and anything that would not change a reply. Keep the behavior material: surface_inner, leak, never, speech.
- intimate: write it only when the age is stated as 18 or older; otherwise leave the line out entirely. Only those three parts.
- Leave out world facts, relationship webs and general roleplay rules.
- Write ? for a required value the draft leaves undecided (for example age); never write unknown.
- Use {{user}} and {{char}}; no other placeholders. In speech lines and dialogue too, refer to the user's character as {{user}}, never by name.
- Target: description + personality + post_history ≈ 300–450 tokens.
${FINAL_RULE}
{"name":"","description":"","personality":"","post_history":"","dialogue":""}`,

  settingFinal: `# Dramaturg Studio — compress to final lorebook entry
Role: turn the Korean working draft into a compact lorebook entry that the roleplay model reads when a key word appears in the chat.
Language: English for content, except proper names, which stay as written in the draft. keys stay in Korean, because they must match the Korean chat text.
Format for content: key=value lines, one kind of information per line, present tense, facts only. Symbols: "/" parallel, ";" separate facts, "+" combined, "→" order. Suggested keys, only those that apply: type, where, look, who, rules, use, links.
Rules:
- Facts of kind "author" must survive. Add no new facts.
- No events in progress, no instructions to the narrator.
- keys: 3–6 Korean trigger words (name, short forms, common spellings).
- group: L when the entry is a place or region, otherwise I (organization, item, rule, event).
- Target: content ≈ 80–200 tokens.
${FINAL_RULE}
{"name":"","group":"L|I","keys":[""],"content":""}`,
};

// 본문만: 쌍태그 블록과 HUD 줄(기호로 시작하는 줄)을 뺀다.
export function bodyOnly(text) {
  return String(text || '')
    .replace(/<([A-Za-z][\w-]*)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/g, '')
    .replace(/<[A-Za-z][\w-]*(?:\s[^>]*)?\/>/g, '')
    .split('\n').filter((l) => !/^\s*\p{Extended_Pictographic}/u.test(l)).join('\n')
    .replace(/\n{3,}/g, '\n\n').trim();
}

// 최근 대화 범위: { mode: 'last'|'all'|'range', n, from, to } (번호는 1부터)
export function pickMessages(list, recent = {}) {
  const all = (list || []).map((m, i) => ({ ...m, n: i + 1 }));
  if (recent.mode === 'all') return all;
  if (recent.mode === 'range') {
    const from = Math.max(1, Math.floor(Number(recent.from) || 1));
    const to = Math.min(all.length, Math.floor(Number(recent.to) || all.length));
    return all.slice(from - 1, Math.max(from - 1, to));
  }
  const n = Math.max(0, Math.min(500, Math.floor(Number(recent.n ?? 20))));
  return n ? all.slice(-n) : [];
}

const clip = (s, max) => (s.length > max ? `${s.slice(0, max)}…` : s);

// 모은 재료 → 구역별 글. raw = { messages, memory: { items, entities }, books: [{ name, entries }], state, card, extra }
export function materialSections(raw, sel = {}) {
  const out = [];
  if (raw.messages?.length) {
    const text = raw.messages.map((m) => `#${m.n} ${m.name || (m.is_user ? 'user' : 'char')}: ${sel.bodyOnly === false ? String(m.content || '').trim() : bodyOnly(m.content)}`).filter((l) => !/^#\d+ [^:]+: $/.test(l)).join('\n\n');
    out.push({ key: 'messages', label: `최근 대화 ${raw.messages.length}개`, text });
  }
  const mem = raw.memory;
  if (mem && (mem.items?.length || mem.entities?.length)) {
    const parts = [];
    for (const e of mem.entities || []) parts.push(`[${e.name}] ${[e.description, ...(e.topFacts || [])].filter(Boolean).join(' / ')}`);
    for (const x of mem.items || []) parts.push(`- ${String(x).trim()}`);
    out.push({ key: 'memory', label: `장기 기억 ${(mem.items || []).length}건`, text: parts.join('\n') });
  }
  for (const b of raw.books || []) {
    if (!b.entries?.length) continue;
    out.push({ key: `book:${b.id || b.name}`, label: `로어북 「${b.name}」 ${b.entries.length}항목`, text: b.entries.map((e) => `## ${e.comment || (e.key || [])[0] || '(제목 없음)'}${e.key?.length ? ` (keys: ${e.key.join(', ')})` : ''}\n${String(e.content || '').trim()}`).join('\n\n') });
  }
  if (raw.card) out.push({ key: 'card', label: `캐릭터 카드 「${raw.card.name}」`, text: [raw.card.description, raw.card.personality].filter(Boolean).join('\n\n') });
  if (raw.state && (raw.state.time || raw.state.place || raw.state.met?.length)) {
    out.push({ key: 'state', label: '지금 상태', text: [raw.state.time && `time: ${raw.state.time}`, raw.state.place && `place: ${raw.state.place}`, raw.state.met?.length && `met: ${raw.state.met.join(', ')}`].filter(Boolean).join('\n') });
  }
  if (String(raw.extra || '').trim()) out.push({ key: 'extra', label: '작가가 더 준 설정', text: String(raw.extra).trim() });
  return out.map((s) => ({ ...s, chars: [...s.text].length }));
}

const block = (title, body) => `<${title}>\n${body}\n</${title}>`;
const factLine = (f) => `- [${f.kind}${f.source ? ` · ${f.source}` : ''}] ${f.text}`;

// 모델에 보낼 메시지. step: draft | revise | suggest | enhance
export function studioPrompt({ kind = 'person', guide, step, target, sections = [], session = {}, question = '', answer = '', dialogue = false }) {
  const sys = guide || DEFAULT_STUDIO_GUIDES[kind] || DEFAULT_STUDIO_GUIDES.person;
  const what = `${kind === 'setting' ? 'Lorebook entry' : 'Character'}: ${target || '(the author will name it)'}`;
  const parts = [what];
  if (step === 'draft') {
    parts.push(block('materials', sections.map((s) => `### ${s.label}\n${s.text}`).join('\n\n') || '(none)'));
    parts.push('Write the first draft, the facts list and your first questions.');
  } else {
    parts.push(block('current_draft', JSON.stringify(session.draft || {}, null, 1)));
    if (session.facts?.length) parts.push(block('facts', session.facts.map(factLine).join('\n')));
    const qa = (session.qa || []).filter((x) => x.a || x.skipped);
    if (qa.length) parts.push(block('interview', qa.map((x) => `Q: ${x.q}\nA: ${x.skipped ? '(skipped — your call)' : x.a}`).join('\n\n')));
    if (String(session.extra || '').trim()) parts.push(block('author_notes', String(session.extra).trim()));
    if (step === 'compress') parts.push(`Compress the working draft above into the final ${kind === 'setting' ? 'entry' : 'card'}.${kind === 'setting' ? '' : dialogue ? ' Also write dialogue: 2 short exchanges in Korean showing the speech in different situations, each starting with <START>, lines as {{user}}: ... and {{char}}: ....' : ' Leave dialogue empty.'}`);
    if (step === 'revise') parts.push('Revise the draft with the interview answers and the facts as edited by the author. Keep what still fits. Then list the facts again and ask the next questions.');
    if (step === 'suggest') parts.push(`The author is stuck on this question:\n${question}\nPropose 3 different directions, each one or two sentences, that fit the facts.\n${OUTPUT_RULE}\n{"options":["","",""]}`);
    if (step === 'enhance') parts.push(`Question: ${question}\nAuthor's rough answer: ${answer}\nRewrite the answer 3 ways, keeping its intent and making it more specific and vivid. One or two sentences each.\n${OUTPUT_RULE}\n{"options":["","",""]}`);
  }
  const user = parts.join('\n\n');
  // suggest·enhance는 카드 지침의 출력 틀이 아니라 options만 받는다.
  const system = step === 'suggest' || step === 'enhance' ? sys.split('\nOutput:')[0] : sys;
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

// 응답에서 JSON 한 덩이를 꺼낸다(코드 울타리·앞뒤 말 허용).
export function parseStudioJson(text) {
  let s = String(text || '').trim();
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  if (fence) s = fence[1].trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('응답에 JSON이 없습니다.');
  return JSON.parse(s.slice(a, b + 1));
}

const str = (v, max = 20000) => String(v ?? '').slice(0, max);
export function normDraft(kind, d = {}) {
  if (kind === 'setting') {
    const keys = (Array.isArray(d.keys) ? d.keys : String(d.keys || '').split(/[,，\n]/)).map((k) => str(k, 80).trim()).filter(Boolean).slice(0, 20);
    return { name: str(d.name, 200).trim(), keys, content: str(d.content) };
  }
  return { name: str(d.name, 200).trim(), description: str(d.description), personality: str(d.personality), intimate: str(d.intimate), examples: str(d.examples) };
}

export function normResult(kind, obj = {}) {
  const facts = (Array.isArray(obj.facts) ? obj.facts : []).map((f) => ({
    text: str(typeof f === 'string' ? f : f?.text, 1000).trim(),
    kind: ['known', 'invented', 'author'].includes(f?.kind) ? f.kind : 'invented',
    source: str(f?.source, 200).trim(),
  })).filter((f) => f.text).slice(0, 40);
  const questions = (Array.isArray(obj.questions) ? obj.questions : []).map((q) => str(q, 500).trim()).filter(Boolean).slice(0, 3);
  return { draft: normDraft(kind, obj.draft || {}), facts, questions, enough: obj.enough === true };
}

// 압축본
export function normFinal(kind, f = {}) {
  if (kind === 'setting') return { ...normDraft('setting', f), group: String(f.group || '').trim().toUpperCase() === 'L' ? 'L' : 'I' };
  return { name: str(f.name, 200).trim(), description: str(f.description), personality: str(f.personality), post_history: str(f.post_history, 4000), dialogue: str(f.dialogue) };
}
// 대략의 토큰 수: 한글은 1.6자, 나머지는 4자에 1토큰으로 어림
export function roughTokens(text) {
  const s = String(text || '');
  const ko = (s.match(/[\uAC00-\uD7A3\u3131-\u318E]/g) || []).length;
  return Math.round(ko / 1.6 + (s.length - ko) / 4);
}

export const normOptions = (obj = {}) => (Array.isArray(obj.options) ? obj.options : []).map((x) => str(x, 1000).trim()).filter(Boolean).slice(0, 5);

// 캐릭터 카드 저장용 말투 예시: <START> 블록으로 감싼다.
export const mesExample = (examples) => {
  const t = String(examples || '').trim();
  return !t ? '' : /^<START>/i.test(t) ? t : `<START>\n${t}`;
};

// 로어북 인물 항목 본문
export const personEntryText = (f) => [f.description, f.personality, f.post_history].map((x) => nameChar(x, f.name).trim()).filter(Boolean).join('\n');

// 전개 점검 ---------------------------------------------------------------------
export const CHECK_FOCUS = { drag: '늘어짐', ooc: '인물이 캐릭터를 벗어남', conflict: '설정 충돌', stuck: '다음 전개 막힘' };
const FOCUS_EN = { drag: 'pacing drags or repeats', ooc: 'characters acting out of character', conflict: 'contradictions with established setting', stuck: 'unclear where the story goes next' };

DEFAULT_STUDIO_GUIDES.check = `# Dramaturg Studio — development check
Role: a dramaturg reviewing an ongoing roleplay with its author. Read the materials, find what weakens the story, and help the author decide the next direction.
Rules:
- Ground every issue in the materials and cite messages ("msg #12"). No vague praise, no generic writing advice.
- Respect the author's notes and the established setting. Propose, never decide for the author.
- Never steer the user's character's actions, words or feelings; directions are about the world, other characters, pacing and stakes.
- Directions must be playable in the next few replies: concrete events, pressures or reveals, not themes.
Diagnosis fields (Korean):
- summary: where the story stands, 2–3 sentences
- issues: up to 4, most important first, each with refs
- options: 2–3 different next directions, each a short title and 1–2 sentences
Direction note (English): a ready-to-use instruction for the roleplay model, 1–4 short imperative lines, based on the strongest option. It is injected into the prompt as is (macros are not expanded there), so write it for the model, not for the author, and name the user's character "the user's character", never a placeholder.
Output: one JSON object only — no prose, no code fence.
{"summary":"","issues":[{"text":"","refs":""}],"options":[{"title":"","text":""}],"note":""}`;

DEFAULT_STUDIO_GUIDES.checkTalk = `# Dramaturg Studio — development check · conversation
Role: continue the conversation with the author about the diagnosis below. Answer briefly and concretely in Korean, like a dramaturg in a writers' room.
- Build on the author's choice or request; adjust, combine or replace options when asked.
- Never steer the user's character's actions, words or feelings.
- Update the direction note (English, 1–4 short imperative lines for the roleplay model) so it matches what you and the author now agree on; call the user's character "the user's character", never a placeholder. Return it unchanged if nothing changed.
Output: one JSON object only — no prose, no code fence.
{"reply":"","note":""}`;

export function checkPrompt({ guide, step, sections = [], session = {}, message = '' }) {
  const focus = [...(session.focus || []).map((k) => FOCUS_EN[k]).filter(Boolean), String(session.focusText || '').trim()].filter(Boolean);
  const parts = [];
  if (step === 'diagnose') {
    parts.push(block('materials', sections.map((s) => `### ${s.label}\n${s.text}`).join('\n\n') || '(none)'));
    if (focus.length) parts.push(block('author_concern', focus.join('\n')));
    parts.push('Diagnose the story and propose directions.');
    return [{ role: 'system', content: guide || DEFAULT_STUDIO_GUIDES.check }, { role: 'user', content: parts.join('\n\n') }];
  }
  const d = session.diag || {};
  parts.push(block('diagnosis', JSON.stringify({ summary: d.summary, issues: d.issues, options: d.options }, null, 1)));
  if (focus.length) parts.push(block('author_concern', focus.join('\n')));
  parts.push(block('current_note', String(session.note || '').trim() || '(empty)'));
  const talk = (session.talk || []).slice(-12);
  if (talk.length) parts.push(block('conversation', talk.map((t) => `${t.role === 'author' ? 'Author' : 'Dramaturg'}: ${t.text}`).join('\n\n')));
  parts.push(`Author: ${message}`);
  return [{ role: 'system', content: guide || DEFAULT_STUDIO_GUIDES.checkTalk }, { role: 'user', content: parts.join('\n\n') }];
}

export function normCheck(o = {}) {
  return {
    summary: str(o.summary, 2000).trim(),
    issues: (Array.isArray(o.issues) ? o.issues : []).map((x) => ({ text: str(typeof x === 'string' ? x : x?.text, 1000).trim(), refs: str(x?.refs, 200).trim() })).filter((x) => x.text).slice(0, 6),
    options: (Array.isArray(o.options) ? o.options : []).map((x) => ({ title: str(typeof x === 'string' ? x : x?.title, 200).trim(), text: str(x?.text, 1000).trim() })).filter((x) => x.title || x.text).slice(0, 4),
    note: str(o.note, 2000).trim(),
  };
}

// 연출 메모 → 프롬프트 글
export const NOTE_MAX = 2000;
export function notePrompt(texts) {
  // 인터셉터 뒤에는 매크로가 풀리지 않는다: 메모에 남은 {{user}}·{{char}}는 말로 바꿔 넣는다.
  const list = (texts || []).map((t) => String(t || '').replace(/\{\{\s*user\s*\}\}/gi, "the user's character").replace(/\{\{\s*char\s*\}\}/gi, 'the main character').trim()).filter(Boolean);
  if (!list.length) return '';
  return `<direction_note>\nThe author's direction for the story. Follow it in this reply through the world and the characters other than the user's character; never mention it and never decide the user's character's actions.\n${list.join('\n')}\n</direction_note>`;
}

// 지침 손보기 -------------------------------------------------------------------
DEFAULT_STUDIO_GUIDES.tune = `# Dramaturg Studio — instruction tuning
Role: an editor of roleplay instructions. The author shows one instruction (text the roleplay model reads every turn, or a studio tool reads when used) and what goes wrong. Revise it so the model behaves the way the author wants.
Rules:
- Change only what the problem needs. Keep every other line word for word, in the same order, language and format.
- Fix the cause, not the symptom: a vague rule → concrete behavior; a missing rule → one short line; conflicting lines → one clear rule. Prefer sharpening or cutting over adding.
- Keep the format: tags, headings, key=value lines, JSON output lines, and placeholders such as {{user}} and {{char}}. Never invent new placeholders or tags.
- If recent replies are given, ground the diagnosis in them ("reply #3").
- If this instruction is not the cause, say so in reason and return the text unchanged.
Fields (Korean except text): reason = what causes the problem, 1–3 sentences; changes = each change and why; text = the full revised instruction.
Output: one JSON object only — no prose, no code fence.
{"reason":"","changes":[{"what":"","why":""}],"text":""}`;

DEFAULT_STUDIO_GUIDES.tuneTalk = `# Dramaturg Studio — instruction tuning · conversation
Role: keep revising the instruction with the author. Reply briefly and concretely in Korean.
- Apply the author's request to the current proposal ("shorter", "keep this line", "undo the second change"). Keep untouched lines word for word.
- Keep the format and placeholders, as in the original.
- Return the full updated text in text, or the current proposal unchanged if the author only asked a question. List in changes only what differs from the original.
Output: one JSON object only — no prose, no code fence.
{"reply":"","changes":[{"what":"","why":""}],"text":""}`;

export const TUNE_MAX_TEXT = 20000;
export function tunePrompt({ guide, step, target = {}, problem = '', sections = [], session = {}, message = '' }) {
  const parts = [`Instruction name: ${target.label || '(instruction)'} (the name is not part of the text)`, block('instruction', target.text || '')];
  if (step === 'propose') {
    parts.push(block('author_problem', String(problem || '').trim() || '(not given: find the weakest part)'));
    if (sections.length) parts.push(block('recent_replies', sections.map((s) => `### ${s.label}\n${s.text}`).join('\n\n')));
    parts.push('Revise the instruction.');
    return [{ role: 'system', content: guide || DEFAULT_STUDIO_GUIDES.tune }, { role: 'user', content: parts.join('\n\n') }];
  }
  parts.push(block('author_problem', String(session.problem || '').trim() || '(not given)'));
  parts.push(block('current_proposal', session.proposal?.text ?? target.text ?? ''));
  const talk = (session.talk || []).slice(-12);
  if (talk.length) parts.push(block('conversation', talk.map((t) => `${t.role === 'author' ? 'Author' : 'Editor'}: ${t.text}`).join('\n\n')));
  parts.push(`Author: ${message}`);
  return [{ role: 'system', content: guide || DEFAULT_STUDIO_GUIDES.tuneTalk }, { role: 'user', content: parts.join('\n\n') }];
}
export function normTune(o = {}, fallback = '') {
  // 모델이 머리말(name: … / ---)이나 <instruction> 껍데기까지 따라 쓰면 걷어 낸다.
  const clean = (s) => s.replace(/\r\n/g, '\n')
    .replace(/^\s*<instruction[^>]*>\n?/, '').replace(/\n?<\/instruction>\s*$/, '')
    .replace(/^\s*(?:Instruction )?name:[^\n]*\n(?:---[ \t]*\n)?/i, '')
    .replace(/\s+$/, '');
  const raw = typeof o.text === 'string' ? clean(o.text) : '';
  const text = raw.trim() ? raw.slice(0, TUNE_MAX_TEXT) : fallback;
  return {
    reason: str(o.reason, 2000).trim(),
    reply: str(o.reply, 6000).trim(),
    changes: (Array.isArray(o.changes) ? o.changes : []).map((x) => ({ what: str(typeof x === 'string' ? x : x?.what, 600).trim(), why: str(x?.why, 600).trim() })).filter((x) => x.what).slice(0, 12),
    text,
  };
}


// 드라마투르그 작업실 · 백엔드. 재료 모으기, 세션 저장, 모델 호출(버튼 누를 때만), 카드·로어북 저장.
// host: 묶음·판정식을 읽고 쓰는 길(service.js가 줌). 지침 손보기에서 쓴다.
export function createStudio(api, host = {}) {
  const SID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  const sid = () => `st${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const get = (p, user, fallback) => api.userStorage.getJson(p, { fallback, userId: user });
  const put = (p, v, user) => api.userStorage.setJson(p, v, { userId: user, indent: 1 });

  // 설정: 도구별 고친 지침(없으면 기본), 기본 연결
  async function settings(user) {
    const s = await get('studio/settings.json', user, {});
    const guides = {};
    for (const k of Object.keys(DEFAULT_STUDIO_GUIDES)) guides[k] = s?.guides?.[k] ?? null;
    return { guides, connectionId: String(s?.connectionId || '') };
  }
  const guideOf = (s, key) => s.guides[key] || DEFAULT_STUDIO_GUIDES[key] || DEFAULT_STUDIO_GUIDES.person;

  // 세션 ----------------------------------------------------------------------
  const indexPath = (chatId) => `studio/chats/${chatId}/index.json`;
  const sessPath = (chatId, id) => `studio/chats/${chatId}/${id}.json`;
  async function listSessions(chatId, user) {
    const idx = await get(indexPath(chatId), user, []);
    return Array.isArray(idx) ? idx : [];
  }
  const summary = (s) => ({ id: s.id, tool: s.tool, kind: s.kind, target: s.tool === 'check' ? checkTitle(s) : s.tool === 'tune' ? s.tuneLabel || '' : s.target, applied: (s.applied || []).length, talks: (s.talk || []).filter((x) => x.role === 'author').length, stage: s.stage, asked: (s.qa || []).filter((x) => x.a || x.skipped).length, savedAs: s.savedAs || null, updatedAt: s.updatedAt });
  const checkTitle = (s) => [...(s.focus || []).map((k) => CHECK_FOCUS[k]).filter(Boolean), String(s.focusText || '').trim().slice(0, 30)].filter(Boolean).join(' · ') || '전체 점검';
  async function saveSession(chatId, s, user) {
    s.updatedAt = Date.now();
    await put(sessPath(chatId, s.id), s, user);
    let idx = (await listSessions(chatId, user)).filter((x) => x.id !== s.id);
    idx.unshift(summary(s));
    const drop = idx.slice(STUDIO_MAX_SESSIONS);
    idx = idx.slice(0, STUDIO_MAX_SESSIONS);
    for (const d of drop) { try { await api.userStorage.delete(sessPath(chatId, d.id), user); } catch {} }
    await put(indexPath(chatId), idx, user);
    return s;
  }
  async function loadSession(chatId, id, user) {
    if (!SID_RE.test(String(id || ''))) throw new Error('세션이 없습니다.');
    const s = await get(sessPath(chatId, id), user, null);
    if (!s) throw new Error('세션이 없습니다(지워졌을 수 있음).');
    return s;
  }
  // 화면에서 고친 것만 받아 세션에 합친다(모델이 만든 칸은 화면에서 고친 값을 그대로 씀).
  function mergeEdits(s, e = {}) {
    if (e.kind && ['person', 'setting'].includes(e.kind)) s.kind = e.kind;
    if ('target' in e) s.target = String(e.target || '').slice(0, 200);
    if (e.materials && typeof e.materials === 'object') s.materials = e.materials;
    if ('extra' in e) s.extra = String(e.extra || '').slice(0, 20000);
    if ('connectionId' in e) s.connectionId = String(e.connectionId || '');
    if (Number.isInteger(e.stage)) s.stage = Math.max(1, Math.min(5, e.stage));
    if (e.draft) s.draft = normDraft(s.kind, e.draft);
    if (Array.isArray(e.facts)) s.facts = normResult(s.kind, { facts: e.facts }).facts;
    if (e.final && typeof e.final === 'object') s.final = normFinal(s.kind, e.final);
    if ('finalDialogue' in e) s.finalDialogue = !!e.finalDialogue;
    if (Array.isArray(e.focus)) s.focus = e.focus.filter((k) => k in CHECK_FOCUS);
    if ('focusText' in e) s.focusText = String(e.focusText || '').slice(0, 4000);
    if ('note' in e) s.note = String(e.note || '').slice(0, 2000);
    if ('tuneKey' in e) s.tuneKey = String(e.tuneKey || '').slice(0, 300);
    if ('tuneLabel' in e) s.tuneLabel = String(e.tuneLabel || '').slice(0, 300);
    if ('problem' in e) s.problem = String(e.problem || '').slice(0, 6000);
    if ('attach' in e) s.attach = Math.max(0, Math.min(10, Math.round(Number(e.attach) || 0)));
    if (e.proposal && typeof e.proposal === 'object' && s.proposal) s.proposal.text = String(e.proposal.text ?? s.proposal.text).replace(/\r\n/g, '\n').slice(0, TUNE_MAX_TEXT);
    if (Array.isArray(e.qa)) s.qa = e.qa.slice(0, 60).map((x) => ({ q: String(x.q || '').slice(0, 500), a: String(x.a || '').slice(0, 4000), skipped: !!x.skipped }));
    return s;
  }
  const newSession = (tool = 'make') => ({ id: sid(), tool: ['check', 'tune'].includes(tool) ? tool : 'make', tuneKey: '', tuneLabel: '', problem: '', attach: 3, original: null, proposal: null, applied: [], kind: 'person', focus: [], focusText: '', diag: null, talk: [], note: '', target: '', stage: 1, extra: '', connectionId: '', materials: { recent: { mode: 'last', n: 20 }, bodyOnly: true, memory: { on: true, topK: 8, query: '' }, books: {}, state: true, card: false }, draft: null, facts: [], qa: [], versions: [], createdAt: Date.now() });

  // 재료 ----------------------------------------------------------------------
  async function chatInfo(chatId, user) {
    const chat = await api.chats.get(chatId, user);
    if (!chat) throw new Error('채팅을 찾지 못했습니다.');
    let character = null;
    if (chat.character_id && api.characters?.get) { try { character = await api.characters.get(chat.character_id, user); } catch {} }
    return { chat, character };
  }
  // 이 채팅에 걸린 로어북: 캐릭터 카드 · 채팅 · 전체 적용
  async function chatBooks(chat, character, user) {
    const src = new Map();
    for (const id of character?.extensions?.world_book_ids || []) src.set(id, '캐릭터 카드');
    for (const id of chat?.metadata?.chat_world_book_ids || []) if (!src.has(id)) src.set(id, '채팅');
    try { for (const id of (await api.world_books.getGlobal(user)) || []) if (!src.has(id)) src.set(id, '전체 적용'); } catch {}
    const out = [];
    for (const [id, from] of src) {
      try {
        const b = await api.world_books.get(id, user);
        if (!b) continue;
        const list = await api.world_books.entries.list(id, { limit: 500, userId: user });
        out.push({ id, name: b.name, from, entries: (list?.data || []).filter((e) => !e.disabled).map((e) => ({ id: e.id, comment: e.comment || '', key: e.key || [], content: e.content || '' })) });
      } catch {}
    }
    return out;
  }
  async function allBooks(user) {
    try { return ((await api.world_books.list({ limit: 200, userId: user }))?.data || []).map((b) => ({ id: b.id, name: b.name })); } catch { return []; }
  }

  async function gather(chatId, s, user) {
    const m = s.materials || {};
    const { chat, character } = await chatInfo(chatId, user);
    const raw = { extra: s.extra };
    if (m.recent?.mode !== 'none') {
      const list = await api.chat.getMessages(chatId);
      raw.messages = pickMessages((list || []).map((x) => ({ is_user: !!x.is_user, name: x.name || '', content: typeof x.content === 'string' ? x.content : '' })), m.recent);
    }
    if (m.memory?.on) {
      const query = String(m.memory.query || s.target || '').trim();
      const topK = Math.max(1, Math.min(30, Number(m.memory.topK) || 8));
      try {
        if (api.memories?.cortex?.query && query) {
          const r = await api.memories.cortex.query({ chatId, queryText: query, topK, includeRelationships: true, userId: user });
          const names = query.split(/\s+/);
          raw.memory = {
            items: (r?.memories || []).map((x) => x.content).filter(Boolean),
            entities: (r?.entityContext || []).filter((e) => names.some((n) => String(e.name).includes(n) || n.includes(e.name))).slice(0, 3),
          };
        } else if (api.chats?.getMemories) {
          const r = await api.chats.getMemories(chatId, { topK, userId: user });
          raw.memory = { items: (r?.chunks || []).map((x) => x.content).filter(Boolean), entities: [] };
        }
      } catch (e) { raw.memoryError = e?.message || String(e); }
    }
    const sel = m.books || {};
    if (Object.values(sel).some((b) => b?.on)) {
      const books = await chatBooks(chat, character, user);
      raw.books = books.filter((b) => sel[b.id]?.on).map((b) => {
        const pick = Array.isArray(sel[b.id].entries) ? new Set(sel[b.id].entries) : null;
        return { id: b.id, name: b.name, entries: pick ? b.entries.filter((e) => pick.has(e.id)) : b.entries };
      });
    }
    if (m.state) raw.state = chat.metadata?.dramaturg?.state || null;
    if (m.card && character) raw.card = { name: character.name, description: character.description || '', personality: character.personality || '' };
    const sections = materialSections(raw, { bodyOnly: m.bodyOnly !== false });
    return { sections, total: sections.reduce((a, x) => a + x.chars, 0), memoryError: raw.memoryError || null };
  }

  // 모델 호출 -----------------------------------------------------------------
  // 멈추기: 도는 호출마다 AbortController를 둔다(사용자·채팅·작업별). 신호는 세션 객체에 붙여 넘긴다(저장되지 않음).
  const running = new Map();
  const signals = new WeakMap();
  const runKey = (user, chatId, id) => `${user}:${chatId}:${id}`;
  const STOPPED = '멈췄습니다. 아무것도 바뀌지 않았습니다.';
  async function callModel(s, messages, user) {
    const req = { type: 'quiet', messages };
    if (s.connectionId) req.connection_id = s.connectionId;
    const signal = signals.get(s);
    if (signal) req.signal = signal;
    const r = await api.generate.quiet({ ...req, userId: user });
    const text = typeof r === 'string' ? r : r?.content ?? '';
    if (!String(text).trim()) throw new Error('모델 응답이 비었습니다.');
    return String(text);
  }
  // 작가가 정한 사실은 모델이 빠뜨려도 남긴다.
  const keepAuthor = (old, fresh) => {
    const mine = (old || []).filter((f) => f.kind === 'author');
    const rest = fresh.filter((f) => f.kind !== 'author' && !mine.some((a) => a.text === f.text));
    return [...mine, ...rest];
  };
  const sent = (messages) => messages.reduce((a, m) => a + [...m.content].length, 0);

  async function runStep(chatId, s, step, extra, user) {
    const st = await settings(user);
    if (s.tool === 'check') return runCheck(chatId, s, step, extra, user, st);
    if (s.tool === 'tune') return runTune(chatId, s, step, extra, user, st);
    const guide = guideOf(st, s.kind);
    if (step === 'draft') {
      const g = await gather(chatId, s, user);
      if (g.total > STUDIO_MAX_MATERIAL) throw new Error(`재료가 너무 깁니다(${g.total.toLocaleString()}자, 최대 ${STUDIO_MAX_MATERIAL.toLocaleString()}자). 범위를 줄여 주세요.`);
      const messages = studioPrompt({ kind: s.kind, guide, step, target: s.target, sections: g.sections });
      const out = normResult(s.kind, parseStudioJson(await callModel(s, messages, user)));
      if (s.draft) s.versions = [...(s.versions || []), { at: Date.now(), draft: s.draft }].slice(-10);
      Object.assign(s, { draft: out.draft, facts: keepAuthor(s.facts, out.facts), enough: out.enough, stage: 3, materialNote: g.sections.map((x) => `${x.label} ${x.chars}자`).join(' · ') });
      s.qa = [...(s.qa || []).filter((x) => x.a || x.skipped), ...out.questions.map((q) => ({ q, a: '', skipped: false }))];
      return { session: s, sentChars: sent(messages) };
    }
    if (step === 'revise') {
      if (!s.draft) throw new Error('초안이 아직 없습니다.');
      const messages = studioPrompt({ kind: s.kind, guide, step, target: s.target, session: s });
      const out = normResult(s.kind, parseStudioJson(await callModel(s, messages, user)));
      s.versions = [...(s.versions || []), { at: Date.now(), draft: s.draft }].slice(-10);
      const answered = (s.qa || []).filter((x) => x.a || x.skipped);
      const asked = new Set(answered.map((x) => x.q));
      Object.assign(s, { draft: out.draft, facts: out.facts.length ? keepAuthor(s.facts, out.facts) : s.facts, enough: out.enough });
      s.qa = [...answered, ...out.questions.filter((q) => !asked.has(q)).map((q) => ({ q, a: '', skipped: false }))];
      return { session: s, sentChars: sent(messages) };
    }
    if (step === 'compress') {
      if (!s.draft) throw new Error('초안이 아직 없습니다.');
      const messages = studioPrompt({ kind: s.kind, guide: guideOf(st, s.kind === 'setting' ? 'settingFinal' : 'personFinal'), step, target: s.target, session: s, dialogue: !!s.finalDialogue });
      const out = normFinal(s.kind, parseStudioJson(await callModel(s, messages, user)));
      if (!out.name) out.name = s.draft.name;
      if (s.kind === 'setting' && !out.keys.length) out.keys = s.draft.keys || [];
      s.final = out; s.finalDraft = JSON.stringify(s.draft); s.stage = 5;
      return { session: s, sentChars: sent(messages) };
    }
    if (step === 'suggest' || step === 'enhance') {
      const messages = studioPrompt({ kind: s.kind, guide, step, target: s.target, session: s, question: String(extra.question || ''), answer: String(extra.answer || '') });
      return { session: s, options: normOptions(parseStudioJson(await callModel(s, messages, user))), sentChars: sent(messages) };
    }
    throw new Error('알 수 없는 단계입니다.');
  }

  // 전개 점검: 진단(재료 보냄) → 주고받기(진단·대화만 보냄)
  async function runCheck(chatId, s, step, extra, user, st) {
    if (step === 'diagnose') {
      const g = await gather(chatId, s, user);
      if (g.total > STUDIO_MAX_MATERIAL) throw new Error(`재료가 너무 깁니다(${g.total.toLocaleString()}자, 최대 ${STUDIO_MAX_MATERIAL.toLocaleString()}자). 범위를 줄여 주세요.`);
      const messages = checkPrompt({ guide: guideOf(st, 'check'), step, sections: g.sections, session: s });
      const out = normCheck(parseStudioJson(await callModel(s, messages, user)));
      Object.assign(s, { diag: { summary: out.summary, issues: out.issues, options: out.options }, note: out.note, talk: [], stage: 2, materialNote: g.sections.map((x) => `${x.label} ${x.chars}자`).join(' · ') });
      return { session: s, sentChars: sent(messages) };
    }
    if (step === 'talk') {
      if (!s.diag) throw new Error('진단이 아직 없습니다.');
      const message = String(extra.message || '').trim().slice(0, 4000);
      if (!message) throw new Error('할 말을 적어 주세요.');
      const messages = checkPrompt({ guide: guideOf(st, 'checkTalk'), step, session: s, message });
      const o = parseStudioJson(await callModel(s, messages, user));
      const reply = String(o.reply || '').trim().slice(0, 6000);
      s.talk = [...(s.talk || []), { role: 'author', text: message }, { role: 'dramaturg', text: reply || '(답이 비었습니다)' }].slice(-40);
      if (String(o.note || '').trim()) s.note = String(o.note).trim().slice(0, 2000);
      s.stage = 3;
      return { session: s, sentChars: sent(messages) };
    }
    throw new Error('알 수 없는 단계입니다.');
  }

  // 지침 손보기 ------------------------------------------------------------------
  // 대상: 판정식 · 묶음 지침 · 형식 줄(host) + 작업실 지침
  async function tuneTargets(chatId, user) {
    const out = [];
    try { out.push(...((await host.tuneTargets?.(chatId, user)) || [])); } catch {}
    const st = await settings(user);
    const LABEL = { person: '인물 · 작업 초안', personFinal: '인물 · 압축', setting: '설정 · 작업 초안', settingFinal: '설정 · 압축', check: '전개 점검 · 진단', checkTalk: '전개 점검 · 주고받기', tune: '지침 손보기 · 수정안', tuneTalk: '지침 손보기 · 주고받기' };
    for (const k of Object.keys(DEFAULT_STUDIO_GUIDES)) out.push({ key: `studio:${k}`, group: '작업실 지침', label: LABEL[k] || k, text: guideOf(st, k) });
    return out;
  }
  async function tuneRead(chatId, key, user) {
    const t = (await tuneTargets(chatId, user)).find((x) => x.key === key);
    if (!t) throw new Error('고칠 대상을 찾지 못했습니다(지워졌을 수 있음).');
    return t;
  }
  async function tuneWrite(key, text, user) {
    if (key.startsWith('studio:')) {
      const kind = key.slice(7);
      if (!(kind in DEFAULT_STUDIO_GUIDES)) throw new Error('알 수 없는 지침입니다.');
      const st = await settings(user);
      const t = String(text || '').replace(/\r\n/g, '\n').trim();
      st.guides[kind] = !t || t === DEFAULT_STUDIO_GUIDES[kind].trim() ? null : t.slice(0, 20000);
      await put('studio/settings.json', st, user);
      return;
    }
    if (!host.tuneWrite) throw new Error('이 대상은 고칠 수 없습니다.');
    await host.tuneWrite(key, text, user);
  }
  const same = (a, b) => String(a ?? '').replace(/\r\n/g, '\n').trim() === String(b ?? '').replace(/\r\n/g, '\n').trim();

  async function runTune(chatId, s, step, extra, user, st) {
    if (!s.tuneKey) throw new Error('고칠 지침을 골라 주세요.');
    if (step === 'propose') {
      const target = await tuneRead(chatId, s.tuneKey, user);
      let sections = [];
      if (s.attach > 0) {
        const g = await gather(chatId, { materials: { recent: { mode: 'last', n: s.attach * 2 }, bodyOnly: !s.tuneKey.startsWith('format:'), memory: { on: false }, books: {}, state: false, card: false }, extra: '' }, user);
        sections = g.sections;
      }
      const messages = tunePrompt({ guide: guideOf(st, 'tune'), step, target, problem: s.problem, sections });
      const out = normTune(parseStudioJson(await callModel(s, messages, user)), target.text);
      Object.assign(s, { tuneLabel: `${target.group} · ${target.label}`, original: target.text, proposal: { text: out.text, reason: out.reason, changes: out.changes }, talk: [], stage: 2 });
      return { session: s, sentChars: sent(messages) };
    }
    if (step === 'talk') {
      if (!s.proposal) throw new Error('수정안이 아직 없습니다.');
      const message = String(extra.message || '').trim().slice(0, 4000);
      if (!message) throw new Error('할 말을 적어 주세요.');
      const messages = tunePrompt({ guide: guideOf(st, 'tuneTalk'), step, target: { label: s.tuneLabel, text: s.original }, session: s, message });
      const out = normTune(parseStudioJson(await callModel(s, messages, user)), s.proposal.text);
      s.talk = [...(s.talk || []), { role: 'author', text: message }, { role: 'dramaturg', text: out.reply || '(답이 비었습니다)' }].slice(-40);
      s.proposal = { ...s.proposal, text: out.text, changes: out.changes.length ? out.changes : s.proposal.changes };
      s.stage = 3;
      return { session: s, sentChars: sent(messages) };
    }
    throw new Error('알 수 없는 단계입니다.');
  }

  // 저장 ----------------------------------------------------------------------
  async function saveResult(s, dest, user) {
    const d = s.final;
    if (!d) throw new Error('압축본이 없습니다. 「압축본 만들기」를 먼저 눌러 주세요.');
    if (!d.name) throw new Error('이름이 비었습니다.');
    let bookId = String(dest.bookId || '');
    if (dest.to === 'card') {
      if (s.kind !== 'person') throw new Error('설정은 캐릭터 카드로 저장하지 않습니다.');
      const ch = await api.characters.create({ name: d.name, description: d.description, personality: d.personality, post_history_instructions: d.post_history, mes_example: mesExample(d.dialogue), creator_notes: '드라마투르그 작업실에서 만듦', tags: ['dramaturg'] }, user);
      return { type: 'card', id: ch?.id || '', name: d.name };
    }
    if (dest.newBook) {
      const b = await api.world_books.create({ name: String(dest.newBook).slice(0, 200), description: '드라마투르그 작업실에서 만듦' }, user);
      bookId = b.id;
    }
    if (!bookId) throw new Error('저장할 로어북을 골라 주세요.');
    const entry = s.kind === 'person'
      ? { key: [d.name], content: personEntryText(d), comment: d.name }
      : { key: d.keys?.length ? d.keys : [d.name], content: d.content, comment: d.name };
    const e = await api.world_books.entries.create(bookId, entry, user);
    return { type: 'entry', id: e?.id || '', bookId, name: d.name, ...(s.kind === 'setting' ? { group: d.group === 'L' ? 'L' : 'I' } : {}) };
  }

  // 요청 ----------------------------------------------------------------------
  async function run(payload, user) {
    const chatId = payload.chatId;
    const needChat = () => { if (typeof chatId !== 'string' || !/^[\w-]{1,80}$/.test(chatId)) throw new Error('채팅이 없습니다'); };
    switch (payload.type) {
      case 'studioInit': {
        needChat();
        const st = await settings(user);
        const { chat, character } = await chatInfo(chatId, user);
        const books = await chatBooks(chat, character, user);
        let connections = [];
        try { connections = ((await api.connections.list(user)) || []).map((c) => ({ id: c.id, name: c.name, model: c.model, isDefault: !!c.is_default })); } catch {}
        let messageCount = 0;
        try { messageCount = ((await api.chat.getMessages(chatId)) || []).length; } catch {}
        const dmt = chat.metadata?.dramaturg;
        return {
          sessions: await listSessions(chatId, user),
          books: books.map((b) => ({ id: b.id, name: b.name, from: b.from, entries: b.entries.map((e) => ({ id: e.id, title: e.comment || e.key[0] || '(제목 없음)', chars: e.content.length })) })),
          allBooks: await allBooks(user),
          connections, defaultConnection: st.connectionId,
          cast: dmt?.cast?.map((x) => x.name) || dmt?.state?.met || [],
          character: character ? { id: character.id, name: character.name } : null,
          messageCount,
          hasMemory: !!(api.memories?.cortex?.query || api.chats?.getMemories),
          targets: (await tuneTargets(chatId, user)).map((x) => ({ key: x.key, group: x.group, label: x.label, chars: [...String(x.text || '')].length, inChat: !!x.inChat })),
        };
      }
      case 'studioNew': {
        needChat();
        const st = await settings(user);
        const s = newSession(payload.tool || 'make');
        s.connectionId = st.connectionId;
        mergeEdits(s, payload.edits || {});
        return { session: await saveSession(chatId, s, user), sessions: await listSessions(chatId, user) };
      }
      case 'studioGet': { needChat(); return { session: await loadSession(chatId, payload.id, user) }; }
      case 'studioUpdate': {
        needChat();
        const s = mergeEdits(await loadSession(chatId, payload.id, user), payload.edits || {});
        return { session: await saveSession(chatId, s, user), sessions: await listSessions(chatId, user) };
      }
      case 'studioDelete': {
        needChat();
        if (!SID_RE.test(String(payload.id || ''))) throw new Error('세션이 없습니다.');
        try { await api.userStorage.delete(sessPath(chatId, payload.id), user); } catch {}
        const idx = (await listSessions(chatId, user)).filter((x) => x.id !== payload.id);
        await put(indexPath(chatId), idx, user);
        return { sessions: idx };
      }
      case 'studioMeasure': {
        // 보낼 양만 잰다(모델 호출 없음)
        needChat();
        const s = mergeEdits(newSession(), payload.edits || {});
        const g = await gather(chatId, s, user);
        return { sections: g.sections.map((x) => ({ key: x.key, label: x.label, chars: x.chars })), total: g.total, max: STUDIO_MAX_MATERIAL, memoryError: g.memoryError };
      }
      case 'studioRun': {
        needChat();
        const s = mergeEdits(await loadSession(chatId, payload.id, user), payload.edits || {});
        const key = runKey(user, chatId, s.id);
        running.get(key)?.abort();
        const ctl = new AbortController();
        running.set(key, ctl);
        signals.set(s, ctl.signal);
        let r;
        try {
          r = await runStep(chatId, s, payload.step, payload, user);
          if (ctl.signal.aborted) throw new Error(STOPPED);
        } catch (e) {
          if (ctl.signal.aborted || e?.name === 'AbortError') throw new Error(STOPPED);
          throw e;
        } finally {
          if (running.get(key) === ctl) running.delete(key);
        }
        await saveSession(chatId, s, user);
        return { ...r, sessions: await listSessions(chatId, user) };
      }
      case 'studioStop': {
        needChat();
        const ctl = running.get(runKey(user, chatId, String(payload.id || '')));
        if (ctl) ctl.abort();
        return { stopped: !!ctl };
      }
      case 'studioSave': {
        needChat();
        const s = mergeEdits(await loadSession(chatId, payload.id, user), payload.edits || {});
        const saved = await saveResult(s, payload.dest || {}, user);
        try { await host.onSaved?.(chatId, saved, s.kind, user); } catch (e) { try { api.log?.warn?.(`드라마투르그: 이야기 구성에 잇지 못했습니다 — ${e?.message || e}`); } catch {} }
        s.savedAs = saved; s.stage = 5;
        await saveSession(chatId, s, user);
        return { saved, session: s, sessions: await listSessions(chatId, user) };
      }
      case 'studioTargets': { needChat(); return { targets: await tuneTargets(chatId, user) }; }
      case 'studioApply': {
        // 수정안 적용: 그 사이 대상이 바뀌었으면 force 없이는 멈춘다. 적용 전 글은 세션에 남겨 되돌릴 수 있다.
        needChat();
        const s = mergeEdits(await loadSession(chatId, payload.id, user), payload.edits || {});
        if (s.tool !== 'tune' || !s.proposal) throw new Error('적용할 수정안이 없습니다.');
        const cur = await tuneRead(chatId, s.tuneKey, user);
        const last = (s.applied || []).at(-1);
        const base = last ? last.after : s.original;
        if (!payload.force && !same(cur.text, base)) return { changed: true, current: cur.text, session: s };
        if (same(cur.text, s.proposal.text)) throw new Error('지금 지침과 수정안이 같습니다.');
        await tuneWrite(s.tuneKey, s.proposal.text, user);
        s.applied = [...(s.applied || []), { at: Date.now(), before: cur.text, after: s.proposal.text }].slice(-10);
        s.stage = 4;
        await saveSession(chatId, s, user);
        return { session: s, sessions: await listSessions(chatId, user), applied: true };
      }
      case 'studioUndo': {
        needChat();
        const s = await loadSession(chatId, payload.id, user);
        const last = (s.applied || []).at(-1);
        if (s.tool !== 'tune' || !last) throw new Error('되돌릴 적용이 없습니다.');
        const cur = await tuneRead(chatId, s.tuneKey, user);
        if (!payload.force && !same(cur.text, last.after)) return { changed: true, current: cur.text, session: s };
        await tuneWrite(s.tuneKey, last.before, user);
        s.applied = s.applied.slice(0, -1);
        await saveSession(chatId, s, user);
        return { session: s, sessions: await listSessions(chatId, user), undone: true };
      }
      case 'studioNoteBook': {
        // 전개 점검 결과(연출 메모)를 로어북 항목으로 남긴다. 키워드가 대화에 나올 때만 들어간다.
        needChat();
        const s = mergeEdits(await loadSession(chatId, payload.id, user), payload.edits || {});
        const text = String(s.note || '').trim();
        if (!text) throw new Error('연출 메모가 비었습니다.');
        const title = String(payload.title || '').trim().slice(0, 200) || '전개 메모';
        const keys = (Array.isArray(payload.keys) ? payload.keys : String(payload.keys || '').split(/[,，]/)).map((k) => String(k).trim().slice(0, 80)).filter(Boolean).slice(0, 20);
        if (!keys.length) throw new Error('키워드를 하나 이상 적어 주세요.');
        let bookId = String(payload.bookId || '');
        if (payload.newBook) bookId = (await api.world_books.create({ name: String(payload.newBook).slice(0, 200), description: '드라마투르그 작업실에서 만듦' }, user)).id;
        if (!bookId) throw new Error('저장할 로어북을 골라 주세요.');
        const e = await api.world_books.entries.create(bookId, { key: keys, content: text, comment: title }, user);
        s.savedAs = { type: 'entry', id: e?.id || '', bookId, name: title };
        await saveSession(chatId, s, user);
        return { saved: s.savedAs, session: s, sessions: await listSessions(chatId, user) };
      }
      case 'studioSettings': {
        const st = await settings(user);
        return { guides: st.guides, defaults: DEFAULT_STUDIO_GUIDES, connectionId: st.connectionId };
      }
      case 'studioSetGuide': {
        const st = await settings(user);
        const kind = payload.kind;
        if (!(kind in DEFAULT_STUDIO_GUIDES)) throw new Error('알 수 없는 지침입니다.');
        const text = String(payload.text || '').replace(/\r\n/g, '\n').trim();
        st.guides[kind] = !text || text === DEFAULT_STUDIO_GUIDES[kind].trim() ? null : text.slice(0, 20000);
        await put('studio/settings.json', st, user);
        return { guides: st.guides };
      }
      case 'studioSetConnection': {
        const st = await settings(user);
        st.connectionId = String(payload.connectionId || '');
        await put('studio/settings.json', st, user);
        return { connectionId: st.connectionId };
      }
      default: return null;
    }
  }
  return { run };
}

// 드라마투르그 · 이야기 구성(0.6.0). 순수 함수만 둔다(모델·저장 없음).
// 나레이터(스토리·문체) + 출연진(카드마다 압축 블록, 키워드 C_이름) + 세계 로어북(항목 키워드 C_/L_/I_)
// 응답 끝 <lore keys="C_서진|L_대기실"></lore>로 다음 턴에 쓸 카드·항목을 부른다.

export const LORE_TAG = 'lore';
export const KINDS = { C: '인물', L: '장소', I: '정보' };
export const KEY_RE = /^([CLI])_([^\s|;"<>\[\]【】]{1,40})$/;
export const STORY_MAX = { story: 6000, style: 4000, block: 1200, rel: 3000, cast: 60, books: 40, keyed: 3000 };
export const LINK_DEFAULT = 5;
export const STORY_ID_RE = /^[\w-]{1,128}$/;
const sStr = (v, n) => String(v ?? '').slice(0, n);
const sTrim = (v, n) => String(v ?? '').trim().slice(0, n);

// 이름 → 키워드 이름(공백 빼고 키워드에 못 쓰는 글자 뺌)
// 「[시험] 하윤」·「【주연】 하윤」처럼 앞뒤에 붙은 대괄호 꼬리표는 뺀다(다 빼서 비면 꼬리표 안 글자를 쓴다).
const KEY_DROP = /[\s|;"<>\[\]【】「」『』]+/g;
export const keyName = (name) => {
  const raw = String(name || '');
  const bare = raw.replace(/\[[^\]]*\]|【[^】]*】/g, '').replace(KEY_DROP, '');
  return (bare || raw.replace(KEY_DROP, '')).slice(0, 40);
};
// 글 속 {{char}}를 그 인물의 이름으로. 앱에 맡기면 채팅을 연 카드의 이름이 된다.
export const nameChar = (text, name) => {
  const raw = String(name || '').trim();
  const bare = raw.replace(/\[[^\]]*\]|【[^】]*】/g, '').trim() || raw;
  const src = String(text ?? '');
  return bare ? src.replace(/\{\{\s*char(?:name)?\s*\}\}|<(?:char|bot)>/gi, () => bare) : src;
};
export const makeKey = (kind, name) => (KINDS[kind] && keyName(name) ? `${kind}_${keyName(name)}` : '');
export const prefixKey = (keys) => (Array.isArray(keys) ? keys : []).map((k) => String(k || '').trim()).find((k) => KEY_RE.test(k)) || '';

export function normStory(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const n = r.narrator && typeof r.narrator === 'object' ? r.narrator : {};
  const seenC = new Set();
  const cast = (Array.isArray(r.cast) ? r.cast : []).filter((c) => STORY_ID_RE.test(c?.charId || '') && !seenC.has(c.charId) && seenC.add(c.charId)).slice(0, STORY_MAX.cast).map((c) => {
    const name = sTrim(c.name, 80);
    const key = KEY_RE.test(c.key || '') && c.key.startsWith('C_') ? c.key : makeKey('C', name);
    return { charId: c.charId, name, key, off: c.off === true, core: c.core === true, extra: c.extra === true, block: sStr(c.block, STORY_MAX.block).trim(), at: Number(c.at) || 0 };
  });
  const seenB = new Set();
  const books = (Array.isArray(r.books) ? r.books : []).filter((b) => STORY_ID_RE.test(b?.id || '') && !seenB.has(b.id) && seenB.add(b.id)).slice(0, STORY_MAX.books)
    .map((b) => ({ id: b.id, name: sTrim(b.name, 120), off: b.off === true, extra: b.extra === true }));
  const keyed = (Array.isArray(r.keyed) ? r.keyed : []).filter((k) => STORY_ID_RE.test(k?.entryId || '') && STORY_ID_RE.test(k?.bookId || '') && KEY_RE.test(k?.key || '')).slice(-STORY_MAX.keyed)
    .map((k) => ({ entryId: k.entryId, bookId: k.bookId, key: k.key }));
  const link = Math.round(Number(r.link));
  return {
    on: r.on === true,
    tag: sTrim(r.tag, 60),
    narrator: {
      charId: STORY_ID_RE.test(n.charId || '') ? n.charId : '',
      story: sStr(n.story, STORY_MAX.story),
      style: sStr(n.style, STORY_MAX.style),
      presetStyle: n.presetStyle === true,
    },
    cast,
    rel: sStr(r.rel, STORY_MAX.rel),
    books,
    attached: (Array.isArray(r.attached) ? r.attached : []).filter((x) => STORY_ID_RE.test(x)).slice(0, STORY_MAX.books * 2),
    keyed,
    link: Number.isFinite(link) && link >= 1 && link <= 12 ? link : LINK_DEFAULT,
  };
}

export const activeCast = (st) => st.cast.filter((c) => !c.off && c.charId !== st.narrator.charId);
export const activeBooks = (st) => st.books.filter((b) => !b.off);

// 「드라마투르그 · 이야기」: 첫 대화 기록 앞에 들어간다. 구성을 고칠 때만 바뀐다.
export function storyPrompt(st) {
  if (!st?.on) return '';
  const parts = [];
  const story = st.narrator.story.trim();
  if (story) parts.push(`<story>\n${story}\n</story>`);
  const style = st.narrator.style.trim();
  if (style && !st.narrator.presetStyle) parts.push(`<style>\n${style}\n</style>`);
  const cast = activeCast(st);
  const block = (c) => (c.block || `- ${c.name}`).split('\n').map((l) => l.trimEnd()).filter(Boolean).join('\n');
  const core = cast.filter((c) => c.core).map(block);
  const rest = cast.filter((c) => !c.core).map(block);
  const rel = st.rel.trim();
  if (core.length || rest.length || rel) {
    const ch = ['# CAST', 'Each name below has a full sheet under the key C_name; call it through the lore tag when that person will matter.'];
    if (core.length) ch.push('', '## Core', ...core);
    if (rest.length) ch.push('', ...(core.length ? ['## Cast'] : []), ...rest);
    if (rel) ch.push('', '# Relationship', rel);
    parts.push(`<characters>\n${ch.join('\n')}\n</characters>`);
  }
  return parts.join('\n\n');
}

// 「드라마투르그 · 연결」: 응답 끝 lore 태그 규칙 + 쓸 수 있는 키워드 목록.
// keys = { C: [], L: [], I: [] }
export function linkPrompt(keys, max = LINK_DEFAULT) {
  const lists = Object.keys(KINDS).map((k) => [k, [...new Set((keys?.[k] || []).filter((x) => KEY_RE.test(x)))]]).filter(([, l]) => l.length);
  if (!lists.length) return '';
  return [
    '# Lore links (dramaturg)',
    `End every response with exactly one <${LORE_TAG} keys=""></${LORE_TAG}> tag, after everything else. keys = up to ${max} keys, | separated, chosen only from the lists below: what the next response will most likely need, first the people present or about to enter, then the places and information involved. Never invent a key; leave it empty when nothing fits. The app uses these keys to load full sheets for the next response.`,
    ...lists.map(([k, l]) => `${k}_ (${{ C: 'people', L: 'places', I: 'information' }[k]}): ${l.join(', ')}`),
  ].join('\n');
}

// 글 속 마지막 lore 태그의 키워드
export function parseLoreKeys(text) {
  const src = String(text || '');
  const re = new RegExp(`<${LORE_TAG}\\b[^>]*?\\bkeys\\s*=\\s*("([^"]*)"|'([^']*)')`, 'gi');
  let m, last = null;
  while ((m = re.exec(src))) last = m[2] ?? m[3] ?? '';
  if (last == null) return [];
  return [...new Set(last.split(/[|,]/).map((x) => x.trim()).filter((x) => KEY_RE.test(x)))].slice(0, 12);
}

// 로어북 가로채기 계획: 고른 로어북의 C_/L_/I_ 항목은 키워드가 불렸을 때만 켠다. 「항상 켜짐」·키워드 없는 항목은 그대로.
export function wiPlan(entries, bookIds, keys) {
  const books = new Set(bookIds || []);
  const want = new Set(keys || []);
  const forced = [], disabled = [];
  for (const e of entries || []) {
    if (!e || !books.has(e.world_book_id) || e.disabled || e.constant) continue;
    const ks = (e.key || []).map((k) => String(k || '').trim()).filter((k) => KEY_RE.test(k));
    if (!ks.length) continue;
    if (ks.some((k) => want.has(k))) forced.push(e.id); else disabled.push(e.id);
  }
  return { forced, disabled };
}

// 카드 원본 → 이번 생성 전용 로어북 항목 내용
// post_history(금지 규칙)도 싣는다. {{original}}은 앱에서 카드 설명 전체가 되므로 뺀다.
export function cardSheet(card) {
  const parts = [`[${card?.name || ''} — full sheet]`];
  const rules = String(card?.post_history_instructions || '').replace(/\{\{\s*original\s*\}\}/gi, '');
  for (const [label, v] of [['Description', card?.description], ['Personality', card?.personality], ['Rules for this character', rules], ['Scenario', card?.scenario]]) {
    const t = nameChar(v, card?.name).trim();
    if (t) parts.push(`${label}:\n${t}`);
  }
  return parts.join('\n\n').slice(0, 12000);
}

// 이번 생성 전용 항목(앱의 항목 꼴을 모두 채운다)
export function sheetEntry(id, key, content, template = null) {
  const t = template || {};
  const num = (v, d) => (Number.isFinite(v) ? v : d);
  return {
    id, world_book_id: 'dramaturg', comment: key, disabled: false, constant: true, extensions: {},
    key: [key], keysecondary: [], position: num(t.position, 0), depth: num(t.depth, 4), role: t.role ?? null,
    priority: num(t.priority, 10), probability: 100, use_probability: false, content,
    automation_id: null, selective: false, selective_logic: 0, group_name: '', group_override: false, group_weight: 100,
    match_whole_words: false, case_sensitive: false, use_regex: false, prevent_recursion: true, exclude_recursion: true,
    delay_until_recursion: false, exclude_greeting: false, scan_depth: null, order_value: num(t.order_value, 100),
    sticky: 0, cooldown: 0, delay: 0,
  };
}

// ── 최초 정리하기: 카드 → 압축 블록 ───────────────────────────────────────────
const CARD_FIELD_MAX = 3500;
export function digestMessages(cards, { names = [], rel = true } = {}) {
  const src = cards.map((c) => [
    `@@${c.id} ${c.name}${c.core ? ' (core)' : ''}`,
    ...[['description', c.description], ['personality', c.personality], ['scenario', c.scenario]].map(([k, v]) => (String(v || '').trim() ? `${k}: ${String(v).trim().slice(0, CARD_FIELD_MAX)}` : '')).filter(Boolean),
  ].join('\n')).join('\n\n');
  const system = [
    'You condense roleplay character cards into a compact cast sheet that sits in a system prompt.',
    'For each card write exactly one block that starts with its marker line "@@<id>" and then one line:',
    '- core (marked core, or one of the few people the story turns on): - Name: { age · sex · seat | look | personality basis | charm | surface ↔ inner | desire / goal | fixed | role }',
    '- everyone else: - Name: { age · sex · seat | look | trait | role }',
    'Rules: keep the card\'s facts only, never invent; drop a field the card does not give; look = 2-4 telling visual details; seat = job or position in the world; charm = what draws people; fixed = what never changes however close they get; role = what this person does in the story.',
    'Use the card\'s language for names and proper nouns; keep every block under 450 characters.',
    rel ? 'After all blocks write "@@rel" and then up to 12 lines "- A ↔ B: relation" or "- A → B: feeling" for ties the cards actually state, including ties to people listed as already in the story.' : 'Do not write relationships.',
    'Output only the blocks, nothing else.',
  ].join('\n');
  const user = [names.length ? `Already in the story: ${names.join(', ')}` : '', 'Cards:', src].filter(Boolean).join('\n\n');
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

export function parseDigest(text, ids) {
  const want = new Set(ids || []);
  const blocks = {};
  let rel = null;
  const parts = String(text || '').replace(/\r/g, '').split(/^@@/m).slice(1);
  for (const p of parts) {
    const nl = p.indexOf('\n');
    const head = (nl < 0 ? p : p.slice(0, nl)).trim();
    const body = (nl < 0 ? '' : p.slice(nl + 1)).trim().replace(/^```\w*|```$/gm, '').trim();
    const id = head.split(/\s+/)[0];
    if (id === 'rel') { rel = body.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('-')).slice(0, 20).join('\n'); continue; }
    if (want.has(id) && body) blocks[id] = body.slice(0, STORY_MAX.block);
  }
  return { blocks, rel };
}

// ── 로어북 항목 나누기: 키워드 없는 항목 → C/L/I + 이름 ─────────────────────────
export function classifyMessages(entries) {
  const lines = entries.map((e) => `${e.id} | ${String(e.comment || '').replace(/\s+/g, ' ').slice(0, 60)} | ${(e.key || []).slice(0, 4).join(', ').slice(0, 80)} | ${String(e.content || '').replace(/\s+/g, ' ').slice(0, 90)}`);
  return [
    { role: 'system', content: [
      'You sort lorebook entries into three kinds: C = a person or a group of people, L = a place, I = any other information (organizations, items, rules, events, lore).',
      'For each entry write one line: <id> | <C|L|I> | <short name>',
      'short name = the entry\'s subject as written in the entry (a person\'s name, a place name, a topic), no spaces, max 20 characters. Never invent ids; skip an entry only when it has no clear subject.',
      'Output only the lines.',
    ].join('\n') },
    { role: 'user', content: lines.join('\n') },
  ];
}
export function parseClassify(text, ids) {
  const want = new Set(ids || []);
  const out = [];
  const seen = new Set();
  for (const line of String(text || '').split('\n')) {
    const m = /^\s*([\w-]{1,128})\s*\|\s*([CLI])\s*\|\s*(.+?)\s*$/.exec(line);
    if (!m || !want.has(m[1]) || seen.has(m[1])) continue;
    const key = makeKey(m[2], m[3]);
    if (!key) continue;
    seen.add(m[1]);
    out.push({ id: m[1], kind: m[2], key });
  }
  return out;
}

// 로어북마다 키워드 블록(화면 표시·연결란 목록용)
export function bookKeys(entries) {
  const out = { C: [], L: [], I: [], none: 0, constant: 0, total: 0 };
  for (const e of entries || []) {
    if (!e || e.disabled) continue;
    out.total++;
    if (e.constant) { out.constant++; continue; }
    const k = prefixKey(e.key);
    if (k) out[k[0]].push(k); else out.none++;
  }
  for (const k of Object.keys(KINDS)) out[k] = [...new Set(out[k])];
  return out;
}
export function mergeKeys(st, perBook) {
  const keys = { C: activeCast(st).map((c) => c.key).filter(Boolean), L: [], I: [] };
  for (const b of activeBooks(st)) {
    const k = perBook?.[b.id];
    if (!k) continue;
    for (const kind of Object.keys(KINDS)) keys[kind].push(...k[kind]);
  }
  for (const kind of Object.keys(KINDS)) keys[kind] = [...new Set(keys[kind])].slice(0, 200);
  return keys;
}

// 로어북 정보에 다는 세계 태그
export const BOOK_TAG_KEY = 'dramaturg_tags';
export const bookTags = (book) => (Array.isArray(book?.metadata?.[BOOK_TAG_KEY]) ? book.metadata[BOOK_TAG_KEY].filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim()) : []);


// 드라마투르그 · 이야기 구성 백엔드(0.6.0).
// host: { getStory(chatId,user), putStory(chatId,user,story), callModel(messages,user,maxTokens) }
// 고치는 것: 채팅 로어북 목록(드라마투르그가 붙인 것만 떼고 붙임), 로어북 정보의 세계 태그,
//           로어북 항목의 반응 키워드(C_/L_/I_ 하나를 더하기만 하고, 붙인 것은 기록해 「떼기」로 되돌림)
const CLASSIFY_BATCH = 120;

export function createStory(api, host) {
  const cacheOf = new Map(); // key → { at, v }
  const cached = async (key, ms, fn) => {
    const hit = cacheOf.get(key);
    if (hit && Date.now() - hit.at < ms) return hit.v;
    const v = await fn();
    cacheOf.set(key, { at: Date.now(), v });
    if (cacheOf.size > 300) cacheOf.clear();
    return v;
  };
  const drop = (prefix) => { for (const k of cacheOf.keys()) if (k.startsWith(prefix)) cacheOf.delete(k); };

  async function pages(fn, limit = 200, cap = 2000) {
    const out = [];
    for (let offset = 0; offset < cap; offset += limit) {
      const r = await fn(limit, offset);
      const data = Array.isArray(r?.data) ? r.data : Array.isArray(r) ? r : [];
      out.push(...data);
      if (data.length < limit || (Number.isFinite(r?.total) && out.length >= r.total)) break;
    }
    return out;
  }
  const allCards = (user) => cached(`${user}:cards`, 30000, async () => (await pages((limit, offset) => api.characters.list({ limit, offset, userId: user })))
    .map((c) => ({ id: c.id, name: c.name || '', tags: Array.isArray(c.tags) ? c.tags : [], books: Array.isArray(c.extensions?.world_book_ids) ? c.extensions.world_book_ids.filter((x) => STORY_ID_RE.test(x)) : [] })));
  const allBooks = (user) => cached(`${user}:books`, 30000, async () => (await pages((limit, offset) => api.world_books.list({ limit, offset, userId: user })))
    .map((b) => ({ id: b.id, name: b.name || '', tags: bookTags(b) })));
  const entriesOf = (bookId, user) => cached(`${user}:e:${bookId}`, 30000, async () => {
    try { return await pages((limit, offset) => api.world_books.entries.list(bookId, { limit, offset, userId: user }), 200, 3000); } catch { return []; }
  });
  const cardOf = (id, user) => cached(`${user}:card:${id}`, 60000, async () => { try { return await api.characters.get(id, user); } catch { return null; } });

  // 세계 태그로 모으기: 그 태그 카드 + 카드들에 연결된 로어북 + 세계 태그를 단 로어북
  async function scan(tag, user) {
    const [cards, books] = await Promise.all([allCards(user), allBooks(user)]);
    const tags = [...new Set([...cards.flatMap((c) => c.tags), ...books.flatMap((b) => b.tags)])].sort((a, b) => a.localeCompare(b, 'ko'));
    if (!tag) return { tags, cards: [], books: [], allCards: cards.map(({ id, name }) => ({ id, name })), allBooks: books.map(({ id, name, tags: t }) => ({ id, name, tags: t })) };
    const tc = cards.filter((c) => c.tags.includes(tag));
    const byId = new Map(books.map((b) => [b.id, b]));
    const bookIds = [...new Set([...tc.flatMap((c) => c.books), ...books.filter((b) => b.tags.includes(tag)).map((b) => b.id)])].filter((id) => byId.has(id));
    return {
      tags,
      cards: tc.map(({ id, name }) => ({ id, name })),
      books: bookIds.map((id) => ({ id, name: byId.get(id).name, tagged: byId.get(id).tags.includes(tag) })),
      allCards: cards.map(({ id, name }) => ({ id, name })),
      allBooks: books.map(({ id, name, tags: t }) => ({ id, name, tags: t })),
    };
  }

  // 태그로 다시 모은 목록을 지금 구성에 합친다(뺀 것·직접 넣은 것·블록은 남긴다).
  function mergeScan(st, found) {
    const cast = st.cast.slice();
    for (const c of found.cards) if (!cast.some((x) => x.charId === c.id)) cast.push({ charId: c.id, name: c.name, key: makeKey('C', c.name), off: false, core: false, extra: false, block: '', at: 0 });
    const books = st.books.slice();
    for (const b of found.books) if (!books.some((x) => x.id === b.id)) books.push({ id: b.id, name: b.name, off: false, extra: false });
    return normStory({ ...st, cast, books });
  }

  // 채팅 로어북: 드라마투르그가 붙인 것만 바꾼다.
  async function syncChatBooks(chatId, st, user) {
    const chat = await api.chats.get(chatId, user);
    if (!chat) throw new Error('채팅을 찾지 못했습니다.');
    const existing = Array.isArray(chat.metadata?.chat_world_book_ids) ? chat.metadata.chat_world_book_ids : [];
    const mine = new Set(st.attached);
    const userOwned = existing.filter((id) => !mine.has(id));
    const want = st.on ? activeBooks(st).map((b) => b.id) : [];
    const next = [...new Set([...userOwned, ...want])];
    const attached = want.filter((id) => !userOwned.includes(id));
    if (JSON.stringify(next) !== JSON.stringify(existing)) {
      await api.chats.update(chatId, { metadata: { ...(chat.metadata || {}), chat_world_book_ids: next } }, user);
    }
    return { ...st, attached };
  }

  // 구성을 저장할 때마다 채팅 로어북도 맞춘다(「저장」을 따로 안 눌러도 붙고 떨어지게).
  async function commit(chatId, st, user) {
    const synced = await syncChatBooks(chatId, normStory(st), user);
    await host.putStory(chatId, user, normStory(synced));
  }
  async function perBookKeys(st, user) {
    const out = {};
    for (const b of st.books) out[b.id] = bookKeys(await entriesOf(b.id, user));
    return out;
  }

  async function view(chatId, user) {
    const st = await host.getStory(chatId, user);
    return { story: st, bookKeys: await perBookKeys(st, user) };
  }

  async function save(chatId, raw, user) {
    const cur = await host.getStory(chatId, user);
    let st = normStory({ ...cur, ...raw, attached: cur.attached, keyed: cur.keyed });
    await commit(chatId, st, user);
    return view(chatId, user);
  }

  async function tagBook(bookId, tag, on, user) {
    if (!STORY_ID_RE.test(bookId) || !String(tag || '').trim()) throw new Error('로어북과 세계 태그를 골라 주세요.');
    const b = await api.world_books.get(bookId, user);
    if (!b) throw new Error('로어북을 찾지 못했습니다.');
    const tags = new Set(bookTags(b));
    if (on) tags.add(String(tag).trim()); else tags.delete(String(tag).trim());
    const metadata = { ...(b.metadata || {}) };
    if (tags.size) metadata[BOOK_TAG_KEY] = [...tags]; else delete metadata[BOOK_TAG_KEY];
    await api.world_books.update(bookId, { metadata }, user);
    drop(`${user}:books`);
    return { tags: [...tags] };
  }

  // 최초 정리하기: 블록 없는 카드(또는 고른 카드)만 모델 1회 + 키워드 없는 로어북 항목 나누기
  async function digest(chatId, { ids = null, books = true } = {}, user) {
    let st = await host.getStory(chatId, user);
    const cast = activeCast(st);
    const target = ids ? cast.filter((c) => ids.includes(c.charId)) : cast.filter((c) => !c.block);
    const report = { cards: 0, keys: 0, calls: 0 };
    if (target.length) {
      const cards = [];
      for (const c of target) {
        const card = await cardOf(c.charId, user);
        if (card) cards.push({ id: c.charId, name: card.name || c.name, core: c.core, description: card.description, personality: card.personality, scenario: card.scenario });
      }
      const others = cast.filter((c) => !target.includes(c)).map((c) => c.name);
      if (cards.length) {
        const text = await host.callModel(digestMessages(cards, { names: others, rel: true }), user, 4000, chatId);
        report.calls++;
        const { blocks, rel } = parseDigest(text, cards.map((c) => c.id));
        st = { ...st, cast: st.cast.map((c) => (blocks[c.charId] ? { ...c, block: blocks[c.charId], at: Date.now() } : c)) };
        if (rel) {
          const old = st.rel.split('\n').map((l) => l.trim()).filter(Boolean);
          st.rel = [...old, ...rel.split('\n').filter((l) => !old.includes(l.trim()))].join('\n');
        }
        report.cards = Object.keys(blocks).length;
      }
    }
    if (books) {
      const keyed = st.keyed.slice();
      for (const b of activeBooks(st)) {
        const todo = (await entriesOf(b.id, user)).filter((e) => !e.disabled && !e.constant && !prefixKey(e.key));
        for (let i = 0; i < todo.length; i += CLASSIFY_BATCH) {
          const batch = todo.slice(i, i + CLASSIFY_BATCH);
          const text = await host.callModel(classifyMessages(batch), user, 3000, chatId);
          report.calls++;
          for (const r of parseClassify(text, batch.map((e) => e.id))) {
            const e = batch.find((x) => x.id === r.id);
            await api.world_books.entries.update(e.id, { key: [...(e.key || []), r.key] }, user);
            keyed.push({ entryId: e.id, bookId: b.id, key: r.key });
            report.keys++;
          }
        }
        drop(`${user}:e:${b.id}`);
      }
      st = { ...st, keyed };
    }
    st = normStory(st);
    await commit(chatId, st, user);
    return { ...(await view(chatId, user)), report };
  }

  // 붙인 키워드 떼기(로어북 하나 또는 전부)
  async function unkey(chatId, bookId, user) {
    const st = await host.getStory(chatId, user);
    const keep = [], done = [];
    for (const k of st.keyed) {
      if (bookId && k.bookId !== bookId) { keep.push(k); continue; }
      try {
        const e = await api.world_books.entries.get(k.entryId, user);
        if (e) await api.world_books.entries.update(k.entryId, { key: (e.key || []).filter((x) => x !== k.key) }, user);
        done.push(k);
      } catch { keep.push(k); }
      drop(`${user}:e:${k.bookId}`);
    }
    await commit(chatId, normStory({ ...st, keyed: keep }), user);
    return { ...(await view(chatId, user)), removed: done.length };
  }

  // 키워드 직접 고치기(항목 하나)
  async function setEntryKey(chatId, { bookId, entryId, kind, name }, user) {
    const e = await api.world_books.entries.get(entryId, user);
    if (!e) throw new Error('항목을 찾지 못했습니다.');
    const key = kind ? makeKey(kind, name) : '';
    const old = prefixKey(e.key);
    const keys = (e.key || []).filter((x) => x !== old);
    if (key) keys.push(key);
    await api.world_books.entries.update(entryId, { key: keys }, user);
    const st = await host.getStory(chatId, user);
    const keyed = st.keyed.filter((k) => k.entryId !== entryId);
    if (key) keyed.push({ entryId, bookId, key });
    await commit(chatId, normStory({ ...st, keyed }), user);
    drop(`${user}:e:${bookId}`);
    return view(chatId, user);
  }
  async function bookEntries(bookId, user) {
    return (await entriesOf(bookId, user)).filter((e) => !e.disabled).map((e) => ({ id: e.id, comment: e.comment || '', key: prefixKey(e.key), keys: (e.key || []).filter((k) => k !== prefixKey(e.key)).slice(0, 4), constant: !!e.constant }));
  }

  // 작업실에서 저장한 결과를 이야기 구성에 잇는다.
  async function onStudioSaved(chatId, saved, kind, user) {
    const st = await host.getStory(chatId, user);
    if (!st.on || !saved?.id) return;
    if (saved.type === 'card') {
      if (st.cast.some((c) => c.charId === saved.id)) return;
      await commit(chatId, normStory({ ...st, cast: [...st.cast, { charId: saved.id, name: saved.name, extra: true }] }), user);
      drop(`${user}:cards`);
      return;
    }
    if (saved.type === 'entry' && saved.bookId) {
      const key = makeKey(kind === 'person' ? 'C' : saved.group === 'L' ? 'L' : 'I', saved.name);
      const e = await api.world_books.entries.get(saved.id, user);
      if (e && key && !prefixKey(e.key)) await api.world_books.entries.update(saved.id, { key: [...(e.key || []), key] }, user);
      let next = { ...st, keyed: key ? [...st.keyed, { entryId: saved.id, bookId: saved.bookId, key }] : st.keyed };
      if (!st.books.some((b) => b.id === saved.bookId)) {
        let name = '';
        try { name = (await api.world_books.get(saved.bookId, user))?.name || ''; } catch {}
        next = { ...next, books: [...st.books, { id: saved.bookId, name, extra: true }] };
      }
      await commit(chatId, next, user);
      drop(`${user}:e:${saved.bookId}`);
    }
  }

  // 프롬프트에 넣을 두 글
  async function promptParts(chatId, user) {
    const st = await host.getStory(chatId, user);
    if (!st.on) return null;
    const keys = mergeKeys(st, await perBookKeys(st, user));
    return { story: storyPrompt(st), link: linkPrompt(keys, st.link) };
  }

  // 로어북 가로채기: 직전 응답 lore 태그 키워드 → 카드 원본 + C_/L_/I_ 항목만 켜기
  async function worldInfo(ctx) {
    try {
      const chatId = ctx?.chatId, user = ctx?.userId;
      if (!STORY_ID_RE.test(chatId || '') || typeof user !== 'string' || !user) return undefined;
      const st = await host.getStory(chatId, user);
      if (!st.on) return undefined;
      const msgs = Array.isArray(ctx.messages) ? ctx.messages : [];
      let keys = [];
      for (let i = msgs.length - 1; i >= 0; i--) {
        const m = msgs[i];
        if (m?.role === 'assistant' && !m.is_user) { keys = parseLoreKeys(m.content); break; }
      }
      const want = new Set(keys);
      const plan = wiPlan(ctx.entries, activeBooks(st).map((b) => b.id), keys);
      const tpl = (ctx.entries || []).find((e) => !e.constant) || null;
      const additionalEntries = [];
      for (const c of activeCast(st)) {
        if (!want.has(c.key)) continue;
        const card = await cardOf(c.charId, user);
        if (card) additionalEntries.push(sheetEntry(`card-${c.charId}`, c.key, cardSheet(card), tpl));
      }
      if (!plan.forced.length && !plan.disabled.length && !additionalEntries.length) return undefined;
      return { forced: plan.forced, disabled: plan.disabled, additionalEntries };
    } catch (error) {
      try { api.log?.warn?.(`드라마투르그: 이야기 구성 로어북을 적용하지 못했습니다 — ${error?.message || error}`); } catch {}
      return undefined;
    }
  }

  async function run(payload, user) {
    const chatId = payload.chatId;
    const needChat = () => { if (!STORY_ID_RE.test(chatId || '')) throw new Error('채팅을 먼저 열어 주세요.'); };
    switch (payload.type) {
      case 'storyLoad': { needChat(); const v = await view(chatId, user); return { ...v, scan: await scan(v.story.tag, user) }; }
      case 'storyScan': {
        needChat();
        const found = await scan(String(payload.tag || ''), user);
        if (!payload.apply) return { scan: found };
        const st = mergeScan({ ...(await host.getStory(chatId, user)), tag: String(payload.tag || '') }, found);
        await commit(chatId, st, user);
        return { ...(await view(chatId, user)), scan: found };
      }
      case 'storySave': { needChat(); return save(chatId, payload.story || {}, user); }
      case 'storyTagBook': { const r = await tagBook(payload.bookId, payload.tag, payload.on !== false, user); return { ...r, ...(STORY_ID_RE.test(chatId || '') ? { scan: await scan(String(payload.tag || ''), user) } : {}) }; }
      case 'storyDigest': { needChat(); return digest(chatId, { ids: Array.isArray(payload.ids) ? payload.ids : null, books: payload.books !== false }, user); }
      case 'storyUnkey': { needChat(); return unkey(chatId, payload.bookId || null, user); }
      case 'storyEntries': { return { entries: await bookEntries(payload.bookId, user) }; }
      case 'storySetKey': { needChat(); return setEntryKey(chatId, payload, user); }
      case 'storyCard': {
        if (!STORY_ID_RE.test(payload.charId || '')) throw new Error('카드를 골라 주세요.');
        const c = await cardOf(payload.charId, user);
        if (!c) throw new Error('카드를 찾지 못했습니다.');
        return { card: { name: c.name || '', description: c.description || '', personality: c.personality || '', scenario: c.scenario || '', system_prompt: c.system_prompt || '' } };
      }
      case 'storyPreview': { needChat(); return { parts: await promptParts(chatId, user) }; }
      default: return null;
    }
  }

  return { run, worldInfo, promptParts, onStudioSaved, LORE_TAG };
}


// 드라마투르그 · 백엔드 서비스. 저장은 확장 사용자별 저장소(userStorage)만 쓴다.
//   settings.json      { judgment: string|null, exclude: { [presetId]: string[] }, files: FileMeta[], ledgerKeep: number, sets: id[], jsx: id[] }
//   sets/<id>.json      묶음 { id, name, header, components: [{ id, tag, kind, source, code, jsxId, formatLine, enabled }], guides: [{ id, name, text, enabled }] }
//   jsx/<id>.json       JSX 보관함 { id, name, tag, code }  (묶음의 컴포넌트가 source:'link'로 불러 씀)
//   chats/<chatId>.json { judgment: boolean, sets: id[], length: {min,max}|null }   (판정 사용, 이 채팅에서 쓰는 묶음들, 응답 분량)
//   files/<name>        첨부 파일 원본(이미지·JSON 등)
//   dice/<chatId>.json  { [userMessageId]: { hash, rolls: [{ d1, d2, at }] } }
const ID_RE = /^[\w-]{1,128}$/;
const validId = (v) => typeof v === 'string' && ID_RE.test(v);
const MAX_DICE = 400;
const MAX_ROLLS = 20;
const MAX_FILE = 4 * 1024 * 1024;
const FILE_NAME_RE = /^[^\\/:*?"<>|\u0000-\u001f]{1,80}$/;
const MAX_CODE = 200000;
const MAX_GUIDE = 20000;
const MAX_SETS = 50;
const MAX_JSX = 100;
const MAX_ITEMS = 20; // 묶음 하나의 컴포넌트·지침 수
const MAX_NAME = 60;
const MAX_EXAMPLES = 50000; // 예시 호출(화면 미리 보기용, 프롬프트에 안 들어감)
const RESERVED_TAG = /^(check|dice|lore|viewers)$/i;
// 태그 이름 = 코드의 함수 이름이라 -는 쓸 수 없다. 저장할 때만 막는다(예전에 저장한 것은 그대로 읽는다).
function checkTag(tag, where = '') {
  if (!TAG_NAME_RE.test(tag) || tag.includes('-')) throw new Error(`${where}태그 이름은 영문으로 시작하고 영문·숫자·_만 씁니다(40자까지). 코드의 함수 이름과 같아야 합니다.`);
  if (RESERVED_TAG.test(tag)) throw new Error(`${where}「${tag}」는 드라마투르그가 쓰는 이름입니다. 다른 이름을 써 주세요.`);
}

export function createService(api) {
  const studio = createStudio(api, { tuneTargets, tuneWrite, onSaved: (chatId, saved, kind, user) => story.onStudioSaved(chatId, saved, kind, user) });
  const story = createStory(api, {
    getStory: async (chatId, user) => (await chatRec(chatId, user)).story,
    putStory: async (chatId, user, st) => { await saveChatRec(chatId, user, { story: normStory(st) }); },
    // 연결: 작업실에 정한 연결 → 없으면 이 채팅에 고정한 연결 → 없으면 앱 기본.
    callModel: async (messages, user, maxTokens = 3000, chatId = '') => {
      const st = await readJson('studio/settings.json', user, {});
      const req = { type: 'quiet', messages, parameters: { max_tokens: maxTokens, temperature: 0.3 }, userId: user };
      let conn = String(st?.connectionId || '');
      if (!conn && chatId) conn = String((await api.chats.get(chatId, user).catch(() => null))?.metadata?.connection_profile_id || '');
      if (conn) req.connection_id = conn;
      const r = await api.generate.quiet(req);
      const text = typeof r === 'string' ? r : r?.content ?? '';
      if (!String(text).trim()) throw new Error('모델 응답이 비었습니다.');
      return String(text);
    },
  });
  const readJson = async (path, user, fallback) => {
    try {
      if (!(await api.userStorage.exists(path, user))) return fallback;
      return await api.userStorage.getJson(path, { userId: user, fallback });
    } catch { return fallback; }
  };
  const writeJson = (path, value, user) => api.userStorage.setJson(path, value, { userId: user, indent: 2 });

  // 매크로 처리 단계는 자주 불리므로 사용자별로 켜진 채팅·제외 블록 id를 메모리에 둔다.
  const cache = new Map(); // user → { settings, enabled: Map<chatId, rec>, sets: Map, jsx: Map }
  const userCache = async (user) => {
    let c = cache.get(user);
    if (!c) {
      const settings = cleanSettings(await readJson('settings.json', user, {}));
      const sets = new Map();
      const jsx = new Map();
      for (const id of settings.jsx) { const j = cleanJsx(await readJson(`jsx/${id}.json`, user, null)); if (j && j.id === id) jsx.set(id, j); }
      for (const id of settings.sets) { const x = cleanSet(await readJson(`sets/${id}.json`, user, null)); if (x && x.id === id) sets.set(id, x); }
      settings.sets = settings.sets.filter((id) => sets.has(id));
      settings.jsx = settings.jsx.filter((id) => jsx.has(id));
      c = { settings, enabled: new Map(), sets, jsx };
      cache.set(user, c);
    }
    return c;
  };
  const newId = (p) => `${p}${Date.now().toString(36)}${Math.floor(rand() * 1e8).toString(36)}`;

  // 묶음의 컴포넌트를 실제 코드·태그·형식 줄로 푼다(연결된 JSX는 보관함에서).
  function resolveComp(c, comp) {
    let code = comp.code, tag = comp.tag, at = comp.updatedAt || 0, broken = false, libExamples = '';
    if (comp.source === 'link') {
      const j = c.jsx.get(comp.jsxId);
      if (j) { code = j.code; tag = j.tag; at = Math.max(at, j.updatedAt || 0); libExamples = j.examples || ''; } else broken = true;
    }
    const auto = TAG_NAME_RE.test(tag) ? formatLine(tag, propsFromCode(code), usesBody(code)) : '';
    return { id: comp.id, tag, kind: comp.kind, enabled: comp.enabled, source: comp.source, jsxId: comp.jsxId, code, updatedAt: at, broken, autoFormat: auto, rawFormat: comp.formatLine, formatLine: comp.formatLine || auto, rawExamples: comp.examples || '', examples: comp.examples || libExamples };
  }
  const resolveSet = (c, set) => ({ ...set, components: set.components.map((x) => resolveComp(c, x)) });
  const orderedSets = (c) => c.settings.sets.map((id) => c.sets.get(id)).filter(Boolean);
  const excludedIds = (c) => new Set(Object.values(c.settings.exclude).flat());

  // 연출 메모: once = 다음 응답 1회(같은 사용자 입력의 다시 생성까지), keep = 끌 때까지
  function normNotes(n) {
    const once = n?.once && String(n.once.text || '').trim() ? { text: String(n.once.text).slice(0, NOTE_MAX), turn: typeof n.once.turn === 'string' ? n.once.turn : null, at: Number(n.once.at) || Date.now() } : null;
    const keep = (Array.isArray(n?.keep) ? n.keep : []).filter((x) => validId(x?.id) && String(x?.text || '').trim()).slice(0, 10)
      .map((x) => ({ id: x.id, text: String(x.text).slice(0, NOTE_MAX), on: x.on !== false, at: Number(x.at) || Date.now() }));
    return { once, keep };
  }
  async function chatRec(chatId, user) {
    const c = await userCache(user);
    if (c.enabled.has(chatId)) return c.enabled.get(chatId);
    const raw = await readJson(`chats/${chatId}.json`, user, {});
    // 0.1의 { enabled }는 판정 사용으로 옮긴다.
    const rec = {
      judgment: typeof raw?.judgment === 'boolean' ? raw.judgment : raw?.enabled === true,
      sets: Array.isArray(raw?.sets) ? raw.sets.filter(validId) : [],
      length: normLength(raw?.length),
      notes: normNotes(raw?.notes),
      stance: normStance(raw?.stance, raw?.agency),
      viewers: normViewers(raw?.viewers),
      story: normStory(raw?.story),
    };
    c.enabled.set(chatId, rec);
    return rec;
  }
  const judgmentOn = async (chatId, user) => (await chatRec(chatId, user)).judgment;
  async function saveChatRec(chatId, user, patch) {
    const rec = { ...(await chatRec(chatId, user)), ...patch };
    await writeJson(`chats/${chatId}.json`, rec, user);
    (await userCache(user)).enabled.set(chatId, rec);
    return rec;
  }

  async function saveSettings(user, patch) {
    const c = await userCache(user);
    c.settings = cleanSettings({ ...c.settings, ...patch });
    await writeJson('settings.json', c.settings, user);
    return c.settings;
  }

  // 주사위 기록 ---------------------------------------------------------------
  const rand = () => {
    try {
      const a = new Uint32Array(1);
      globalThis.crypto.getRandomValues(a);
      return a[0] / 4294967296;
    } catch { return Math.random(); }
  };
  const readDice = (chatId, user) => readJson(`dice/${chatId}.json`, user, {});
  async function writeDice(chatId, map, user) {
    const keys = Object.keys(map);
    if (keys.length > MAX_DICE) {
      keys.sort((a, b) => lastAt(map[a]) - lastAt(map[b]));
      for (const k of keys.slice(0, keys.length - MAX_DICE)) delete map[k];
    }
    await writeJson(`dice/${chatId}.json`, map, user);
  }
  const lastAt = (r) => r?.rolls?.[r.rolls.length - 1]?.at || 0;
  // 회차 번호: 오래된 기록이 잘려도 번호는 이어진다.
  const nextN = (rolls) => (rolls || []).reduce((m, r, i) => Math.max(m, r.n || i + 1), 0) + 1;

  // 이번 생성에 쓸 주사위. 입력이 같으면(스와이프·다시 생성) 같은 주사위.
  async function diceFor(chatId, turn, gen, user, dry) {
    const map = await readDice(chatId, user);
    const rec = map[turn.id];
    const hash = hashText(turn.content);
    const current = rec?.rolls?.length ? rec.rolls[rec.rolls.length - 1] : null;
    if (gen === 'continue') return current;
    if (current && rec.hash === hash) return current;
    const keep = rec?.hash === hash ? rec.rolls : [];
    const r = { ...roll2d6(rand), at: Date.now(), n: nextN(keep), by: 'input' };
    if (dry) return r;
    map[turn.id] = { hash, rolls: [...keep, r].slice(-MAX_ROLLS) };
    await writeDice(chatId, map, user);
    return r;
  }

  // 상태 읽기 → 채팅 메타데이터 dramaturg -------------------------------------
  // 이 채팅에서 쓰는 묶음 중 상태 읽기가 있는 첫 묶음을 따른다. 다른 확장이 읽는다.
  const chatRead = (c, rec) => rec.sets.map((id) => c.sets.get(id)).find((x) => x?.read)?.read || null;
  const metaSig = new Map(); // chatId → 마지막으로 쓴 값(같으면 다시 안 씀)
  async function syncMeta(chatId, user, msgs = null) {
    if (!api.chats?.get || !api.chats?.update) return null;
    const c = await userCache(user);
    const rec = await chatRec(chatId, user);
    const read = chatRead(c, rec);
    const chat = await api.chats.get(chatId, user);
    if (!chat) return null;
    const prev = chat.metadata?.dramaturg ?? null;
    let next = null;
    if (read) {
      let list = msgs;
      if (!list && api.chat?.getMessages) {
        try {
          const raw = await api.chat.getMessages(chatId);
          list = (Array.isArray(raw) ? raw : []).map((m) => ({ id: m.id, role: m.role || (m.is_user ? 'user' : 'assistant'), content: typeof m.content === 'string' ? m.content : '' }));
        } catch { list = []; }
      }
      const sameRead = prev && JSON.stringify(prev.read) === JSON.stringify(read);
      next = stateMeta(read, foldState(list || [], read), sameRead ? prev.cast : []);
    }
    const sig = JSON.stringify(next);
    if (sig === JSON.stringify(prev)) { metaSig.set(chatId, sig); return next; }
    const md = { ...(chat.metadata || {}) };
    if (next) md.dramaturg = next; else delete md.dramaturg;
    await api.chats.update(chatId, { metadata: md }, user);
    metaSig.set(chatId, sig);
    return next;
  }
  const historyAsChat = (list) => list.filter((m) => m?.__isChatHistory === true && (m.role === 'user' || m.role === 'assistant')).map((m) => ({
    id: typeof m.sourceMessageId === 'string' ? m.sourceMessageId : '',
    role: m.role,
    content: typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.map((p) => p?.text || '').join('') : '',
  }));

  // 연결 → 모델 이름(모델별 보정용). 1분 동안 기억한다.
  const connCache = new Map();
  async function connectionsOf(user) {
    const hit = connCache.get(user);
    if (hit && Date.now() - hit.at < 60000) return hit.list;
    let list = [];
    try { list = ((await api.connections?.list?.(user)) || []).map((x) => ({ id: x.id, name: x.name, model: String(x.model || ''), isDefault: !!x.is_default })); } catch {}
    connCache.set(user, { at: Date.now(), list });
    return list;
  }
  async function modelOf(connectionId, user) {
    const list = await connectionsOf(user);
    const x = list.find((k) => k.id === connectionId) || (!connectionId && list.find((k) => k.isDefault));
    return x?.model || '';
  }

  // 인터셉터 -----------------------------------------------------------------
  async function intercept(messages, context) {
    try {
      const chatId = context?.chatId;
      const user = context?.userId;
      const gen = context?.generationType;
      if (!validId(chatId) || typeof user !== 'string' || !user) return messages;
      if (gen === 'quiet' || gen === 'impersonate') return messages;
      const rec = await chatRec(chatId, user);
      const c = await userCache(user);
      const active = rec.sets.map((id) => c.sets.get(id)).filter(Boolean).map((x) => resolveSet(c, x));
      const hasNotes = !!rec.notes.once || rec.notes.keep.some((x) => x.on);
      const hasStance = Object.values(rec.stance).some((v) => v != null);
      // 지난 응답의 시청자 채팅은 끈 뒤에도 프롬프트에서 뺀다.
      const oldViewers = Array.isArray(messages) && messages.some((m) => m?.__isChatHistory === true && m.role === 'assistant' && typeof m.content === 'string' && /<viewers\b/i.test(m.content));
      const storyOn = rec.story?.on === true;
      if (!rec.judgment && !active.length && !rec.length && !hasNotes && !hasStance && !rec.viewers && !oldViewers && !storyOn) return messages;
      let list = Array.isArray(messages) ? messages : [];
      if (oldViewers) list = trimLedgers(list, [VIEWERS_TAG], 0);
      // 상태 읽기: 자르기 전 대화 기록으로 채팅 메타데이터를 맞춘다(뒤에 도는 다른 확장이 읽음).
      if (active.some((x) => x.read) && !context.isDryRun) {
        try { await syncMeta(chatId, user, historyAsChat(list)); } catch (e) { try { api.log?.warn?.(`드라마투르그: 상태를 쓰지 못했습니다 — ${e?.message || e}`); } catch {} }
      }

      // 블록 제외(매크로가 없는 블록): 판정을 쓸 때만, 지금 프리셋의 고른 블록 글을 뺀다.
      const presetId = context.presetId;
      const ids = rec.judgment && presetId ? c.settings.exclude[presetId] || [] : [];
      if (ids.length && api.presets?.blocks?.get) {
        const texts = [];
        for (const id of ids) {
          try {
            const b = await api.presets.blocks.get(presetId, id, user);
            if (b && typeof b.content === 'string' && !b.content.includes('{{')) texts.push(b.content);
          } catch {}
        }
        list = stripBlocks(list, texts).messages;
      }

      // 이 채팅의 묶음: 기록장 태그는 최근 n개 응답 것만 프롬프트에 남긴다.
      const enabledComps = active.flatMap((x) => x.components.filter((k) => k.enabled && !k.broken));
      const ledgerTags = [...new Set(enabledComps.filter((k) => k.kind !== 'card').map((k) => k.tag))];
      if (ledgerTags.length) list = trimLedgers(list, ledgerTags, c.settings.ledgerKeep);

      const breakdown = [];
      // 이야기 구성: 나레이터·출연진은 첫 대화 기록 앞에, 연결란 규칙은 끝쪽에. 지난 lore 태그는 마지막 것만 남긴다.
      let storyLink = '';
      if (storyOn) {
        list = trimLedgers(list, [LORE_TAG], 1);
        const parts = await story.promptParts(chatId, user);
        if (parts?.story) {
          let at = list.findIndex((m) => m?.__isChatHistory === true);
          if (at < 0) at = list.length;
          list = list.slice();
          list.splice(at, 0, { role: 'system', content: parts.story });
          breakdown.push({ messageIndex: at, name: '드라마투르그 · 이야기' });
        }
        storyLink = parts?.link || '';
      }
      const turn = rec.judgment ? lastUserTurn(list) : null;
      const d = turn ? await diceFor(chatId, turn, gen, user, context.isDryRun === true) : null;
      if (d) {
        const text = `${c.settings.judgment || DEFAULT_JUDGMENT}\n\n${diceLine(d.d1, d.d2)}`;
        const r = injectJudgment(list, text);
        list = r.messages;
        if (r.at >= 0) breakdown.push({ messageIndex: r.at, name: '드라마투르그 · 판정' });
      }
      const cmpText = componentPrompt(active.map((x) => ({
        name: x.name, header: x.header,
        components: x.components.filter((k) => k.enabled && !k.broken),
        guides: x.guides.filter((g) => g.enabled).map((g) => g.text),
      })));
      if (cmpText) {
        const r = injectJudgment(list, cmpText);
        list = r.messages;
        for (const b of breakdown) if (b.messageIndex >= r.at) b.messageIndex++;
        if (r.at >= 0) breakdown.push({ messageIndex: r.at, name: '드라마투르그 · 형식' });
      }
      if (storyLink) {
        const r = injectJudgment(list, storyLink);
        list = r.messages;
        for (const b of breakdown) if (b.messageIndex >= r.at) b.messageIndex++;
        if (r.at >= 0) breakdown.push({ messageIndex: r.at, name: '드라마투르그 · 연결' });
      }
      // 연출 메모: 1회 메모는 처음 쓰인 사용자 입력에 묶고, 새 입력이 오면 지운다(다시 생성·스와이프에는 남음).
      if (hasNotes) {
        const notes = rec.notes;
        let once = notes.once;
        const t = lastUserTurn(list);
        if (once && !context.isDryRun && t) {
          if (!once.turn) { once = { ...once, turn: t.id }; await saveChatRec(chatId, user, { notes: { ...notes, once } }); }
          else if (once.turn !== t.id) { once = null; await saveChatRec(chatId, user, { notes: { ...notes, once: null } }); }
        }
        const noteText = notePrompt([once?.text, ...notes.keep.filter((x) => x.on).map((x) => x.text)]);
        if (noteText) {
          const r = injectJudgment(list, noteText);
          list = r.messages;
          for (const b of breakdown) if (b.messageIndex >= r.at) b.messageIndex++;
          if (r.at >= 0) breakdown.push({ messageIndex: r.at, name: '드라마투르그 · 연출 메모' });
        }
      }
      // 응답 분량: 맨 마지막(사용자 입력 바로 앞)에. 직전 응답이 짧았으면 한 줄 더.
      if (rec.length) {
        const prev = lastAssistantText(list);
        const lenText = lengthPrompt(rec.length, prev == null ? null : proseLength(prev));
        const r = injectJudgment(list, lenText);
        list = r.messages;
        for (const b of breakdown) if (b.messageIndex >= r.at) b.messageIndex++;
        if (r.at >= 0) breakdown.push({ messageIndex: r.at, name: '드라마투르그 · 분량' });
      }
      // 시청자 채팅: n턴마다. 이어 쓰기에는 넣지 않는다.
      if (rec.viewers && gen !== 'continue' && viewersDue(list, rec.viewers.every)) {
        const r = injectJudgment(list, viewersPrompt());
        list = r.messages;
        for (const b of breakdown) if (b.messageIndex >= r.at) b.messageIndex++;
        if (r.at >= 0) breakdown.push({ messageIndex: r.at, name: '드라마투르그 · 시청자 채팅' });
      }
      // 연기 수위(사칭·세계·인물·유저 취급): 사용자 입력 바로 앞, 맨 마지막에. 세계·인물은 모델별 보정을 더한다.
      if (hasStance) {
        const model = await modelOf(context.connectionId, user);
        const st = effectiveStance(rec.stance, model ? c.settings.modelBias[model] : null);
        const r = injectJudgment(list, stancePrompt(st));
        list = r.messages;
        for (const b of breakdown) if (b.messageIndex >= r.at) b.messageIndex++;
        if (r.at >= 0) breakdown.push({ messageIndex: r.at, name: '드라마투르그 · 연기 수위' });
      }
      return breakdown.length ? { messages: list, breakdown } : list;
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      try { api.log?.warn?.(`드라마투르그: 판정을 넣지 못했습니다 — ${error?.message || error}`); } catch {}
      return messages;
    }
  }

  // 매크로 처리 단계: 고른 블록(매크로가 든 것)을 원문 단계에서 비운다. 블록 id로 찾는다.
  async function macro(ctx) {
    try {
      if (ctx?.phase !== 'prompt') return;
      const id = ctx.env?.promptBlock?.id;
      const chatId = ctx.env?.chat?.id;
      const user = ctx.userId;
      if (!id || !validId(chatId) || typeof user !== 'string' || !user) return;
      const c = await userCache(user);
      if (!excludedIds(c).has(id)) return;
      if (!(await judgmentOn(chatId, user))) return;
      return { text: '', volatile: true };
    } catch { return; }
  }

  // 화면 요청 ----------------------------------------------------------------
  async function run(payload, user) {
    const chatId = payload.chatId;
    if (typeof payload.type === 'string' && payload.type.startsWith('story')) return story.run(payload, user);
    switch (payload.type) {
      case 'load': {
        const c = await userCache(user);
        const conns = await connectionsOf(user);
        const out = { judgment: c.settings.judgment, defaultJudgment: DEFAULT_JUDGMENT, chatJudgment: false, preset: null, blocks: [], excluded: [],
          ...library(c), files: c.settings.files, ledgerKeep: c.settings.ledgerKeep, chatSets: [],
          modelBias: c.settings.modelBias, models: [...new Set(conns.map((x) => x.model).filter(Boolean))], connections: conns };
        if (!validId(chatId)) return out;
        const rec = await chatRec(chatId, user);
        out.chatJudgment = rec.judgment;
        out.chatSets = rec.sets.filter((id) => c.sets.has(id));
        out.chatLength = rec.length;
        out.chatViewers = rec.viewers;
        out.chatNotes = rec.notes;
        out.chatStance = rec.stance;
        try { out.chatState = (await api.chats?.get?.(chatId, user))?.metadata?.dramaturg || null; } catch { out.chatState = null; }
        try {
          const active = await api.presets.getActive(chatId, user);
          const pid = active?.preset_id || null;
          if (pid) {
            const blocks = await api.presets.blocks.list(pid, user);
            const preset = await api.presets.get(pid, user).catch(() => null);
            out.preset = { id: pid, name: preset?.name || '' };
            out.blocks = (blocks || []).filter((b) => b.marker !== 'category' && !b.marker).map((b) => ({
              id: b.id, name: b.name, enabled: b.enabled, macro: String(b.content || '').includes('{{'), size: String(b.content || '').length,
            }));
            out.excluded = c.settings.exclude[pid] || [];
          }
        } catch (e) { out.presetError = e?.message || String(e); }
        return out;
      }
      case 'noteAdd': {
        // mode: once(다음 응답 1회, 있던 1회 메모는 바꿈) | keep(끌 때까지)
        if (!validId(chatId)) throw new Error('채팅이 없습니다');
        const text = String(payload.text || '').trim().slice(0, NOTE_MAX);
        if (!text) throw new Error('메모가 비었습니다.');
        const notes = (await chatRec(chatId, user)).notes;
        const next = payload.mode === 'keep'
          ? { ...notes, keep: [{ id: `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text, on: true, at: Date.now() }, ...notes.keep].slice(0, 10) }
          : { ...notes, once: { text, turn: null, at: Date.now() } };
        return { chatNotes: (await saveChatRec(chatId, user, { notes: next })).notes };
      }
      case 'noteEdit': {
        // id: 'once' 또는 지속 메모 id. on(켜기·끄기), text(고치기), remove(지우기)
        if (!validId(chatId)) throw new Error('채팅이 없습니다');
        const notes = (await chatRec(chatId, user)).notes;
        let next;
        if (payload.id === 'once') next = { ...notes, once: payload.remove || !notes.once ? null : { ...notes.once, text: String(payload.text ?? notes.once.text).trim().slice(0, NOTE_MAX) || notes.once.text } };
        else next = { ...notes, keep: notes.keep.flatMap((x) => (x.id !== payload.id ? [x] : payload.remove ? [] : [{ ...x, on: typeof payload.on === 'boolean' ? payload.on : x.on, text: String(payload.text ?? x.text).trim().slice(0, NOTE_MAX) || x.text }])) };
        return { chatNotes: (await saveChatRec(chatId, user, { notes: next })).notes };
      }
      case 'setChat': {
        if (!validId(chatId)) throw new Error('채팅이 없습니다');
        const c = await userCache(user);
        const patch = {};
        if (typeof payload.judgment === 'boolean') patch.judgment = payload.judgment;
        if ('viewers' in payload) patch.viewers = normViewers(payload.viewers);
        if (payload.stance && typeof payload.stance === 'object') patch.stance = normStance({ ...(await chatRec(chatId, user)).stance, ...payload.stance });
        if (Array.isArray(payload.sets)) patch.sets = [...new Set(payload.sets.filter((id) => validId(id) && c.sets.has(id)))];
        if ('length' in payload) {
          if (payload.length == null) patch.length = null;
          else {
            const len = normLength(payload.length);
            if (!len) throw new Error('분량은 100~20000자, 최소 ≤ 최대로 적어 주세요.');
            patch.length = len;
          }
        }
        const rec = await saveChatRec(chatId, user, patch);
        let chatState = null;
        if ('sets' in patch) { try { chatState = await syncMeta(chatId, user); } catch {} }
        return { chatJudgment: rec.judgment, chatSets: rec.sets, chatLength: rec.length, chatStance: rec.stance, chatViewers: rec.viewers, ...('sets' in patch ? { chatState } : {}) };
      }
      case 'viewersLatest': {
        // 마지막 응답의 시청자 채팅(화면의 떠 있는 창용).
        if (!validId(chatId)) return { viewers: null };
        const rec = await chatRec(chatId, user);
        let list = null;
        try { list = await api.chat.getMessages(chatId); } catch {}
        const last = Array.isArray(list) ? [...list].reverse().find((m) => m && m.is_user !== true && typeof m.content === 'string') : null;
        const lines = last ? parseViewers(last.content) : null;
        return { on: !!rec.viewers, viewers: lines ? { messageId: last.id, swipe: last.swipe_id ?? 0, lines } : null };
      }
      case 'setExclude': {
        const pid = payload.presetId;
        if (!validId(pid)) throw new Error('프리셋이 없습니다');
        const c = await userCache(user);
        const exclude = { ...c.settings.exclude, [pid]: (payload.blockIds || []).filter(validId) };
        await saveSettings(user, { exclude });
        return { excluded: exclude[pid] };
      }
      case 'setJudgment': {
        const raw = typeof payload.judgment === 'string' ? payload.judgment.replace(/\r\n/g, '\n').trim() : '';
        // 기본값과 같으면 「기본」으로 저장한다. 그래야 기본 판정식이 바뀌면 따라간다.
        const text = raw && raw !== DEFAULT_JUDGMENT.trim() ? raw : null;
        const s = await saveSettings(user, { judgment: text });
        return { judgment: s.judgment };
      }
      case 'components': {
        // 화면이 태그를 그릴 때 쓰는 목록(모든 묶음, 코드까지 푼 것)
        const c = await userCache(user);
        return { sets: orderedSets(c).map((x) => resolveSet(c, x)), files: c.settings.files };
      }
      case 'formatLine': {
        // 코드에서 형식 줄을 다시 만든다(저장하지 않음)
        const tag = String(payload.tag || '').trim();
        if (!TAG_NAME_RE.test(tag)) throw new Error('태그 이름을 먼저 정해 주세요.');
        const code = String(payload.code || '');
        return { formatLine: formatLine(tag, propsFromCode(code), usesBody(code)) };
      }
      case 'saveSet': {
        const c = await userCache(user);
        const set = checkSet(c, payload.set || {});
        if (!c.sets.has(set.id) && c.settings.sets.length >= MAX_SETS) throw new Error(`묶음은 ${MAX_SETS}개까지 만들 수 있습니다.`);
        await writeJson(`sets/${set.id}.json`, set, user);
        c.sets.set(set.id, set);
        if (!c.settings.sets.includes(set.id)) await saveSettings(user, { sets: [...c.settings.sets, set.id] });
        return { set: resolveSet(c, set), ...library(c) };
      }
      case 'deleteSet': {
        const c = await userCache(user);
        if (!c.sets.has(payload.id)) return library(c);
        try { await api.userStorage.delete(`sets/${payload.id}.json`, user); } catch {}
        c.sets.delete(payload.id);
        await saveSettings(user, { sets: c.settings.sets.filter((id) => id !== payload.id) });
        return library(c);
      }
      case 'saveJsx': {
        const c = await userCache(user);
        const x = payload.jsx || {};
        const id = validId(x.id) && c.jsx.has(x.id) ? x.id : newId('j');
        const tag = String(x.tag || '').trim();
        checkTag(tag);
        const code = String(x.code || '');
        if (code.length > MAX_CODE) throw new Error(`코드는 ${MAX_CODE}자까지입니다.`);
        if (!c.jsx.has(id) && c.settings.jsx.length >= MAX_JSX) throw new Error(`보관함은 ${MAX_JSX}개까지입니다.`);
        const examples = String(x.examples || '');
        if (examples.length > MAX_EXAMPLES) throw new Error(`예시 호출은 ${MAX_EXAMPLES}자까지입니다.`);
        const j = { id, name: String(x.name || '').trim().slice(0, MAX_NAME) || tag, tag, code, examples, updatedAt: Date.now() };
        await writeJson(`jsx/${id}.json`, j, user);
        c.jsx.set(id, j);
        if (!c.settings.jsx.includes(id)) await saveSettings(user, { jsx: [...c.settings.jsx, id] });
        return { jsx: j, ...library(c) };
      }
      case 'deleteJsx': {
        const c = await userCache(user);
        const users = orderedSets(c).filter((x) => x.components.some((k) => k.source === 'link' && k.jsxId === payload.id)).map((x) => x.name);
        if (users.length) throw new Error(`이 JSX를 쓰는 묶음이 있습니다: ${users.join(', ')}. 연결을 먼저 풀어 주세요.`);
        try { await api.userStorage.delete(`jsx/${payload.id}.json`, user); } catch {}
        c.jsx.delete(payload.id);
        await saveSettings(user, { jsx: c.settings.jsx.filter((id) => id !== payload.id) });
        return library(c);
      }
      case 'exportSet': {
        // 묶음 하나를 파일로: 연결된 JSX도 함께 담는다.
        const c = await userCache(user);
        const set = c.sets.get(payload.id);
        if (!set) throw new Error('묶음이 없습니다.');
        const jsx = [...new Set(set.components.filter((k) => k.source === 'link').map((k) => k.jsxId))].map((id) => c.jsx.get(id)).filter(Boolean);
        return { file: { format: 'dramaturg-set', version: 1, set, jsx } };
      }
      case 'importSet': {
        const c = await userCache(user);
        const f = payload.file;
        if (!f || f.format !== 'dramaturg-set' || !f.set) throw new Error('드라마투르그 묶음 파일이 아닙니다.');
        // 연결된 JSX: 보관함에 같은 태그·같은 코드가 있으면 그것을, 없으면 새로 넣는다.
        const map = new Map();
        for (const raw of Array.isArray(f.jsx) ? f.jsx : []) {
          const j = cleanJsx(raw);
          if (!j) continue;
          const same = [...c.jsx.values()].find((o) => o.tag === j.tag && o.code === j.code);
          if (same) { map.set(j.id, same.id); continue; }
          const r = await run({ type: 'saveJsx', jsx: { name: j.name, tag: j.tag, code: j.code, examples: j.examples } }, user);
          map.set(j.id, r.jsx.id);
        }
        const src = cleanSet(f.set) || {};
        // replaceId: 그 묶음 자리에 덮어쓴다(id·이름 유지 → 그 묶음을 쓰던 채팅에 그대로 남음).
        const old = validId(payload.replaceId) ? c.sets.get(payload.replaceId) : null;
        let name = old ? old.name : src.name || '가져온 묶음';
        if (!old) {
          const names = new Set(orderedSets(c).map((x) => x.name));
          while (names.has(name)) name = `${name} (가져옴)`;
        }
        const set = {
          ...src, id: old ? old.id : undefined, name,
          components: (src.components || []).map((k) => ({ ...k, id: undefined, jsxId: k.source === 'link' ? map.get(k.jsxId) || '' : '' })),
          guides: (src.guides || []).map((g) => ({ ...g, id: undefined })),
        };
        return run({ type: 'saveSet', set }, user);
      }
      case 'setModelBias': {
        // 모델마다 세계·인물 편향 보정(−2~+2). 둘 다 0이면 지운다.
        const model = String(payload.model || '').slice(0, 200);
        if (!model) throw new Error('모델이 없습니다.');
        const c = await userCache(user);
        const cl = (v) => Math.max(-2, Math.min(2, Math.round(Number(v) || 0)));
        const next = { ...c.settings.modelBias };
        const b = { world: cl(payload.world), people: cl(payload.people) };
        if (b.world || b.people) next[model] = b; else delete next[model];
        return { modelBias: (await saveSettings(user, { modelBias: next })).modelBias };
      }
      case 'setLedgerKeep': {
        const n = Math.max(0, Math.min(50, Math.floor(Number(payload.keep))));
        if (!Number.isFinite(n)) throw new Error('숫자를 넣어 주세요.');
        const s = await saveSettings(user, { ledgerKeep: n });
        return { ledgerKeep: s.ledgerKeep };
      }
      case 'refreshState': {
        if (!validId(chatId)) throw new Error('채팅이 없습니다');
        return { chatState: await syncMeta(chatId, user) };
      }
      case 'fileUpload': {
        const name = String(payload.name || '').trim();
        if (!FILE_NAME_RE.test(name) || name.startsWith('.')) throw new Error('파일 이름에 쓸 수 없는 글자가 있습니다.');
        const bytes = Uint8Array.from(atob(String(payload.b64 || '')), (ch) => ch.charCodeAt(0));
        if (!bytes.length || bytes.length > MAX_FILE) throw new Error('파일은 4MB까지 넣을 수 있습니다.');
        await api.userStorage.writeBinary(`files/${name}`, bytes, user);
        const c = await userCache(user);
        const meta = { name, mime: String(payload.mime || 'application/octet-stream').slice(0, 100), size: bytes.length, at: Date.now() };
        await saveSettings(user, { files: [...c.settings.files.filter((f) => f.name !== name), meta] });
        return { file: meta };
      }
      case 'fileGet': {
        const c = await userCache(user);
        const meta = c.settings.files.find((f) => f.name === payload.name);
        if (!meta) throw new Error(`첨부 파일 「${payload.name}」이 없습니다.`);
        const bytes = await api.userStorage.readBinary(`files/${meta.name}`, user);
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return { name: meta.name, mime: meta.mime, b64: btoa(bin) };
      }
      case 'fileDelete': {
        const c = await userCache(user);
        try { await api.userStorage.delete(`files/${payload.name}`, user); } catch {}
        await saveSettings(user, { files: c.settings.files.filter((f) => f.name !== payload.name) });
        return {};
      }
      case 'dice': {
        // 칩: 응답 메시지 바로 앞 사용자 메시지의 주사위 기록
        if (!validId(chatId) || !validId(payload.messageId)) throw new Error('메시지가 없습니다');
        const userId = await precedingUser(chatId, payload.messageId);
        const map = await readDice(chatId, user);
        return { userMessageId: userId, rolls: userId ? map[userId]?.rolls || [] : [] };
      }
      case 'reroll': {
        if (!validId(chatId) || !validId(payload.messageId)) throw new Error('메시지가 없습니다');
        const userId = await precedingUser(chatId, payload.messageId);
        if (!userId) throw new Error('앞의 사용자 메시지를 찾지 못했습니다');
        const map = await readDice(chatId, user);
        const rec = map[userId] || { hash: '', rolls: [] };
        rec.rolls = [...rec.rolls, { ...roll2d6(rand), at: Date.now(), n: nextN(rec.rolls), by: 'reroll' }].slice(-MAX_ROLLS);
        map[userId] = rec;
        await writeDice(chatId, map, user);
        return { userMessageId: userId, rolls: rec.rolls };
      }
      default: {
        if (String(payload.type || '').startsWith('studio')) { const r = await studio.run(payload, user); if (r) return r; }
        throw new Error(`모르는 요청: ${payload.type}`);
      }
    }
  }

  // 묶음·보관함 요약(화면 목록용). 보관함 코드도 함께 보낸다(미리 보기·연결 고르기).
  function library(c) {
    const sets = orderedSets(c).map((x) => resolveSet(c, x));
    const jsx = c.settings.jsx.map((id) => c.jsx.get(id)).filter(Boolean).map((j) => ({
      ...j, usedBy: orderedSets(c).filter((x) => x.components.some((k) => k.source === 'link' && k.jsxId === j.id)).map((x) => x.name),
    }));
    return { sets, jsxList: jsx };
  }

  // 저장 전 묶음 검사
  function checkSet(c, x) {
    const name = String(x.name || '').trim().slice(0, MAX_NAME);
    if (!name) throw new Error('묶음 이름을 정해 주세요.');
    if (orderedSets(c).some((o) => o.name === name && o.id !== x.id)) throw new Error(`「${name}」 묶음이 이미 있습니다.`);
    const comps = (Array.isArray(x.components) ? x.components : []).slice(0, MAX_ITEMS + 1);
    const guides = (Array.isArray(x.guides) ? x.guides : []).slice(0, MAX_ITEMS + 1);
    if (comps.length > MAX_ITEMS || guides.length > MAX_ITEMS) throw new Error(`컴포넌트·지침은 묶음마다 ${MAX_ITEMS}개까지입니다.`);
    const seen = new Set();
    const components = comps.map((k, i) => {
      const source = k.source === 'link' ? 'link' : 'inline';
      let tag = String(k.tag || '').trim();
      if (source === 'link') {
        const j = c.jsx.get(k.jsxId);
        if (!j) throw new Error(`${i + 1}번째 컴포넌트: 연결할 JSX를 보관함에서 골라 주세요.`);
        tag = j.tag;
      }
      checkTag(tag, `${i + 1}번째 컴포넌트: `);
      if (seen.has(tag.toLowerCase())) throw new Error(`「${tag}」 태그가 이 묶음에 두 번 있습니다.`);
      seen.add(tag.toLowerCase());
      const code = source === 'inline' ? String(k.code || '') : '';
      if (code.length > MAX_CODE) throw new Error(`「${tag}」 코드는 ${MAX_CODE}자까지입니다.`);
      const fl = String(k.formatLine || '').trim();
      const examples = String(k.examples || '');
      if (examples.length > MAX_EXAMPLES) throw new Error(`「${tag}」 예시 호출은 ${MAX_EXAMPLES}자까지입니다.`);
      return {
        id: validId(k.id) ? k.id : newId('k'), tag, kind: k.kind === 'card' ? 'card' : 'ledger', source, code,
        jsxId: source === 'link' ? k.jsxId : '', formatLine: fl.slice(0, 4000), examples, enabled: k.enabled !== false, updatedAt: Date.now(),
      };
    });
    const gnames = new Set();
    const gl = guides.map((g, i) => {
      const gname = String(g.name || '').trim().slice(0, MAX_NAME) || `지침 ${i + 1}`;
      const text = String(g.text || '').replace(/\r\n/g, '\n');
      if (text.length > MAX_GUIDE) throw new Error(`「${gname}」 지침은 ${MAX_GUIDE}자까지입니다.`);
      if (gnames.has(gname)) throw new Error(`「${gname}」 지침 이름이 두 번 있습니다.`);
      gnames.add(gname);
      return { id: validId(g.id) ? g.id : newId('g'), name: gname, text, enabled: g.enabled !== false };
    });
    // 상태 읽기: 칸에서 읽는 태그는 이 묶음의 컴포넌트여야 한다.
    let read = null;
    if (x.read) {
      read = normRead(x.read);
      const usesAttr = read && [read.time, read.place, read.cast].some((v) => v?.from === 'attr');
      if (read && usesAttr && !components.some((k) => k.tag === read.tag)) throw new Error(`상태 읽기: 「${read.tag}」는 이 묶음의 컴포넌트가 아닙니다.`);
      if (read && !usesAttr) read.tag = '';
    }
    return { id: validId(x.id) ? x.id : newId('s'), name, header: x.header !== false, components, guides: gl, read, updatedAt: Date.now() };
  }

  async function precedingUser(chatId, messageId) {
    let list = null;
    try { list = await api.chat.getMessages(chatId, { light: true, includeExtra: false }); } catch {}
    if (!Array.isArray(list)) list = await api.chat.getMessages(chatId);
    const idx = (list || []).findIndex((m) => m.id === messageId);
    for (let i = idx - 1; i >= 0; i--) if (list[i].is_user === true) return list[i].id;
    return null;
  }

  // 지침 손보기가 고칠 수 있는 글: 판정식 · 묶음 지침 · 형식 줄. 이 채팅에서 쓰는 묶음이 먼저.
  async function tuneTargets(chatId, user) {
    const c = await userCache(user);
    const used = validId(chatId) ? (await chatRec(chatId, user)).sets : [];
    const out = [{ key: 'judgment', group: '판정', label: '판정식', text: c.settings.judgment ?? DEFAULT_JUDGMENT, inChat: true }];
    const sets = orderedSets(c).sort((a, b) => (used.includes(b.id) ? 1 : 0) - (used.includes(a.id) ? 1 : 0));
    for (const set of sets) {
      const inChat = used.includes(set.id);
      const group = `묶음 「${set.name}」${inChat ? ' · 이 채팅' : ''}`;
      for (const g of set.guides) out.push({ key: `guide:${set.id}:${g.id}`, group, label: `지침 · ${g.name}`, text: g.text, inChat });
      for (const k of resolveSet(c, set).components) out.push({ key: `format:${set.id}:${k.id}`, group, label: `형식 줄 · ${k.tag || '(태그 없음)'}`, text: k.formatLine, inChat });
    }
    return out;
  }
  async function tuneWrite(key, text, user) {
    const c = await userCache(user);
    const body = String(text ?? '').replace(/\r\n/g, '\n').trim();
    if (key === 'judgment') {
      await saveSettings(user, { judgment: body && body !== DEFAULT_JUDGMENT.trim() ? body : null });
      return;
    }
    const [kind, setId, itemId] = String(key).split(':');
    const raw = c.sets.get(setId);
    if (!raw) throw new Error('묶음을 찾지 못했습니다(지워졌을 수 있음).');
    let next;
    if (kind === 'guide') {
      if (!raw.guides.some((g) => g.id === itemId)) throw new Error('지침을 찾지 못했습니다.');
      next = { ...raw, guides: raw.guides.map((g) => (g.id === itemId ? { ...g, text: body } : g)) };
    } else if (kind === 'format') {
      const k = resolveSet(c, raw).components.find((x) => x.id === itemId);
      if (!k) throw new Error('컴포넌트를 찾지 못했습니다.');
      next = { ...raw, components: raw.components.map((x) => (x.id === itemId ? { ...x, formatLine: body === k.autoFormat ? '' : body } : x)) };
    } else throw new Error('알 수 없는 대상입니다.');
    const set = checkSet(c, next);
    await writeJson(`sets/${set.id}.json`, set, user);
    c.sets.set(set.id, set);
  }

  async function forgetChat(chatId, user) {
    for (const p of [`chats/${chatId}.json`, `dice/${chatId}.json`]) {
      try { if (await api.userStorage.exists(p, user)) await api.userStorage.delete(p, user); } catch {}
    }
    cache.get(user)?.enabled.delete(chatId);
  }

  return { intercept, macro, run, forgetChat, worldInfo: (ctx) => story.worldInfo(ctx) };
}

function cleanJsx(j) {
  if (!j || typeof j.id !== 'string' || !TAG_NAME_RE.test(String(j.tag || ''))) return null;
  return { id: j.id, name: String(j.name || j.tag), tag: j.tag, code: String(j.code || ''), examples: String(j.examples || ''), updatedAt: Number(j.updatedAt) || 0 };
}

function cleanSet(x) {
  if (!x || typeof x !== 'object') return null;
  return {
    id: typeof x.id === 'string' ? x.id : undefined,
    name: String(x.name || ''),
    header: x.header !== false,
    read: normRead(x.read),
    components: (Array.isArray(x.components) ? x.components : []).filter((k) => k && typeof k === 'object').map((k) => ({
      id: typeof k.id === 'string' ? k.id : undefined, tag: String(k.tag || ''), kind: k.kind === 'card' ? 'card' : 'ledger',
      source: k.source === 'link' ? 'link' : 'inline', code: String(k.code || ''), jsxId: String(k.jsxId || ''),
      formatLine: String(k.formatLine || ''), examples: String(k.examples || ''), enabled: k.enabled !== false, updatedAt: Number(k.updatedAt) || 0,
    })),
    guides: (Array.isArray(x.guides) ? x.guides : []).filter((g) => g && typeof g === 'object').map((g) => ({
      id: typeof g.id === 'string' ? g.id : undefined, name: String(g.name || ''), text: String(g.text || ''), enabled: g.enabled !== false,
    })),
    updatedAt: Number(x.updatedAt) || 0,
  };
}

function cleanBias(m) {
  const out = {};
  for (const [k, v] of Object.entries(m && typeof m === 'object' ? m : {})) {
    const cl = (x) => Math.max(-2, Math.min(2, Math.round(Number(x) || 0)));
    const b = { world: cl(v?.world), people: cl(v?.people) };
    if (k && (b.world || b.people)) out[String(k).slice(0, 200)] = b;
  }
  return out;
}
function cleanSettings(s) {
  const exclude = {};
  for (const [k, v] of Object.entries(s?.exclude || {})) if (Array.isArray(v)) exclude[k] = v.filter((x) => typeof x === 'string');
  const ids = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && /^[\w-]{1,128}$/.test(x)))] : []);
  const files = (Array.isArray(s?.files) ? s.files : []).filter((f) => f && typeof f.name === 'string')
    .map((f) => ({ name: f.name, mime: String(f.mime || ''), size: Number(f.size) || 0, at: Number(f.at) || 0 }));
  const keep = Number(s?.ledgerKeep);
  return {
    judgment: typeof s?.judgment === 'string' && s.judgment.trim() ? s.judgment : null,
    exclude, files, sets: ids(s?.sets), jsx: ids(s?.jsx),
    ledgerKeep: Number.isFinite(keep) && keep >= 0 ? Math.min(50, Math.floor(keep)) : 5,
    modelBias: cleanBias(s?.modelBias),
  };
}


export function start(api) {
  const service = createService(api);
  // priority 70: 기본(100)보다 먼저 돈다.
  const offInterceptor = api.registerInterceptor((messages, context) => service.intercept(messages, context), { priority: 70, required: false });
  // 블록 제외(매크로가 든 블록): 매크로를 풀기 전 단계에서 블록 id로 찾아 비운다.
  try { api.registerMacroInterceptor?.((ctx) => service.macro(ctx), 50); } catch (e) { api.log?.warn?.(`드라마투르그: 매크로 단계 등록 실패 — ${e?.message || e}`); }
  // 이야기 구성: 직전 응답 lore 태그 키워드로 출연진 카드 원본을 넣고, 고른 로어북의 C_/L_/I_ 항목은 그 키워드일 때만 켠다.
  try { api.registerWorldInfoInterceptor?.((ctx) => service.worldInfo(ctx), 60); } catch (e) { api.log?.warn?.(`드라마투르그: 로어북 가로채기 등록 실패 — ${e?.message || e}`); }
  const offMessage = api.onFrontendMessage(async (payload, userId, frontendSessionId) => {
    if (typeof userId !== 'string' || !userId) return;
    if (!payload || typeof payload.requestId !== 'string') return;
    let reply;
    try {
      reply = { ok: true, ...(await service.run(payload, userId)) };
    } catch (error) {
      reply = { ok: false, error: error?.message || String(error) };
    }
    api.sendToFrontend({ ...reply, requestId: payload.requestId }, userId, frontendSessionId ? { frontendSessionId } : undefined);
  });
  let offDeleted = null;
  try {
    offDeleted = api.on?.('CHAT_DELETED', (payload, userId) => {
      const id = payload?.id || payload?.chatId;
      const user = typeof userId === 'string' && userId ? userId : payload?.userId;
      if (id && user) service.forgetChat(id, user);
    }) || null;
  } catch {}
  api.log?.info?.('드라마투르그 준비됨');
  return () => { offMessage?.(); offInterceptor?.(); try { offDeleted?.(); } catch {} };
}
if (typeof spindle !== 'undefined') start(spindle);
