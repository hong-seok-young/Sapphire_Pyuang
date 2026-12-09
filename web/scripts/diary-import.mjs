// 비공개 일지 (server/diary.ts): 비공개 자료 길드/일지_기록.json 의 줄을 diary_runs·diary_shots 에 한 번씩 넣는다.
// 세션(Claude)이 사용자가 준 스샷을 직접 읽어 적은 기록을 올릴 때 쓴다 (AI API 를 부르지 않는다). 줄마다 key 로 setup 'diary_imp_<key>' 에 적어 두 번 넣지 않는다.
// 배포(deploy-web.yml 'Private viewers')가 부른다. 실행 기록이 공개라 아무것도 찍지 않는다.
// 단가 줄: { key, rate_level, per_pct?, per_hour?, test_pct? }. 기록 줄 모양: { key, day, author, lv_from, exp_from, t_from, lv_to, exp_to, t_to, rate?(이 줄만 1%당 원), from: '이미지/…', to: '이미지/…', settled?: { pay, at } (이미 받은 돈: 이 줄 하나로 정산까지) }
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DATA = process.env.SAPPHIRE_DATA ?? join(process.cwd(), "..", "자료");
const LIST = join(DATA, "길드", "일지_기록.json");
const DB = "sapphire-accounts";
const CHUNK = 40_000;
const local = process.argv.includes("--local");
const where = local ? ["--local", ...(process.env.D1_PERSIST ? ["--persist-to", process.env.D1_PERSIST] : [])] : ["--remote"];

