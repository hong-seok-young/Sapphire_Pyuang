// 길드 계정: 로그인, 세션, 권한. Cloudflare Pages Functions(functions/)가 같이 쓴다.
//
// 역할과 권한 (계정을 만들고, 지우고, 비밀번호를 초기화하고, 역할을 바꾼다)
//   developer 앱개발자 (퓨앙)   : 길드마스터, 오피서, 길드원 모두
//   master    길드마스터        : 오피서 임명/해제, 오피서와 길드원 계정
//   officer   오피서            : 길드마스터와 같다 (제작자 요청 2026-11-01: 길드원 관리는 길드마스터와 오피서가 같은 권한)
//   member    길드원            : 없음 (자기 비밀번호만 바꾼다)
//
// 비밀번호는 원문을 저장하지 않고 PBKDF2-SHA256 해시만 저장한다.
// 세션 토큰은 쿠키에만 있고, DB 에는 토큰의 SHA-256 만 둔다.

export interface Env {
  DB: D1Database;
  /** 챗봇(functions/api/chat.ts)이 쓰는 Claude API 키. Cloudflare Pages 비밀값 (자동 배포가 넣는다) */
  ANTHROPIC_API_KEY?: string;
  /** 워크스페이스에 묶이지 않은 키를 쓸 때 보낼 워크스페이스 ID (wrkspc_...) */
  ANTHROPIC_WORKSPACE_ID?: string;
  /** 건의함 익명 글쓴이를 보는 사람 (쉼표로 이은 닉네임, Pages 비밀값. server/board.ts canSeeAnon) */
  ANON_VIEWERS?: string;
  /** 비공개 일지를 보는 사람 (쉼표로 이은 닉네임, Pages 비밀값. server/diary.ts canUseDiary) */
  DIARY_VIEWERS?: string;
  /** 비공개 일지의 이름 (Pages 비밀값, 없으면 '일지') */
  DIARY_TITLE?: string;
  DIARY_OWNER?: string;
  /** 부주의뢰함 문의를 받는 사람 (쉼표로 이은 닉네임, 비공개 자료 길드/부주_문의.txt, server/buju.ts) */
  BUJU_STAFF?: string;
  /** 챗봇 답 받기 일꾼 (server/chatRun.ts, 따로 배포한 Worker sapphire-chat-runner 의 Durable Object). 배포가 붙이고, 없으면 예전 길 */
  CHATRUN?: DurableObjectNamespace;
  /** 로컬 시험에서만: 챗봇이 부를 가짜 API 주소 (.dev.vars) */
  CHAT_API_BASE?: string;
  /** 사이트에 올라간 정적 파일 (플래티넘 상점 물건 목록을 서버 안에서 읽는다) */
  ASSETS: Fetcher;
}

export type Role = "developer" | "master" | "officer" | "member";
export const ROLES: Role[] = ["developer", "master", "officer", "member"];
export const RANK: Record<Role, number> = { developer: 3, master: 2, officer: 1, member: 0 };

export interface User {
  id: string;
  role: Role;
  must_change: number;
  /** 그 사람의 본캐 아이디 (부캐를 묶었으면 본캐, 아니면 자기). currentUser 가 채운다 */
  owner?: string;
  /** 그 사람의 캐릭터 아이디 모두 (본캐와 부캐). currentUser 가 채운다 (장비대여 담당처럼 사람으로 정하는 권한, server/rental.ts isManager) */
  chars?: string[];
  /** 같이 쓰는 캐릭터로 들어온 세션이면 원래 사람의 본캐 아이디 (제작자 2026-11-25 '뼈 부주', D1 char_shares·sessions.via). 비밀번호·계정은 못 건드린다 */
  via?: string;
}

/** 부캐 묶기 (제작자 요청 2026-11-01): 같은 사람의 캐릭터들. 본캐는 users.main_id 가 비어 있고, 부캐는 본캐 아이디를 갖는다 */
export const ownerOf = (u: { id: string; main_id?: string | null }) => u.main_id ?? u.id;
/** target 캐릭터가 로그인한 사람(me)의 캐릭터인지 (자기 계정처럼 다룬다) */
export const samePerson = (me: User, target: { id: string; main_id?: string | null }) => ownerOf(target) === (me.owner ?? me.id);
const ROLE_AT: Role[] = ["member", "officer", "master", "developer"];
/** 캐릭터 역할 중 가장 높은 것 (SQL). 부캐를 묶은 사람은 어느 캐릭터로 들어와도 가장 높은 역할로 다룬다 */
const TOP_ROLE = "MAX(CASE r.role WHEN 'developer' THEN 3 WHEN 'master' THEN 2 WHEN 'officer' THEN 1 ELSE 0 END)";

