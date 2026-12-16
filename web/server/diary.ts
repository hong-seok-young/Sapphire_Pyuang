// 비공개 일지 (#/diary, 화면 pages/Diary.tsx, API functions/api/diary). 보는 사람은 Pages 비밀값 DIARY_VIEWERS(쉼표로 이은 닉네임, 묶은 캐릭터 중 하나라도)에 든 사람만.
// 누구인지와 이름(DIARY_TITLE)은 공개 저장소에 적지 않는다 (배포가 비공개 자료에서 넣는다, deploy-web.yml). 비밀값이 없으면 아무도 못 본다.
// 다른 사람에게는 칸도 화면도 없고 API 는 404 (있는지도 모르게). 사용 기록·누른 단추·알림·챗봇·AI 사용량·패치 내역 어디에도 남기지 않는다.
//
// 기록 한 줄 = 스샷 두 장(시작·끝)과 거기서 읽은 레벨·경험치 %·게임 시각 (diary_runs, diary_shots). 오른 % 에 레벨마다 1% 단가(diary_rates)를 곱한 것이 그 줄의 금액.
// 단가는 1%당 원으로 적거나, 1시간 금액과 1시간 시험에서 오른 % 로 적으면 1%당 = 1시간 금액 / 시험 % (화면이 같은 셈, src/pages/Diary.tsx).
// 정산(diary_settles): 아직 정산 안 한 줄을 모두 더하고 지난 이월을 더해 100원 아래는 버리고(2026-12-07 전 정산은 1000원) 그 금액을 적는다. 정산한 줄은 그때 금액(won)으로 굳는다.
import type { Env, User } from "./auth";

export const canUseDiary = (env: Env, me: User) => {
  const list = (env.DIARY_VIEWERS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.length > 0 && (me.chars ?? [me.id]).some((c) => list.includes(c));
};

/** 칸·화면에 보일 이름 (이름도 공개 저장소에 적지 않는다) */
export const diaryTitle = (env: Env) => (env.DIARY_TITLE ?? "").trim().slice(0, 20) || "일지";

/** 보는 사람 모두 (본주 포함): 접속 토글과 그 알림은 이 사람들끼리 */
export const diaryPeople = (env: Env) => (env.DIARY_VIEWERS ?? "").split(",").map((s) => s.trim()).filter(Boolean);

/** 기록하는 사람 = 보는 사람에서 본주를 뺀 사람 (기록·정산을 사람마다 나눈다) */
export const diaryWorkers = (env: Env) => diaryPeople(env).filter((s) => s !== diaryOwner(env));

/** 이 세션의 사람이 보는 사람 중 누구인지 (같이 쓰는 캐릭터로 본주에 들어와 있으면 원래 사람), 아니면 null */
export const personOf = (env: Env, me: User) => {
  const list = diaryPeople(env);
  // 같이 쓰는 캐릭터(본주)로 바꿔 들어와 있으면 chars 는 본주 것이라 원래 사람(via)으로 본다
  const mine = me.via ? [me.via] : (me.chars ?? [me.id]);
  return mine.find((c) => list.includes(c)) ?? null;
};

/** 본주 닉네임 (비밀값 DIARY_OWNER, 없으면 빈 글): 기록 사이 비는 구간은 본주가 직접 한 것 */
export const diaryOwner = (env: Env) => (env.DIARY_OWNER ?? "").trim().slice(0, 20);

/** 다른 사람에게는 없는 주소처럼 */
export const NOPE = () => new Response("Not found", { status: 404 });

export interface Rate {
  level: number;
  per_pct: number | null;
  per_hour: number | null;
  test_pct: number | null;
}
export interface Run {
  id: number;
  lv_from: number;
  exp_from: number;
  lv_to: number;
  exp_to: number;
  /** 이 줄만 따로 정한 1%당 원 (있으면 레벨 단가 대신 오른 % 전체에) */
  rate?: number | null;
  /** 이 줄 금액을 정해 둠 (헌팅그라운드 시간당 등, 원). 있으면 경험치와 상관없이 이 값 */
  fixed?: number | null;
}

/** 헌팅그라운드 사냥은 시간당 이 금액 (제작자 2026-11-26 7,000원, 2026-12-10 7,500원) */
export const HG_WON = 7500;

/** 그 레벨의 1%당 원 (모르면 null) */
export function perPct(rates: Rate[], level: number): number | null {
  // level 0 = 의뢰마다의 부주일지의 기본 단가 (그 레벨 단가가 없을 때, bookRates)
  const r = rates.find((x) => x.level === level) ?? rates.find((x) => x.level === 0);
  if (!r) return null;
  if (r.per_pct !== null && r.per_pct > 0) return r.per_pct;
  if (r.per_hour !== null && r.per_hour > 0 && r.test_pct !== null && r.test_pct > 0) return r.per_hour / r.test_pct;
  return null;
}

/** 레벨마다 오른 % (레벨이 오른 줄은 레벨마다 나눈다) */
export function gains(run: Run): { level: number; pct: number }[] {
  const out: { level: number; pct: number }[] = [];
  for (let lv = run.lv_from; lv <= run.lv_to; lv++) {
    const from = lv === run.lv_from ? run.exp_from : 0;
    const to = lv === run.lv_to ? run.exp_to : 100;
    out.push({ level: lv, pct: to - from });
  }
  return out;
}

/** 그 줄의 금액 (단가를 모르는 레벨이 있으면 null) */
export function valueOf(run: Run, rates: Rate[]): number | null {
  if (run.fixed != null && run.fixed > 0) return run.fixed;
  if (run.rate != null && run.rate > 0) return gains(run).reduce((t, g) => t + g.pct, 0) * run.rate;
  let won = 0;
  for (const g of gains(run)) {
    if (g.pct === 0) continue;
    const p = perPct(rates, g.level);
    if (p === null) return null;
    won += g.pct * p;
  }
  return won;
}

// 절삭 단위: 2026-12-07 0시(한국 시간) 정산부터 100원 아래 절삭(156원 -> 100원), 그 전 정산은 1000원 (제작자 2026-12-07 '오늘 이후로 십원 단위까지만 절삭' -> '156원이면 100원으로')
export const UNIT_FROM = Date.UTC(2026, 11, 6, 15);
export const UNIT = 100;
export const unitAt = (at: number) => (at < UNIT_FROM ? 1000 : UNIT);

const num = (v: unknown, lo: number, hi: number) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? n : undefined;
};
const clock = (v: unknown) => (typeof v === "string" && /^\d{1,2}:\d{2}(:\d{2})?$/.test(v.trim()) ? v.trim() : "");

