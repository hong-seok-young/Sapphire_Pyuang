// GET /api/diary/shots/:sid -> 증거 스샷 (보는 사람만, 다른 사람에게는 404)
import { NEED_LOGIN, blobBytes, currentUser } from "../../../../server/auth";
import type { Env } from "../../../../server/auth";
import { NOPE, bookOf } from "../../../../server/diary";

export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  const me = await currentUser(env, request);
  if (!me) return NEED_LOGIN();
  const book = await bookOf(env, me, request);
  if (!book) return NOPE();
  const row = await env.DB.prepare("SELECT s.type AS type, s.data AS data FROM diary_shots s JOIN diary_runs r ON r.id = s.run_id WHERE s.id = ? AND r.book = ?").bind(Number(params.sid), book.id).first<{ type: string; data: unknown }>();
  if (!row) return NOPE();
  return new Response(blobBytes(row.data), {
    headers: { "content-type": row.type, "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" },
  });
};