export interface UserRow extends User {
  pw_hash: string;
  pw_salt: string;
  pw_iter: number;
  main_id: string | null;
}

/** Workers 무료 요금제의 요청당 CPU 시간 안에 들어가는 반복 횟수. 바꾸면 scripts/make-accounts.mjs 도 같이 */
export const PBKDF2_ITER = 10000;
/**
 * 로그인은 직접 로그아웃하기 전까지 이어진다. 브라우저가 쿠키를 400일보다 길게 두지 않아서(크롬)
 * 세션과 쿠키를 400일로 주고, 위키에 들어올 때마다(/api/me) 다시 400일로 늘린다 (renewSession).
 */
const SESSION_DAYS = 400;
const COOKIE = "sid";
const enc = new TextEncoder();

// ---------- 인코딩 ----------

function toB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function toB64Url(buf: Uint8Array): string {
  return toB64(buf).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 같은 길이의 문자열을 시간 차이 없이 비교 */
function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ---------- 비밀번호 ----------

export function newSalt(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(16));
}

export async function hashPassword(password: string, salt: Uint8Array, iterations = PBKDF2_ITER): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return toB64(bits);
}

export async function passwordFields(password: string): Promise<{ pw_hash: string; pw_salt: string; pw_iter: number }> {
  const salt = newSalt();
  return { pw_hash: await hashPassword(password, salt), pw_salt: toB64(salt), pw_iter: PBKDF2_ITER };
}

export async function verifyPassword(password: string, row: Pick<UserRow, "pw_hash" | "pw_salt" | "pw_iter">): Promise<boolean> {
  const hash = await hashPassword(password, fromB64(row.pw_salt), row.pw_iter);
  return sameString(hash, row.pw_hash);
}

/** 길드원에게 알려 줄 임시 비밀번호. 헷갈리는 글자(0 O 1 l I)는 뺐다 */
export function tempPassword(length = 8): string {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  const rnd = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(rnd, (x) => chars[x % chars.length]).join("");
}

/**
 * 새 계정과 비밀번호 초기화에 쓸 처음 비밀번호. 관리자가 정했으면(123123 등) 그것, 비웠으면 임시 비밀번호를 만든다.
 * 정했는데 규칙에 안 맞으면 null. 어느 쪽이든 처음 로그인하면 바꾸게 한다(must_change).
 */
export function firstPassword(chosen: unknown): string | null {
  if (chosen === undefined || chosen === null || chosen === "") return tempPassword();
  return validPassword(chosen) ? chosen : null;
}

export function validPassword(pw: unknown): pw is string {
  return typeof pw === "string" && pw.length >= 6 && pw.length <= 64;
}

/** 아이디는 게임 닉네임: 한글, 영문, 숫자와 _ . - 만, 20자까지 */
export function validId(id: unknown): id is string {
  return typeof id === "string" && /^[\p{L}\p{N}_.-]{1,20}$/u.test(id);
}

// ---------- 직업과 레벨 (길드 랭킹) ----------

export type Job = "warrior" | "ranger" | "mage" | "monk";
export const JOBS: Job[] = ["warrior", "ranger", "mage", "monk"];
/** 레벨 범위. 아이모 만렙이 올라도 그대로 쓸 수 있게 넉넉히 */
export const MAX_LEVEL = 99;

export function isJob(j: unknown): j is Job {
  return typeof j === "string" && (JOBS as string[]).includes(j);
}

export function validLevel(n: unknown): n is number {
  return Number.isInteger(n) && (n as number) >= 1 && (n as number) <= MAX_LEVEL;
}

/**
 * 경험치 %. 게임처럼 소수점 3자리까지라 1000을 곱한 정수로 둔다 (12.345% -> 12345, 0 ~ 99999).
 * 본인만 알고 본인만 적는다 (제작자 요청). 랭킹에서 같은 레벨이면 높은 쪽이 위이고, 숫자는 본인에게만 보인다.
 */
