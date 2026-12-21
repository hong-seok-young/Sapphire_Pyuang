// 사용 기록 (앱개발자만 보는 '사용 기록' 화면 #/log, 서버 functions/api/activity.ts, server/activity.ts).
// 화면이 지금 보는 주소를 알아서 보낸다. 한 일은 서버가 API 요청에서 남긴다.
import { api, apiHeaders } from "./auth";
import type { Role } from "./auth";
import type { Wiki } from "./types";
import { CAT_NAME } from "./board";
import { INFO_TILES, ITEMS } from "./launcher";
import type { LaunchItem } from "./launcher";
import { slotText } from "./gdungeon";
import { weekStart } from "./week";
import type { Cat } from "./board";

/** tap: 한 화면에서 누른 단추를 모은 한 줄 (detail 은 [[ms, 이름, 잇달아 누른 수], …]) */
export type Kind = "visit" | "view" | "act" | "tap";
export type Via = "app" | "float" | "ios" | "android" | "pc";

export interface ActivityRow {
  id: number;
  user: string;
  kind: Kind;
  what: string;
  detail: string | null;
  via: Via | null;
  ip?: string | null;
  place?: string | null;
  device?: string | null;
  at: number;
}

export interface Person {
  id: string;
  role: Role;
  visits7: number;
  visits30: number;
  views7: number;
  acts7: number;
  last: number | null;
  lastVia: Via | null;
  /** 같은 사람의 부캐 (부캐 묶기: 기록을 본캐 한 줄로 합친다) */
  alts?: string[];
  /** 7일 동안 쓴 기기 수 (기기 표로 센다, 2026-11-02 부터) */
  devices7: number;
  /** 7일 안에 처음 나온 기기 (전에 쓰던 다른 기기가 있을 때만) */
  newDev: boolean;
  /** 7일 동안 같은 때(10분 안) 다른 기기가 다른 도시에서 쓴 번 수 (화면은 '다른 도시 동시 접속 N번') */
  together: number;
}

/** 고른 사람의 겹친 접속 하나 (60일): 기기 a 가 도시 a 에서 쓴 지 10분 안에 다른 기기 b 가 다른 도시 b 에서 */
export interface OverlapInfo {
  at: number;
  a: { name: string | null; city: string; char: string };
  b: { name: string | null; city: string; char: string };
}

/** 고른 사람의 기기 하나 (최근 60일, 같은 기기는 캐릭터를 합쳐서) */
export interface DeviceInfo {
  /** 기기와 브라우저 ('안드로이드 14 SM-S928N · 삼성 인터넷'. 크롬은 폰 모델을 가린다) */
  name: string | null;
  /** 기기 표가 생기기 전 기록 (기기 글로만 묶음) */
  legacy: boolean;
  first: number;
  last: number;
  visits: number;
  n: number;
  cities: string[];
  chars: string[];
  isNew: boolean;
}

export const VIA_NAME: Record<Via, string> = {
  app: "앱",
  float: "게임 위 창",
  ios: "웹(아이폰)",
  android: "웹(안드로이드)",
  pc: "웹(PC)",
};

export const KIND_NAME: Record<Kind, string> = { visit: "접속", view: "화면", act: "한 일", tap: "누름" };

/** DB 를 무엇이 얼마나 쓰는지 (사용 기록의 '자세히', 앱개발자만) */
export const fetchUsage = () => api<{ total: number | null; limit: number; parts: { name: string; bytes: number }[] }>("/api/activity?usage=1");

/** 사용 기록 DB 2~10 하나 (server/logdb.ts): 크기, 남은 기록 수, 쓰기 시작한 때, 지금 쓰는 곳 */
export interface LogDbInfo {
  n: number;
  bytes: number | null;
  rows: number;
  since: number | null;
  cur: boolean;
}
export interface Storage {
  rows: number;
  /** DB 1 (계정·글·사진) 크기 */
  bytes: number | null;
  logs?: LogDbInfo[];
  /** 사용 기록 DB 하나를 이만큼 채우면 다음 DB 로 */
  logFull?: number;
}

/** 챗봇 질문 하나와 그 답 (서버 server/actChat.ts, 계정 DB 의 대화에서) */
export interface ChatQA {
  id: number;
  user: string;
  thread: number;
  q: string;
  photos: number;
  attach: string[];
  at: number;
  /** 답 (끊긴 질문은 null) */
  a: string | null;
  aAt: number | null;
}

/** part: 'rows' 는 기록만, 'summary' 는 사람별 요약·DB 크기·기기만 (둘을 동시에 받아 기록부터 그린다) */
export function fetchActivity(q: { user?: string | null; kind?: Kind | null; before?: number; part?: "rows" | "summary" }) {
  const p = new URLSearchParams();
  if (q.part) p.set("part", q.part);
  if (q.user) p.set("user", q.user);
  if (q.kind) p.set("kind", q.kind);
  if (q.before) p.set("before", String(q.before));
  return api<{
    rows: ActivityRow[];
    more: boolean;
    /** 기록 번호 -> 그 챗봇 질문과 답 */
    chats?: Record<string, ChatQA>;
    people?: Person[];
    devices?: DeviceInfo[];
    overlaps?: OverlapInfo[];
    storage?: Storage;
  }>(`/api/activity?${p}`);
}

/** 챗봇 질문과 답만 (새것부터 30개씩, before 는 질문 글 번호) */
export function fetchChatFeed(user: string | null, before = 0) {
  const p = new URLSearchParams({ part: "chat" });
  if (user) p.set("user", user);
  if (before) p.set("before", String(before));
  return api<{ list: ChatQA[]; more: boolean }>(`/api/activity?${p}`);
}

/** 질문 하나와 답 (사용 기록의 '답 전체' 화면) */
export const fetchQA = (id: number) => api<{ qa: ChatQA }>(`/api/activity?part=qa&id=${id}`).then((r) => r.qa);