/** 화면이 보낸 기록 한 줄을 맞춘다 (틀리면 까닭 글) */
export function readRun(b: Record<string, unknown>) {
  const day = typeof b.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.day) ? b.day : null;
  const lv_from = num(b.lv_from, 1, 99);
  const lv_to = num(b.lv_to, 1, 99);
  const exp_from = num(b.exp_from, 0, 100);
  const exp_to = num(b.exp_to, 0, 100);
  if (!day) return "날짜가 맞지 않아요";
  if (lv_from == null || lv_to == null || exp_from == null || exp_to == null) return "레벨과 경험치를 적어 주세요";
  if (!Number.isInteger(lv_from) || !Number.isInteger(lv_to)) return "레벨은 정수예요";
  if (lv_to < lv_from || lv_to - lv_from > 5) return "끝 레벨이 맞지 않아요";
  const rate = num(b.rate, 1, 10_000_000);
  if (rate === undefined) return "단가가 맞지 않아요";
  const fixed = num(b.fixed, 1, 10_000_000);
  if (fixed === undefined) return "금액이 맞지 않아요";
  // memo: 보낸 때만 바꾼다 (null = 지움)
  const memo = b.memo === undefined ? undefined : typeof b.memo === "string" && b.memo.trim() ? b.memo.trim().slice(0, 120) : null;
  return { day, lv_from, exp_from, lv_to, exp_to, t_from: clock(b.t_from), t_to: clock(b.t_to), rate: fixed ? null : rate, fixed, memo };
}

/** 그 일지의 레벨 단가. 의뢰마다의 부주일지는 의뢰 단가가 1%당이면 level 0 줄(기본 단가)을 더한다 */
export async function readRates(env: Env, book: Book): Promise<Rate[]> {
  if (book.id === 0) {
    const { results } = await env.DB.prepare("SELECT level, per_pct, per_hour, test_pct FROM diary_rates ORDER BY level").all<Rate>();
    return results;
  }
  const { results } = await env.DB.prepare("SELECT level, per_pct, per_hour, test_pct FROM diary_book_rates WHERE book = ? ORDER BY level").bind(book.id).all<Rate>();
  return book.basePct ? [{ level: 0, per_pct: book.basePct, per_hour: null, test_pct: null }, ...results] : results;
}

/** 기록·정산할 사람: 보낸 who 가 기록하는 사람이면 그 사람, 아니면 나(기록하는 사람이면), 아니면 첫 사람 */
export function workerOf(book: Book, me: User, who: unknown): string {
  const list = book.workers;
  if (typeof who === "string" && list.includes(who)) return who;
  return book.meAs && list.includes(book.meAs) ? book.meAs : (list[0] ?? me.id);
}

