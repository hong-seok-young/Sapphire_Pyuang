// 길드 계정: 로그인, 내 정보, 길드원 관리 (서버는 functions/api, server/auth.ts)
import { clearMemo } from "./memo";

export type Role = "developer" | "master" | "officer" | "member";

export const ROLE_NAME: Record<Role, string> = {
  developer: "앱개발자",
  master: "길드마스터",
  officer: "오피서",
  member: "길드원",
};

export const RANK: Record<Role, number> = { developer: 3, master: 2, officer: 1, member: 0 };

/** 앱개발자가 혼자 시험할 때 바꿔 들어가는 테스트 계정 (서버 server/auth.ts 와 같다) */
export const TEST_IDS = ["테스트1", "테스트2"];
/** 테스트 계정으로 바꾸기, "back" 이면 앱개발자 계정으로 돌아가기 */
export const switchAccount = (to: string) => api<Me>("/api/dev/switch", "POST", { to });

/** 길드 안의 직책 (랭킹 마크, 내 정보, 길드원 관리). 앱개발자는 앱을 관리하는 권한일 뿐 길드 직책이 아니라서 길드원으로 보인다 (제작자 요청) */
export const positionOf = (role: Role): Role => (role === "developer" ? "member" : role);

/** 길드원 관리에서의 높이: 길드마스터와 오피서는 같다 (제작자 요청 2026-11-01) */
const MANAGE: Record<Role, number> = { developer: 3, master: 2, officer: 2, member: 0 };

/** actor 가 target 역할의 계정을 다룰 수 있는지 (서버와 같은 규칙. 화면에서 버튼을 보일지 정하는 데만 쓴다) */
export function canManage(actor: Role, target: Role): boolean {
  return MANAGE[actor] >= 1 && MANAGE[actor] > RANK[target];
}

/** 직업 (길드 랭킹). 서버 server/auth.ts 와 같다 */
export type Job = "warrior" | "ranger" | "mage" | "monk";
export const JOBS: Job[] = ["warrior", "ranger", "mage", "monk"];
export const JOB_NAME: Record<Job, string> = { warrior: "전사", ranger: "레인저", mage: "마법사", monk: "무도가" };
export const MAX_LEVEL = 99;

/** 길드: 1군 Sapphire, 2군 FairyTale (둘 다 사파이어 길드원). 서버 server/auth.ts 와 같다 */
export type Guild = "main" | "second";
export const GUILDS: Guild[] = ["main", "second"];
export const GUILD_NAME: Record<Guild, string> = { main: "Sapphire", second: "FairyTale" };
export const GUILD_TIER: Record<Guild, string> = { main: "1군", second: "2군" };
/** 경험치 %는 1000을 곱한 정수 (12.345% -> 12345). 서버 server/auth.ts 와 같다 */
export const EXP_MAX = 99_999;

/** 12345 -> "12.345%" */
export function expText(exp: number): string {
  return (exp / 1000).toFixed(3) + "%";
}

export interface Me {
  id: string;
  role: Role;
  mustChange: boolean;
  /** 아직 안 정했으면 null: 처음 정하는 창이 뜬다 */
  job: Job | null;
  level: number | null;
  /** 경험치 % x 1000. 안 적었으면 null. 본인만 본다 */
  exp: number | null;
  /** 1군/2군. 안 골랐으면 null: 처음 정하는 창이 뜬다 */
  guild: Guild | null;
  /** 캐릭터 그림을 올린 때. 없으면 null */
  avatar: number | null;
  /** 계정을 만든 때 (아이콘 다시 설치 안내: 아이콘이 바뀌기 전부터 있던 계정에만) */
  createdAt?: number | null;
  /** 내 캐릭터들 (부캐 묶기: 본캐 먼저). 하나뿐이면 자기만. role 은 그 사람 전체의 권한, 캐릭터마다의 직책은 여기 role */
  characters?: Character[];
  /** 운영진 승낙을 기다리는 캐릭터 추가 요청 (닉네임) */
  pendingCharacters?: string[];
  /** 같이 쓰는 캐릭터 (다른 사람 계정이지만 나도 들어가는 캐릭터, 제작자 2026-11-25 '뼈 부주'). 목록에 '같이' 로 보인다 */
  shared?: Character[];
  /** 같이 쓰는 캐릭터로 들어와 있으면 원래 사람(본캐) 아이디. 비밀번호·계정·폰 알림은 못 건드린다 */
  via?: string | null;
  /** 플래티넘 할인 상점을 열었는지 (설정의 '오픈'). 열기 전에는 홈 칸이 운영진에게만 보인다 */
  shopOpen?: boolean;
  /** 1군 성장코인샵 오픈 (담당자가 켠다) */
  gcoin1Open?: boolean;
  /** 도감 계산기 완료 체크를 아직 서버에 백업하지 않은 사람 (server/dexBackup.ts) */
  dexBackupAsk?: boolean;
  /** 비공개 일지를 보는 사람만: 그 이름 (server/diary.ts) */
  diary?: string;
  /** 부주일지 수 (부주의뢰함에서 성사된 의뢰마다, 앱개발자는 모두): 있으면(앱개발자는 0 이어도) 홈에 '부주일지' 칸 */
  bujuBooks?: number;
}

