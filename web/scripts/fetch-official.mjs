// 컴투스 공식 소식 (withhive.com 아이모 공지사항·점검·이벤트)을 받아 계정 DB(D1)의 official_news 표에 넣는다 (제작자 요청 2026-11-01).
// GitHub Actions(.github/workflows/official-news.yml)가 30분마다 돌린다. 표가 비었거나 --all 이면 모든 쪽을, 아니면 최근 것만 받는다.
// 공개 페이지가 쓰는 목록 주소(POST /api/notice/list/32, 한국어는 language=ko 쿠키)를 그대로 부르고 요청 사이를 띄운다.
// 본문은 두 가지로 둔다: 글자만(body, 챗봇이 읽는다)과 간단히 한 HTML(html: 문단, 굵게, 표, 목록, 그림, 링크만. 꾸밈과 속성은 뺀다).
// 게시판 '아이모 소식'에서 앱 안에서 읽는다 (제작자 요청 2026-11-01). 화면은 html 을 다시 한 번 걸러서 그린다 (pages/Official.tsx).
// 기록은 지우지 않는다 (CLAUDE.md '기록은 평생'). 공개 저장소라 실행 기록에는 개수만 찍는다.
// 글을 바꾸는 방법(본문 글자, 간단한 HTML, 원문 해시)은 서버의 점검 글 새로 받기와 같아야 해서 server/officialText.ts 하나를 같이 쓴다
// (Node 가 타입을 지우고 읽는다: node --experimental-strip-types). 원문이 그대로면 쓰지 않는다 (src).
// withhive 는 한국 밖에서 부르면 한국 전용 글(원스토어 프로모션, 국내 콜라보 등)을 빼고 준다. GitHub 서버와 Cloudflare 서버는 모두 한국 밖으로 잡혀서,
// 한국 전용 글은 한국 PC에서 --save 로 비공개 자료 저장소(자료/공식/소식.json)에 받아 두고 배포가 --load 로 넣는다 (공식 확률과 같은 길).
// 2026-12-15 (제작자 '너가 클라우드에서 못함?'): 목록에는 빠져도 글 하나를 여는 주소(POST /api/notice/detail, 글 번호·종류)는 한국 밖에서도 한국 전용 글을 준다.
// 그래서 받을 때마다 지난번 끝 번호(setup 'official_probed') 뒤로 목록에 없던 번호를 종류(E, N, C, I, D)마다 열어 보고 아이모 글이면 넣는다 (probeHidden).
// 번호는 withhive 전체 게임이 같이 쓴다 (다른 게임 글은 Fail). 이제 한국 PC 는 없어도 된다.
//   node scripts/fetch-official.mjs          최근 것만 (쪽마다 30개)
//   node scripts/fetch-official.mjs --all    모든 쪽
//   node scripts/fetch-official.mjs --local  로컬 D1 에 (시험용)
//   node scripts/fetch-official.mjs --save ../자료/공식/소식.json   모든 쪽을 파일로만 (한국 PC에서)
//   node scripts/fetch-official.mjs --load ../자료/공식/소식.json   그 파일을 DB 에 (배포가 한다)
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { UPSERT_SQL, notImo, rowOf, upsertValues } from "../server/officialText.ts";

const DB = "sapphire-accounts";
const GAME = 32; // withhive 의 아이모 번호
const KINDS = [
  { type: "", kind: "notice" }, // 공지사항 (공지 N, 점검 C, 안내 I, 오류 D)
  { type: "E", kind: "event" }, // 이벤트
];
const local = process.argv.includes("--local");
const where = local ? "--local" : "--remote";
/** 로컬 시험용: wrangler pages dev 가 쓰는 D1 폴더 (--persist-to <폴더>, 없으면 wrangler 기본 자리) */
const persistAt = process.argv.indexOf("--persist-to");
const PERSIST = local && persistAt >= 0 ? ["--persist-to", process.argv[persistAt + 1]] : [];

const CREATE = `CREATE TABLE IF NOT EXISTS official_news (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, type TEXT NOT NULL, title TEXT NOT NULL, start_date TEXT, end_date TEXT,
  image TEXT, body TEXT NOT NULL, fetched_at INTEGER NOT NULL, html TEXT, src TEXT, added_at INTEGER
);
CREATE INDEX IF NOT EXISTS official_news_kind ON official_news (kind, id);`;