/** 답 글을 미리 보기용 보통 글로: 화면 표시([[아이템:…]] 등)는 이름만, 추천 질문·모름 표시는 뺀다 */
export function plainAnswer(t: string): string {
  return t
    .replace(/\[\[링크:[^\]|]*\|([^\]]+)\]\]/g, "$1")
    .replace(/\[\[(?:아이템|몬스터|사냥터|메뉴|화면|공식글|그림|시세):([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_m, a: string, b?: string) => (b ? b : a))
    .replace(/\[\[[^\]]*\]\]/g, "")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/\*\*/g, "")
    .replace(/^\|?[\s:|-]+\|?$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------- 누른 단추 (제작자 2026-11-17 '어떤 메뉴 들어가서 어떤 버튼 눌렀는지도 보이게') ----------
// 누를 때마다 서버에 보내지 않고 한 화면에서 누른 것을 모아 한 줄로 보낸다 (무료 요금제 하루 쓰기 10만 줄을 아끼려고):
// 다른 화면으로 갈 때, 다른 앱으로 갈 때, 60개가 모이거나 2분이 지나면. 단추·링크·탭의 보이는 이름만 적고 입력 칸의 글은 적지 않는다.
// 튜토리얼이 대신 누르는 것과 사용 기록 화면 안은 적지 않는다.

type TapBuf = { path: string; at: number; list: [number, string, number][]; last: number };
let tapBuf: TapBuf | null = null;
let tapTimer = 0;
const TAP_MAX = 60;
const TAP_WAIT = 120_000;
const TAP_TARGET = "button, a, [role=button], [role=tab], [role=switch], [role=menuitem], summary, label, input[type=checkbox], input[type=radio]";
const NO_TAP_PATH = /^#\/(log|password|diary|bujubook)(?:$|[/?])/;

/** 단추의 이름: 보이는 글, 없으면 aria-label · title · 그림 설명 */
function tapLabel(el: HTMLElement): string {
  const own = el.getAttribute("aria-label") || el.getAttribute("title");
  let text = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
  if (!text && el instanceof HTMLInputElement) text = (el.closest("label")?.innerText ?? "").replace(/\s+/g, " ").trim();
  if (!text) text = own ?? el.querySelector("img")?.getAttribute("alt") ?? "";
  else if (own && text.length <= 2) text = own;
  return text.slice(0, 40) || "아이콘 단추";
}

function flushTaps() {
  window.clearTimeout(tapTimer);
  const b = tapBuf;
  tapBuf = null;
  if (!b || !b.list.length) return;
  fetch("/api/activity", {
    method: "POST",
    credentials: "same-origin",
    headers: apiHeaders(true),
    body: JSON.stringify({ path: b.path, at: b.at, taps: b.list }),
    keepalive: true,
  }).catch(() => {});
}

function onTap(e: MouseEvent) {
  const t = e.target;
  if (!(t instanceof Element)) return;
  const el = t.closest(TAP_TARGET);
  if (!(el instanceof HTMLElement) || el.closest(".tut, [data-notap]") || !e.isTrusted) return;
  const path = (location.hash.startsWith("#/") ? location.hash : "#/").slice(0, 200);
  if (NO_TAP_PATH.test(path)) return;
  const label = tapLabel(el);
  const now = Date.now();
  if (tapBuf && tapBuf.path !== path) flushTaps();
  if (!tapBuf) {
    tapBuf = { path, at: now, list: [], last: 0 };
    tapTimer = window.setTimeout(flushTaps, TAP_WAIT);
  }
  const prev = tapBuf.list[tapBuf.list.length - 1];
  // 같은 단추를 잇달아 누르면 한 칸에 '×N'
  if (prev && prev[1] === label && now - tapBuf.last < 30_000) prev[2]++;
  else tapBuf.list.push([now - tapBuf.at, label, 1]);
  tapBuf.last = now;
  if (tapBuf.list.length >= TAP_MAX) flushTaps();
}

/** 누른 단추 모으기 시작 (로그인한 동안, App 이 한 번 부른다) */
export function startTapLog(): () => void {
  const hide = () => document.visibilityState === "hidden" && flushTaps();
  document.addEventListener("click", onTap, true);
  document.addEventListener("visibilitychange", hide);
  window.addEventListener("pagehide", flushTaps);
  window.addEventListener("hashchange", flushTaps);
  return () => {
    flushTaps();
    document.removeEventListener("click", onTap, true);
    document.removeEventListener("visibilitychange", hide);
    window.removeEventListener("pagehide", flushTaps);
    window.removeEventListener("hashchange", flushTaps);
  };
}

/** 기록 줄의 누른 단추들 (tap 줄의 detail) */
export function tapsOf(r: ActivityRow): { at: number; label: string; n: number }[] {
  try {
    const v = JSON.parse(r.detail ?? "[]") as unknown;
    if (!Array.isArray(v)) return [];
    return v
      .filter((x): x is [number, string, number] => Array.isArray(x) && typeof x[0] === "number" && typeof x[1] === "string")
      .map(([ms, label, n]) => ({ at: r.at + ms, label, n: typeof n === "number" && n > 1 ? n : 1 }));
  } catch {
    return [];
  }
}

let lastSent = "";
let timer = 0;

/** 지금 보는 화면을 남긴다: 한 화면에 1.5초 넘게 있을 때만, 같은 화면은 잇달아 보내지 않는다 */
export function reportView(hash: string) {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    const path = hash.startsWith("#/") ? hash : "#/";
    // 비공개 일지 화면은 보내지 않는다 (server/diary.ts)
    // 의뢰마다의 부주일지(#/bujubook)도 같이
    if (/^#\/(diary|bujubook)(?:$|[/?])/.test(path)) return;
    if (path === lastSent) return;
    lastSent = path;
    fetch("/api/activity", {
      method: "POST",
      credentials: "same-origin",
      headers: apiHeaders(true),
      body: JSON.stringify({ path: path.slice(0, 200) }),
      keepalive: true,
    }).catch(() => {});
  }, 1500);
}

const OPENED = "sapphire-opened";
let opened = "";

/**
 * 접속 (제작자 요청): 웹이나 앱을 닫았다가 다시 열었을 때만 하나 센다. 다른 앱에 갔다 오거나, 새로고침,
 * 업데이트로 다시 뜬 것은 세지 않는다. sessionStorage 는 창(탭)을 닫을 때까지 남아서 이번 열기에 보냈는지 안다.
 * 로그아웃 뒤 다른 닉네임으로 들어오면 그 사람 접속으로 하나 더 센다.
 */
export function reportOpen(userId: string) {
  if (opened === userId) return;
  opened = userId;
  try {
    if (sessionStorage.getItem(OPENED) === userId) return;
    sessionStorage.setItem(OPENED, userId);
  } catch {
    // 못 적으면 이 페이지가 떠 있는 동안 한 번만 센다
  }
  fetch("/api/activity", {
    method: "POST",
    credentials: "same-origin",
    headers: apiHeaders(true),
    body: JSON.stringify({ open: true }),
    keepalive: true,
  }).catch(() => {});
}

const BUJU_ACT: Record<string, string> = { offer: "지원", withdraw: "지원 취소", pick: "맡김", done: "완료", review: "후기", close: "내림", reopen: "다시 모집" };

const PAGE_NAME: Record<string, string> = {
  "": "홈", places: "사냥터 목록", search: "검색", equip: "장비", chat: "챗봇", ranking: "길드 랭킹", market: "사파이어 중개인",
  requests: "길드원 의뢰소", alerts: "알림", shop: "플래티넘 할인 상점", board: "게시판", me: "설정", admin: "길드원 관리", app: "앱", password: "비밀번호 바꾸기", log: "사용 기록", patch: "패치 내역", odds: "공식 확률",
  match: "길드 던전", todo: "To do", rent: "장비대여", gaps: "개선 접수", fix: "내 접수", talk: "톡방 올리기", info: "정보", as: "캐릭터 바꿔서 열기", trend: "시세 동향", dex: "도감 계산기", enhance: "강화 비교", sim: "확률 시뮬레이터", simtest: "시뮬레이터 테스트", devreq: "개발 요청", fit: "헬스 루틴", donate: "기부함", hall: "명예의 전당",
  suggest: "건의함", buju: "부주의뢰함",
};
const RENT_VIEW: Record<string, string> = { apps: "신청함", staff: "운영", log: "기록" };

const IMO_TAB: Record<string, string> = { all: "", notice: "공지사항", maint: "점검", event: "이벤트" };

/** 화면 주소를 이름으로: 글은 제목, 사냥터와 몬스터는 이름. detail 은 서버가 같이 남긴 글 제목 (게시판·아이모 소식 글) */
export function pageName(path: string, wiki: Wiki, detail?: string | null): string {
  const [raw, query = ""] = path.replace(/^#\/?/, "").split("?");
  const [page = "", arg = ""] = raw.split("/").map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  });
  if (page === "post") {
    for (const s of wiki.menu) for (const p of s.posts) if (p.id === arg) return `글: ${p.title}`;
    return `글 ${arg}`;
  }
  // 게시판 안에서 무엇을 봤는지 (제작자 요청 2026-11-02): 칸, 읽은 글 제목, 글쓰기
  if (page === "board") {
    const sub = raw.split("/")[2];
    if (arg === "write") return "게시판 글쓰기";
    if (/^\d+$/.test(arg)) return sub === "edit" ? `게시판 글 고치기 #${arg}` : `게시판 글: ${detail ?? `#${arg}`}`;
    const qs = new URLSearchParams(query);
    const cat = qs.get("cat");
    if (cat === "imo") {
      const t = IMO_TAB[qs.get("t") ?? "all"];
      return `게시판: 아이모 소식${t ? ` · ${t}` : ""}`;
    }
    return cat && cat in CAT_NAME ? `게시판: ${CAT_NAME[cat as Cat]}` : "게시판";
  }
  // 건의함 (내 익명 글과 글쓰기 화면은 서버가 남기지 않는다, server/board.ts anonView)
  if (page === "suggest") {
    if (arg === "write") return "건의함 글쓰기";
    if (/^\d+$/.test(arg)) return raw.split("/")[2] === "edit" ? `건의함 글 고치기 #${arg}` : `건의함 글: ${detail ?? `#${arg}`}`;
    return "건의함";
  }
  if (page === "official") return `아이모 소식 글: ${detail ?? `#${arg}`}`;
  if (page === "place") return `사냥터: ${wiki.places[arg]?.name ?? arg}`;
  if (page === "monster") return `몬스터: ${wiki.monsters[arg]?.name ?? arg}`;
  if (page === "item") return `아이템: ${arg}`;
  if (page === "menu") return `메뉴: ${arg}`;
  if (page === "equip" && arg) return `장비: ${arg}`;
  if (page === "search") {
    const q = new URLSearchParams(query).get("q");
    return q ? `검색: ${q}` : "검색";
  }
  if (page === "places") {
    const r = new URLSearchParams(query).get("r");
    return r ? `사냥터 목록: ${r}` : "사냥터 목록";
  }
  if (page === "rent") {
    const v = RENT_VIEW[new URLSearchParams(query).get("v") ?? ""];
    return v ? `장비대여: ${v}` : "장비대여";
  }
  if (page === "chat") return arg === "list" ? "챗봇: 대화 목록" : /^\d+$/.test(arg) ? "챗봇: 지난 대화" : "챗봇";
  if (page === "me") return new URLSearchParams(query).get("open") === "kakao" ? "설정: 카톡 오픈프로필" : "설정";
  // 모르는 화면도 주소 대신 홈 칸 이름이나 '앱 화면' (제작자 요청 2026-11-02: 코드 말고 누구나 알게)
  return PAGE_NAME[page] ?? ITEMS.find((i) => i.to === `#/${page}`)?.title ?? "앱 화면";
}