/** 같은 사람의 캐릭터 하나 (부캐 묶기, 제작자 요청 2026-11-01) */
export interface Character {
  id: string;
  role: Role;
  /** 본캐 (로그인하는 아이디) */
  main: boolean;
  job: Job | null;
  level: number | null;
  guild: Guild | null;
  /** 같이 쓰는 캐릭터 (내 계정이 아님) */
  shared?: boolean;
}

export interface RankEntry {
  id: string;
  role: Role;
  job: Job;
  level: number;
  /** 레벨이 바뀌기 바로 전 레벨 */
  prevLevel: number | null;
  /** 레벨이 마지막으로 바뀐 때 (ms) */
  levelAt: number;
  guild: Guild | null;
  /** 캐릭터 그림을 올린 때. 없으면 null */
  avatar: number | null;
  /** 경험치 % x 1000 */
  exp?: number | null;
  /** 고스펙 길드원 (길드마스터, 오피서가 표시) */
  highSpec?: boolean;
  /** 이번 주(목요일 오전 10시부터) 경험치만 오른 만큼 (% x 1000). 레벨이 바뀌었으면 0 */
  expUp?: number;
}

export interface Account {
  id: string;
  role: Role;
  mustChange: boolean;
  createdAt: number;
  createdBy: string | null;
  job: Job | null;
  level: number | null;
  guild: Guild | null;
  avatar: number | null;
  /** 고스펙 길드원 */
  highSpec: boolean;
  /** 폰 알림 허용 상태 (앱을 열 때 확인): on / app_off / denied / ask / none. 아직 모르면 null */
  push: "on" | "app_off" | "denied" | "ask" | "none" | null;
  pushAt: number | null;
  /** 부캐면 본캐 아이디 (부캐 묶기). 본캐와 혼자인 계정은 null */
  mainId?: string | null;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** 서버가 오류와 같이 준 값 (예: 입찰이 밀렸을 때 지금 최고가) */
    readonly data?: Record<string, unknown>,
  ) {
    super(message);
  }
}

/**
 * 이 기기 표: 브라우저마다 한 번 만든 무작위 글. 사용 기록에서 같은 기기인지 알려고 모든 API 요청에 헤더로 보낸다
 * (제작자 요청 2026-11-02, server/activity.ts whereOf). 사람이나 폰을 알아내는 값이 아니고, 브라우저 자료를 지우면 새로 만든다
 */
let devId = "";
export function deviceId(): string {
  if (devId) return devId;
  try {
    let d = localStorage.getItem("sapphire.dev") ?? "";
    if (!/^[a-z0-9]{8,16}$/.test(d)) {
      d = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join("") + Date.now().toString(36).slice(-4);
      localStorage.setItem("sapphire.dev", d);
    }
    devId = d;
  } catch {
    devId = "";
  }
  return devId;
}
/**
 * 쿠키를 막은 브라우저용 로그인 토큰 (2026-11-15 아이폰 Safari '모든 쿠키 차단': 로그인은 되는데 다음 요청부터 '로그인해 주세요').
 * 로그인 뒤 쿠키가 따라오지 않으면(`Login.tsx` cookieKept) 로그인 응답의 token 을 여기 두고, 이 사이트로 가는 요청마다 x-sapphire-session 머리글로 보낸다
 * (server/auth.ts sessionToken). 브라우저 저장소가 되면 거기에도 두어 다시 열어도 이어지고, 안 되면 이번에 연 동안만.
 * 머리글을 못 붙이는 그림(<img>)의 로그인 전용 그림은 그런 브라우저에서 안 보일 수 있다.
 */
