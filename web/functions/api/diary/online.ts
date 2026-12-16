// POST /api/diary/online { on } : 비공개 일지의 접속 토글. 보는 사람(본주 포함) 누구든 지금 본주 캐릭터에 들어가 있는지 켜고 끄면 나머지 모두에게 알림(online)과 폰 알림.
// 기록·정산과는 상관없다 (제작자 2026-12-07 '토글이랑 뭐랑 연결하지 말자, 상대가 접속 중이니까 지금 들어가면 안 되겠다 정도만'). 사용 기록에 남기지 않는다 (_middleware.ts)
import { NEED_LOGIN, currentUser, json } from "../../../server/auth";
import type { Env } from "../../../server/auth";
import { notify } from "../../../server/alerts";
import { NOPE, bookOf } from "../../../server/diary";

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const me = await currentUser(env, request);
  if (!me) return NEED_LOGIN();
  const book = await bookOf(env, me, request);
  if (!book) return NOPE();
  const who = book.meAs;
  if (!who) return json({ error: "접속 표시를 바꿀 수 없어요" }, 403);
  const b = (await request.json().catch(() => ({}))) as { on?: unknown };
  const on = b.on === true;
  const now = Date.now();
  const prev = await (book.id === 0
    ? env.DB.prepare("SELECT is_on FROM diary_online WHERE who = ?").bind(who)
    : env.DB.prepare("SELECT is_on FROM diary_book_online WHERE book = ? AND who = ?").bind(book.id, who)
  ).first<{ is_on: number }>();
  await (book.id === 0
    ? env.DB.prepare("INSERT INTO diary_online (who, is_on, at) VALUES (?1, ?2, ?3) ON CONFLICT(who) DO UPDATE SET is_on = ?2, at = ?3").bind(who, on ? 1 : 0, now)
    : env.DB.prepare("INSERT INTO diary_book_online (book, who, is_on, at) VALUES (?4, ?1, ?2, ?3) ON CONFLICT(book, who) DO UPDATE SET is_on = ?2, at = ?3").bind(who, on ? 1 : 0, now, book.id)
  ).run();
  // 바뀌었을 때만 알린다 (같은 값을 다시 누르면 조용히)
  if ((prev?.is_on === 1) !== on) {
    const owner = book.owner || "캐릭터";
    // 알림은 계정으로 (부주일지의 본주 칸 이름은 캐릭터라 의뢰한 계정에게)
    const others = [...new Set(book.people.filter((p) => p !== who).map((p) => book.account[p]).filter(Boolean))];
    const text = who === owner
      ? (on ? `${who} 님이 접속했어요 · 지금 들어가지 마세요` : `${who} 님이 나갔어요 · 이제 들어가도 돼요`)
      : on ? `${who} 님이 ${owner}에 들어갔어요 · 지금 들어가지 마세요` : `${who} 님이 ${owner}에서 나왔어요 · 이제 들어가도 돼요`;
    await notify(env, others, "online", text, book.link, me.via ?? me.id);
  }
  return json({ ok: true, on, at: now });
};
