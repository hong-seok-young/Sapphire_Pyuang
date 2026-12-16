// 부주의뢰함 → 맡기기 → 의뢰마다 부주일지(기록·단가·정산·정산서·접속 토글) 흐름 시험, 그리고 비공개 일지와 섞이지 않는지 (제작자 2026-12-16 '그대로 만들고 각종 테스트까지 다해').
// 로컬 서버에서만 (wrangler pages dev ... --persist-to …, 비공개 일지 비밀값은 로컬 값으로 --binding DIARY_VIEWERS=<개발자>,<본주>,<기록하는 사람> DIARY_OWNER=<본주>).
//   BASE=http://127.0.0.1:8788 PW=<로컬 비밀번호> DEV=퓨앙 ASKER=달팽이 WORKER=간다이 OFFICER=멍멍 OUTSIDER=루나 PRIVATE=<본주> RECORDER=<기록하는 사람> node scripts/test-flow-buju.mjs
// ASKER·WORKER·OFFICER 는 개발 중을 미리 보는 사람, OUTSIDER 는 아닌 길드원. PRIVATE(본주)·RECORDER 는 로컬 비밀값의 비공개 일지 사람 (이름은 적지 않는다, 비공개).
// 실서비스에 대고 돌리지 않는다. 부주의뢰함이나 일지(server/diary.ts, functions/api/diary)를 고치면 고친 뒤 돌린다.
const BASE = process.env.BASE || "http://127.0.0.1:8788";
const PW = process.env.PW || "test1234";
const DEV = process.env.DEV || "퓨앙";
const ASKER = process.env.ASKER || "달팽이";
const WORKER = process.env.WORKER || "간다이";
const OFFICER = process.env.OFFICER || "멍멍";
const OUTSIDER = process.env.OUTSIDER || "루나";
const PRIVATE = process.env.PRIVATE;
const RECORDER = process.env.RECORDER;
if (!PRIVATE || !RECORDER) throw new Error("PRIVATE, RECORDER 를 주세요 (로컬 비밀값의 비공개 일지 사람)");
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE)) throw new Error("로컬 서버에서만 돌린다 (BASE=" + BASE + ")");

