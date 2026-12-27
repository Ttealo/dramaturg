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

// 드라마투르그 · 이야기 구성 화면(0.6.0). 설정 탭 맨 위 칸 하나.
// 고친 내용은 「저장」 때 보낸다. 모델을 부르는 일(최초 정리하기·다시 정리)은 먼저 저장하고 부른다.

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

// 이 화면에서 실제로 열린 채팅. CHAT_SWITCHED는 같은 계정의 다른 탭·기기에서 바뀐 것까지 모두 오므로
// 이벤트에 든 값은 앱이 현재 채팅을 알려 주지 못할 때(fallback)만 쓴다.
export function currentChatId(ctx, fallback = null) {
  try {
    const active = ctx.getActiveChat?.();
    if (active) return active.chatId || null;
  } catch {}
  return fallback || null;
}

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

  let chatId = currentChatId(ctx);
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
  const studio = setupStudio(ctx, { call, getChatId: () => chatId, onNotes: (n) => { if (data) { data.chatNotes = n; render(); } }, onChanged: () => load() });
  const viewers = setupViewers(ctx, { call, getChatId: () => chatId });
  const storyUi = setupStory({ call, getChatId: () => chatId, ask: (t, m) => confirmBox(t, m), onStatus: (text, error) => { status = { text, error: !!error }; render(); } });
  // 응답 끝 연결란(<lore keys="…"></lore>)은 화면에 안 보이게 한다(저장된 글에는 남아 다음 턴에 쓰인다).
  const offLore = ctx.messages.registerTagInterceptor({ tagName: LORE_TAG, removeFromMessage: true }, () => {});
  let studioBox = null;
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
    studioBox ??= studio.settingsSection();
    root.append(fold('studio', '작업실 (인물·설정 만들기)', '지침 · 기본 연결', [studioBox]));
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

  const stanceSum = () => { const s2 = data?.chatStance || {}; return ['imp', 'world', 'people', 'role'].filter((k) => s2[k] != null).map((k) => `${{ imp: '사칭', world: '세계', people: '인물', role: '유저' }[k]} ${STANCE_AXES[k].levels[s2[k] - 1]}`).join(' · '); };
  const noteCount = () => { const n = data?.chatNotes; return n ? (n.once ? 1 : 0) + n.keep.filter((x) => x.on).length : 0; };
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
        chip(`이야기 구성 ${storyUi.isOn() ? '켜짐' : '꺼짐'}`, storyUi.isOn() ? 'ok' : ''),
        chip(`판정 ${data.chatJudgment ? '켜짐' : '꺼짐'}`, data.chatJudgment ? 'ok' : ''),
        chip(chosen.length ? `묶음 ${chosen.length}개 사용 중` : '묶음 없음', chosen.length ? 'ok' : 'off'),
        chip(linked ? '다른 확장과 연결됨' : '연결 안 됨', linked ? 'ok' : 'off'),
        chip(len ? `분량 ${len.min}~${len.max}자` : '분량 안 정함', len ? 'ok' : ''),
        stanceSum() ? chip(`연기 수위 ${stanceSum().split(' · ').length}개 정함`, 'ok') : chip('연기 수위 안 정함', ''),
        noteCount() ? chip(`연출 메모 ${noteCount()}개`, 'ok') : null,
        data.chatViewers ? chip(`시청자 채팅 ${data.chatViewers.every === 1 ? '매 턴' : `${data.chatViewers.every}턴마다`}`, 'ok') : null,
      ]),
      el('div', { class: 'dmt-row' }, [btn('🎭 작업실 열기', () => studio.open()), el('span', { class: 'dmt-muted', text: '인물·설정을 대화·기억·로어북에서 만들기' })]),
      el('div', { class: 'dmt-muted', text: '여기 위쪽 칸들은 지금 열린 채팅에만 적용됩니다. 아래 「보관함」은 모든 채팅이 함께 쓰는 묶음·JSX를 보관만 하는 곳이라, 보관함에 있어도 이 채팅에 넣어야 쓰입니다.' }),
    ]);
    root.append(overview);
    root.append(fold('story', '이야기 구성 (나레이터·세계관·캐릭터)', storyUi.summary(), [storyUi.element], { open: !storyUi.isOn(), sumClass: storyUi.isOn() ? 'dmt-sum-ok' : '' }));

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
    // 연출 메모: 작업실 「전개 점검」에서 넣는다. 여기서 보고 끄고 지운다.
    const notes = data.chatNotes || { once: null, keep: [] };
    const noteEdit = async (payload, done) => {
      const r = await call('noteEdit', payload);
      if (r.ok) { data.chatNotes = r.chatNotes; status = { text: done, error: false }; } else status = { text: r.error, error: true };
      render();
    };
    const noteRow = (label, text, on, actions) => el('div', { class: `dmt-item${on ? ' dmt-on' : ''}`, style: 'align-items:flex-start' }, [
      el('span', { class: `dmt-badge${on ? ' dmt-badge-ok' : ''}`, text: label }),
      el('span', { class: 'dmt-grow', style: 'white-space:pre-wrap;font-size:12px', text }),
      ...actions,
    ]);
    const noteRows = [
      notes.once ? noteRow(notes.once.turn ? '1회 · 쓰는 중' : '1회 · 대기', notes.once.text, true, [btn('지우기', () => noteEdit({ id: 'once', remove: true }, '1회 메모를 지웠습니다.'))]) : null,
      ...notes.keep.map((x) => noteRow(x.on ? '지속 · 켜짐' : '지속 · 꺼짐', x.text, x.on, [
        btn(x.on ? '끄기' : '켜기', () => noteEdit({ id: x.id, on: !x.on }, x.on ? '지속 메모를 껐습니다.' : '지속 메모를 켰습니다.')),
        btn('지우기', () => noteEdit({ id: x.id, remove: true }, '지속 메모를 지웠습니다.')),
      ])),
    ].filter(Boolean);
    root.append(fold('notes', '연출 메모', noteCount() ? `${noteCount()}개 들어가는 중` : '없음', [
      el('div', { class: 'dmt-muted', text: '작업실 「전개 점검」에서 정한 방향을 프롬프트에 넣습니다. 1회 메모는 다음 사용자 입력의 응답에만(다시 생성 포함) 들어가고, 그다음 입력에서 사라집니다. 지속 메모는 끌 때까지 매번 들어갑니다.' }),
      ...(noteRows.length ? noteRows : [el('div', { class: 'dmt-empty', text: '들어가는 연출 메모가 없습니다.' })]),
      el('div', { class: 'dmt-row' }, [btn('◎ 전개 점검 열기', () => studio.open('check'))]),
    ], { sumClass: noteCount() ? 'dmt-sum-ok' : '' }));

    root.append(fold('link', '연결 (시간·장소·인물)', linked ? `연결됨 · ${linkSum}` : linkSum, linkBody, { open: !linked, sumClass: linked ? 'dmt-sum-ok' : 'dmt-sum-off' }));

    // 연기 수위: 사칭 · 세계 · 인물 · 유저 취급 (+ 모델별 보정)
    const stc = data.chatStance || {};
    const setStance = async (patch, done1) => {
      const r = await call('setChat', { stance: patch });
      if (done(r, done1)) data.chatStance = r.chatStance;
      render();
    };
    const axisRow = (k) => {
      const ax = STANCE_AXES[k];
      const sel = el('select', { onchange: (e) => setStance({ [k]: e.target.value === '' ? null : Number(e.target.value) }, `${ax.label}: ${e.target.value === '' ? '안 씀' : ax.levels[Number(e.target.value) - 1]}`) },
        [el('option', { value: '', text: '안 씀' }), ...ax.levels.map((l, i) => el('option', { value: String(i + 1), text: `${i + 1}. ${l}${i + 1 === ax.def ? ' (추천)' : ''}` }))]);
      sel.value = stc[k] == null ? '' : String(stc[k]);
      return el('div', { class: 'dmt-item', style: 'flex-wrap:wrap' }, [
        el('b', { text: ax.label, style: 'min-width:150px' }), sel,
        el('div', { class: 'dmt-muted', style: 'flex-basis:100%', text: stc[k] == null ? '넣지 않습니다(프리셋·카드에 맡김).' : ax.desc[stc[k] - 1] }),
      ]);
    };
    const models = data.models || [];
    const bias = data.modelBias || {};
    const biasSel = (model, k) => {
      const s2 = el('select', { onchange: async (e) => {
        const cur2 = bias[model] || { world: 0, people: 0 };
        const r = await call('setModelBias', { model, ...cur2, [k]: Number(e.target.value) });
        if (done(r, `${model} 보정을 바꿨습니다.`)) data.modelBias = r.modelBias;
        render();
      } }, [-2, -1, 0, 1, 2].map((v) => el('option', { value: String(v), text: v > 0 ? `+${v}` : String(v) })));
      s2.value = String(bias[model]?.[k] || 0);
      return s2;
    };
    const biasRows = models.map((m) => el('div', { class: 'dmt-row' }, [el('span', { class: 'dmt-grow', style: 'font-size:12px', text: m }), el('span', { class: 'dmt-muted', text: '세계' }), biasSel(m, 'world'), el('span', { class: 'dmt-muted', text: '인물' }), biasSel(m, 'people')]));
    root.append(fold('stance', '연기 수위', stanceSum() || '안 정함', [
      el('div', { class: 'dmt-muted', text: '이 채팅에서 모델이 사용자 캐릭터를 얼마나 대신 쓰는지, 세계와 인물이 얼마나 가혹한지, 사용자 캐릭터를 얼마나 중심에 두는지 정합니다. 고른 축만 매 응답의 맨 마지막(사용자 입력 바로 앞)에 영문 지침으로 들어갑니다. 대신 쓰기(impersonate)에는 넣지 않습니다. 미리보기 이름은 「드라마투르그 · 연기 수위」.' }),
      ...['imp', 'world', 'people', 'role'].map(axisRow),
      el('div', { class: 'dmt-group' }, [el('b', { text: '모델별 보정' }), el('small', { text: '모델마다 기본 성향이 달라서, 같은 「중립」도 어떤 모델은 다정하게 굽니다. 그 모델을 쓸 때 세계·인물 단계를 이만큼 옮겨서 넣습니다(−는 더 가혹하게). 모든 채팅에 함께 적용됩니다.' })]),
      ...(biasRows.length ? biasRows : [el('div', { class: 'dmt-empty', text: '연결 목록을 읽지 못했습니다.' })]),
      el('details', {}, [el('summary', { class: 'dmt-muted', style: 'cursor:pointer', text: '들어가는 글 보기 (모델별 보정은 생성할 때 더함)' }),
        el('textarea', { class: 'dmt-locked', readOnly: true, value: stancePrompt(effectiveStance(stc, null)) || '(넣는 글 없음)', style: 'min-height:200px' })]),
    ], { sumClass: stanceSum() ? 'dmt-sum-ok' : '' }));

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
    const vw = data.chatViewers;
    const vwOn = el('input', { type: 'checkbox', checked: !!vw });
    const vwEvery = el('select', {}, [1, 2, 3].map((n) => el('option', { value: String(n), text: n === 1 ? '매 턴' : `${n}턴마다`, selected: (vw?.every ?? 2) === n })));
    const saveVw = async () => {
      const r = await call('setChat', { viewers: vwOn.checked ? { every: Number(vwEvery.value) } : null });
      if (done(r, r.chatViewers ? `응답에 시청자 채팅을 ${r.chatViewers.every === 1 ? '매 턴' : `${r.chatViewers.every}턴마다`} 붙입니다.` : '시청자 채팅을 붙이지 않습니다.')) data.chatViewers = r.chatViewers;
      render();
    };
    vwOn.onchange = saveVw;
    vwEvery.onchange = saveVw;
    const keep = el('input', { type: 'number', min: 0, max: 50, value: String(data.ledgerKeep ?? 5), style: 'width:70px' });
    root.append(fold('output', '응답 분량 · 시청자 · 기록장', `${len ? `${len.min}~${len.max}자` : '분량 안 정함'}${vw ? ' · 시청자 채팅' : ''} · 기록장 최근 ${data.ledgerKeep ?? 5}개`, [
      el('div', { class: 'dmt-group', text: '응답 분량' }, [el('small', { text: '이 채팅만' })]),
      el('label', { class: 'dmt-switch' }, [lenOn, el('span', { text: '응답 분량 정하기' })]),
      len ? el('div', { class: 'dmt-row' }, [lmin, el('span', { class: 'dmt-muted', text: '~' }), lmax, el('span', { class: 'dmt-muted', text: '자' }), btn('저장', saveLen)]) : null,
      el('div', { class: 'dmt-muted', text: '본문 글자 수(공백 포함, 태그·HUD 제외)를 사용자 입력 바로 앞에 알려 줍니다. 직전 응답이 하한보다 많이 짧았으면 한 줄을 더 붙입니다. 모델의 최대 출력 토큰이 작으면 중간에 끊기니 프리셋에서 넉넉히(한국어 2,500자면 4,000 이상) 잡아 두세요.' }),
      el('div', { class: 'dmt-group', text: '시청자 채팅' }, [el('small', { text: '이 채팅만' })]),
      el('label', { class: 'dmt-switch' }, [vwOn, el('span', { text: '응답에 시청자 채팅 붙이기' })]),
      el('div', { class: 'dmt-row' }, [vw ? vwEvery : null, btn('마지막 시청자 채팅 보기', async () => {
        const r = await viewers.show();
        if (r?.ok && !r.viewers) { done({ ok: true }, '마지막 응답에 시청자 채팅이 없습니다.'); render(); }
      })]),
      el('div', { class: 'dmt-muted', text: '정한 턴마다 모델이 응답 끝에 방송 채팅·후원 몇 줄을 같이 씁니다(모델 호출을 따로 하지 않음). 그 부분은 메시지에서 떼어 화면 오른쪽 아래 떠 있는 창에 보여 주고, 다음 턴부터는 프롬프트에서 뺍니다. 시청자는 이야기를 방송으로 보는 바깥 사람이라 이야기 속 인물은 모릅니다.' }),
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
          const isNew = !cmpSlots.has(key);
          cmpSlots.set(key, { comp, fullMatch: p.fullMatch, content: p.content });
          if (isNew && !heights.has(key) && typical.has(comp.id)) writeHeights();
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

  // 그린 높이 기억 --------------------------------------------------------------
  // 채팅 목록은 화면 밖 메시지를 치웠다가 다시 붙인다. 그때 상태창이 한 박자 늦게 커지면 앱이 스크롤을 되밀고,
  // 메시지가 또 치워져서 위로 올라가지 못했다. 지난번 높이를 스타일로 미리 잡아 두면 붙는 순간부터 크기가 같다.
  const heightStyle = document.createElement('style');
  heightStyle.setAttribute('data-dramaturg-heights', '');
  document.head?.append(heightStyle);
  const HEIGHTS_KEY = 'dramaturg:cmp-heights';
  const HEIGHTS_MAX = 400;
  const SETTLE_MS = 800; // 이 시간 안에 정해진 높이만 기억한다(사용자가 나중에 펼친 높이는 빼려고)
  const heights = new Map(); // 표시 칸 key → [폭, 높이]
  const typical = new Map(); // 컴포넌트 id → 마지막 높이(처음 보는 칸의 어림값)
  let slotWidth = 0;
  let heightsSaveT = null;
  try { for (const [k, v] of JSON.parse(localStorage.getItem(HEIGHTS_KEY) || '[]')) if (Array.isArray(v) && v[0] > 0 && v[1] > 0) { heights.set(k, v); slotWidth = v[0]; } } catch {}
  function writeHeights() {
    const rules = [];
    for (const [k, [w, h]] of heights) if (Math.abs(w - slotWidth) <= 24) rules.push([k, h]);
    for (const [k, info] of cmpSlots) if (!heights.has(k) && typical.has(info.comp.id)) rules.push([k, typical.get(info.comp.id)]);
    heightStyle.textContent = rules.filter(([k]) => /^[\w-]+$/.test(k))
      .map(([k, h]) => `span[data-spindle-tag-display-key="${k}"]{aspect-ratio:auto!important;min-height:${h}px}`).join('\n');
  }
  function noteHeight(span, key, compId, h) {
    const w = Math.round(span.clientWidth);
    if (!(w > 0) || !(h > 1)) return;
    typical.set(compId, h);
    const old = heights.get(key);
    if (old && old[0] === w && old[1] === h && slotWidth === w) return;
    slotWidth = w;
    heights.delete(key); heights.set(key, [w, h]);
    while (heights.size > HEIGHTS_MAX) heights.delete(heights.keys().next().value);
    writeHeights();
    clearTimeout(heightsSaveT);
    heightsSaveT = setTimeout(() => { try { localStorage.setItem(HEIGHTS_KEY, JSON.stringify([...heights])); } catch {} }, 1000);
  }
  writeHeights(); // 저장해 둔 높이를 새로 고침 직후부터 쓴다
  function watchHeight(span, shadow, key, compId) {
    const box = shadow.firstElementChild;
    if (!box || typeof ResizeObserver !== 'function') return () => {};
    const until = performance.now() + SETTLE_MS;
    const ro = new ResizeObserver(() => {
      if (performance.now() > until) { ro.disconnect(); return; }
      noteHeight(span, key, compId, Math.round(box.offsetHeight));
    });
    ro.observe(box);
    // 자리를 잡은 뒤에는 미리 잡은 높이를 풀어, 접거나 펼치는 대로 따라가게 한다.
    const t = setTimeout(() => { if (box.offsetHeight > 1) span.style.setProperty('min-height', '0', 'important'); }, 400);
    return () => { ro.disconnect(); clearTimeout(t); };
  }

  async function mountCmp(span) {
    const key = span.getAttribute('data-spindle-tag-display-key');
    const info = cmpSlots.get(key);
    if (!info) return;
    const shadow = span.shadowRoot ?? span.attachShadow({ mode: 'open' });
    if (shadow.__dmtKey === key) return;
    shadow.__dmtKey = key;
    span.style.removeProperty('min-height');
    // 표시 칸은 비율이 고정이라, 내용 높이를 따르도록 푼다(원문 속성이 그대로면 앱이 되돌리지 않음).
    span.style.aspectRatio = 'auto';
    span.style.height = 'auto';
    mounted.get(span)?.();
    shadow.replaceChildren();
    const props = parseTag(info.fullMatch, info.comp.tag) || {};
    try {
      const unmount = await renderInto(shadow, info.comp, props, info.content);
      const unwatch = watchHeight(span, shadow, key, info.comp.id);
      const off = () => { unwatch(); unmount(); };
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
    requestAnimationFrame(() => { scanQueued = false; syncChat(); scan(); });
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // 채팅 전환·생성 끝 ------------------------------------------------------------
  // 확장이 채팅보다 먼저 켜지면 처음에는 채팅이 비어 있으므로, 화면이 바뀔 때마다 다시 맞춘다.
  function syncChat(fallback = chatId) {
    const next = currentChatId(ctx, fallback);
    if (next === chatId) return;
    chatId = next;
    data = null; status = { text: '', error: false };
    diceCache.clear();
    render();
    if (chatId) load();
    studio.onChat();
    viewers.onChat();
    storyUi.onChat();
  }
  const offSwitch = ctx.events.on('CHAT_SWITCHED', (p) => syncChat(p?.chatId || null));
  const offGen = ctx.events.on?.('GENERATION_ENDED', () => { diceCache.clear(); setTimeout(scan, 300); });
  tab.onActivate?.(() => { syncChat(); if (chatId) load(); });

  render();
  if (chatId) { load(); storyUi.load().catch(() => {}); }
  refreshComponents().then(scan).catch(() => {});

  return () => {
    observer.disconnect();
    clearTimeout(heightsSaveT);
    heightStyle.remove();
    offTag?.(); offLore?.(); offBackend?.(); offSwitch?.(); offGen?.();
    for (const off of tagOffs.values()) { try { off(); } catch {} }
    for (const off of mounted.values()) { try { off(); } catch {} }
    cmpPreviewOff?.();
    for (const p of fileCache.values()) p.then((f) => URL.revokeObjectURL(f.url)).catch(() => {});
    removeStyle?.();
    studio.destroy();
    viewers.destroy();
  };
}