/** wrangler 를 셸 없이 node 로 바로 돌린다 (윈도우에서 시험할 때도 SQL 글자가 셸에 갈라지지 않게) */
const WRANGLER = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
function wrangler(...args) {
  return execFileSync(process.execPath, [WRANGLER, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
}
const parseJson = (text) => JSON.parse(text.slice(text.search(/[[{]/)));

/** wrangler.toml 의 database_id 가 비어 있으면(저장소에는 자리표시만 있다) 찾아 넣는다. 배포 서버의 작업 폴더에서만 바꾼다 (scripts/ci-d1.mjs 와 같다) */
function ensureDbId() {
  if (local) return;
  const toml = readFileSync("wrangler.toml", "utf8");
  if (!/^database_id = "0{8}-/m.test(toml)) return;
  const id = parseJson(wrangler("d1", "list", "--json")).find((d) => d.name === DB)?.uuid;
  if (!id) throw new Error("계정 DB를 찾지 못했어요: " + DB);
  writeFileSync("wrangler.toml", toml.replace(/^database_id = ".*"$/m, `database_id = "${id}"`));
}

function runFile(sql) {
  writeFileSync("official-news.sql", sql);
  try {
    wrangler("d1", "execute", DB, where, ...PERSIST, "--yes", "--file=official-news.sql");
  } finally {
    rmSync("official-news.sql", { force: true });
  }
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function fetchPage(type, page, rows) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`https://withhive.com/api/notice/list/${GAME}`, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
          "x-requested-with": "XMLHttpRequest",
          accept: "application/json",
          cookie: "language=ko",
        },
        body: `page=${page}&type=${type}&rows=${rows}`,
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()).data;
      return { total: Number(data?.total_count) || 0, list: Array.isArray(data?.notice_list) ? data.notice_list : [] };
    } catch (e) {
      if (attempt >= 3) throw e;
      await sleep(3000 * attempt);
    }
  }
}

const q = (s) => (s === null || s === undefined || s === "" ? "NULL" : typeof s === "number" ? String(s) : "'" + String(s).replace(/\u0000/g, "").replace(/'/g, "''") + "'");

/** 표에 넣는 SQL 한 줄 (server/officialText.ts 의 UPSERT_SQL 에 값을 글자로 넣는다: wrangler 파일 실행은 값을 따로 못 넘긴다) */
function upsert(r, now) {
  const values = upsertValues(r, now);
  return UPSERT_SQL.replace(/\?(\d+)/g, (_, n) => q(values[Number(n) - 1])) + ";";
}

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const saveTo = arg("--save");
const loadFrom = arg("--load");

/** withhive 에서 받는다 (all: 모든 쪽, 아니면 쪽마다 30개) */
async function fetchRows(all) {
  const rows = all ? 50 : 30;
  const out = [];
  for (const { type, kind } of KINDS) {
    let page = 1;
    let got = 0;
    for (;;) {
      const { total, list } = await fetchPage(type, page, rows);
      for (const item of list) if (item?.noticeId) out.push(rowOf(item, kind));
      got += list.length;
      if (!all || list.length < rows || got >= total || page >= 40) break;
      page += 1;
      await sleep(800);
    }
    console.log(`${kind === "event" ? "이벤트" : "공지사항"} ${got}개를 받았어요`);
    await sleep(800);
  }
  return out;
}

/** 글 하나 (POST /api/notice/detail). 아이모 글이 아니거나 종류가 다르면 null */
async function fetchDetail(id, type) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch("https://withhive.com/api/notice/detail", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
          "x-requested-with": "XMLHttpRequest",
          accept: "application/json",
          cookie: "language=ko",
        },
        body: `noticeId=${id}&type=${type}&text=&gameIndex=${GAME}`,
        signal: AbortSignal.timeout(20_000),
      });
      // 없는 글·다른 게임·종류가 틀리면 HTTP 501 에 resultCode 5000 이 온다: 다시 묻지 않는다
      const body = await res.json().catch(() => null);
      if (!body) throw new Error(`HTTP ${res.status}`);
      const info = body?.data?.info;
      return info && Number(info.gameIndex) === GAME && Number(info.noticeId) === id ? info : null;
    } catch (e) {
      if (attempt >= 3) return null;
      await sleep(2000 * attempt);
    }
  }
}

