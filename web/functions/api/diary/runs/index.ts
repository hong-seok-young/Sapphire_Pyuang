// POST /api/diary/runs { who?, day, lv_from, exp_from, t_from, lv_to, exp_to, t_to, fixed?, memo? } -> { id } : 기록 한 줄 (스샷은 runs/:id/shot 으로 따로)
import { NEED_LOGIN, currentUser, json, readJson } from "../../../../server/auth";
import type { Env } from "../../../../server/auth";
import { NOPE, bookOf, readRun, workerOf } from "../../../../server/diary";

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const me = await currentUser(env, request);
  if (!me) return NEED_LOGIN();
  const book = await bookOf(env, me, request);
  if (!book) return NOPE();
  const body = await readJson<Record<string, unknown>>(request);
  const r = readRun(body);
  if (typeof r === "string") return json({ error: r }, 400);
  const now = Date.now();
  const row = await env.DB.prepare(
    "INSERT INTO diary_runs (author, day, lv_from, exp_from, t_from, lv_to, exp_to, t_to, rate, fixed, memo, created_at, updated_at, book) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
  )
    .bind(workerOf(book, me, body.who), r.day, r.lv_from, r.exp_from, r.t_from, r.lv_to, r.exp_to, r.t_to, r.rate, r.fixed, r.memo ?? null, now, now, book.id)
    .first<{ id: number }>();
  return json({ id: row?.id }, 201);
};