export const EXP_MAX = 99_999;

export function validExp(n: unknown): n is number {
  return Number.isInteger(n) && (n as number) >= 0 && (n as number) <= EXP_MAX;
}

/** 길드: 1군 Sapphire(main), 2군 FairyTale(second). 둘 다 사파이어 길드원이다. 화면 web/src/auth.ts 와 같다 */
export type Guild = "main" | "second";
export const GUILDS: Guild[] = ["main", "second"];

export function isGuild(g: unknown): g is Guild {
  return g === "main" || g === "second";
}

/** 저장할 직업, 레벨과 (보냈으면) 경험치, 길드 */
export interface ProfileInput {
  job: Job;
  level: number;
  exp?: number | null;
  guild?: Guild;
}

/**
 * 직업과 레벨(과 경험치, 길드) 저장. 레벨이 바뀌면 바로 전 레벨과 바뀐 때를 남긴다.
 * exp, guild 를 안 주면(예전 화면, 오피서가 남의 경험치는 못 고침) 그대로 둔다.
 * 저장할 때마다 level_log 에 레벨과 경험치를 남긴다 (성장 랭킹). 기록이 처음이면 저장 전 상태도 먼저 남긴다.
 */
/**
 * 레벨·경험치를 바꾼 까닭 (제작자 요청: 저장할 때 묻는다).
 * grow: 실제로 오르거나 내림 -> 새 기록을 남기고(성장 랭킹), 레벨이 오르면 ▲ 표시.
 * fix: 잘못 쓴 것을 고침 -> 새 기록 대신 마지막 기록을 고친 값으로 바꾸고, ▲ 표시는 늘리지 않는다
 *      (고친 레벨이 표시의 이전 레벨 이하이면 표시를 지운다). 오르든 내리든 성장 랭킹이 움직이지 않는다
 */
export type ChangeKind = "grow" | "fix";
export const readChange = (v: unknown): ChangeKind => (v === "fix" ? "fix" : "grow");

export async function saveProfile(env: Env, userId: string, by: string, p: ProfileInput, change: ChangeKind = "grow"): Promise<void> {
  const keepExp = p.exp === undefined;
  const keepGuild = p.guild === undefined;
  const now = Date.now();
  // 경험치를 처음 적는 것(레벨은 그대로)은 성장이 아니다: 고침처럼 마지막 기록을 채운다 (제작자 요청)
  if (change === "grow" && !keepExp && p.exp !== null) {
    const cur = await env.DB.prepare("SELECT level, exp FROM profiles WHERE user_id = ?").bind(userId).first<{ level: number; exp: number | null }>();
    if (cur && cur.exp === null && cur.level === p.level) change = "fix";
  }
  if (change === "fix") {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT OR IGNORE INTO level_log (user_id, at, level, exp) SELECT user_id, level_at, level, exp FROM profiles " +
          "WHERE user_id = ? AND NOT EXISTS (SELECT 1 FROM level_log WHERE user_id = ?)",
      ).bind(userId, userId),
      env.DB.prepare(
        "UPDATE profiles SET job = ?, level = ?, updated_by = ?" +
          ", prev_level = CASE WHEN prev_level IS NOT NULL AND ? <= prev_level THEN NULL ELSE prev_level END" +
          (keepExp ? "" : ", exp = ?") +
          (keepGuild ? "" : ", guild = ?") +
          " WHERE user_id = ?",
      ).bind(p.job, p.level, by, p.level, ...(keepExp ? [] : [p.exp]), ...(keepGuild ? [] : [p.guild]), userId),
      env.DB.prepare(
        "UPDATE level_log SET level = (SELECT level FROM profiles WHERE user_id = ?1), exp = (SELECT exp FROM profiles WHERE user_id = ?1) " +
          "WHERE user_id = ?1 AND at = (SELECT MAX(at) FROM level_log WHERE user_id = ?1)",
      ).bind(userId),
    ]);
    return;
  }
  await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO level_log (user_id, at, level, exp) SELECT user_id, level_at, level, exp FROM profiles " +
        "WHERE user_id = ? AND NOT EXISTS (SELECT 1 FROM level_log WHERE user_id = ?)",
    ).bind(userId, userId),
    env.DB.prepare(
      "INSERT INTO profiles (user_id, job, level, prev_level, level_at, updated_by, exp, guild) VALUES (?, ?, ?, NULL, ?, ?, ?, ?) " +
        "ON CONFLICT (user_id) DO UPDATE SET " +
        "prev_level = CASE WHEN excluded.level != profiles.level THEN profiles.level ELSE profiles.prev_level END, " +
        "level_at = CASE WHEN excluded.level != profiles.level THEN excluded.level_at ELSE profiles.level_at END, " +
        "job = excluded.job, level = excluded.level, updated_by = excluded.updated_by" +
        (keepExp ? "" : ", exp = excluded.exp") +
        (keepGuild ? "" : ", guild = excluded.guild"),
    ).bind(userId, p.job, p.level, now, by, keepExp ? null : p.exp, keepGuild ? null : p.guild),
    env.DB.prepare(
      "INSERT OR REPLACE INTO level_log (user_id, at, level, exp) SELECT user_id, ?, level, exp FROM profiles WHERE user_id = ?",
    ).bind(now, userId),
  ]);
}

