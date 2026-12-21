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
- Use {{user}} and {{char}}; no other placeholders.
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
- Target: content ≈ 80–200 tokens.
${FINAL_RULE}
{"name":"","keys":[""],"content":""}`,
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
  if (kind === 'setting') return normDraft('setting', f);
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
export const personEntryText = (f) => [f.description, f.personality, f.post_history].map((x) => String(x || '').trim()).filter(Boolean).join('\n');
