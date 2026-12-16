// GET /api/me -> 로그인한 사람 { id, role, mustChange, job, level, exp, avatar }. 로그인 안 했으면 401
// job, level 이 비어 있으면 화면이 처음 정하는 창을 띄운다 (길드 랭킹)
// 앱이 열릴 때마다 부르므로 여기서 로그인을 400일로 다시 늘린다 (로그아웃하기 전까지 로그인 유지)
import { NEED_LOGIN, currentUser, json, meInfo, renewSession } from "../../server/auth";
import type { Env } from "../../server/auth";
import { grantRentDonation } from "../../server/donate";
import { dexBackupAsk } from "../../server/dexBackup";
import { canUseDiary, diaryTitle, isDevPerson, personIds } from "../../server/diary";

export const onRequestGet: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const me = await currentUser(env, request);
  if (!me) return NEED_LOGIN();
  // 장비대여에만 있는 기부자의 마일리지: 앱을 열면 한 번 (server/donate.ts, 답한 뒤에)
  waitUntil(grantRentDonation(env, me).catch((e) => console.error("rent donor grant", e instanceof Error ? e.message : e)));
  // 세션 늘리기와 내 정보를 한꺼번에 (앱을 열 때마다 부른다)
  const [renewed, info] = await Promise.all([renewSession(env, request), meInfo(env, me)]);
  // 도감 완료 체크 백업을 기다리는 사람 (server/dexBackup.ts, 명단에 있을 때만 읽는다)
  const ids = info.characters?.map((c) => c.id) ?? [me.id];
  // 부주일지 수 (의뢰마다 성사되면 그 둘만, 앱개발자는 모두): 있으면 홈에 '부주일지' 칸 (server/diary.ts bookOf)
  const [ask, books] = await Promise.all([
    dexBackupAsk(env, ids).catch(() => false),
    isDevPerson(env, me)
      .then((dev) =>
        env.DB.prepare(
          "SELECT COUNT(*) AS n FROM buju_reqs WHERE worker IS NOT NULL AND status IN ('doing', 'done')" +
            (dev ? "" : " AND (user_id IN (SELECT value FROM json_each(?1)) OR worker IN (SELECT value FROM json_each(?1)))"),
        )
          .bind(...(dev ? [] : [JSON.stringify(personIds(me))]))
          .first<{ n: number }>()
          .then((r) => ({ n: r?.n ?? 0, dev })),
      )
      .catch(() => ({ n: 0, dev: false })),
  ]);
  // 비공개 일지를 보는 사람에게만 표시를 붙인다 (다른 사람에게는 칸이 있는지도 모르게, server/diary.ts)
  const extra = { ...(ask ? { dexBackupAsk: true } : {}), ...(canUseDiary(env, me) ? { diary: diaryTitle(env) } : {}), ...(books.n > 0 || books.dev ? { bujuBooks: books.n } : {}) };
  return json({ ...info, ...extra }, 200, renewed ? { "set-cookie": renewed } : {});
};
