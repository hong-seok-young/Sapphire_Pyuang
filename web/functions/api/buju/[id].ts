// POST /api/buju/:id { act, ... } -> 의뢰 하나에 하는 일 (server/buju.ts):
//   offer { note?, priceKind?, price? } 지원 (다시 보내면 고침) · withdraw 지원 취소 · pick { user } 맡기기 (진행 중, 둘만의 부주일지가 생긴다)
//   done 완료 · review { text } 후기 한 줄 · close 내리기 · reopen 다시 모집
// DELETE /api/buju/:id -> 모집 중·내린 의뢰 지우기 (의뢰한 사람, 오피서 이상·앱개발자). 성사된 의뢰는 부주일지 기록이 있어 못 지운다
import { NEED_LOGIN, currentUser, json, readJson } from "../../../server/auth";
import type { Env } from "../../../server/auth";
import { notify } from "../../../server/alerts";
import { MAX_OFFER_NOTE, MAX_REVIEW, canModerate, canUseBuju, isAsker, priceText, seedRates } from "../../../server/buju";
import type { BujuRow, OfferRow } from "../../../server/buju";
import { personIds } from "../../../server/diary";

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "") || null;

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const me = await currentUser(env, request);
  if (!me) return NEED_LOGIN();
  if (!canUseBuju(me)) return json({ error: "개발 중이에요" }, 403);
  const id = Number(params.id);
  const r = await env.DB.prepare("SELECT * FROM buju_reqs WHERE id = ?").bind(id).first<BujuRow>();
  if (!r) return json({ error: "없는 의뢰예요" }, 404);
  const b = await readJson<Record<string, unknown>>(request);
  const act = String(b.act ?? "");
  const now = Date.now();
  const asker = isAsker(me, r);
  const from = me.via ?? me.id;
  const link = `#/buju?id=${r.id}`;
  const gone = () => json({ error: "이미 끝났거나 맡긴 의뢰예요" }, 409);

  if (act === "offer") {
    if (asker) return json({ error: "내 의뢰에는 지원할 수 없어요" }, 403);
    if (r.status !== "open") return gone();
    const note = clean(b.note, MAX_OFFER_NOTE);
    const kind = b.priceKind === "pct" || b.priceKind === "hour" ? b.priceKind : null;
    const price = kind ? Number(b.price) : null;
    if (kind && !(Number.isInteger(price) && (price as number) >= 1 && (price as number) <= 10_000_000)) return json({ error: "희망 단가를 원으로 적어 주세요" }, 400);
    const before = await env.DB.prepare("SELECT id FROM buju_offers WHERE req_id = ? AND user_id = ?").bind(r.id, me.id).first();
    await env.DB.prepare(
      "INSERT INTO buju_offers (req_id, user_id, note, price_kind, price, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (req_id, user_id) DO UPDATE SET note = excluded.note, price_kind = excluded.price_kind, price = excluded.price",
    )
      .bind(r.id, me.id, note, kind, price, now)
      .run();
    if (!before) {
      const extra = [note ? `“${note}”` : "", kind ? `희망 ${priceText(kind, price)}` : ""].filter(Boolean).join(" · ");
      await notify(env, [r.user_id], "buju", `[부주의뢰함] ${me.id} 님이 ${r.char_name} 의뢰에 지원했어요${extra ? " · " + extra : ""}`, link, from);
    }
    return json({ ok: true });
  }
  if (act === "withdraw") {
    if (r.status !== "open") return gone();
    await env.DB.prepare("DELETE FROM buju_offers WHERE req_id = ? AND user_id IN (SELECT value FROM json_each(?))").bind(r.id, JSON.stringify(personIds(me))).run();
    return json({ ok: true });
  }
  if (act === "pick") {
    if (!asker) return json({ error: "의뢰한 사람만 맡길 수 있어요" }, 403);
    if (r.status !== "open") return gone();
    const offer = await env.DB.prepare("SELECT * FROM buju_offers WHERE req_id = ? AND user_id = ?").bind(r.id, String(b.user ?? "")).first<OfferRow & { price_kind: string | null }>();
    if (!offer) return json({ error: "지원한 사람 중에서 골라 주세요" }, 400);
    // 지원할 때 희망 단가를 적었으면 그 단가로 맞춘 것으로 (부주일지의 첫 단가)
    const kind = offer.price_kind && offer.price ? offer.price_kind : r.price_kind;
    const price = offer.price_kind && offer.price ? offer.price : r.price;
    const res = await env.DB.prepare(
      "UPDATE buju_reqs SET status = 'doing', worker = ?, matched_at = ?, price_kind = ?, price = ?, updated_at = ? WHERE id = ? AND status = 'open'",
    )
      .bind(offer.user_id, now, kind, price, now, r.id)
      .run();
    if (!res.meta.changes) return gone();
    const next = { ...r, status: "doing" as const, worker: offer.user_id, price_kind: kind as BujuRow["price_kind"], price };
    const seed = seedRates(env, next, from);
    if (seed.length) await env.DB.batch(seed);
    await notify(env, [offer.user_id], "buju", `[부주의뢰함] ${r.user_id} 님이 ${r.char_name} 부주를 맡겼어요 · ${priceText(kind, price)} · 부주일지가 생겼어요`, `#/bujubook/${r.id}`, from);
    const { results } = await env.DB.prepare("SELECT user_id FROM buju_offers WHERE req_id = ? AND user_id != ?").bind(r.id, offer.user_id).all<{ user_id: string }>();
    if (results.length) await notify(env, results.map((o) => o.user_id), "buju", `[부주의뢰함] ${r.char_name} 의뢰는 다른 분이 맡았어요`, link, from);
    return json({ ok: true, book: r.id });
  }
  if (act === "done") {
    if (!asker) return json({ error: "의뢰한 사람만 완료할 수 있어요" }, 403);
    if (r.status !== "doing") return json({ error: "진행 중인 의뢰가 아니에요" }, 409);
    await env.DB.prepare("UPDATE buju_reqs SET status = 'done', done_at = ?, updated_at = ? WHERE id = ? AND status = 'doing'").bind(now, now, r.id).run();
    if (r.worker) await notify(env, [r.worker], "buju", `[부주의뢰함] ${r.char_name} 부주가 완료됐어요 · 고마워요`, link, from);
    return json({ ok: true });
  }
  if (act === "review") {
    if (!asker) return json({ error: "의뢰한 사람만 후기를 남겨요" }, 403);
    if (r.status !== "done" || !r.worker) return json({ error: "완료한 의뢰에만 남겨요" }, 409);
    const text = clean(b.text, MAX_REVIEW);
    if (!text) {
      await env.DB.prepare("DELETE FROM buju_reviews WHERE req_id = ?").bind(r.id).run();
      return json({ ok: true });
    }
    const before = await env.DB.prepare("SELECT req_id FROM buju_reviews WHERE req_id = ?").bind(r.id).first();
    await env.DB.prepare("INSERT INTO buju_reviews (req_id, by_user, worker, text, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (req_id) DO UPDATE SET text = excluded.text, at = excluded.at")
      .bind(r.id, me.id, r.worker, text, now)
      .run();
    if (!before) await notify(env, [r.worker], "buju", `[부주의뢰함] ${r.char_name} 후기 · “${text}”`, link, from);
    return json({ ok: true });
  }
  if (act === "close" || act === "reopen") {
    if (!asker) return json({ error: "의뢰한 사람만 할 수 있어요" }, 403);
    const res = await env.DB.prepare("UPDATE buju_reqs SET status = ?, updated_at = ? WHERE id = ? AND status = ?")
      .bind(act === "close" ? "closed" : "open", now, r.id, act === "close" ? "open" : "closed")
      .run();
    return res.meta.changes ? json({ ok: true }) : gone();
  }
  return json({ error: "잘못된 요청이에요" }, 400);
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env, params }) => {
  const me = await currentUser(env, request);
  if (!me) return NEED_LOGIN();
  if (!canUseBuju(me)) return json({ error: "개발 중이에요" }, 403);
  const r = await env.DB.prepare("SELECT * FROM buju_reqs WHERE id = ?").bind(Number(params.id)).first<BujuRow>();
  if (!r) return json({ error: "없는 의뢰예요" }, 404);
  if (!isAsker(me, r) && !(await canModerate(env, me))) return json({ error: "지울 수 없어요" }, 403);
  if (r.status !== "open" && r.status !== "closed") return json({ error: "성사된 의뢰는 부주일지 기록이 있어 지울 수 없어요" }, 409);
  await env.DB.batch([env.DB.prepare("DELETE FROM buju_offers WHERE req_id = ?").bind(r.id), env.DB.prepare("DELETE FROM buju_reqs WHERE id = ?").bind(r.id)]);
  return json({ ok: true });
};