type Rec = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const won = (n: number) => n.toLocaleString("ko-KR");
/** 짧은 인용 (긴 글은 앞부분만) */
const quote = (v: unknown, max = 40) => {
  const t = str(v);
  return t ? `“${t.length > max ? t.slice(0, max) + "…" : t}”` : null;
};
const names = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
/** 홈 칸 이름 (배치 바꾸기 기록) */
const tileName = (k: string) => ITEMS.find((i) => i.key === k)?.short ?? ITEMS.find((i) => i.key === k)?.title ?? k;
const TODO_NAME: Record<string, string> = {
  "d:guild-attend": "길드 출석", "d:kui-doll": "잠깬쿠이인형", "w:guild-mission": "길드 임무", "w:guild-dungeon": "길드던전", "w:dungeons": "인던", "w:hunting": "헌팅 그라운드",
};
const ALERT_NAME: Record<string, string> = {
  market_want: "중개인 살래요", market_bid: "경매 입찰", market_outbid: "더 높은 입찰", market_auction: "경매 전환", market_new: "새 물건", gold_want: "골드 거래",
  request: "의뢰", request_new: "새 의뢰", talk: "토론방", account: "계정", shop: "상점", board: "게시판 댓글", board_notice: "새 공지·이벤트", imo_news: "아이모 소식",
  chat_fixed: "챗봇 개선됨", chat_gap: "챗봇 모르는 질문", chat_done: "챗봇 답변 완료", rent: "장비대여", todo: "To do 함께", gdungeon: "길드 던전", app_news: "새 기능", devreq: "개발 요청", bday: "생일 축하", donate: "기부함", fix: "오류·개선 접수", talk_up: "톡방 올리기",
};
const RENT_ACTION: Record<string, string> = { accept: "대여 신청 수락", reject: "대여 신청 거절", cancel: "대여 신청 취소", hand: "대여 완료 (건네줌)" };

/**
 * 한 일을 누구나 읽는 말로 (제작자 요청 2026-11-02 '이런 코드 말고 비개발자가 봐도 얘가 들어가서 뭐 했는지 알게'):
 * 경로와 보낸 자료 대신 '길드 던전 시간표 저장 · 8.5시간', '홈 배치 바꿈 · 아래 탭 …' 처럼. at 은 그 기록의 때 (길드 던전 후보 시각을 쓰려고)
 */