const q = (s) => "'" + String(s ?? "").replace(/'/g, "''") + "'";
const n = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? "NULL" : String(Number(v)));
const run = (...args) => execFileSync("npx", ["wrangler", "d1", "execute", DB, ...where, "--yes", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const json = (out) => JSON.parse(out.slice(out.indexOf("[")));

/** 기록 r 의 시작·끝 사진을 run_id(SQL 식) 줄에 넣는 SQL (D1 한 줄 100KB 한도 때문에 조각으로 이어 붙인다) */
function shotLines(r, id, at) {
  const out = [];
  // from_prev: 시작 사진 = 이 기록 시작 경험치에서 끝난 앞 기록의 끝 사진 (앱에서 올린 기록이라 파일이 없을 때)
  if (r.from_prev)
    out.push(`INSERT INTO diary_shots (run_id, side, type, size, data, created_at) SELECT ${id}, 'from', type, size, data, ${at} FROM diary_shots WHERE side = 'to' AND run_id = (SELECT MAX(id) FROM diary_runs WHERE lv_to = ${n(r.lv_from)} AND ABS(exp_to - ${n(r.exp_from)}) < 0.0005);`);
  for (const side of ["from", "to"]) {
    const p = r[side] && join(DATA, r[side]);
    if (!p || !existsSync(p)) continue;
    const bytes = readFileSync(p);
    const type = p.endsWith(".webp") ? "image/webp" : p.endsWith(".png") ? "image/png" : "image/jpeg";
    out.push(`INSERT INTO diary_shots (run_id, side, type, size, data, created_at) VALUES (${id}, '${side}', '${type}', ${bytes.length}, X'', ${at});`);
    for (let i = 0; i < bytes.length; i += CHUNK)
      out.push(`UPDATE diary_shots SET data = CAST(data || X'${bytes.subarray(i, i + CHUNK).toString("hex")}' AS BLOB) WHERE run_id = ${id} AND side = '${side}';`);
  }
  return out;
}

if (existsSync(LIST)) {
  const rows = JSON.parse(readFileSync(LIST, "utf8"));
  const done = new Set(
    (json(run("--json", "--command", "SELECT key FROM setup WHERE key LIKE 'diary_imp_%'"))[0]?.results ?? []).map((r) => r.key),
  );
  const dir = mkdtempSync(join(tmpdir(), "dy-"));
  for (const r of rows) {
    const key = "diary_imp_" + String(r.key).replace(/[^\w-]/g, "");
    if (!r.key || done.has(key)) continue;
    // 단가 줄: { key, rate_level, per_pct?, per_hour?, test_pct? } (한 번만 넣고 그 뒤 앱에서 고친 것이 먼저)
    if (r.rate_level) {
      const sql = `INSERT INTO diary_rates (level, per_pct, per_hour, test_pct, updated_at) VALUES (${n(r.rate_level)}, ${n(r.per_pct)}, ${n(r.per_hour)}, ${n(r.test_pct)}, ${Date.now()}) ON CONFLICT (level) DO UPDATE SET per_pct = excluded.per_pct, per_hour = excluded.per_hour, test_pct = excluded.test_pct, updated_at = excluded.updated_at;\nINSERT OR REPLACE INTO setup (key, done_at) VALUES (${q(key)}, ${Date.now()});`;
      const file = join(dir, key + ".sql");
      writeFileSync(file, sql);
      run("--file", file);
      continue;
    }
    // 기록한 사람 정하기 줄: { key, set_author } (그때까지의 기록·정산을 모두 그 사람 것으로: 기록을 사람마다 나눌 때, 2026-12-07)
    if (r.set_author) {
      const sql = `UPDATE diary_runs SET author = ${q(r.set_author)};\nUPDATE diary_settles SET who = ${q(r.set_author)} WHERE who IS NULL;\nINSERT OR REPLACE INTO setup (key, done_at) VALUES (${q(key)}, ${Date.now()});`;
      const file = join(dir, key + ".sql");
      writeFileSync(file, sql);
      run("--file", file);
      continue;
    }
    // 이월 없앰 줄: { key, carry_reset: true } (그때까지의 정산 이월을 모두 0 으로: 1000원 미만은 절삭)
    if (r.carry_reset) {
      const sql = `UPDATE diary_settles SET carry_out = 0 WHERE carry_out <> 0;\nINSERT OR REPLACE INTO setup (key, done_at) VALUES (${q(key)}, ${Date.now()});`;
      const file = join(dir, key + ".sql");
      writeFileSync(file, sql);
      run("--file", file);
      continue;
    }
    // 사진 다시 넣기 줄: { key, reshot_day, reshot_lv, reshot_exp, from, to } (그 기록의 사진을 지우고 새로 넣는다: 사진이 깨졌을 때)
    if (r.reshot_day) {
      const rid = `(SELECT MAX(id) FROM diary_runs WHERE day = ${q(r.reshot_day)} AND lv_from = ${n(r.reshot_lv)} AND ABS(exp_from - ${n(r.reshot_exp)}) < 0.0005)`;
      const sql = [`DELETE FROM diary_shots WHERE run_id = ${rid};`, ...shotLines(r, rid, Date.now()), `INSERT OR REPLACE INTO setup (key, done_at) VALUES (${q(key)}, ${Date.now()});`].join("\n");
      const file = join(dir, key + ".sql");
      writeFileSync(file, sql);
      run("--file", file);
      continue;
    }
    // 이어 붙이기 줄: { key, edit_day, edit_lv, edit_exp, lv_to, exp_to, t_to, to } (정산 전 그 기록의 끝을 새 스샷으로 바꾼다: '합쳐줘')
    if (r.edit_day) {
      const rid = `(SELECT MAX(id) FROM diary_runs WHERE day = ${q(r.edit_day)} AND lv_from = ${n(r.edit_lv)} AND ABS(exp_from - ${n(r.edit_exp)}) < 0.0005 AND settle_id IS NULL)`;
      const sql = [
        `UPDATE diary_runs SET lv_to = ${n(r.lv_to)}, exp_to = ${n(r.exp_to)}, t_to = ${q(r.t_to)}, updated_at = ${Date.now()} WHERE id = ${rid};`,
        ...(r.to ? [`DELETE FROM diary_shots WHERE run_id = ${rid} AND side = 'to';`, ...shotLines({ to: r.to }, rid, Date.now())] : []),
        `INSERT OR REPLACE INTO setup (key, done_at) VALUES (${q(key)}, ${Date.now()});`,
      ].join("\n");
      const file = join(dir, key + ".sql");
      writeFileSync(file, sql);
      run("--file", file);
      continue;
    }
    // 메모 줄: { key, memo_day, memo_lv, memo_exp, memo, rate? } (그 날 그 시작 경험치의 기록에 한 줄 메모, rate 가 있으면 그 줄만 1%당 원도: 헌그처럼 시간당 고정, fixed 가 있으면 그 금액(원)으로, author 가 있으면 그 사람 기록으로. 정산 전 줄만)
    if (r.memo_day) {
      const sql = `UPDATE diary_runs SET memo = ${q(r.memo ?? "")}${Number(r.rate) > 0 ? `, rate = ${n(r.rate)}, updated_at = ${Date.now()}` : ""}${Number(r.fixed) > 0 ? `, fixed = ${n(r.fixed)}, rate = NULL, updated_at = ${Date.now()}` : ""}${r.author ? `, author = ${q(r.author)}` : ""} WHERE settle_id IS NULL AND day = ${q(r.memo_day)} AND lv_from = ${n(r.memo_lv)} AND ABS(exp_from - ${n(r.memo_exp)}) < 0.0005;\nINSERT OR REPLACE INTO setup (key, done_at) VALUES (${q(key)}, ${Date.now()});`;
      const file = join(dir, key + ".sql");
      writeFileSync(file, sql);
      run("--file", file);
      continue;
    }
    // 정산 고침 줄: { key, settle_at: '2026-11-23T23:00:00+09:00', carry_out } (그 때 정산의 이월을 바꾼다)
    if (r.settle_at) {
      const sat = Date.parse(r.settle_at);
      if (!sat) continue;
      const sql = `UPDATE diary_settles SET carry_out = ${n(r.carry_out) === "NULL" ? 0 : n(r.carry_out)} WHERE at = ${sat};\nINSERT OR REPLACE INTO setup (key, done_at) VALUES (${q(key)}, ${Date.now()});`;
      const file = join(dir, key + ".sql");
      writeFileSync(file, sql);
      run("--file", file);
      continue;
    }
    const at = Date.parse(`${r.day}T12:00:00+09:00`) || Date.now();
    const id = `(SELECT MAX(id) FROM diary_runs WHERE author = ${q(r.author)} AND created_at = ${at})`;
    const lines = [
      `INSERT INTO diary_runs (author, day, lv_from, exp_from, t_from, lv_to, exp_to, t_to, rate, memo, created_at, updated_at) VALUES (${q(r.author)}, ${q(r.day)}, ${n(r.lv_from)}, ${n(r.exp_from)}, ${q(r.t_from)}, ${n(r.lv_to)}, ${n(r.exp_to)}, ${q(r.t_to)}, ${n(r.rate)}, ${r.memo ? q(r.memo) : "NULL"}, ${at}, ${at});`,
    ];
    lines.push(...shotLines(r, id, at));
    // 이미 받은 돈: 이 줄 금액(gain x rate)으로 정산 한 줄, 1000원 아래는 이월 (앱의 정산과 같은 셈)
    if (r.settled && Number(r.rate) > 0) {
      const won = Math.round(((r.lv_to - r.lv_from) * 100 + r.exp_to - r.exp_from) * r.rate * 1000) / 1000;
      const pay = Number(r.settled.pay ?? Math.floor(won / 1000) * 1000);
      const sat = Date.parse(r.settled.at) || at;
      lines.push(
        `INSERT INTO diary_settles (at, by_user, who, runs, sum, carry_in, pay, carry_out) VALUES (${sat}, ${q(r.author)}, ${q(r.author)}, 1, ${won}, 0, ${pay}, ${r.settled.carry_out ?? won - pay});`,
        `UPDATE diary_runs SET settle_id = (SELECT MAX(id) FROM diary_settles WHERE at = ${sat}), won = ${won} WHERE id = ${id};`,
      );
    }
    lines.push(`INSERT OR REPLACE INTO setup (key, done_at) VALUES (${q(key)}, ${Date.now()});`);
    const file = join(dir, key + ".sql");
    writeFileSync(file, lines.join("\n"));
    run("--file", file);
  }
}
