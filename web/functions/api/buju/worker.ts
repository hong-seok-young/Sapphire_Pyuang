// PUT /api/buju/worker { jobs[], times?, priceKind, price?, note? } -> 부주러로 등록·고침 (지금 캐릭터로, 새 의뢰 알림을 받는다)
// DELETE /api/buju/worker -> 등록 빼기 (완료 수·후기는 의뢰에 남는다)
import { JOBS, NEED_LOGIN, currentUser, json, readJson } from "../../../server/auth";
import type { Env, Job } from "../../../server/auth";
import { MAX_NOTE, MAX_TIMES, canUseBuju } from "../../../server/buju";

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "") || null;

export const onRequestPut: PagesFunction<Env> = async ({ request, env }) => {
  const me = await currentUser(env, request);
  if (!me) return NEED_LOGIN();
  if (!canUseBuju(me)) return json({ error: "개발 중이에요" }, 403);
  const b = await readJson<Record<string, unknown>>(request);
  const jobs = Array.isArray(b.jobs) ? JOBS.filter((j) => (b.jobs as unknown[]).includes(j)) : [];
  if (!jobs.length) return json({ error: "할 수 있는 직업을 골라 주세요" }, 400);
  const kind = b.priceKind === "pct" || b.priceKind === "hour" ? b.priceKind : "deal";
  const price = kind === "deal" ? null : Number(b.price);
  if (kind !== "deal" && !(Number.isInteger(price) && (price as number) >= 1 && (price as number) <= 10_000_000)) return json({ error: "기본 단가를 원으로 적어 주세요" }, 400);
  await env.DB.prepare(
    "INSERT INTO buju_workers (user_id, jobs, times, price_kind, price, note, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT (user_id) DO UPDATE SET jobs = excluded.jobs, times = excluded.times, price_kind = excluded.price_kind, price = excluded.price, note = excluded.note, updated_at = excluded.updated_at",
  )
    .bind(me.id, (jobs as Job[]).join(","), clean(b.times, MAX_TIMES), kind, price, clean(b.note, MAX_NOTE), Date.now())
    .run();
  return json({ ok: true });
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  const me = await currentUser(env, request);
  if (!me) return NEED_LOGIN();
  if (!canUseBuju(me)) return json({ error: "개발 중이에요" }, 403);
  await env.DB.prepare("DELETE FROM buju_workers WHERE user_id = ?").bind(me.id).run();
  return json({ ok: true });
};