const TOKEN_KEY = "sapphire.session";
let memToken = (() => {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
})();
export function setHeaderToken(token: string | null): void {
  memToken = token ?? "";
  for (const s of ["localStorage", "sessionStorage"] as const) {
    try {
      if (memToken) window[s].setItem(TOKEN_KEY, memToken);
      else window[s].removeItem(TOKEN_KEY);
    } catch {
      /* 저장소도 막혔으면 이번에 연 동안만 */
    }
  }
}
if (typeof window !== "undefined" && !(window.fetch as { sapphire?: boolean }).sapphire) {
  const base = window.fetch.bind(window);
  const wrapped = ((input: RequestInfo | URL, init?: RequestInit) => {
    if (!memToken) return base(input, init);
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    let same = false;
    try {
      same = new URL(url, location.href).origin === location.origin;
    } catch {
      same = false;
    }
    if (!same) return base(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.has("x-sapphire-session")) headers.set("x-sapphire-session", memToken);
    return base(input, { ...init, headers });
  }) as typeof fetch & { sapphire?: boolean };
  wrapped.sapphire = true;
  window.fetch = wrapped;
}

/** API 요청 헤더 (JSON 이면 content-type, 그리고 기기 표) */
export function apiHeaders(json: boolean): Record<string, string> {
  const h: Record<string, string> = json ? { "content-type": "application/json" } : {};
  const d = deviceId();
  if (d) h["x-sapphire-dev"] = d;
  return h;
}

/** 서버 API (JSON). 실패하면 서버가 준 이유로 ApiError */
export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  // 읽기(GET)가 망에서 멈추면 40초에 끊는다 (2026-11-03 제작자 폰이 '불러오는 중'에서 먹통: 끝나지 않는 요청을 오류로 돌려 '다시 시도'가 뜨게).
  // 올리기(사진 첨부, 긴 글)는 느린 망에서 오래 걸릴 수 있어 그대로 둔다
  const ctrl = method === "GET" ? new AbortController() : null;
  const timer = ctrl ? window.setTimeout(() => ctrl.abort(), 40_000) : 0;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: apiHeaders(body !== undefined),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl?.signal,
    });
  } catch (e) {
    throw new ApiError(0, e instanceof DOMException && e.name === "AbortError" ? "응답이 없어요 (인터넷이 느려요)" : "인터넷 연결을 확인해 주세요");
  } finally {
    if (timer) window.clearTimeout(timer);
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? `문제가 생겼어요 (${res.status})`, data as Record<string, unknown>);
  return data as T;
}

export const fetchMe = () => api<Me>("/api/me");
export const login = (id: string, password: string) => api<Me & { token?: string }>("/api/login", "POST", { id, password });
export const logout = async () => {
  clearMemo();
  try {
    return await api<{ ok: boolean }>("/api/logout", "POST");
  } finally {
    setHeaderToken(null);
  }
};
export const changePassword = (current: string, next: string) =>
  api<{ ok: boolean }>("/api/password", "POST", { current, next });

export const listAccounts = () => api<Account[]>("/api/users");
export const createAccount = (id: string, role: Role, password?: string) =>
  api<{ id: string; role: Role; tempPassword: string }>("/api/users", "POST", { id, role, password });
export const deleteAccount = (id: string) => api<{ ok: boolean }>(`/api/users/${encodeURIComponent(id)}`, "DELETE");
export const setRole = (id: string, role: Role) =>
  api<{ id: string; role: Role }>(`/api/users/${encodeURIComponent(id)}`, "PATCH", { role });
/** password: 관리자가 정한 처음 비밀번호. 비우면 서버가 임시 비밀번호를 만든다 */
/** 고스펙 표시 (오피서 이상) */
export const setHighSpec = (id: string, on: boolean) =>
  api<{ id: string; highSpec: boolean }>(`/api/users/${encodeURIComponent(id)}/highspec`, "PUT", { on });
export const resetPassword = (id: string, password?: string) =>
  api<{ id: string; tempPassword: string }>(`/api/users/${encodeURIComponent(id)}/reset`, "POST", { password });

// ---------- 부캐 묶기 (제작자 요청 2026-11-01: 같은 사람의 캐릭터를 하나의 계정으로) ----------

