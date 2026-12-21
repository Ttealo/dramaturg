import { createService } from './service.js';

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