/** 목록에 없던 번호(한국 전용 글)를 from 다음부터 to 까지 열어 본다. known: 이미 아는 번호 */
async function probeHidden(from, to, known) {
  const ids = [];
  for (let id = from + 1; id <= to; id++) if (!known.has(id)) ids.push(id);
  const out = [];
  let next = 0;
  async function worker() {
    while (next < ids.length) {
      const id = ids[next++];
      for (const type of ["E", "N", "C", "I", "D"]) {
        const info = await fetchDetail(id, type);
        if (info) {
          out.push(rowOf(info, type === "E" ? "event" : "notice"));
          break;
        }
        await sleep(120);
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log(`목록에 없던 번호 ${ids.length}개를 열어 보고 ${out.length}개를 찾았어요`);
  return out;
}

if (saveTo) {
  const rows = await fetchRows(true);
  writeFileSync(saveTo, JSON.stringify({ savedAt: new Date().toISOString(), rows }, null, 0) + "\n");
  console.log(`${rows.length}개를 ${saveTo} 에 적었어요`);
  process.exit(0);
}

ensureDbId();
runFile(CREATE + "\n");
{
  const cols = parseJson(wrangler("d1", "execute", DB, where, ...PERSIST, "--json", "--command", "PRAGMA table_info(official_news)"))[0]?.results ?? [];
  for (const col of ["html", "src"]) {
    if (!cols.some((c) => c.name === col)) wrangler("d1", "execute", DB, where, ...PERSIST, "--yes", "--command", `ALTER TABLE official_news ADD COLUMN ${col} TEXT`);
  }
}
let all = false;
let found;
let probedTo = 0;
// 받은 때: 파일이면 그 파일을 저장한 때 (그 뒤에 새로 받아 고친 글을 덮지 않게, server/officialText.ts UPSERT_SQL)
let now = Date.now();
if (loadFrom) {
  const file = JSON.parse(readFileSync(loadFrom, "utf8"));
  found = file.rows;
  now = Date.parse(file.savedAt) || now;
  console.log(`파일에서 ${found.length}개를 읽었어요`);
} else {
  const count = Number(parseJson(wrangler("d1", "execute", DB, where, ...PERSIST, "--json", "--command", "SELECT COUNT(*) AS n FROM official_news"))[0]?.results?.[0]?.n ?? 0);
  all = process.argv.includes("--all") || count === 0;
  found = await fetchRows(all);
  // 한국 전용 글: 지난번 끝 번호 뒤로 목록에 없던 번호를 하나씩 (처음은 한국 PC 파일의 마지막 글 다음부터)
  if (!process.argv.includes("--no-probe") && found.length) {
    const top = Math.max(...found.map((r) => r.id));
    const last = Number(parseJson(wrangler("d1", "execute", DB, where, ...PERSIST, "--json", "--command", "SELECT done_at AS n FROM setup WHERE key = 'official_probed'"))[0]?.results?.[0]?.n ?? 0);
    const from = last || Number(arg("--probe-from") || 95994);
    const known = new Set(
      (parseJson(wrangler("d1", "execute", DB, where, ...PERSIST, "--json", "--command", `SELECT id FROM official_news WHERE id > ${from}`))[0]?.results ?? []).map((r) => r.id),
    );
    for (const r of found) known.add(r.id);
    if (top > from) {
      found = found.concat(await probeHidden(from, top, known));
      probedTo = top;
    }
  }
}
// 아이모가 대상이 아닌 컴투스 공통 점검 글은 넣지 않는다 (server/officialText.ts notImo)
const statements = found.filter((r) => Number.isInteger(r?.id) && r.title && !notImo(r.title, r.body ?? "")).map((r) => upsert(r, now));

// 너무 큰 파일은 나눠 넣는다 (D1 한 번에 넣는 크기)
let chunk = [];
let size = 0;
for (const s of statements) {
  if (size + s.length > 400_000 && chunk.length) {
    runFile(chunk.join("\n") + "\n");
    chunk = [];
    size = 0;
  }
  chunk.push(s);
  size += s.length;
}
if (chunk.length) runFile(chunk.join("\n") + "\n");
if (!loadFrom) runFile(`INSERT OR REPLACE INTO setup (key, done_at) VALUES ('official_checked', ${now});\n`);
if (probedTo) runFile(`INSERT OR REPLACE INTO setup (key, done_at) VALUES ('official_probed', ${probedTo});\n`);
console.log(`공식 소식 ${statements.length}개를 맞췄어요 (${loadFrom ? "한국 PC에서 받아 둔 것" : all ? "모든 쪽" : "최근 것"})`);
