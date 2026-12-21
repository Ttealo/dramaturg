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