// ---------- 일지 하나 (book) ----------
// 0 = 비공개 일지 (위, 비밀값으로 보는 사람). 1 이상 = 부주의뢰함에서 성사된 의뢰마다의 부주일지 (server/buju.ts):
// 의뢰한 사람과 맡은 부주러 둘만, 그리고 앱개발자는 모두 본다 (제작자 2026-12-16 '그들만의 부주일지 버튼, 물론 나는 항상 보이게').
// 기록·정산·단가·접속 토글·정산서는 비공개 일지와 같은 코드에 book 번호로 나눈다 (diary_runs.book, diary_settles.book, diary_book_rates, diary_book_online).
export interface Book {
  id: number;
  title: string;
  /** 접속 토글에 보이는 사람 (본주 칸 이름 = 캐릭터, 그리고 기록하는 사람) */
  people: string[];
  /** 본주 칸 이름 (기록 사이 빈 구간) */
  owner: string;
  workers: string[];
  /** 내가 people 중 누구인지 (앱개발자처럼 보기만 하면 null) */
  meAs: string | null;
  /** 시간제 금액: 시간당 원 (비공개 일지는 헌팅그라운드 7,500원, 부주일지는 의뢰 단가가 시간당일 때) */
  hgWon: number | null;
  hgLabel: string;
  /** 1%당 기본 단가 (부주일지, 의뢰 단가가 1%당일 때) */
  basePct: number | null;
  /** people 의 이름 -> 알림 받을 계정 */
  account: Record<string, string>;
  link: string;
}

export interface BujuBookRow {
  id: number;
  user_id: string;
  char_name: string;
  worker: string | null;
  price_kind: string;
  price: number | null;
}

/** 부주일지 하나 (보는 사람 확인 없이: 정산서 페이지·목록) */
export function bujuBook(r: BujuBookRow, meAs: string | null = null): Book {
  const owner = r.char_name;
  const worker = r.worker ?? "";
  return {
    id: r.id,
    title: `${owner} 부주일지`,
    people: [owner, worker],
    owner,
    workers: [worker],
    meAs,
    hgWon: r.price_kind === "hour" && r.price ? r.price : null,
    hgLabel: "시간제",
    basePct: r.price_kind === "pct" && r.price ? r.price : null,
    account: { [owner]: r.user_id, [worker]: worker },
    link: `#/bujubook/${r.id}`,
  };
}

export const privateBook = (env: Env, me: User | null): Book => {
  const people = diaryPeople(env);
  return {
    id: 0,
    title: diaryTitle(env),
    people,
    owner: diaryOwner(env),
    workers: diaryWorkers(env),
    meAs: me ? personOf(env, me) : null,
    hgWon: HG_WON,
    hgLabel: "헌팅그라운드",
    basePct: null,
    account: Object.fromEntries(people.map((p) => [p, p])),
    link: "#/diary",
  };
};

/** 그 사람의 캐릭터들 (같이 쓰는 캐릭터로 들어와 있으면 원래 사람도) */
export const personIds = (me: User) => [...new Set([...(me.chars ?? [me.id]), ...(me.via ? [me.via] : [])])];

/** 앱개발자인지 (같이 쓰는 캐릭터로 들어와 있어도 원래 사람이 앱개발자면) */
export async function isDevPerson(env: Env, me: User): Promise<boolean> {
  if (me.role === "developer") return true;
  if (!me.via) return false;
  const r = await env.DB.prepare("SELECT 1 AS x FROM users WHERE (id = ?1 OR main_id = ?1) AND role = 'developer' LIMIT 1").bind(me.via).first();
  return !!r;
}

export const BOOK_SQL = "SELECT id, user_id, char_name, worker, price_kind, price FROM buju_reqs WHERE id = ? AND worker IS NOT NULL AND status IN ('doing', 'done')";

/** 이 요청의 일지 (?book=, 없으면 비공개 일지). 볼 수 없으면 null (화면은 404) */
export async function bookOf(env: Env, me: User, request: Request): Promise<Book | null> {
  const raw = new URL(request.url).searchParams.get("book");
  const id = raw ? Number(raw) : 0;
  if (!Number.isInteger(id) || id < 0) return null;
  if (id === 0) return canUseDiary(env, me) ? privateBook(env, me) : null;
  const r = await env.DB.prepare(BOOK_SQL).bind(id).first<BujuBookRow>();
  if (!r) return null;
  const mine = personIds(me);
  const meAs = mine.includes(r.user_id) ? r.char_name : r.worker && mine.includes(r.worker) ? r.worker : null;
  if (!meAs && !(await isDevPerson(env, me))) return null;
  return bujuBook(r, meAs);
}

/** 기록 둘 사이 빈 구간을 다른 사람 기록과 본주 구간으로 나눈다 (위치 = 레벨 x 100 + 경험치). who 가 null 이면 본주 */
export function fillGap(from: number, to: number, others: { who: string; from: number; to: number }[]) {
  const out: { who: string | null; from: number; to: number }[] = [];
  let at = from;
  for (const o of [...others].sort((a, b) => a.from - b.from)) {
    if (o.to <= at + 0.0005 || o.from >= to - 0.0005) continue;
    if (o.from > at + 0.0005) out.push({ who: null, from: at, to: o.from });
    out.push({ who: o.who, from: Math.max(o.from, at), to: Math.min(o.to, to) });
    at = Math.max(at, o.to);
  }
  if (to > at + 0.0005) out.push({ who: null, from: at, to });
  return out;
}