/** 두 계정을 묶는다 (오피서 이상). main 이 본캐(로그인 아이디), 다른 쪽은 부캐 */
export const linkAccounts = (id: string, other: string, main: string) =>
  api<{ ok: true; main: string; sub: string }>(`/api/users/${encodeURIComponent(id)}/link`, "POST", { with: other, main });
/** 부캐를 떼어 따로 로그인하게 (처음 비밀번호 123123) */
export const unlinkAccount = (id: string) =>
  api<{ id: string; tempPassword: string }>(`/api/users/${encodeURIComponent(id)}/link`, "DELETE");
/** 이 부캐를 본캐로 (본인 또는 관리자). 비밀번호는 그대로, 로그인 아이디만 바뀐다 */
export const setMainCharacter = (id: string) => api<{ ok: true; main: string }>(`/api/users/${encodeURIComponent(id)}/main`, "POST");
/** 내 캐릭터 추가 요청 (운영진이 승낙하면 부캐가 된다) */
export const requestCharacter = (id: string) => api<{ ok: true; id: string }>("/api/characters", "POST", { id });
/** 내 다른 캐릭터로 바꾸기 */
export const switchCharacter = (to: string) => api<Me>("/api/characters/switch", "POST", { to });
/**
 * 닉네임 바꾸기 (본인, 또는 다룰 수 있는 관리자). character 를 주면(본인만) 다른 캐릭터로 바꾼 것:
 * 직업, 레벨을 그 캐릭터로 바꾸고 성장 기록을 새로 시작한다
 */
export const renameAccount = (
  id: string,
  newId: string,
  character?: { job: Job; level: number; exp: number | null; guild: Guild },
) =>
  api<{ id: string; fresh: boolean }>(`/api/users/${encodeURIComponent(id)}/rename`, "POST", {
    newId, ...(character ? { fresh: true, ...character } : {}),
  });

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** 레벨·경험치를 바꾼 까닭: 실제 성장 / 잘못 쓴 것 고침 (고침은 성장 랭킹과 레벨업 표시에 들어가지 않는다) */
export type ChangeKind = "grow" | "fix";

export const saveMyProfile = (job: Job, level: number, exp: number | null, guild: Guild, change: ChangeKind = "grow") =>
  api<{ job: Job; level: number; exp: number | null; guild: Guild; coin?: unknown; race?: unknown }>("/api/profile", "PUT", { job, level, exp, guild, change }).then((r) => {
    // 2군 성장코인샵: 레벨·경험치를 적어 새 성장코인이 생기면 동전 팝업 (src/coinToast.tsx, 서버 server/gcoin.ts coinGain)
    if (r.coin) window.dispatchEvent(new CustomEvent("sapphire:gcoin", { detail: r.coin }));
    // 2주 목표 선착순: 달성률이 오르거나 목표를 찍으면 팝업 (src/coinToast.tsx RaceToast, 서버 server/gcrace.ts raceAfter)
    if (r.race) window.dispatchEvent(new CustomEvent("sapphire:gcrace", { detail: r.race }));
    return r;
  });

export interface LevelLogEntry {
  at: number;
  level: number;
  exp: number | null;
}
/** 성장 기록 바로잡기 (오피서 이상): 기록 보기, 하나 지우기, 레벨업 표시 지우기 */
export const fetchLevelLog = (id: string) =>
  api<{ log: LevelLogEntry[]; profile: { level: number; exp: number | null; prevLevel: number | null; levelAt: number } | null }>(
    `/api/users/${encodeURIComponent(id)}/levellog`,
  );
export const deleteLevelLog = (id: string, at: number) => api<{ ok: boolean }>(`/api/users/${encodeURIComponent(id)}/levellog?at=${at}`, "DELETE");
export const clearLevelBadge = (id: string) => api<{ ok: boolean }>(`/api/users/${encodeURIComponent(id)}/levellog`, "PATCH", { clearBadge: true });
/** 오피서 이상: 다른 사람이 잘못 고른 직업, 레벨 고치기 */
export const saveProfileOf = (id: string, job: Job, level: number, guild: Guild, change: ChangeKind = "fix") =>
  api<{ id: string; job: Job; level: number; guild: Guild }>(`/api/users/${encodeURIComponent(id)}/profile`, "PUT", { job, level, guild, change });
export const fetchRanking = () => api<RankEntry[]>("/api/ranking");
/** 랭킹 그래프: 그 사람의 레벨·경험치 기록 (오래된 것부터)과 지금 값 */
export const fetchHistory = (id: string) =>
  api<{ points: LevelLogEntry[]; profile: { level: number; exp: number | null } }>(`/api/users/${encodeURIComponent(id)}/history`);

