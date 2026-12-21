// 부주의뢰함 (제작자 2026-12-16 '홈 메인 버튼에 부주의뢰함', '그대로 만들고 각종 테스트까지 다해'). 화면 pages/Buju.tsx, API functions/api/buju.
// 캐릭터를 대신 키워 줄 사람(부주러)을 구한다: 의뢰(캐릭터·목표·시간대·단가·메모) -> 부주러가 한마디·희망 단가로 지원 -> 의뢰한 사람이 '맡기기'(진행 중)
// -> 그 둘만의 부주일지가 생긴다 (server/diary.ts bookOf, 기록·정산은 비공개 일지와 같은 코드에 book = 의뢰 번호). 앱개발자는 모든 부주일지를 본다.
// 캐릭터는 내 캐릭터를 고르거나(직업·레벨·경험치는 그때 프로필) 직접 적는다(앱에 없는 캐릭터도, 제작자 '닉네임과 직업 레벨 직접 쓸 수도').
// 직접 적은 닉네임이 앱 계정이어도 그 사람에게 알리지 않는다 (화면에 '앱 계정 있음' 표만). 게임 비밀번호·계정 정보 칸은 두지 않는다.
// 앱은 게임에 아무것도 보내지 않는다. 기록은 지우지 않는다 (의뢰는 모집 중일 때만 지울 수 있고, 성사된 의뢰는 부주일지 기록이 있어 남는다).
import type { Env, Job, User } from "./auth";
import { JOBS } from "./auth";
import { canSim } from "./simcoin";
import { isDevPerson, personIds } from "./diary";

/** 모두에게 열었는지 (화면 src/launcher.ts BUJU_OPEN 과 같이 바꾼다). 열기 전에는 개발 중을 미리 보는 사람만 (canSim) */
export const BUJU_OPEN = true;
export const canUseBuju = (me: User) => BUJU_OPEN || canSim(me);

// 2026-12-21 부주 문의 (길드원 카톡 '2명 이상 신용인들로 구성해서 경험치 측정 후 부주 해 드립니다, 문의 버튼만, 누른 사람한테 개인톡으로 안내'):
// 부주의뢰함은 안내 글과 '문의하기' 하나. 누르면 받는 사람(Pages 비밀값 BUJU_STAFF, 비공개 자료 길드/부주_문의.txt)에게 알림 'buju'.
// 받는 사람 이름은 공개 저장소에 적지 않는다. 비밀값이 없으면 앱개발자에게.
export const bujuStaffNames = (env: Env) => (env.BUJU_STAFF ?? "").split(",").map((s) => s.trim()).filter(Boolean);
/** 문의를 받는 사람인지 (묶은 캐릭터 중 하나라도) */
export function isBujuStaff(env: Env, me: User): boolean {
  const names = bujuStaffNames(env).map((n) => n.toLowerCase());
  if (!names.length) return me.role === "developer";
  return [me.id, ...(me.chars ?? []), ...(me.via ? [me.via] : [])].some((c) => names.includes(c.toLowerCase()));
}
/** 알림 받을 계정 (이름이 맞는 캐릭터, 대소문자 무시) */
export async function bujuStaffIds(env: Env): Promise<string[]> {
  const names = bujuStaffNames(env);
  if (!names.length) {
    const { results } = await env.DB.prepare("SELECT id FROM users WHERE role = 'developer'").all<{ id: string }>();
    return results.map((r) => r.id);
  }
  const { results } = await env.DB.prepare("SELECT id FROM users WHERE lower(id) IN (SELECT lower(value) FROM json_each(?))").bind(JSON.stringify(names)).all<{ id: string }>();
  return results.map((r) => r.id);
}
/** 같은 사람이 이 안에 다시 누르면 알림을 또 보내지 않는다 */
export const ASK_AGAIN_MS = 10 * 60_000;

export type PriceKind = "pct" | "hour" | "deal";
export type BujuStatus = "open" | "doing" | "done" | "closed";
export const MAX_NOTE = 200;
export const MAX_GOAL = 80;
export const MAX_TIMES = 60;
export const MAX_OFFER_NOTE = 80;
export const MAX_REVIEW = 80;
/** 한 사람이 한꺼번에 모집 중으로 둘 수 있는 의뢰 */
export const MAX_OPEN = 5;
const MAX_PRICE = 10_000_000;

const text = (v: unknown, max: number): string | null | undefined => {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") return undefined;
  const t = v.trim().replace(/\s+/g, " ");
  if (!t) return null;
  return t.length <= max ? t : undefined;
};
const numIn = (v: unknown, lo: number, hi: number): number | null | undefined => {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? n : undefined;
};
const NICK = /^[0-9A-Za-z가-힣ㄱ-ㅎㅏ-ㅣ_]{1,12}$/;

export interface BujuInput {
  charName: string;
  charMine: boolean;
  job: Job | null;
  level: number | null;
  exp: number | null;
  goalLv: number | null;
  goalExp: number | null;
  hours: number | null;
  place: string | null;
  goal: string | null;
  times: string | null;
  priceKind: PriceKind;
  price: number | null;
  note: string | null;
}