let fail = 0;
const ok = (c, m) => {
  console.log((c ? "PASS " : "FAIL ") + m);
  if (!c) fail++;
};
const jar = {};
async function login(id) {
  const r = await fetch(BASE + "/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, password: PW }) });
  const c = r.headers.get("set-cookie");
  if (!c) throw new Error(`로그인 못 함: ${id} ${r.status} ${await r.text()}`);
  jar[id] = c.split(";")[0];
}
async function api(id, path, method = "GET", body, headers = {}) {
  const raw = body instanceof Uint8Array;
  const r = await fetch(BASE + path, {
    method,
    headers: { "content-type": raw ? "image/png" : "application/json", cookie: jar[id], ...headers },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  let j = null;
  const t = await r.text();
  try {
    j = JSON.parse(t);
  } catch {
    j = t;
  }
  return { s: r.status, j };
}
const alerts = async (id) => (await api(id, "/api/alerts")).j.alerts;
const lastAlert = async (id, kind) => (await alerts(id)).find((a) => a.kind === kind);
const me = async (id) => (await api(id, "/api/me")).j;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

for (const id of [DEV, ASKER, WORKER, OFFICER, OUTSIDER, PRIVATE, RECORDER]) await login(id);
const made = [];
try {
  // 앞서 돌린 시험이 남긴 것과 견준다 (몇 번 돌려도 되게)
  const booksW0 = (await me(WORKER)).bujuBooks ?? 0;
  const booksA0 = (await me(ASKER)).bujuBooks ?? 0;
  const done0 = (await api(ASKER, "/api/buju")).j?.workers?.find((x) => x.user === WORKER)?.done ?? 0;
  // 0) 개발 중: 미리 보지 않는 길드원은 막힘
  ok((await api(OUTSIDER, "/api/buju")).s === 403, "미리 보지 않는 길드원 부주의뢰함 403");

  // 1) 부주러 등록 (새 의뢰 알림을 받는다)
  ok((await api(WORKER, "/api/buju/worker", "PUT", { jobs: [], priceKind: "deal" })).s === 400, "직업 없는 부주러 등록 400");
  ok((await api(WORKER, "/api/buju/worker", "PUT", { jobs: ["mage", "monk"], times: "평일 밤", priceKind: "hour", price: 8000, note: "헌그 위주" })).s === 200, "부주러 등록");

  // 2) 의뢰: 직접 입력 캐릭터 (앱에 없는 이름), 목표, 단가 시간당
  const bad = await api(ASKER, "/api/buju", "POST", { charMine: false, charName: "도등시험", job: "mage", level: 33, priceKind: "pct", price: 1000 });
  ok(bad.s === 400, `목표 없는 의뢰 400 (${bad.j?.error})`);
  const notMine = await api(ASKER, "/api/buju", "POST", { charMine: true, charName: WORKER, goalLv: 40, priceKind: "deal" });
  ok(notMine.s === 400, "남의 캐릭터를 내 캐릭터로 고르면 400");
  const a = await api(ASKER, "/api/buju", "POST", { charMine: false, charName: "도등시험", job: "mage", level: 33, exp: 12.5, goalLv: 35, goalExp: 0, hours: 3, place: "정원", times: "평일 밤 · 10시부터", priceKind: "hour", price: 7000, note: "물약 채워 둘게요" });
  ok(a.s === 201, `의뢰 올림 ${a.s}`);
  const A = a.j.id;
  made.push(A);
  ok((await lastAlert(WORKER, "buju_new"))?.text?.includes("도등시험"), "등록한 부주러에게 새 의뢰 알림");
  // 직접 적은 이름이 앱 계정이면 '앱 계정 있음' 표만, 그 사람에게 알림 없음
  const before = (await alerts(OUTSIDER)).length;
  const b = await api(ASKER, "/api/buju", "POST", { charMine: false, charName: OUTSIDER, job: "ranger", level: 30, goal: "퀘스트까지", priceKind: "deal" });
  made.push(b.j.id);
  const list = (await api(ASKER, "/api/buju")).j;
  ok(list.reqs.find((r) => r.id === b.j.id)?.charAccount === true, "앱 계정인 캐릭터 이름에 '앱 계정 있음'");
  ok((await alerts(OUTSIDER)).length === before, "그 계정 주인에게는 알림이 가지 않음");
  // 내 캐릭터로 고르면 직업·레벨은 프로필에서
  const c = await api(ASKER, "/api/buju", "POST", { charMine: true, charName: ASKER, goalLv: 40, priceKind: "pct", price: 900 });
  made.push(c.j.id);
  const cRow = (await api(ASKER, "/api/buju")).j.reqs.find((r) => r.id === c.j.id);
  ok(cRow?.job && cRow?.level, `내 캐릭터 직업·레벨 채움 (${cRow?.job} Lv.${cRow?.level})`);

  // 3) 지원: 의뢰한 사람은 못 함, 한마디·희망 단가는 의뢰한 사람과 본인만
  ok((await api(ASKER, `/api/buju/${A}`, "POST", { act: "offer" })).s === 403, "내 의뢰에 지원 403");
  ok((await api(WORKER, `/api/buju/${A}`, "POST", { act: "offer", note: "밤마다 3시간", priceKind: "hour", price: 8000 })).s === 200, "지원");
  ok((await api(OFFICER, `/api/buju/${A}`, "POST", { act: "offer", note: "저도요" })).s === 200, "둘째 지원");
  ok((await lastAlert(ASKER, "buju"))?.text?.includes("지원"), "의뢰한 사람에게 지원 알림");
  const seenByAsker = (await api(ASKER, "/api/buju")).j.reqs.find((r) => r.id === A).offers.find((o) => o.user === WORKER);
  const seenByOther = (await api(OFFICER, "/api/buju")).j.reqs.find((r) => r.id === A).offers.find((o) => o.user === WORKER);
  ok(seenByAsker?.note === "밤마다 3시간" && seenByAsker?.price === 8000, "의뢰한 사람은 한마디·희망 단가를 봄");
  ok(seenByOther && seenByOther.note === undefined && seenByOther.price === undefined, "다른 사람은 누가 지원했는지만");

  // 4) 맡기기 전에는 부주일지가 없다
  ok((await api(WORKER, `/api/diary?book=${A}`)).s === 404, "맡기기 전 부주일지 404");
  ok((await api(WORKER, `/api/buju/${A}`, "POST", { act: "pick", user: WORKER })).s === 403, "부주러가 맡기기 403");
  const pick = await api(ASKER, `/api/buju/${A}`, "POST", { act: "pick", user: WORKER });
  ok(pick.s === 200 && pick.j.book === A, "맡기기 -> 진행 중");
  ok((await api(ASKER, `/api/buju/${A}`, "POST", { act: "pick", user: OFFICER })).s === 409, "두 번 맡기기 409");
  ok((await lastAlert(WORKER, "buju"))?.link === `#/bujubook/${A}`, "맡은 부주러에게 알림 (부주일지로)");
  ok((await lastAlert(OFFICER, "buju"))?.text?.includes("다른 분이 맡았어요"), "다른 지원자에게 알림");
  const row = (await api(ASKER, "/api/buju")).j.reqs.find((r) => r.id === A);
  ok(row.status === "doing" && row.priceKind === "hour" && row.price === 8000, "지원한 희망 단가로 맞춤 (시간당 8,000원)");

  // 5) 부주일지: 둘과 앱개발자만
  const wB = await api(WORKER, `/api/diary?book=${A}`);
  ok(wB.s === 200 && wB.j.title === "도등시험 부주일지" && wB.j.meAs === WORKER && wB.j.hgWon === 8000 && wB.j.hgLabel === "시간제", `부주러 부주일지 (${wB.j.title}, 시간당 ${wB.j.hgWon})`);
  const aB = await api(ASKER, `/api/diary?book=${A}`);
  ok(aB.s === 200 && aB.j.meAs === "도등시험" && aB.j.owner === "도등시험", "의뢰한 사람 부주일지 (본주 칸 = 캐릭터)");
  const dB = await api(DEV, `/api/diary?book=${A}`);
  ok(dB.s === 200 && dB.j.meAs === null, "앱개발자는 보기만 (meAs 없음)");
  ok((await api(OFFICER, `/api/diary?book=${A}`)).s === 404, "다른 운영진 404");
  ok((await api(PRIVATE, `/api/diary?book=${A}`)).s === 404, "비공개 일지 사람도 남의 부주일지 404");
  ok((await me(WORKER)).bujuBooks === booksW0 + 1 && (await me(ASKER)).bujuBooks === booksA0 + 1, "/api/me bujuBooks +1 (둘)");
  ok((await me(OFFICER)).bujuBooks === undefined, "/api/me 에 부주일지 없음 (상관없는 사람)");
  ok(typeof (await me(DEV)).bujuBooks === "number", "/api/me 앱개발자는 늘 부주일지 칸");
  ok((await me(OUTSIDER)).diary === undefined, "비공개 일지 표시는 그대로 안 보임");

  // 6) 기록·단가·정산 (부주일지 안에서만)
  const run1 = await api(WORKER, `/api/diary/runs?book=${A}`, "POST", { day: "2026-12-16", lv_from: 33, exp_from: 12.5, lv_to: 33, exp_to: 40, fixed: 24000, memo: "시간제 부주 3시간 · 시간당 8,000원으로 정산" });
  ok(run1.s === 201, "부주일지 기록 (시간제)");
  const run2 = await api(WORKER, `/api/diary/runs?book=${A}`, "POST", { day: "2026-12-16", lv_from: 33, exp_from: 40, lv_to: 34, exp_to: 5 });
  ok(run2.s === 201, "부주일지 기록 (경험치)");
  ok((await api(WORKER, `/api/diary/runs/${run1.j.id}/shot?side=from&book=${A}`, "PUT", PNG)).s === 201, "스샷 올림");
  const noRate = await api(WORKER, `/api/diary/settle?book=${A}`, "POST", {});
  ok(noRate.s === 409, `단가 없는 레벨이면 정산 막힘 (${noRate.j?.error})`);
  ok((await api(ASKER, `/api/diary/rates?book=${A}`, "PUT", { level: 33, per_pct: 500 })).s === 200, "의뢰한 사람이 Lv.33 단가");
  ok((await api(WORKER, `/api/diary/rates?book=${A}`, "PUT", { level: 34, per_pct: 600 })).s === 200, "부주러가 Lv.34 단가");
  ok((await api(OFFICER, `/api/diary/rates?book=${A}`, "PUT", { level: 35, per_pct: 1 })).s === 404, "남이 단가 바꾸기 404");

  // 7) 비공개 일지와 섞이지 않는다
  const pRun = await api(DEV, "/api/diary/runs", "POST", { day: "2026-12-16", lv_from: 44, exp_from: 1, lv_to: 44, exp_to: 2 });
  ok(pRun.s === 201, "비공개 일지 기록");
  await api(DEV, `/api/diary/runs/${pRun.j.id}/shot?side=from`, "PUT", PNG);
  const priv = (await api(DEV, "/api/diary")).j;
  ok(priv.runs.every((r) => r.id !== run1.j.id && r.id !== run2.j.id), "비공개 일지에 부주일지 기록이 안 보임");
  ok(priv.title === undefined || priv.book === 0, "비공개 일지 book 0");
  const bookRuns = (await api(WORKER, `/api/diary?book=${A}`)).j.runs;
  ok(bookRuns.length === 2 && bookRuns.every((r) => r.id !== pRun.j.id), "부주일지에 비공개 일지 기록이 안 보임");
  ok((await api(WORKER, "/api/diary")).s === 404, "부주러는 비공개 일지 404");
  const privShot = priv.runs.find((r) => r.id === pRun.j.id).shots.from;
  ok((await api(WORKER, `/api/diary/shots/${privShot}?book=${A}`)).s === 404, "비공개 일지 스샷을 부주일지 번호로 못 봄");
  ok((await api(WORKER, `/api/diary/runs/${pRun.j.id}?book=${A}`, "DELETE")).s === 409, "비공개 일지 기록을 부주일지 번호로 못 지움");
  ok((await api(DEV, `/api/diary/runs/${run1.j.id}`, "DELETE")).s === 409, "부주일지 기록을 비공개 일지로 못 지움");
  const bookShot = bookRuns.find((r) => r.id === run1.j.id).shots.from;
  ok((await api(ASKER, `/api/diary/shots/${bookShot}?book=${A}`)).s === 200, "의뢰한 사람은 부주일지 스샷 봄");
  ok((await api(PRIVATE, `/api/diary/shots/${bookShot}`)).s === 404, "비공개 일지로 부주일지 스샷 못 봄");

  // 8) 정산 (100원 아래 절삭) · 정산서 링크 · 목록 금액
  const books = (await api(WORKER, "/api/buju/books")).j.books.filter((x) => x.id === A);
  const want = 24000 + 60 * 500 + 5 * 600; // 시간제 24,000 + Lv.33 60% x 500 + Lv.34 5% x 600
  ok(books.length === 1 && books[0].openWon === want && books[0].side === "worker", `부주일지 목록 정산 전 ${books[0]?.openWon} (기대 ${want})`);
  ok((await api(DEV, "/api/buju/books")).j.books.some((x) => x.id === A && x.side === null), "앱개발자 목록에 모든 부주일지");
  ok((await api(OFFICER, "/api/buju/books")).j.books.length === 0, "상관없는 사람 목록 비어 있음");
  const st = await api(WORKER, `/api/diary/settle?book=${A}`, "POST", {});
  ok(st.s === 200 && st.j.pay === Math.floor(want / 100) * 100, `정산 ${st.j?.pay}`);
  const after = (await api(ASKER, `/api/diary?book=${A}`)).j;
  ok(after.settles.length === 1 && after.runs.every((r) => r.settle_id === st.j.id), "정산이 부주일지에만");
  ok((await api(DEV, "/api/diary")).j.settles.every((x) => x.id !== st.j.id), "비공개 일지 정산 목록에 없음");
  const sh = await api(ASKER, `/api/diary/share?book=${A}`, "POST", { settle: st.j.id });
  ok(sh.s === 200 && sh.j.token, "정산서 링크");
  const page = await fetch(BASE + "/p/" + sh.j.token).then((r) => r.text());
  ok(page.includes("24,000") && page.includes("정산서"), "정산서 페이지 (로그인 없이)");
  ok((await api(DEV, "/api/diary/share", "POST", { settle: st.j.id })).s === 404, "부주일지 정산을 비공개 일지로 링크 못 만듦");

  // 9) 접속 토글: 상대에게만 알림 (부주일지로)
  ok((await api(WORKER, `/api/diary/online?book=${A}`, "POST", { on: true })).s === 200, "접속 켬");
  const on = await lastAlert(ASKER, "online");
  ok(on?.link === `#/bujubook/${A}` && on.text.includes("도등시험"), `의뢰한 사람에게 접속 알림 (${on?.text})`);
  ok(!(await alerts(DEV)).some((x) => x.kind === "online" && x.link === `#/bujubook/${A}`), "앱개발자에게는 접속 알림 없음");
  ok((await api(DEV, `/api/diary/online?book=${A}`, "POST", { on: true })).s === 403, "보기만 하는 앱개발자는 접속 토글 못 함");
  const part = (await api(ASKER, `/api/diary?book=${A}`)).j.partners;
  ok(part.find((p) => p.who === WORKER)?.on === true && part.find((p) => p.who === "도등시험")?.on === false, "접속 표시 부주일지에만");
  ok(!(await api(DEV, "/api/diary")).j.partners.some((p) => p.who === WORKER), "비공개 일지 접속 표시와 따로");
  await api(WORKER, `/api/diary/online?book=${A}`, "POST", { on: false });

  // 10) 완료 · 후기 · 지우기
  ok((await api(ASKER, `/api/buju/${A}`, "DELETE")).s === 409, "성사된 의뢰는 못 지움");
  ok((await api(ASKER, `/api/buju/${A}`, "POST", { act: "done" })).s === 200, "완료");
  ok((await lastAlert(WORKER, "buju"))?.text?.includes("완료"), "부주러에게 완료 알림");
  ok((await api(ASKER, `/api/buju/${A}`, "POST", { act: "review", text: "꼼꼼해요" })).s === 200, "후기");
  const w = (await api(ASKER, "/api/buju")).j.workers.find((x) => x.user === WORKER);
  ok(w?.done === done0 + 1 && w.reviews.some((x) => x.text === "꼼꼼해요"), "부주러 완료 +1 · 후기");
  ok((await api(WORKER, `/api/diary?book=${A}`)).s === 200, "완료 뒤에도 부주일지 남음");
  ok((await api(ASKER, `/api/buju/${b.j.id}`, "POST", { act: "close" })).s === 200 && (await api(ASKER, `/api/buju/${b.j.id}`, "POST", { act: "reopen" })).s === 200, "내리기 · 다시 모집");
  ok((await api(OUTSIDER, `/api/buju/${b.j.id}`, "DELETE")).s === 403, "미리 보지 않는 사람 지우기 403");
  ok((await api(OFFICER, `/api/buju/${c.j.id}`, "DELETE")).s === 200, "오피서 관리 지우기");
  made.splice(made.indexOf(c.j.id), 1);

  // 11) 닉네임 바꾸기: 부주일지의 기록한 사람·의뢰가 따라간다
  const NEW = WORKER + "2";
  const rn = await api(DEV, `/api/users/${encodeURIComponent(WORKER)}/rename`, "POST", { newId: NEW });
  ok(rn.s === 200, `닉네임 바꾸기 ${rn.s}`);
  if (rn.s === 200) {
    await login(NEW);
    const nb = await api(NEW, `/api/diary?book=${A}`);
    ok(nb.s === 200 && nb.j.workers[0] === NEW && nb.j.runs.every((r) => r.author === NEW), "바꾼 닉네임으로 부주일지·기록");
    await api(DEV, `/api/users/${encodeURIComponent(NEW)}/rename`, "POST", { newId: WORKER });
    await login(WORKER);
  }
  // 지운 기록 정리: 비공개 일지 시험 줄
  await api(DEV, `/api/diary/runs/${pRun.j.id}`, "DELETE");

  // 12) 비공개 일지는 그대로: 기록·단가·정산·정산 취소·접속 토글
  const pv = await api(RECORDER, "/api/diary/runs", "POST", { day: "2026-12-16", lv_from: 44, exp_from: 10, lv_to: 44, exp_to: 12 });
  ok(pv.s === 201, "비공개 일지 기록 (기록하는 사람)");
  const pvRates = (await api(DEV, "/api/diary")).j.rates;
  ok(pvRates.every((r) => r.level !== 0), "비공개 일지 단가에 기본 단가 줄 없음");
  ok((await api(RECORDER, "/api/diary/rates", "PUT", { level: 44, per_pct: 1234 })).s === 200, "비공개 일지 단가");
  const pst = await api(RECORDER, "/api/diary/settle", "POST", { who: RECORDER });
  ok(pst.s === 200 && pst.j.pay === Math.floor((2 * 1234) / 100) * 100, `비공개 일지 정산 ${pst.j?.pay}`);
  ok((await api(WORKER, `/api/diary?book=${A}`)).j.settles.every((x) => x.id !== pst.j.id), "부주일지에 비공개 정산 없음");
  ok((await api(RECORDER, `/api/diary/settle?who=${encodeURIComponent(RECORDER)}`, "DELETE")).s === 200, "비공개 일지 정산 취소");
  ok((await api(WORKER, `/api/diary/settle?book=${A}`, "DELETE")).s === 200 && (await api(WORKER, `/api/diary?book=${A}`)).j.settles.length === 0, "부주일지 정산 취소는 부주일지만");
  ok((await api(RECORDER, "/api/diary/online", "POST", { on: true })).s === 200, "비공개 일지 접속 켬");
  const pon = await lastAlert(PRIVATE, "online");
  ok(pon?.link === "#/diary", "비공개 일지 접속 알림은 #/diary");
  ok(!(await alerts(ASKER)).some((x) => x.kind === "online" && x.link === "#/diary"), "부주일지 사람에게는 비공개 일지 알림 없음");
  await api(RECORDER, "/api/diary/online", "POST", { on: false });
  await api(RECORDER, `/api/diary/runs/${pv.j.id}`, "DELETE");
  await api(RECORDER, "/api/diary/rates", "PUT", { level: 44 });
} catch (e) {
  console.error(e);
  fail++;
} finally {
  // 모집 중으로 남은 시험 의뢰는 지운다 (한 사람 모집 중 5개 한도에 걸리지 않게. 성사된 의뢰는 부주일지 기록이라 남는다)
  for (const id of made) await api(ASKER, `/api/buju/${id}`, "DELETE");
}
console.log(fail ? `\n${fail}개 실패` : "\n모두 통과");
process.exit(fail ? 1 : 0);
