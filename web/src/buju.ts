// 부주의뢰함 화면 쪽 (서버 server/buju.ts, 화면 pages/Buju.tsx)
import { api } from "./auth";
import type { Job } from "./auth";

export type PriceKind = "pct" | "hour" | "deal";
export type BujuStatus = "open" | "doing" | "done" | "closed";

export interface BujuOffer {
  id: number;
  user: string;
  at: number;
  /** 한마디·희망 단가는 의뢰한 사람과 지원한 본인에게만 온다 */
  note?: string | null;
  priceKind?: PriceKind | null;
  price?: number | null;
}
export interface BujuReq {
  id: number;
  user: string;
  char: string;
  charMine: boolean;
  /** 직접 적은 캐릭터 이름이 앱 계정이면 (표만, 그 사람에게 알리지 않는다) */
  charAccount: boolean;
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
  status: BujuStatus;
  worker: string | null;
  matchedAt: number | null;
  doneAt: number | null;
  createdAt: number;
  offers: BujuOffer[];
  review: string | null;
}
export interface BujuWorker {
  user: string;
  jobs: Job[];
  times: string | null;
  priceKind: PriceKind;
  price: number | null;
  note: string | null;
  at: number;
  job: Job | null;
  level: number | null;
  done: number;
  reviews: { text: string; at: number }[];
}
export interface BujuData {
  reqs: BujuReq[];
  workers: BujuWorker[];
  /** 오피서 이상·앱개발자 (모집 중 의뢰 내리기) */
  mod: boolean;
  /** 내 캐릭터들 (같이 쓰는 캐릭터로 들어와 있으면 원래 사람도) */
  ids: string[];
}
export interface BujuBook {
  id: number;
  title: string;
  char: string;
  asker: string;
  worker: string;
  side: "asker" | "worker" | null;
  status: "doing" | "done";
  openRuns: number;
  openWon: number;
}

export const STATUS_NAME: Record<BujuStatus, string> = { open: "모집 중", doing: "진행 중", done: "완료", closed: "내림" };
export const fetchBuju = () => api<BujuData>("/api/buju");
export const fetchBooks = () => api<{ books: BujuBook[] }>("/api/buju/books").then((r) => r.books);
export const actBuju = (id: number, act: string, body: Record<string, unknown> = {}) => api<{ ok: true; book?: number }>(`/api/buju/${id}`, "POST", { act, ...body });

const won = (n: number) => n.toLocaleString("ko-KR");
export const priceText = (kind: PriceKind | null | undefined, price: number | null | undefined) =>
  kind === "pct" && price ? `1%당 ${won(price)}원` : kind === "hour" && price ? `시간당 ${won(price)}원` : "협의";
const pct = (n: number) => `${Math.round(n * 1000) / 1000}%`;
/** 지금 캐릭터 ('Lv.44 37.5%') */
export const nowText = (r: Pick<BujuReq, "level" | "exp">) => (r.level ? `Lv.${r.level}${r.exp != null ? ` ${pct(r.exp)}` : ""}` : "");
/** 목표 한 줄 ('Lv.45 50%까지 · 3시간 · 정원 · 자유 글') */
export const goalText = (r: Pick<BujuReq, "goalLv" | "goalExp" | "hours" | "place" | "goal">) =>
  [r.goalLv ? `Lv.${r.goalLv}${r.goalExp ? ` ${pct(r.goalExp)}` : ""}까지` : "", r.hours ? `${r.hours}시간` : "", r.place ?? "", r.goal ?? ""].filter(Boolean).join(" · ");
/** 시간대 칩 */
export const TIME_CHIPS = ["평일 낮", "평일 밤", "주말 낮", "주말 밤", "새벽", "아무 때나"];