/** 성장 랭킹 기간: 오늘(0시부터), 이번 주(목요일 오전 10시부터), 이번 달(1일 0시부터), 한국 시간 */
export type GrowthPeriod = "day" | "week" | "month";

export interface GrowthEntry {
  id: string;
  role: Role;
  job: Job;
  level: number;
  /** 기간이 시작할 때 레벨 */
  fromLevel: number;
  /** 오른 양: 경험치 % x 1000 (레벨 1 = 100000) */
  growth: number;
  guild: Guild | null;
  avatar: number | null;
  updatedAt: number;
  highSpec?: boolean;
}

export const fetchGrowth = (period: GrowthPeriod) =>
  api<{ period: GrowthPeriod; start: number; entries: GrowthEntry[] }>(`/api/growth?period=${period}`);

/** 91000 -> "+91.000%", 123456 -> "+1레벨 23.456%" */
export function growthText(g: number): string {
  const levels = Math.floor(g / 100_000);
  const rest = g % 100_000;
  if (levels && !rest) return `+${levels}레벨`;
  return "+" + (levels ? `${levels}레벨 ` : "") + (rest / 1000).toFixed(3) + "%";
}

/** 캐릭터 그림 주소. 올린 때를 붙여서 그림이 바뀌면 새로 받는다 */
export function avatarUrl(id: string, avatar: number): string {
  return `/api/avatar/${encodeURIComponent(id)}?v=${avatar}`;
}

/** 내 캐릭터 그림 올리기 (PNG). 올린 때를 돌려준다 */
export async function uploadAvatar(png: Blob): Promise<number> {
  let res: Response;
  try {
    res = await fetch("/api/avatar", { method: "PUT", credentials: "same-origin", headers: { "content-type": "image/png" }, body: png });
  } catch {
    throw new ApiError(0, "인터넷 연결을 확인해 주세요");
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; avatar?: number };
  if (!res.ok || typeof data.avatar !== "number") throw new ApiError(res.status, data.error ?? `문제가 생겼어요 (${res.status})`);
  return data.avatar;
}

export const deleteMyAvatar = () => api<{ ok: boolean }>("/api/avatar", "DELETE");
/** 오피서 이상: 캐릭터가 아닌 그림이 올라왔을 때 내리기 */
export const deleteAvatarOf = (id: string) => api<{ ok: boolean }>(`/api/users/${encodeURIComponent(id)}/avatar`, "DELETE");

// ---------- 아이디 생성 요청 (제작자 요청 2026-11-01: 로그인 화면에서 본인이 요청, 운영진이 승낙) ----------

export interface SignupRequest {
  id: string;
  createdAt: number;
  /** '내 정보'의 캐릭터 추가 요청이면 요청한 사람의 본캐 (승낙하면 부캐가 된다) */
  owner?: string | null;
}

/** 로그인 전에 아이디 생성 요청 (닉네임, 비밀번호). 운영진이 승낙하면 그 비밀번호로 들어온다 */
export const requestSignup = (id: string, password: string) => api<{ ok: true }>("/api/signup", "POST", { id, password });
/** 승낙을 기다리는 요청 (오피서 이상) */
export const listSignups = () => api<SignupRequest[]>("/api/signup");
export const decideSignup = (id: string, action: "approve" | "reject") =>
  api<{ ok: true }>(`/api/signup/${encodeURIComponent(id)}`, "POST", { action });

/** 계정 삭제 요청 (제작자 요청 2026-11-02: '내 정보' 로그아웃 아래 '계정 삭제', 오피서가 승낙하면 지운다) */
export interface DeleteRequest {
  id: string;
  createdAt: number;
  role: Role;
  mainId: string | null;
  guild: Guild | null;
  job: Job | null;
  level: number | null;
}
export const myDeleteRequest = () => api<{ at: number | null }>("/api/delete-requests?mine=1");
export const requestDelete = () => api<{ ok: true }>("/api/delete-requests", "POST");
export const cancelDelete = () => api<{ ok: true }>("/api/delete-requests", "DELETE");
export const listDeleteRequests = () => api<DeleteRequest[]>("/api/delete-requests");
export const decideDelete = (id: string, action: "approve" | "reject") =>
  api<{ ok: true }>(`/api/delete-requests/${encodeURIComponent(id)}`, "POST", { action });
