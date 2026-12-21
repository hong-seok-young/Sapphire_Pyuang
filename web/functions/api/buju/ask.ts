// 부주 문의 (2026-12-21, server/buju.ts): GET -> 내 마지막 문의 때, 받는 사람이면 받은 문의 목록. POST -> 문의하기 (받는 사람에게 알림 'buju').
// 받는 사람이 누른 사람에게 개인톡으로 안내한다 (앱은 대화를 만들지 않는다). 기록은 지우지 않는다.
import { NEED_LOGIN, currentUser, json } from "../../../server/auth";
import type { Env } from "../../../server/auth";
import { notify } from "../../../server/alerts";
import { ASK_AGAIN_MS, bujuStaffIds, isBujuStaff } from "../../../server/buju";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const me = await currentUser(env, request);
  if (!me) return NEED_LOGIN();
  const staff = isBujuStaff(env, me);
  const ids = JSON.stringify(me.chars ?? [me.id]);
  const [mine, asks] = await Promise.all([
    env.DB.prepare("SELECT MAX(created_at) AS at FROM buju_asks WHERE user_id IN (SELECT value FROM json_each(?))").bind(ids).first<{ at: number | null }>(),
    staff ? env.DB.prepare("SELECT id, user_id, created_at FROM buju_asks ORDER BY id DESC LIMIT 100").all<{ id: number; user_id: string; created_at: number }>() : null,
  ]);
  return json(
    { mine: mine?.at ?? null, staff, asks: asks ? asks.results.map((r) => ({ id: r.id, user: r.user_id, at: r.created_at })) : [] },
    200,
    { "cache-control": "no-store" },
  );
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const me = await currentUser(env, request);
  if (!me) return NEED_LOGIN();
  const now = Date.now();
  const last = await env.DB.prepare("SELECT MAX(created_at) AS at FROM buju_asks WHERE user_id = ?").bind(me.id).first<{ at: number | null }>();
  if (last?.at && now - last.at < ASK_AGAIN_MS) return json({ ok: true, at: last.at, again: true });
  await env.DB.prepare("INSERT INTO buju_asks (user_id, created_at) VALUES (?, ?)").bind(me.id, now).run();
  const to = await bujuStaffIds(env);
  await notify(env, to, "buju", `[부주 문의] ${me.id} 님이 부주 문의를 했어요 · 개인톡으로 안내해 주세요`, "#/buju", me.id);
  return json({ ok: true, at: now });
};
