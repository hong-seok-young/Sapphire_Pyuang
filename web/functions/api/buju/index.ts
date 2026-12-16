// GET  /api/buju -> 부주의뢰함 (server/buju.ts): 모집 중·진행 중 의뢰 전부와 끝난 의뢰(60일), 지원, 등록한 부주러(완료 수·후기), 내 등록
// POST /api/buju { charMine, charName, job?, level?, exp?, goalLv?, goalExp?, hours?, place?, goal?, times?, priceKind, price?, note? } -> 의뢰 올리기
// 열기 전에는 개발 중을 미리 보는 사람만 (canUseBuju). 등록한 부주러에게 새 의뢰 알림
import { NEED_LOGIN, currentUser, json, readJson } from "../../../server/auth";
import type { Env } from "../../../server/auth";
import { notify } from "../../../server/alerts";
import { MAX_OPEN, canModerate, canUseBuju, readBuju, reqLine } from "../../../server/buju";
import type { BujuRow, OfferRow } from "../../../server/buju";
import { personIds } from "../../../server/diary";

const SHOW_DONE_MS = 60 * 86_400_000;

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const me = await currentUser(env, request);
  if (!me) return NEED_LOGIN();
  if (!canUseBuju(me)) return json({ error: "개발 중이에요" }, 403);

  const [reqs, offers, workers, done, reviews, accounts, mod] = await Promise.all([
    env.DB.prepare("SELECT * FROM buju_reqs WHERE status IN ('open', 'doing') OR updated_at >= ? ORDER BY created_at DESC LIMIT 300").bind(Date.now() - SHOW_DONE_MS).all<BujuRow>(),
    env.DB.prepare("SELECT o.* FROM buju_offers o JOIN buju_reqs r ON r.id = o.req_id WHERE r.status IN ('open', 'doing') OR r.updated_at >= ? ORDER BY o.created_at").bind(Date.now() - SHOW_DONE_MS).all<OfferRow & { price_kind: string | null }>(),
    env.DB.prepare("SELECT w.*, p.job AS my_job, p.level AS my_level FROM buju_workers w LEFT JOIN profiles p ON p.user_id = w.user_id ORDER BY w.updated_at DESC").all<{ user_id: string; jobs: string | null; times: string | null; price_kind: string; price: number | null; note: string | null; updated_at: number; my_job: string | null; my_level: number | null }>(),
    env.DB.prepare("SELECT worker, COUNT(*) AS n FROM buju_reqs WHERE status = 'done' AND worker IS NOT NULL GROUP BY worker").all<{ worker: string; n: number }>(),
    env.DB.prepare("SELECT req_id, worker, text, at FROM buju_reviews ORDER BY at DESC LIMIT 500").all<{ req_id: number; worker: string; text: string; at: number }>(),
    // 직접 적은 캐릭터 이름이 앱 계정인지 (화면에 '앱 계정 있음' 표만, 그 사람에게 알리지 않는다)
    env.DB.prepare("SELECT r.char_name AS name FROM buju_reqs r JOIN users u ON u.id = r.char_name WHERE r.char_mine = 0").all<{ name: string }>(),
    canModerate(env, me),
  ]);
  const ids = new Set(personIds(me));
  const asker = new Map(reqs.results.map((r) => [r.id, ids.has(r.user_id)]));
  const accountNames = new Set(accounts.results.map((a) => a.name));
  const offersOf = new Map<number, unknown[]>();
  for (const o of offers.results) {
    // 한마디와 희망 단가는 의뢰한 사람과 지원한 본인에게만, 다른 사람에게는 누가 지원했는지만
    const full = asker.get(o.req_id) || ids.has(o.user_id);
    const list = offersOf.get(o.req_id) ?? [];
    list.push({ id: o.id, user: o.user_id, at: o.created_at, ...(full ? { note: o.note, priceKind: o.price_kind, price: o.price } : {}) });
    offersOf.set(o.req_id, list);
  }
  const reviewOf = new Map(reviews.results.map((r) => [r.req_id, r.text]));
  const doneOf = new Map(done.results.map((d) => [d.worker, d.n]));
  return json(
    {
      reqs: reqs.results.map((r) => ({
        id: r.id,
        user: r.user_id,
        char: r.char_name,
        charMine: r.char_mine === 1,
        charAccount: r.char_mine === 0 && accountNames.has(r.char_name),
        job: r.job,
        level: r.level,
        exp: r.exp,
        goalLv: r.goal_lv,
        goalExp: r.goal_exp,
        hours: r.hours,
        place: r.place,
        goal: r.goal,
        times: r.times,
        priceKind: r.price_kind,
        price: r.price,
        note: r.note,
        status: r.status,
        worker: r.worker,
        matchedAt: r.matched_at,
        doneAt: r.done_at,
        createdAt: r.created_at,
        offers: offersOf.get(r.id) ?? [],
        review: reviewOf.get(r.id) ?? null,
      })),
      workers: workers.results.map((w) => ({
        user: w.user_id,
        jobs: (w.jobs ?? "").split(",").filter(Boolean),
        times: w.times,
        priceKind: w.price_kind,
        price: w.price,
        note: w.note,
        at: w.updated_at,
        job: w.my_job,
        level: w.my_level,
        done: doneOf.get(w.user_id) ?? 0,
        reviews: reviews.results.filter((x) => x.worker === w.user_id).slice(0, 5).map((x) => ({ text: x.text, at: x.at })),
      })),
      mod,
      ids: [...ids],
    },
    200,
    { "cache-control": "no-store" },
  );
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const me = await currentUser(env, request);
  if (!me) return NEED_LOGIN();
  if (!canUseBuju(me)) return json({ error: "개발 중이에요" }, 403);
  const input = await readBuju(env, me, await readJson<Record<string, unknown>>(request));
  if (typeof input === "string") return json({ error: input }, 400);
  const open = await env.DB.prepare("SELECT COUNT(*) AS n FROM buju_reqs WHERE user_id = ? AND status = 'open'").bind(me.id).first<{ n: number }>();
  if ((open?.n ?? 0) >= MAX_OPEN) return json({ error: `모집 중인 의뢰는 ${MAX_OPEN}개까지예요` }, 409);
  const now = Date.now();
  const row = await env.DB.prepare(
    "INSERT INTO buju_reqs (user_id, char_name, char_mine, job, level, exp, goal_lv, goal_exp, hours, place, goal, times, price_kind, price, note, status, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?) RETURNING *",
  )
    .bind(me.id, input.charName, input.charMine ? 1 : 0, input.job, input.level, input.exp, input.goalLv, input.goalExp, input.hours, input.place, input.goal, input.times, input.priceKind, input.price, input.note, now, now)
    .first<BujuRow>();
  // 등록한 부주러에게 (의뢰한 사람의 캐릭터는 빼고)
  const { results } = await env.DB.prepare("SELECT user_id FROM buju_workers WHERE user_id NOT IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(personIds(me)))
    .all<{ user_id: string }>();
  if (row && results.length) await notify(env, results.map((w) => w.user_id), "buju_new", `[부주의뢰함] 새 의뢰 · ${reqLine(row)}`, `#/buju?id=${row.id}`, me.id);
  return json({ id: row?.id }, 201);
};