const DONATE_ACTION: Record<string, string> = { confirm: "기부 확정", edit: "기부 고침", reject: "기부 거절", place: "기부 템 보관·사용", rent: "기부 템 장비대여로" };
const ACTIONS: [RegExp, (d: Rec, m: RegExpMatchArray, at: number) => string][] = [
  // 계정·내 정보
  [/^POST \/api\/login$/, (d) => (d.failed ? `로그인 실패 (${d.failed === 401 ? "비밀번호 틀림" : String(d.failed)})` : "로그인")],
  [/^POST \/api\/logout$/, () => "로그아웃"],
  [/^POST \/api\/password$/, () => "비밀번호 바꿈"],
  [/^PUT \/api\/profile$/, (d) => join("캐릭터 정보 저장", jobLevel(d))],
  [/^(PUT|POST) \/api\/avatar$/, () => "캐릭터 사진 올림"],
  [/^DELETE \/api\/avatar$/, () => "캐릭터 사진 지움"],
  [/^POST \/api\/avatar\/cutout/, () => "캐릭터 사진 AI 보정"],
  [/^PUT \/api\/kakao$/, (d) => (str(d.user) ? `카톡 링크 저장 · ${d.user}` : str(d.link) ? "내 카톡 링크 저장" : "내 카톡 링크 지움")],
  [/^PUT \/api\/dex\/prices$/, () => "도감 계산기 마법서·스탬프 값 바꿈"],
  [/^PUT \/api\/layout$/, (d) => join("홈 배치 바꿈", names(d.dock).length ? `아래 탭 ${names(d.dock).map(tileName).join(", ")}` : null)],
  [/^POST \/api\/characters$/, (d) => join("캐릭터 추가 요청", str(d.id))],
  [/^POST \/api\/characters\/switch$/, (d) => join("캐릭터 바꿈", str(d.to) && `→ ${d.to}`)],
  [/^POST \/api\/signup$/, (d) => join("아이디 생성 요청", str(d.id))],
  [/^POST \/api\/signup\/([^/]+)$/, (d, m) => `아이디 생성 요청 ${d.action === "approve" ? "승낙" : d.action === "reject" ? "거절" : "처리"} · ${dec(m[1])}`],
  [/^POST \/api\/delete-requests$/, () => "계정 삭제 요청"],
  [/^DELETE \/api\/delete-requests$/, () => "계정 삭제 요청 취소"],
  [/^POST \/api\/delete-requests\/([^/]+)$/, (d, m) => `계정 삭제 요청 ${d.action === "approve" ? "승낙" : d.action === "reject" ? "거절" : "처리"} · ${dec(m[1])}`],
  [/^PUT \/api\/alerts\/prefs$/, (d) => `알림 설정 · ${ALERT_NAME[String(d.kind)] ?? "알림"} ${d.push !== undefined ? `폰 알림 ${d.push ? "켬" : "끔"}` : d.on ? "켬" : "끔"}`],
  [/^PUT \/api\/alerts\/device$/, () => "폰 알림 상태 확인"],
  [/^POST \/api\/alerts$/, () => "알림 모두 읽음"],
  [/^POST \/api\/push$/, () => "폰 알림 켬"],
  [/^DELETE \/api\/push$/, () => "폰 알림 끔"],
  [/^POST \/api\/dev\/switch$/, (d) => join("테스트 계정 전환", str(d.to) ?? str(d.id))],
  [/^POST \/api\/bday$/, (d) => `생일 스티커 콤보 ${num(d.combo) ?? ""}`],
  [/^POST \/api\/bday\/resume$/, () => "생일 스티커 콤보 이어서 하기"],
  [/^PUT \/api\/favorites$/, (d) => `즐겨찾기 ${d.on === false ? "뺌" : "추가"}${str(d.name) ? ` · ${d.name}` : ""}`],
  // 챗봇
  [/^POST \/api\/chat$/, (d) => join("챗봇에 질문", quote(d.question, 60), num(d.photos) ? `사진 ${d.photos}장` : null)],
  [/^PATCH \/api\/chat\/threads\/\d+$/, (d) => (str(d.title) ? `챗봇 대화 이름 변경 · ${quote(d.title)}` : d.pinned !== undefined ? `챗봇 대화 ${d.pinned ? "고정" : "고정 풀기"}` : "챗봇 대화 고침")],
  [/^DELETE \/api\/chat\/threads\/\d+$/, () => "챗봇 대화 지움"],
  [/^POST \/api\/chat\/threads\/\d+\/msgs$/, () => "챗봇 답 받음"],
  [/^POST \/api\/chat\/gaps$/, () => "챗봇 답에 '별로'"],
  [/^POST \/api\/chat\/stop$/, () => "챗봇 답 중지"],
  // 개발 요청
  // 오류·개선 접수 (server/fix.ts)
  [/^POST \/api\/talk-upload$/, () => "톡방 올리기 (카톡 대화 내보내기)"],
  [/^POST \/api\/fix$/, (d) => join("오류·개선 접수", quote(d.text, 60))],
  [/^POST \/api\/fix\/(\d+)\/shots$/, (_d, m) => `접수 #${m[1]} 스샷 올림`],
  [/^POST \/api\/fix\/(\d+)\/talk$/, (d, m) => join(`접수 #${m[1]} 대화`, quote(d.text, 60))],
  [/^PUT \/api\/fix\/(\d+)$/, (d, m) => join(`접수 #${m[1]} ${d.status === "done" ? "고침" : d.status === "doing" ? "처리 중" : "다시 접수"}`, quote(d.patch, 60))],
  [/^DELETE \/api\/fix\/(\d+)$/, (_d, m) => `접수 #${m[1]} 지움`],
  [/^POST \/api\/devreq$/, (d) => join("개발 요청 신청", quote(d.body, 60))],
  [/^PUT \/api\/devreq\/(\d+)$/, (d, m) => join(`개발 요청 #${m[1]} 고침`, quote(d.body, 60))],
  [/^DELETE \/api\/devreq\/(\d+)$/, (_d, m) => `개발 요청 #${m[1]} 지움`],
  [
    /^POST \/api\/devreq\/(\d+)\/act$/,
    (d, m) =>
      join(
        `개발 요청 #${m[1]} ${({ feasible: "개발 가능", agree: "합의", approve: "최종 결재", skip: "합의 생략 결재", force: "강제 결재", reject: "반려", done: "개발 완료" } as Record<string, string>)[String(d.act)] ?? "결재"}`,
        quote(d.note, 60),
      ),
  ],
  [/^POST \/api\/devreq\/(\d+)\/talk$/, (d, m) => join(`개발 요청 #${m[1]} 대화`, quote(d.text, 60))],
  // 헬스 루틴 (하는 중인 운동 저장 /api/fit/draft PUT 은 남기지 않는다)
  [/^POST \/api\/fit\/exercises$/, (d) => join("헬스 루틴 내 종목 추가", str(d.name))],
  [/^DELETE \/api\/fit\/exercises\/\d+$/, () => "헬스 루틴 내 종목 지움"],
  [/^POST \/api\/fit\/routines$/, (d) => join("헬스 루틴 루틴 만듦", str(d.name))],
  [/^PUT \/api\/fit\/routines\/\d+$/, (d) => join("헬스 루틴 루틴 고침", str(d.name))],
  [/^DELETE \/api\/fit\/routines\/\d+$/, () => "헬스 루틴 루틴 지움"],
  [/^DELETE \/api\/fit\/draft$/, () => "헬스 루틴 운동 취소"],
  [
    /^POST \/api\/fit\/workouts$/,
    (d) => {
      const w = (d.data ?? {}) as Rec;
      const n = Array.isArray(w.entries) ? w.entries.length : 0;
      return join("헬스 루틴 운동 끝", str(w.title), n ? `${n}종목` : null);
    },
  ],
  [/^DELETE \/api\/fit\/workouts\/\d+$/, () => "헬스 루틴 운동 기록 지움"],
  [/^POST \/api\/chat\/stop$/, () => "챗봇 답 중지"],
  [/^\w+ \/api\/chat\/gaps\/\d+$/, () => "챗봇 개선 완료"],
  // 길드원 관리
  [/^POST \/api\/users$/, (d) => join("계정 만듦", str(d.id))],
  [/^DELETE \/api\/users\/([^/]+)$/, (_d, m) => `계정 지움 · ${dec(m[1])}`],
  [/^PATCH \/api\/users\/([^/]+)$/, (d, m) => `역할 바꿈 · ${dec(m[1])}${str(d.role) ? ` → ${ROLE[String(d.role)] ?? d.role}` : ""}`],
  [/^POST \/api\/users\/([^/]+)\/reset$/, (_d, m) => `비밀번호 초기화 · ${dec(m[1])}`],
  [/^POST \/api\/users\/([^/]+)\/rename$/, (d, m) => `닉네임 바꿈 · ${dec(m[1])}${str(d.newId) ? ` → ${d.newId}` : ""}${d.fresh ? " (다른 캐릭터)" : ""}`],
  [/^PUT \/api\/users\/([^/]+)\/profile$/, (d, m) => join(`정보 수정 · ${dec(m[1])}`, jobLevel(d))],
  [/^DELETE \/api\/users\/([^/]+)\/avatar$/, (_d, m) => `캐릭터 사진 내림 · ${dec(m[1])}`],
  [/^PUT \/api\/users\/([^/]+)\/highspec$/, (d, m) => `고스펙 ${d.on ? "표시" : "해제"} · ${dec(m[1])}`],
  [/^\w+ \/api\/users\/([^/]+)\/levellog/, (_d, m) => `성장 기록 고침 · ${dec(m[1])}`],
  [/^POST \/api\/users\/([^/]+)\/link$/, (d, m) => `계정 통합 · ${dec(m[1])}${str(d.with) ? ` + ${d.with}` : ""}${str(d.main) ? ` (본캐 ${d.main})` : ""}`],
  [/^DELETE \/api\/users\/([^/]+)\/link$/, (_d, m) => `통합 해제 · ${dec(m[1])}`],
  [/^\w+ \/api\/users\/([^/]+)\/main$/, (_d, m) => `본캐 지정 · ${dec(m[1])}`],
  // 중개인·골드
  [/^POST \/api\/market$/, (d) => join(d.side === "buy" ? "중개인 삽니다 글 올림" : "중개인 물건 올림", itemOf(d), price(d))],
  [/^PUT \/api\/market\/\d+\/want$/, (d) => join("중개인 살래요·팔래요", num(d.offer) ? `흥정 ${won(d.offer as number)} 골드` : null, quote(d.note))],
  [/^DELETE \/api\/market\/\d+\/want$/, () => "중개인 살래요·팔래요 취소"],
  [/^PATCH \/api\/market\/\d+$/, (d) => join("중개인 글 고침", str(d.status) ? STATUS[String(d.status)] ?? null : null, price(d))],
  [/^DELETE \/api\/market\/\d+$/, () => "중개인 글 내림"],
  [/^POST \/api\/market\/\d+\/bids$/, (d) => join("중개인 경매 입찰", num(d.amount) ? `${won(d.amount as number)} 골드` : null)],
  [/^POST \/api\/market\/\d+\/auction$/, () => "중개인 경매로 전환"],
  [/^POST \/api\/market\/\d+\/talk$/, (d) => join("토론방 글", quote(d.text))],
  [/^DELETE \/api\/market\/\d+\/talk\/\d+$/, () => "토론방 글 지움"],
  [/^POST \/api\/gold$/, (d) => join(`골드 ${d.side === "buy" ? "삽니다" : "팝니다"} 글 올림`, num(d.gold) ? `${d.gold}만 골드` : null, num(d.rate) ? `시세 ${d.rate}:1` : null)],
  [/^PATCH \/api\/gold\/\d+$/, (d) => join("골드 글 고침", str(d.status) ? STATUS[String(d.status)] ?? null : null, num(d.rate) ? `시세 ${d.rate}:1` : null)],
  [/^DELETE \/api\/gold\/\d+$/, () => "골드 글 내림"],
  [/^PUT \/api\/gold\/\d+\/want$/, (d) => join("골드 거래할래요", quote(d.note))],
  [/^DELETE \/api\/gold\/\d+\/want$/, () => "골드 거래할래요 취소"],
  // 의뢰소
  [/^POST \/api\/requests$/, (d) => join("의뢰 올림", quote(d.title), num(d.rewardGold) ? `보상 ${won(d.rewardGold as number)} 골드` : quote(d.rewardText))],
  [/^PATCH \/api\/requests\/\d+$/, (d) => join(`의뢰 ${REQUEST_ACTION[String(d.action)] ?? "고침"}`, quote(d.note))],
  [/^DELETE \/api\/requests\/\d+$/, () => "의뢰 내림"],
  // 부주의뢰함 (server/buju.ts)
  [/^POST \/api\/buju$/, (d) => join("부주 의뢰 올림", str(d.charName), d.priceKind === "pct" && num(d.price) ? `1%당 ${won(d.price as number)}원` : d.priceKind === "hour" && num(d.price) ? `시간당 ${won(d.price as number)}원` : "단가 협의")],
  [/^POST \/api\/buju\/\d+$/, (d) => join(`부주 의뢰 ${BUJU_ACT[String(d.act)] ?? "고침"}`, str(d.user), quote(d.note) ?? quote(d.text))],
  [/^DELETE \/api\/buju\/\d+$/, () => "부주 의뢰 지움"],
  [/^PUT \/api\/buju\/worker$/, () => "부주러 등록"],
  [/^POST \/api\/buju\/ask$/, () => "부주 문의"],
  [/^DELETE \/api\/buju\/worker$/, () => "부주러 등록 뺌"],
  // 게시판
  [/^POST \/api\/board$/, (d) => join("게시판 글 씀", quote(d.title))],
  [/^PATCH \/api\/board\/\d+$/, (d) => join("게시판 글 고침", quote(d.title))],
  [/^DELETE \/api\/board\/\d+$/, () => "게시판 글 지움"],
  [/^POST \/api\/board\/\d+\/files$/, () => "게시판 사진·파일 올림"],
  [/^POST \/api\/board\/\d+\/comments$/, (d) => join(d.parent ? "게시판 답글" : "게시판 댓글", quote(d.text))],
  [/^PUT \/api\/board\/\d+\/like$/, () => "게시판 좋아요"],
  [/^POST \/api\/board\/\d+\/suggest$/, (d) => join(`건의 ${({ agree: "합의", approve: "길마 결재", skip: "길마 직권 결재", force: "길마 강제 결재", reject: "반려", done: "반영 완료" } as Record<string, string>)[String(d.act)] ?? "결재"}`, quote(d.note))],
  [/^DELETE \/api\/board\/\d+\/like$/, () => "게시판 좋아요 취소"],
  [/^DELETE \/api\/board\/comments\/\d+$/, () => "게시판 댓글 지움"],
  [/^POST \/api\/official\/\d+\/comments$/, (d) => join(d.parent ? "아이모 소식 답글" : "아이모 소식 댓글", quote(d.text))],
  [/^PUT \/api\/official\/\d+\/like$/, (d) => (d.on === false ? "아이모 소식 좋아요 취소" : "아이모 소식 좋아요")],
  [/^DELETE \/api\/official\/comments\/\d+$/, () => "아이모 소식 댓글 지움"],
  [/^DELETE \/api\/board\/files\/\d+$/, () => "게시판 파일 지움"],
  [/^POST \/api\/board\/polish$/, () => "공지 AI로 다듬기"],
  [/^POST \/api\/ai\/read$/, (d) => `스샷 읽기 (${d.kind === "rental" ? "장비대여 물건" : "중개인 물건"})`],
  // 플래티넘 상점
  [/^POST \/api\/shop\/orders$/, (d) => join("플래티넘 구매 신청", str(d.itemId))],
  [/^PATCH \/api\/shop\/orders\/\d+$/, (d) => `플래티넘 신청 ${{ done: "거래 완료", cancel: "취소", void: "정산 삭제", restore: "복구", gold: "골드 수정" }[String(d.action)] ?? "처리"}`],
  [/^PUT \/api\/shop$/, () => "플래티넘 상점 설정"],
  [/^PUT \/api\/shop\/items\/(.+)$/, (_d, m) => `플래티넘 물건 설정 · ${dec(m[1])}`],
  // 장비대여
  [/^POST \/api\/rent\/apply$/, (d) => join("장비대여 신청", names(d.items).length || Array.isArray(d.items) ? `무기 ${(d.items as unknown[]).length}개` : null, quote(d.note))],
  [/^POST \/api\/rent\/requests\/\d+$/, (d) => join(RENT_ACTION[String(d.action)] ?? "대여 신청 처리", deposit(d))],
  [/^POST \/api\/rent\/apps\/\d+\/talk$/, (d) => join("장비대여 대화", quote(d.text))],
  // 기부함 (server/donate.ts)
  [/^POST \/api\/donate$/, (d) => join(d.confirm ? `기부 등록 (${str(d.who) ?? ""})` : "기부 신청", str(d.item), typeof d.gold === "number" ? `${d.gold.toLocaleString()} 골드` : null)],
  [/^PUT \/api\/donate\/\d+$/, (d) => join(DONATE_ACTION[String(d.action)] ?? "기부함에서 고침", str(d.item), typeof d.gold === "number" ? `${d.gold.toLocaleString()} 골드` : null)],
  [/^DELETE \/api\/donate\/\d+$/, () => "기부 기록 지움"],
  [/^POST \/api\/rent$/, (d) => join("장비대여 물건 추가", rentItem(d), str(d.donor) ? `기부 ${d.donor}` : null)],
  [/^PUT \/api\/rent\/\d+$/, (d) => join("장비대여 물건 정보 수정", rentItem(d))],
  [/^DELETE \/api\/rent\/\d+$/, () => "장비대여 물건 내림"],
  [/^POST \/api\/rent\/\d+\/lend$/, (d) => join("장비대여 대여 등록", str(d.renter), deposit(d))],
  [/^POST \/api\/rent\/\d+\/return$/, () => "장비 반납 받음"],
  [/^POST \/api\/rent\/\d+\/return-request$/, (d) => (d.cancel ? "장비 반납 신청 취소" : join("장비 반납 신청", quote(d.when)))],
  [/^POST \/api\/rent\/mileage$/, (d) => join(`마일리지 ${num(d.delta) !== null && (d.delta as number) < 0 ? "차감" : "적립"}`, str(d.who), num(d.delta) !== null ? `💎${Math.abs(d.delta as number)}` : null, quote(d.reason ?? d.note))],
  [/^DELETE \/api\/rent\/mileage/, () => "마일리지 장부 줄 지움"],
  [/^DELETE \/api\/rent\/log/, () => "대여 기록 지움"],
  // To do
  [/^PUT \/api\/todo$/, (d) => join(d.done === false ? "To do 체크 풀기" : "To do 체크", todoName(d.key))],
  [/^POST \/api\/todo\/custom$/, (d) => join("To do 할 일 추가", quote(d.text))],
  [/^DELETE \/api\/todo\/custom\/\d+$/, () => "To do 할 일 삭제"],
  [/^PUT \/api\/todo\/edit$/, (d) => join(d.reset ? "To do 원래대로" : d.hidden === true ? "To do 숨김" : d.hidden === false ? "To do 다시 보기" : "To do 이름 수정", todoName(d.key), quote(d.text))],
  [/^POST \/api\/todo\/share$/, (d) => join("To do 함께 하기", quote(d.text), names(d.members).length ? `함께 ${names(d.members).join(", ")}` : null, str(d.at))],
  [/^PUT \/api\/todo\/share\/\d+$/, (d) => join("To do 함께 고침", str(d.at), names(d.members).length ? `함께 ${names(d.members).join(", ")}` : null)],
  [/^DELETE \/api\/todo\/share\/\d+$/, () => "To do 함께 끝냄"],
  // 길드 던전
  [/^POST \/api\/gd$/, (d) => join("길드 던전 파티 만듦", names(d.members).length ? `함께 ${names(d.members).join(", ")}` : null)],
  [/^PUT \/api\/gd\/avail$/, (d) => join("길드 던전 시간표 저장", hours(d.slots))],
  [/^POST \/api\/gd\/confirm$/, () => "길드 던전 시간표 확정"],
  [/^POST \/api\/gd\/answer$/, (d, _m, at) =>
    d.reset ? "길드 던전 처음부터 다시 정하기" : join(d.answer === "yes" ? "길드 던전 후보 확정" : d.answer === "no" ? "길드 던전 후보 불참" : "길드 던전 대답", gdSlot(d.slot, at))],
  [/^DELETE \/api\/gd\/answer$/, () => "길드 던전 불참 되돌리기"],
  [/^PUT \/api\/gd\/party\/\d+$/, (d) =>
    d.leave ? "길드 던전 파티 나감"
      : str(d.leader) ? `길드 던전 파티장 지정 · ${d.leader}`
        : names(d.add).length ? `길드 던전 파티원 넣음 · ${names(d.add).join(", ")}`
          : names(d.remove).length ? `길드 던전 파티원 뺌 · ${names(d.remove).join(", ")}` : "길드 던전 파티 고침"],
  [/^DELETE \/api\/gd\/party\/\d+$/, () => "길드 던전 파티 지움"],
];