/**
 * 화면이 보낸 { job, level, exp?, guild? } 를 검사한다. 맞지 않으면 null.
 * exp, guild 를 안 보냈으면 결과에도 없다(그대로 둔다). exp 를 비웠으면 null.
 */
export function readProfile(body: { job?: unknown; level?: unknown; exp?: unknown; guild?: unknown }): ProfileInput | null {
  if (!isJob(body.job) || !validLevel(body.level)) return null;
  const out: ProfileInput = { job: body.job, level: body.level };
  if (body.exp !== undefined) {
    if (body.exp !== null && !validExp(body.exp)) return null;
    out.exp = body.exp as number | null;
  }
  if (body.guild !== undefined) {
    if (!isGuild(body.guild)) return null;
    out.guild = body.guild;
  }
  return out;
}

/** 로그인한 사람의 정보 (/api/me, /api/login 이 같은 모양으로 준다). exp, avatar 는 본인 것이라 여기서만 준다 */
export async function meInfo(env: Env, user: User) {
  // 같이 쓰는 캐릭터로 들어왔으면 캐릭터 목록은 원래 사람(via) 것
  const owner = "(SELECT COALESCE(main_id, id) FROM users WHERE id = ?2)";
  const person = user.via ?? user.id;
  const [one, group, pending, shop, g1, shared] = await env.DB.batch([
    env.DB.prepare(
      "SELECT p.job AS job, p.level AS level, p.exp AS exp, p.guild AS guild, a.updated_at AS avatar, u.created_at AS created_at FROM users u " +
        "LEFT JOIN profiles p ON p.user_id = u.id LEFT JOIN avatars a ON a.user_id = u.id WHERE u.id = ?1",
    ).bind(user.id),
    // 같은 사람의 캐릭터들 (본캐 먼저, 부캐는 묶은 순서). 하나뿐이면 자기만
    env.DB.prepare(
      "SELECT u.id AS id, u.role AS role, u.main_id AS main_id, p.job AS job, p.level AS level, p.guild AS guild FROM users u " +
        `LEFT JOIN profiles p ON p.user_id = u.id WHERE u.id = ${owner} OR u.main_id = ${owner} ORDER BY u.main_id IS NOT NULL, u.created_at`,
    ).bind(user.id, person),
    env.DB.prepare(`SELECT id FROM signup_requests WHERE owner = ${owner} ORDER BY created_at`).bind(user.id, person),
    // 플래티넘 할인 상점을 열었는지 (설정의 '오픈'): 열기 전에는 홈 칸도 운영진만 본다 (제작자 2026-11-10, src/launcher.ts shopGate)
    env.DB.prepare("SELECT open FROM plat_settings WHERE id = 1"),
    // 1군 성장코인샵을 열었는지 (담당자 '오픈'): 열기 전에는 홈 칸이 갈라지지 않고 2군으로만 간다 (src/launcher.ts canGcoin1)
    env.DB.prepare("SELECT value FROM gc_settings WHERE key = 'g1open'"),
    // 같이 쓰는 캐릭터 (다른 사람 계정이지만 나도 들어가는 캐릭터, 제작자 2026-11-25 '뼈 부주')
    env.DB.prepare(
      "SELECT u.id AS id, u.role AS role, p.job AS job, p.level AS level, p.guild AS guild FROM char_shares c JOIN users u ON u.id = c.char_id " +
        `LEFT JOIN profiles p ON p.user_id = u.id WHERE c.owner = ${owner} ORDER BY c.created_at`,
    ).bind(user.id, person),
  ]);
  const p = one.results[0] as
    | { job: Job | null; level: number | null; exp: number | null; guild: Guild | null; avatar: number | null; created_at: number | null }
    | undefined;
  const chars = group.results as { id: string; role: Role; main_id: string | null; job: Job | null; level: number | null; guild: Guild | null }[];
  // 권한은 캐릭터 중 가장 높은 역할 (currentUser 와 같다)
  // 같이 쓰는 캐릭터로 들어왔으면 그 캐릭터 쪽 역할 그대로 (내 권한을 들고 가지 않는다)
  const role = user.via ? user.role : chars.reduce<Role>((top, c) => (RANK[c.role] > RANK[top] ? c.role : top), user.role);
  return {
    id: user.id, role, mustChange: user.must_change === 1,
    // 부캐 묶기: 내 캐릭터들(👤 를 누르면 고른다)과 운영진 승낙을 기다리는 캐릭터 추가 요청
    characters: chars.map((c) => ({ id: c.id, role: c.role, main: c.main_id === null, job: c.job, level: c.level, guild: c.guild })),
    pendingCharacters: (pending.results as { id: string }[]).map((r) => r.id),
    shared: (shared.results as { id: string; role: Role; job: Job | null; level: number | null; guild: Guild | null }[]).map((c) => ({ ...c, main: false, shared: true })),
    via: user.via ?? null,
    job: p?.job ?? null, level: p?.level ?? null, exp: p?.exp ?? null, guild: p?.guild ?? null, avatar: p?.avatar ?? null,
    // 계정을 만든 때: 홈 화면 아이콘이 바뀌기 전부터 있던 계정인지 (아이콘 다시 설치 안내, src/App.tsx)
    createdAt: p?.created_at ?? null,
    shopOpen: (shop.results[0] as { open?: number } | undefined)?.open === 1,
    gcoin1Open: (g1.results[0] as { value?: number } | undefined)?.value === 1,
  };
}

