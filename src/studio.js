// 드라마투르그 작업실 · 순수 함수(지침 기본값, 재료 글, 프롬프트, 응답 읽기). 앱 API는 쓰지 않는다.

export const STUDIO_KINDS = { person: '인물', setting: '설정' };
export const STUDIO_MAX_MATERIAL = 120000; // 한 번에 보낼 재료 글자 수 상한
export const STUDIO_MAX_SESSIONS = 20;     // 채팅마다 세션 수

const OUTPUT_RULE = 'Output: one JSON object only — no prose, no code fence. All values in Korean.';

export const DEFAULT_STUDIO_GUIDES = {
  person: `# Dramaturg Studio — supporting character
You help the author build a character for an ongoing roleplay story, from the materials given (recent chat, long-term memory, lorebook entries, current state, author's notes).
- Ground statements in the materials. Mark every fact: "known" (stated in the materials; give the source like "msg #12", "memory", "lorebook: <entry>", "author") or "invented" (your proposal).
- Never contradict known facts or the author's notes. Facts of kind "author" are the author's decisions: keep them exactly, build around them.
- Card fields:
  - name
  - description: appearance, background, role in the world, relationships (to {{user}} and others). 3–6 short paragraphs. No plot script.
  - personality: traits, wants, fears, contradictions, habits, how they treat {{user}}.
  - examples: 3–5 speech lines, each as {{char}}: "...", showing voice, register and quirks.
  - No scenario, no first message.
- questions: at most 3 short, concrete questions in plain words about what is still thin or undecided, most important first. Never ask what the materials or answers already settle.
- enough: true when the card is solid enough to save.
${OUTPUT_RULE}
{"draft":{"name":"","description":"","personality":"","examples":""},"facts":[{"text":"","kind":"known","source":""}],"questions":[""],"enough":false}`,
  setting: `# Dramaturg Studio — lorebook entry
You help the author write a lorebook entry (a place, faction, object, custom or event) for an ongoing roleplay story, from the materials given.
- Ground statements in the materials. Mark every fact: "known" (with source like "msg #12", "memory", "lorebook: <entry>", "author") or "invented" (your proposal).
- Never contradict known facts or the author's notes. Facts of kind "author" are the author's decisions: keep them exactly.
- Entry fields:
  - name: entry title
  - keys: 3–6 trigger words (the name, short forms, common spellings)
  - content: what the narrator needs to know, present tense, facts only, 150–600 characters. No story events in progress.
- questions: at most 3 short, concrete questions about what is still thin or undecided, most important first.
- enough: true when the entry is solid enough to save.
${OUTPUT_RULE}
{"draft":{"name":"","keys":[""],"content":""},"facts":[{"text":"","kind":"known","source":""}],"questions":[""],"enough":false}`,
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
export function studioPrompt({ kind = 'person', guide, step, target, sections = [], session = {}, question = '', answer = '' }) {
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
  return { name: str(d.name, 200).trim(), description: str(d.description), personality: str(d.personality), examples: str(d.examples) };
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

export const normOptions = (obj = {}) => (Array.isArray(obj.options) ? obj.options : []).map((x) => str(x, 1000).trim()).filter(Boolean).slice(0, 5);

// 캐릭터 카드 저장용 말투 예시: <START> 블록으로 감싼다.
export const mesExample = (examples) => {
  const t = String(examples || '').trim();
  return !t ? '' : /^<START>/i.test(t) ? t : `<START>\n${t}`;
};

// 로어북 인물 항목 본문
export const personEntryText = (d) => [d.description, d.personality && `성격: ${d.personality}`, d.examples && `말투 예시:\n${d.examples}`].filter(Boolean).join('\n\n');