/** 화면이 보낸 의뢰를 맞춘다. 내 캐릭터면 직업·레벨·경험치는 서버가 프로필에서 채운다. 틀리면 까닭 */
export async function readBuju(env: Env, me: User, b: Record<string, unknown>): Promise<BujuInput | string> {
  const charMine = b.charMine === true;
  const charName = typeof b.charName === "string" ? b.charName.trim() : "";
  if (!NICK.test(charName)) return "캐릭터 닉네임을 적어 주세요 (띄어쓰기 없이 12자까지)";
  let job: Job | null = null;
  let level: number | null = null;
  let exp: number | null = null;
  if (charMine) {
    // 내 캐릭터만 (같이 쓰는 남의 캐릭터는 고를 수 없다: 누가 누구 캐릭터에 들어가는지가 의뢰에 드러나지 않게)
    if (!(me.chars ?? [me.id]).includes(charName)) return "내 캐릭터가 아니에요";
    const p = await env.DB.prepare("SELECT job, level, exp FROM profiles WHERE user_id = ?").bind(charName).first<{ job: Job | null; level: number | null; exp: number | null }>();
    job = p?.job ?? null;
    level = p?.level ?? null;
    exp = p?.exp != null ? p.exp / 1000 : null;
  } else {
    job = JOBS.includes(b.job as Job) ? (b.job as Job) : null;
    if (!job) return "직업을 골라 주세요";
    const lv = numIn(b.level, 1, 99);
    if (lv == null || !Number.isInteger(lv)) return "레벨을 적어 주세요";
    level = lv;
    const e = numIn(b.exp, 0, 100);
    if (e === undefined) return "경험치는 0 ~ 100% 예요";
    exp = e === null ? null : Math.round(e * 1000) / 1000;
  }
  const goalLv = numIn(b.goalLv, 1, 99);
  const goalExp = numIn(b.goalExp, 0, 100);
  const hours = numIn(b.hours, 0.5, 200);
  if (goalLv === undefined || (goalLv !== null && !Number.isInteger(goalLv))) return "목표 레벨이 맞지 않아요";
  if (goalExp === undefined) return "목표 경험치는 0 ~ 100% 예요";
  if (hours === undefined) return "시간이 맞지 않아요";
  if (goalLv !== null && level !== null && (goalLv < level || (goalLv === level && (goalExp ?? 0) <= (exp ?? 0)))) return "목표가 지금보다 높아야 해요";
  const place = text(b.place, 30);
  const goal = text(b.goal, MAX_GOAL);
  const times = text(b.times, MAX_TIMES);
  const note = text(b.note, MAX_NOTE);
  if (place === undefined || goal === undefined || times === undefined || note === undefined) return "글이 너무 길어요";
  if (goalLv === null && hours === null && !goal) return "목표를 하나는 적어 주세요 (레벨, 시간, 자유 글)";
  const priceKind: PriceKind = b.priceKind === "pct" || b.priceKind === "hour" ? b.priceKind : "deal";
  const price = priceKind === "deal" ? null : numIn(b.price, 1, MAX_PRICE);
  if (priceKind !== "deal" && (price == null || !Number.isInteger(price))) return "단가를 원으로 적어 주세요";
  return { charName, charMine, job, level, exp, goalLv, goalExp: goalLv === null ? null : (goalExp ?? 0), hours, place, goal, times, priceKind, price: price ?? null, note };
}

export interface BujuRow {
  id: number;
  user_id: string;
  char_name: string;
  char_mine: number;
  job: Job | null;
  level: number | null;
  exp: number | null;
  goal_lv: number | null;
  goal_exp: number | null;
  hours: number | null;
  place: string | null;
  goal: string | null;
  times: string | null;
  price_kind: PriceKind;
  price: number | null;
  note: string | null;
  status: BujuStatus;
  worker: string | null;
  matched_at: number | null;
  done_at: number | null;
  created_at: number;
  updated_at: number;
}
export interface OfferRow {
  id: number;
  req_id: number;
  user_id: string;
  note: string | null;
  price: number | null;
  created_at: number;
}

/** 단가 글 ('1%당 1,000원', '시간당 7,500원', '협의') */
export const priceText = (kind: string, price: number | null) =>
  kind === "pct" && price ? `1%당 ${price.toLocaleString("ko-KR")}원` : kind === "hour" && price ? `시간당 ${price.toLocaleString("ko-KR")}원` : "협의";
const JOB_KO: Record<Job, string> = { warrior: "전사", ranger: "레인저", mage: "마법사", monk: "무도가" };
/** 알림에 쓰는 의뢰 한 줄 ('도등 · Lv.33 마법사 · 1%당 1,000원') */
export const reqLine = (r: Pick<BujuRow, "char_name" | "level" | "job" | "price_kind" | "price">) =>
  [r.char_name, [r.level ? `Lv.${r.level}` : "", r.job ? JOB_KO[r.job] : ""].filter(Boolean).join(" "), priceText(r.price_kind, r.price)].filter(Boolean).join(" · ");

/** 그 의뢰를 다루는 사람: 의뢰한 사람(묶은 캐릭터 모두) */
export const isAsker = (me: User, r: Pick<BujuRow, "user_id">) => personIds(me).includes(r.user_id);
/** 내리기(관리): 오피서 이상과 앱개발자 */
export const canModerate = async (env: Env, me: User) => me.role !== "member" || (await isDevPerson(env, me));

/** 맡기면 그 일지의 첫 레벨 단가: 1%당 단가면 지금 레벨에 (그 밖의 레벨은 기본 단가 level 0 = 의뢰 단가, server/diary.ts readRates) */
export function seedRates(env: Env, r: BujuRow, by: string) {
  if (r.price_kind !== "pct" || !r.price || !r.level) return [];
  return [
    env.DB.prepare(
      "INSERT OR IGNORE INTO diary_book_rates (book, level, per_pct, per_hour, test_pct, updated_by, updated_at) VALUES (?, ?, ?, NULL, NULL, ?, ?)",
    ).bind(r.id, r.level, r.price, by, Date.now()),
  ];
}