// ---------- 캐릭터 그림 (랭킹 시상대) ----------
// 길드원이 '내 정보'에서 직접 고른 자기 캐릭터 스샷을 화면에서 잘라 PNG 로 올린다.
// 앱은 화면을 찍지 않고 게임에 아무것도 보내지 않는다 (챗봇 스샷과 같은 조건).

/** 올리는 그림은 PNG, 300KB, 가로세로 640 까지 (화면이 잘라 줄여서 보낸다) */
export const AVATAR_MAX_BYTES = 300_000;
const AVATAR_MAX_SIDE = 640;

/** PNG 인지, 크기가 맞는지. 맞으면 null, 아니면 이유 */
export function checkPng(bytes: Uint8Array): string | null {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 33 || sig.some((b, i) => bytes[i] !== b)) return "PNG 그림만 올릴 수 있어요";
  if (String.fromCharCode(...bytes.subarray(12, 16)) !== "IHDR") return "PNG 그림만 올릴 수 있어요";
  if (bytes.length > AVATAR_MAX_BYTES) return "그림이 너무 커요";
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const w = view.getUint32(16);
  const h = view.getUint32(20);
  if (!w || !h || w > AVATAR_MAX_SIDE || h > AVATAR_MAX_SIDE) return "그림이 너무 커요";
  return null;
}

/** D1 이 돌려준 BLOB (ArrayBuffer, 바이트 배열, 숫자 배열) -> 바이트 */
export function blobBytes(v: unknown): Uint8Array {
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  return Uint8Array.from(v as number[]);
}

export function isRole(r: unknown): r is Role {
  return typeof r === "string" && (ROLES as string[]).includes(r);
}

/** 길드원 관리에서의 높이: 길드마스터와 오피서는 같다 (제작자 요청 2026-11-01). 화면 web/src/auth.ts 와 같다 */
const MANAGE: Record<Role, number> = { developer: 3, master: 2, officer: 2, member: 0 };