const STATUS: Record<string, string> = { sold: "거래 완료", selling: "다시 판매", done: "끝냄", open: "다시 엶" };
const JOB: Record<string, string> = { warrior: "전사", ranger: "레인저", mage: "마법사", monk: "무도가" };
const ROLE: Record<string, string> = { master: "길드마스터", officer: "오피서", member: "길드원" };
const REQUEST_ACTION: Record<string, string> = { accept: "수락", giveup: "포기", release: "수락 취소", done: "완료", reopen: "다시 모집" };

const dec = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
/** 이름과 내용을 ' · ' 로 (빈 것은 뺀다) */
function join(name: string, ...parts: (string | null | undefined | false)[]): string {
  const p = parts.filter((x): x is string => typeof x === "string" && !!x);
  return p.length ? `${name} · ${p.join(" · ")}` : name;
}
function jobLevel(d: Rec): string | null {
  const bits = [
    d.guild === "main" ? "1군" : d.guild === "second" ? "2군" : null,
    str(d.job) ? JOB[String(d.job)] ?? null : null,
    num(d.level) !== null ? `Lv.${d.level}` : null,
    num(d.exp) !== null ? `경험치 ${((d.exp as number) / 1000).toFixed(3)}%` : null,
    d.change === "fix" ? "오타 수정" : d.change === "grow" ? "실제 성장" : null,
  ].filter(Boolean);
  return bits.length ? bits.join(" ") : null;
}
const itemOf = (d: Rec) => (str(d.item) ? `${num(d.enhance) ? `+${d.enhance}` : ""}${d.item}${num(d.qty) && (d.qty as number) > 1 ? ` ${d.qty}개` : ""}` : null);
const price = (d: Rec) => (num(d.price) !== null ? `${won(d.price as number)} 골드${d.mode === "auction" ? ` 경매 ${d.hours ?? ""}시간` : ""}` : null);
const rentItem = (d: Rec) => (str(d.weapon) ? `${d.weapon}${num(d.enhance) ? ` +${d.enhance}` : ""}${num(d.price) !== null ? ` 💎${d.price}` : ""}` : null);
function deposit(d: Rec): string | null {
  const dia = num(d.useDia) ?? 0;
  const gold = num(d.gold) ?? 0;
  if (!dia && !gold) return null;
  return `보증금 ${[dia ? `💎${dia}` : "", gold ? `${won(Math.round(gold / 10000))}만 골드` : ""].filter(Boolean).join(" + ")}`;
}
const todoName = (k: unknown) => (typeof k === "string" ? TODO_NAME[k] ?? (k.startsWith("o:") ? "이벤트 할 일" : k.includes(":c:") ? "내 할 일" : null) : null);
/** 길드 던전 시간표: 칠한 칸 수로 'N시간' (30분 칸) */
const hours = (v: unknown) => (typeof v === "string" && /^[01]+$/.test(v) ? `${[...v].filter((c) => c === "1").length / 2}시간` : null);
/** 길드 던전 후보 칸 번호를 그 주의 때로 */
const gdSlot = (slot: unknown, at: number) => (typeof slot === "number" && slot >= 0 ? slotText(weekStart(at), slot) : null);

