// GET /api/buju/books -> 내 부주일지 목록 (server/diary.ts bookOf): 의뢰한 사람과 맡은 부주러는 그 의뢰의 것만, 앱개발자는 모두.
// 줄마다 캐릭터 · 상대 · 상태 · 정산 전 금액. 비공개 일지는 여기에 넣지 않는다 (화면이 /api/me 의 diary 로 맨 위에 따로). 사용 기록에 남기지 않는다 (_middleware.ts /api/diary 와 같이)
import { NEED_LOGIN, currentUser, json } from "../../../server/auth";
import type { Env } from "../../../server/auth";
import { bujuBook, isDevPerson, personIds, valueOf } from "../../../server/diary";
import type { BujuBookRow, Rate, Run } from "../../../server/diary";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const me = await currentUser(env, request);
  if (!me) return NEED_LOGIN();
  const ids = personIds(me);
  const dev = await isDevPerson(env, me);
  const { results } = await env.DB.prepare(
    "SELECT id, user_id, char_name, worker, price_kind, price, status, matched_at FROM buju_reqs WHERE worker IS NOT NULL AND status IN ('doing', 'done')" +
      (dev ? "" : " AND (user_id IN (SELECT value FROM json_each(?1)) OR worker IN (SELECT value FROM json_each(?1)))") +
      " ORDER BY status = 'done', matched_at DESC LIMIT 200",
  )
    .bind(...(dev ? [] : [JSON.stringify(ids)]))
    .all<BujuBookRow & { status: string; matched_at: number }>();
  if (!results.length) return json({ books: [] }, 200, { "cache-control": "no-store" });
  const list = JSON.stringify(results.map((r) => r.id));
  const [runs, rates] = await Promise.all([
    env.DB.prepare("SELECT book, id, lv_from, exp_from, lv_to, exp_to, rate, fixed FROM diary_runs WHERE settle_id IS NULL AND book IN (SELECT value FROM json_each(?))").bind(list).all<Run & { book: number }>(),
    env.DB.prepare("SELECT book, level, per_pct, per_hour, test_pct FROM diary_book_rates WHERE book IN (SELECT value FROM json_each(?))").bind(list).all<Rate & { book: number }>(),
  ]);
  const books = results.map((r) => {
    const meAs = ids.includes(r.user_id) ? r.char_name : r.worker && ids.includes(r.worker) ? r.worker : null;
    const b = bujuBook(r, meAs);
    const rs: Rate[] = [...(b.basePct ? [{ level: 0, per_pct: b.basePct, per_hour: null, test_pct: null }] : []), ...rates.results.filter((x) => x.book === r.id)];
    const open = runs.results.filter((x) => x.book === r.id);
    const sum = open.reduce((t, x) => t + (valueOf(x, rs) ?? 0), 0);
    return {
      id: r.id,
      title: b.title,
      char: r.char_name,
      asker: r.user_id,
      worker: r.worker,
      // 내가 어느 쪽인지 (의뢰 · 부주, 앱개발자처럼 보기만 하면 null)
      side: ids.includes(r.user_id) ? "asker" : r.worker && ids.includes(r.worker) ? "worker" : null,
      status: r.status,
      openRuns: open.length,
      openWon: Math.round(sum),
    };
  });
  return json({ books }, 200, { "cache-control": "no-store" });
};