/** actor 가 target 역할의 계정을 다룰 수 있는지 (만들기, 지우기, 초기화, 그 역할 주기). 길드마스터와 오피서는 오피서와 길드원을 다룬다 */
export function canManage(actor: Role, target: Role): boolean {
  return MANAGE[actor] >= 1 && MANAGE[actor] > RANK[target];
}

/** 앱개발자가 혼자 시험할 때 바꿔 들어가는 테스트 계정 (functions/api/dev/switch.ts). 랭킹과 성장 랭킹에는 나오지 않는다 */
export const TEST_IDS = ["테스트1", "테스트2"];

// ---------- 세션 ----------

async function sha256(s: string): Promise<string> {
  return toB64(await crypto.subtle.digest("SHA-256", enc.encode(s)));
}

export async function createSession(env: Env, userId: string): Promise<string> {
  const token = toB64Url(crypto.getRandomValues(new Uint8Array(32)));
  const expires = Date.now() + SESSION_DAYS * 86_400_000;
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(await sha256(token), userId, expires)
    .run();
  return token;
}

export async function deleteSession(env: Env, request: Request): Promise<void> {
  const token = sessionToken(request);
  if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
}

/**
 * 로그인 토큰: 쿠키, 없으면 x-sapphire-session 머리글 (2026-11-15 아이폰 Safari '모든 쿠키 차단'이면 쿠키가 오지 않아 '로그인해 주세요'만 떴다.
 * 그런 브라우저는 로그인 응답의 token 을 화면이 메모리에 두고 요청마다 머리글로 보낸다, src/auth.ts)
 */
export function sessionToken(request: Request): string | null {
  return readCookie(request, COOKIE) ?? (request.headers.get("x-sapphire-session") || null);
}

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

/** 한 요청 안에서는 한 번만 찾는다 (API 미들웨어와 처리 함수가 같은 요청으로 두 번 부른다. 2026-11-04 단추 반응 속도) */
const userOf = new WeakMap<Request, Promise<User | null>>();

/** 로그인한 사람. 로그인 안 했거나 세션이 끝났으면 null */
export async function currentUser(env: Env, request: Request): Promise<User | null> {
  const had = userOf.get(request);
  if (had) return had;
  const token = sessionToken(request);
  const found = token ? userOfToken(env, token) : Promise.resolve(null);
  userOf.set(request, found);
  found.catch(() => userOf.delete(request));
  return found;
}

/** 세션 토큰의 사람 (테스트 계정 전환에서 앱개발자 세션을 되돌릴 때도 쓴다) */
export async function userOfToken(env: Env, token: string): Promise<User | null> {
  const row = await env.DB.prepare(
    // 비밀번호는 사람마다 하나(본캐 것)라 '바꿔야 함'도 본캐를 본다
    "SELECT u.id AS id, u.role AS role, (SELECT m.must_change FROM users m WHERE m.id = COALESCE(u.main_id, u.id)) AS must_change, " +
      "s.expires_at AS expires_at, COALESCE(u.main_id, u.id) AS owner, " +
      `(SELECT ${TOP_ROLE} FROM users r WHERE r.id = COALESCE(u.main_id, u.id) OR r.main_id = COALESCE(u.main_id, u.id)) AS top, ` +
      "(SELECT GROUP_CONCAT(r.id, char(10)) FROM users r WHERE r.id = COALESCE(u.main_id, u.id) OR r.main_id = COALESCE(u.main_id, u.id)) AS chars, " +
      "(SELECT COALESCE(v.main_id, v.id) FROM users v WHERE v.id = s.via) AS via " +
      "FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?",
  )
    .bind(await sha256(token))
    .first<Omit<User, "chars" | "via"> & { expires_at: number; owner: string; top: number | null; chars: string | null; via: string | null }>();
  if (!row || row.expires_at < Date.now()) return null;
  // 부캐를 묶은 사람은 캐릭터 중 가장 높은 역할로 (오피서의 부캐로 바꿔 들어와도 길드원 관리는 그대로)
  return {
    id: row.id,
    role: ROLE_AT[row.top ?? -1] ?? row.role,
    must_change: row.must_change,
    owner: row.owner,
    chars: row.chars ? row.chars.split("\n") : [row.id],
    // 같이 쓰는 캐릭터: 비밀번호를 바꾸라는 화면은 그 캐릭터 주인 것이라 띄우지 않는다
    ...(row.via ? { via: row.via, must_change: 0 } : {}),
  };
}