/** 메서드를 말로 (모르는 한 일): 'OO에서 저장' */
const VERB: Record<string, string> = { POST: "보냄", PUT: "저장", PATCH: "고침", DELETE: "지움" };

/** 한 일을 읽는 글로: '중개인 경매 입찰 · 1,600 골드', '길드 던전 시간표 저장 · 8.5시간' */
export function actionText(what: string, detail: string | null, at = Date.now()): string {
  let d: Rec = {};
  try {
    d = detail ? (JSON.parse(detail) as Rec) : {};
  } catch {
    // 모양이 다르면 이름만
  }
  const subject = str(d.subject);
  for (const [re, fn] of ACTIONS) {
    const m = what.match(re);
    if (m) return join(fn(d, m, at), subject);
  }
  // 아직 이름을 안 붙인 한 일: 경로 대신 메뉴 이름과 동작으로 (코드는 보이지 않게)
  const method = what.split(" ")[0];
  const section = ACT_SECTION.find(([re]) => re.test(what))?.[1];
  return join(`${section ?? "앱"}에서 ${VERB[method] ?? "한 일"}`, subject);
}

/**
 * 기록을 메뉴로 묶는 이름 (사용 기록 화면에서 같은 사람이 같은 메뉴에서 잇달아 한 것을 한 줄로, 제작자 요청 2026-11-02).
 * 화면은 주소의 첫 칸, 한 일은 API 경로로 정한다. 접속은 묶지 않는다
 */
