// GET /api/diary?book= -> { runs, rates, settles } : 비공개 일지(book 없음·0) 또는 의뢰마다의 부주일지 (server/diary.ts bookOf). 보는 사람만, 다른 사람에게는 404. 사용 기록에 남기지 않는다 (_middleware.ts)
import { NEED_LOGIN, currentUser, json } from "../../../server/auth";
import type { Env } from "../../../server/auth";
import { NOPE, bookOf, readRates } from "../../../server/diary";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const me = await currentUser(env, request);
  if (!me) return NEED_LOGIN();
  const book = await bookOf(env, me, request);
  if (!book) return NOPE();
  const [runs, shots, rates, settles, shares, online] = await Promise.all([
    env.DB.prepare(
      "SELECT id, author, day, lv_from, exp_from, t_from, lv_to, exp_to, t_to, settle_id, won, rate, fixed, memo, created_at FROM diary_runs WHERE book = ?1 ORDER BY day DESC, created_at DESC LIMIT 2000",
    ).bind(book.id).all(),
    env.DB.prepare("SELECT s.id AS id, s.run_id AS run_id, s.side AS side FROM diary_shots s JOIN diary_runs r ON r.id = s.run_id WHERE r.book = ?").bind(book.id).all<{ id: number; run_id: number; side: string }>(),
    readRates(env, book),
    env.DB.prepare("SELECT id, at, by_user, who, runs, sum, carry_in, pay, carry_out FROM diary_settles WHERE book = ? ORDER BY id DESC LIMIT 400").bind(book.id).all(),
    env.DB.prepare("SELECT h.settle_id AS settle_id, h.token AS token FROM diary_shares h JOIN diary_settles s ON s.id = h.settle_id WHERE s.book = ?").bind(book.id).all<{ settle_id: number; token: string }>(),
    (book.id === 0
      ? env.DB.prepare("SELECT who, is_on, at FROM diary_online")
      : env.DB.prepare("SELECT who, is_on, at FROM diary_book_online WHERE book = ?").bind(book.id)
    ).all<{ who: string; is_on: number; at: number }>(),
  ]);
  const onOf = new Map(online.results.map((o) => [o.who, o]));
  const partners = book.people.map((who) => ({ who, on: onOf.get(who)?.is_on === 1, at: onOf.get(who)?.at ?? null }));
  const shareOf = new Map(shares.results.map((x) => [x.settle_id, x.token]));
  const shotOf = new Map<number, { from?: number; to?: number }>();
  for (const s of shots.results) {
    const o = shotOf.get(s.run_id) ?? {};
    if (s.side === "from" || s.side === "to") o[s.side] = s.id;
    shotOf.set(s.run_id, o);
  }
  return json(
    { book: book.id, title: book.title, owner: book.owner, partners, workers: book.workers, meAs: book.meAs, hgWon: book.hgWon, hgLabel: book.hgLabel, runs: runs.results.map((r) => ({ ...r, shots: shotOf.get((r as { id: number }).id) ?? {} })), rates, settles: settles.results.map((x) => ({ ...x, share: shareOf.get((x as { id: number }).id) ?? null })) },
    200,
    { "cache-control": "no-store" },
  );
};