/**
 * 그 캐릭터가 속한 사람의 가장 높은 역할 (부캐 묶기). 다른 사람의 계정을 다룰 수 있는지는 캐릭터 하나의 역할이 아니라 이것으로 따진다:
 * 길드마스터가 길드원 역할의 부캐를 본캐로 바꿔도 오피서가 그 계정을 묶거나 비밀번호를 초기화해 가로채지 못하게 (2026-11-01 검토)
 */
export async function groupRole(env: Env, id: string): Promise<Role | null> {
  const owner = "(SELECT COALESCE(main_id, id) FROM users WHERE id = ?1)";
  const r = await env.DB.prepare(`SELECT ${TOP_ROLE} AS top FROM users r WHERE r.id = ${owner} OR r.main_id = ${owner}`)
    .bind(id)
    .first<{ top: number | null }>();
  return r?.top === null || r?.top === undefined ? null : ROLE_AT[r.top] ?? null;
}

/** actor 가 target 캐릭터(가 속한 사람)를 다룰 수 있는지 */
export async function canManageUser(env: Env, actor: Role, targetId: string, fallback: Role): Promise<boolean> {
  return canManage(actor, (await groupRole(env, targetId)) ?? fallback);
}

/**
 * 지금 로그인을 같은 사람의 다른 캐릭터로 바꾼다 (부캐 묶기). 같이 쓰는 캐릭터(char_shares, 제작자 2026-11-25 '뼈 부주')로도 바꾼다:
 * 그때는 세션의 via 에 원래 캐릭터를 적어 두고, 내 캐릭터로 돌아오면 지운다. 바꿨으면 true
 */
export async function switchCharacter(env: Env, request: Request, me: User, to: string): Promise<boolean> {
  const token = sessionToken(request);
  if (!token) return false;
  const person = me.via ?? me.owner ?? me.id;
  const hash = await sha256(token);
  const own = await env.DB.prepare(
    "UPDATE sessions SET user_id = ?1, via = NULL WHERE token_hash = ?2 AND EXISTS (SELECT 1 FROM users WHERE id = ?1 AND COALESCE(main_id, id) = ?3)",
  )
    .bind(to, hash, person)
    .run();
  if (own.meta.changes > 0) return true;
  const shared = await env.DB.prepare(
    "UPDATE sessions SET via = COALESCE(via, user_id), user_id = ?1 WHERE token_hash = ?2 " +
      "AND EXISTS (SELECT 1 FROM char_shares c JOIN users u ON u.id = c.char_id WHERE c.owner = ?3 AND c.char_id = ?1)",
  )
    .bind(to, hash, person)
    .run();
  return shared.meta.changes > 0;
}

/**
 * 로그인을 이어 준다: 세션이 끝나는 날과 쿠키를 다시 400일 뒤로 미룬다. DB 에는 하루에 한 번까지만 쓴다.
 * 늘렸으면 새 Set-Cookie 값, 아니면 null.
 */
export async function renewSession(env: Env, request: Request): Promise<string | null> {
  const token = sessionToken(request);
  if (!token) return null;
  const expires = Date.now() + SESSION_DAYS * 86_400_000;
  const res = await env.DB.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ? AND expires_at < ?")
    .bind(expires, await sha256(token), expires - 86_400_000)
    .run();
  return res.meta.changes > 0 ? sessionCookie(token) : null;
}

export function sessionCookie(token: string): string {
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
}

export const clearCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

// ---------- 응답 ----------

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

export const NEED_LOGIN = () => json({ error: "로그인해 주세요" }, 401);
export const FORBIDDEN = () => json({ error: "권한이 없어요" }, 403);

/** 주소의 :id. Pages Functions 는 %EC%9E%84 처럼 인코딩된 채로 주므로 한글 아이디로 풀어 쓴다 */
export function paramId(params: Record<string, string | string[]>): string {
  const raw = String(params.id ?? "");
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export async function readJson<T>(request: Request): Promise<Partial<T>> {
  try {
    return (await request.json()) as Partial<T>;
  } catch {
    return {};
  }
}