const VIEW_SECTION: Record<string, string> = {
  board: "게시판", official: "게시판", suggest: "게시판", market: "중개인", rent: "장비대여", donate: "기부함", requests: "의뢰소", shop: "플래티넘 상점", chat: "챗봇",
  ranking: "길드 랭킹", admin: "길드원 관리", me: "설정", password: "설정", alerts: "알림", todo: "To do", log: "사용 기록",
  info: "정보", menu: "정보", post: "정보", place: "정보", places: "정보", monster: "정보", item: "정보", equip: "정보", odds: "정보", search: "검색",
  fit: "헬스 루틴",
};
const ACT_SECTION: [RegExp, string][] = [
  [/^\w+ \/api\/board/, "게시판"],
  [/^\w+ \/api\/(market|gold)/, "중개인"],
  [/^\w+ \/api\/rent/, "장비대여"],
  [/^\w+ \/api\/requests/, "의뢰소"],
  [/^\w+ \/api\/shop/, "플래티넘 상점"],
  [/^\w+ \/api\/chat/, "챗봇"],
  [/^\w+ \/api\/(users|signup)/, "길드원 관리"],
  [/^POST \/api\/delete-requests\/.+/, "길드원 관리"],
  [/^\w+ \/api\/(profile|avatar|password|kakao|characters)/, "설정"],
  [/^\w+ \/api\/todo/, "To do"],
  [/^\w+ \/api\/favorites/, "정보"],
  [/^\w+ \/api\/bday/, "생일 스티커"],
  [/^\w+ \/api\/fit/, "헬스 루틴"],
];
export function sectionOf(r: ActivityRow): string | null {
  if (r.kind === "view") {
    const page = r.what.replace(/^#\/?/, "").split(/[/?]/)[0];
    return VIEW_SECTION[page] ?? null;
  }
  if (r.kind === "act") return ACT_SECTION.find(([re]) => re.test(r.what))?.[1] ?? null;
  return null;
}

// ---------- 대시보드 (2026-11-13 개편, 제작자 '사용기록 ui 싹 개편, 누가 웹과 챗봇 api 등 사용량이 많은가', '잘 쓰는 사람과 안 쓰는 사람') ----------

export { LOG_VIEWERS, canSeeLog } from "./launcher";

export type Period = 1 | 7 | 30;

export interface DashPerson {
  id: string;
  role: Role;
  alts: string[];
  /** 기간 안에 들어온 날 수 */
  days: number;
  v: number;
  w: number;
  a: number;
  /** 5분 칸 수 (x5 = 사용 시간 분) */
  m: number;
  /** 챗봇 질문 */
  q: number;
  tok: number;
  tokIn: number;
  tokOut: number;
  web: number;
  calls: number;
  /** 날마다 화면 + 한 일 */
  spark: number[];
  /** 마지막으로 들어온 날 번호 (한 번도 없으면 null) */
  last: number | null;
  score: number;
  prevScore: number;
  prev: { v: number; w: number; a: number; m: number; q: number; days: number };
}

export interface DashDay {
  d: number;
  users: number;
  v: number;
  w: number;
  a: number;
  m: number;
  q: number;
  tok: number;
}

export interface Dash {
  now: number;
  today: number;
  period: Period;
  partial: boolean;
  daily: DashDay[];
  heat: number[][];
  heatUsers: number[][];
  heatDays: number;
  hourly: { today: number[]; avg: number[] };
  secs: { s: string; n: number; us: number }[];
  vias: { via: string; n: number; us: number }[];
  people: DashPerson[];
  ai: { kind: string; calls: number; input: number; output: number; cache: number; web: number; usd?: number; users: number }[];
  aiSince: number | null;
  /** 이번 달 AI 비용 (달러, server/apiUsage.ts monthUsd) */
  aiMonth?: { month: string; usd: number; base: number | null; console?: boolean; refreshedAt?: number | null; limit?: number } | null;
}

export interface LiveNow {
  now: number;
  people: { id: string; char: string; at: number; kind: Kind; what: string; detail: string | null; via: Via | null; n: number }[];
  perMin: number[];
}

export interface PersonDash {
  period: Period;
  today: number;
  daily: { d: number; v: number; w: number; a: number; m: number; q: number }[];
  heat: number[][];
  secs: { s: string; n: number }[];
  questions: ChatQA[];
  ai: { kind: string; calls: number; input: number; output: number; web: number }[];
  devices: DeviceInfo[];
  overlaps: OverlapInfo[];
}

export const fetchDash = (days: Period) => api<Dash>(`/api/activity?part=dash&days=${days}`);
export const fetchLive = () => api<LiveNow>("/api/activity?part=live");
export const fetchPerson = (user: string, days: Period) => api<PersonDash>(`/api/activity?part=person&days=${days}&user=${encodeURIComponent(user)}`);

/** 한국 날짜 번호 -> Date (그날 0시 UTC 로, 요일·날짜만 읽는다) */
export const dayDate = (d: number) => new Date(d * 86_400_000);
export const dayMD = (d: number) => `${dayDate(d).getUTCMonth() + 1}/${dayDate(d).getUTCDate()}`;
export const WEEK = "일월화수목금토";
export const dayWeek = (d: number) => WEEK[dayDate(d).getUTCDay()];

/** 잘 쓰는 정도 (점수는 서버 server/actDash.ts scoreOf: 들어온 날 40 · 사용 시간 25 · 접속 15 · 한 일 10 · 챗봇 10) */
export type Tier = "core" | "active" | "light" | "idle";
export const TIERS: { key: Tier; name: string; min: number }[] = [
  { key: "core", name: "핵심", min: 60 },
  { key: "active", name: "활발", min: 30 },
  { key: "light", name: "가끔", min: 8 },
  { key: "idle", name: "잠수", min: 0 },
];
export const tierOf = (score: number): Tier => (TIERS.find((t) => score >= t.min) ?? TIERS[3]).key;
export const TIER_NAME: Record<Tier, string> = { core: "핵심", active: "활발", light: "가끔", idle: "잠수" };

/** 메뉴 칸 이름: 'view:board' · 'act:market' -> 홈 칸 이름 (launcher.ts ITEMS 의 match) */
const SEC_EXTRA: Record<string, string> = {
  "": "home", me: "me", password: "me", profile: "me", avatar: "me", kakao: "me", characters: "me", "delete-requests": "admin", users: "admin", signup: "admin",
  monster: "info", item: "info", place: "info", favorites: "info", gold: "market", gd: "match", donate: "hall", official: "board", as: "home", alerts: "alerts", push: "alerts",
  layout: "home", news: "home", patch: "patch", bday: "bday", activity: "home",
};
const SEC_SELF: Record<string, { title: string; icon: string }> = {
  me: { title: "설정", icon: "⚙️" },
  alerts: { title: "알림", icon: "🔔" },
  patch: { title: "패치 내역", icon: "📝" },
  bday: { title: "생일 스티커", icon: "🎂" },
};
export function secItem(key: string): { key: string; title: string; icon: string; item?: LaunchItem } {
  const seg = key.replace(/^(view|act):/, "");
  const k = SEC_EXTRA[seg] ?? seg;
  if (SEC_SELF[k]) return { key: k, ...SEC_SELF[k] };
  const item = ITEMS.find((i) => i.key === k || i.match.includes(k)) ?? INFO_TILES.find((i) => i.key === k);
  if (item) {
    const info = INFO_TILES.includes(item);
    return info ? { key: "info", title: "정보", icon: "📚", item: ITEMS.find((i) => i.key === "info") } : { key: item.key, title: item.title, icon: item.icon, item };
  }
  return { key: k || "etc", title: k ? k : "기타", icon: "•" };
}

/** AI 종류 이름 (server/apiUsage.ts) */
export const AI_NAME: Record<string, string> = {
  chat: "챗봇 답",
  chat_route: "같은 매물 가리기",
  peek: "챗봇 사진 읽기",
  read_market: "중개인 스샷 읽기",
  read_rental: "장비대여 스샷 읽기",
  polish: "공지 AI 다듬기",
  avatar: "캐릭터 사진 AI",
  summary: "공식 글 요약",
};
