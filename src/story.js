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
