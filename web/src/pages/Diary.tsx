// 비공개 일지 (#/diary, 서버 server/diary.ts): 보는 사람만 (/api/me 의 diary = 이름). 다른 사람에게는 칸도 화면도 없다.
// 사용 기록·누른 단추·접수의 직전 화면에 남기지 않는다 (src/activity.ts, src/fix.ts). 알림을 보내지 않는다.
//
// 기록 = 시작·끝 스샷 두 장. 사용자가 갤러리에서 고른 스샷을 AI 가 읽어(/api/diary/read: 레벨, 경험치 %, 게임 시각) 칸을 채우고 사람이 보고 고쳐 올린다.
// 표는 한 줄에 날짜 · 시작 · 끝 · 증감 · 금액, 줄을 누르면 증거 사진. 금액 = 오른 % x 그 레벨 1%당 단가 (레벨이 오른 줄은 레벨마다 나눈다, 서버 valueOf 와 같은 셈).
// 정산: 정산 안 한 줄 합, 100원 아래는 버린다 (2026-12-07 전 정산은 1000원).
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { api, apiHeaders } from "../auth";
import type { Me } from "../auth";
import { Loading, TopBar } from "../ui";
import { useEntryState } from "../router";
import { setDiaryOn } from "../news";
import { ImageViewer } from "./ImageViewer";
import "./diary.css";

interface Rate {
  level: number;
  per_pct: number | null;
  per_hour: number | null;
  test_pct: number | null;
}
interface Run {
  id: number;
  author: string;
  day: string;
  lv_from: number;
  exp_from: number;
  t_from: string;
  lv_to: number;
  exp_to: number;
  t_to: string;
  settle_id: number | null;
  won: number | null;
  /** 이 줄만 따로 정한 1%당 원 */
  rate: number | null;
  /** 이 줄 금액을 정해 둠 (헌팅그라운드 시간당, 원) */
  fixed?: number | null;
  /** 한 줄 메모 (1시간 테스트 등) */
  memo?: string | null;
  created_at: number;
  shots: { from?: number; to?: number };
}
interface Settle {
  id: number;
  at: number;
  by_user: string;
  /** 누구의 정산인지 (기록하는 사람마다 따로) */
  who?: string | null;
  runs: number;
  sum: number;
  carry_in: number;
  pay: number;
  carry_out: number;
  /** 정산서 링크 토큰 (만들었으면) */
  share?: string | null;
}
interface Data {
  /** 일지 번호 (0 = 비공개 일지) · 이름 · 시간제 단가 (server/diary.ts Book) */
  book?: number;
  title?: string;
  hgWon?: number | null;
  hgLabel?: string;
  /** 본주 (기록 사이 비는 구간 = 본주가 직접 한 구간) */
  owner?: string;
  /** 같이 하는 사람마다 지금 본주 캐릭터에 들어가 있는지 (접속 토글, 기록과 상관없다) */
  partners?: { who: string; on: boolean; at: number | null }[];
  /** 나는 보는 사람 중 누구인지 */
  meAs?: string | null;
  /** 기록하는 사람 (보는 사람에서 본주를 뺀 사람): 기록·정산을 사람마다 나눈다 (제작자 2026-12-07) */
  workers?: string[];
  runs: Run[];
  rates: Rate[];
  settles: Settle[];
}

const UNIT = 100; // 2026-12-07 부터 100원 아래 절삭 (그 전 정산은 1000원)
const kstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const WEEK = "일월화수목금토";
const weekOf = (day: string) => WEEK[new Date(Date.parse(day + "T12:00:00+09:00")).getUTCDay()];
const md = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
const won = (n: number) => Math.round(n).toLocaleString("ko-KR");
/** 레벨과 경험치를 한 값으로 (Lv.42 93.8% -> 4293.8) */
const posOf = (lv: number, exp: number) => lv * 100 + exp;
const posText = (p: number) => {
  const lv = Math.floor(p / 100 + 1e-9);
  return `${lv} · ${(p - lv * 100).toFixed(3)}`;
};
/** 기록 둘 사이 빈 구간을 다른 사람 기록과 본주 구간으로 나눈다 (서버 server/diary.ts fillGap 과 같은 셈). who 가 null 이면 본주 */
function fillGap(from: number, to: number, others: { who: string; from: number; to: number }[]) {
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
const pct = (n: number) => (n > 0 ? "+" : "") + n.toFixed(3) + "%";
const hm = (t: string) => t.split(":").slice(0, 2).join(":");
/** 지금 보는 일지 (0 = 비공개 일지, 1 이상 = 부주의뢰함의 의뢰마다 부주일지). 한 화면에 일지 하나라 DiaryPage 가 정한다 */
let BOOK = 0;
/** 일지 API 주소에 book 을 붙인다 */
const dp = (path: string) => (BOOK ? `${path}${path.includes("?") ? "&" : "?"}book=${BOOK}` : path);
const shotUrl = (id: number) => dp(`/api/diary/shots/${id}`);

/** 그 레벨의 1%당 원 (모르면 null) */
function perPct(rates: Rate[], level: number): number | null {
  // level 0 = 부주일지의 기본 단가 (그 레벨 단가가 없을 때, 서버 server/diary.ts 와 같은 셈)
  const r = rates.find((x) => x.level === level) ?? rates.find((x) => x.level === 0);
  if (!r) return null;
  if (r.per_pct !== null && r.per_pct > 0) return r.per_pct;
  if (r.per_hour !== null && r.per_hour > 0 && r.test_pct !== null && r.test_pct > 0) return r.per_hour / r.test_pct;
  return null;
}
type Span = Pick<Run, "lv_from" | "exp_from" | "lv_to" | "exp_to"> & { rate?: number | null; fixed?: number | null };
/** 오른 % (레벨 1 = 100%) */
const gainOf = (r: Span) => (r.lv_to - r.lv_from) * 100 + r.exp_to - r.exp_from;
/** 금액 (단가를 모르는 레벨이 있으면 null) */
function valueOf(r: Span, rates: Rate[]): number | null {
  if (r.fixed != null && r.fixed > 0) return r.fixed;
  if (r.rate != null && r.rate > 0) return gainOf(r) * r.rate;
  let sum = 0;
  for (let lv = r.lv_from; lv <= r.lv_to; lv++) {
    const p = (lv === r.lv_to ? r.exp_to : 100) - (lv === r.lv_from ? r.exp_from : 0);
    if (p === 0) continue;
    const rate = perPct(rates, lv);
    if (rate === null) return null;
    sum += p * rate;
  }
  return sum;
}
/** 헌팅그라운드 사냥은 시간당 7,500원 (제작자 2026-11-26 7,000원, 2026-12-10 7,500원으로. 서버 server/diary.ts HG_WON).
 * 부주일지는 의뢰 단가가 시간당이면 그 금액으로 '시간제', 아니면 시간 칸이 없다 (서버가 hgWon·hgLabel 로 준다, DiaryPage 가 정함) */
let HG_WON: number | null = 7500;
let HG_LABEL = "헌팅그라운드";
/** 헌그 시간 글자 (625 -> '10분 25초', 초 단위, 제작자 2026-12-07 '헌그 사냥은 초 단위로') */
const hgTime = (sec: number) => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h ? `${h}시간` : "", m ? `${m}분` : "", s ? `${s}초` : ""].filter(Boolean).join(" ") || "0초";
};
/** 헌그 금액 (초 단위, 원 반올림) */
const hgWon = (sec: number) => Math.round((sec * (HG_WON ?? 0)) / 3600);
/** 남은 시간 글자 (14400 -> '04:00:00') */
const clockText = (sec: number) => `${String(Math.floor(sec / 3600)).padStart(2, "0")}:${String(Math.floor((sec % 3600) / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
/** 헌그 메모, 남은 시간을 적었으면 같이 남겨 두어 고칠 때 다시 채운다 */
const hgMemo = (sec: number, clock?: string | null) =>
  `${HG_LABEL === "헌팅그라운드" ? "헌팅그라운드 사냥" : "시간제 부주"} ${hgTime(sec)}${clock ? ` · 남은 시간 ${clock}` : ""} · 시간당 ${won(HG_WON ?? 0)}원으로 정산`;
/** 메모에 남긴 남은 시간 [시작, 끝] */
const memoClock = (m?: string | null): [string, string] => {
  const x = /남은 시간 (\d+:\d{2}:\d{2}) → (\d+:\d{2}:\d{2})/.exec(m ?? "");
  return x ? [x[1], x[2]] : ["", ""];
};
const isHgMemo = (m?: string | null) => !!m && (m.startsWith("헌팅그라운드 사냥") || m.startsWith("시간제 부주"));
/** 이 줄이 헌그 줄이면 몇 초 (메모의 시간 글자, 없으면 금액으로, 아니면 null) */
function hgSeconds(r: Run): number | null {
  if (isHgMemo(r.memo)) {
    const t = r.memo!.split("·")[0];
    const n = (re: RegExp) => Number(re.exec(t)?.[1] ?? 0);
    const sec = n(/(\d+)시간/) * 3600 + n(/(\d+)분/) * 60 + n(/(\d+)초/);
    if (sec > 0) return sec;
  }
  if (!HG_WON) return null;
  if (r.fixed && r.fixed > 0) return Math.max(1, Math.round((r.fixed / HG_WON) * 3600));
  if (isHgMemo(r.memo) && r.rate) return Math.max(1, Math.round(((gainOf(r) * r.rate) / HG_WON) * 3600));
  return null;
}
/** '3:59:43', '03:59:43', '035943', '59:43' -> 초 (틀리면 null) */
function clockSec(v: string): number | null {
  const t = v.trim();
  let m = /^(\d{1,2}):(\d{1,2}):(\d{1,2})$/.exec(t);
  if (m) return Number(m[3]) > 59 || Number(m[2]) > 59 ? null : Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  m = /^(\d{1,2}):(\d{1,2})$/.exec(t);
  if (m) return Number(m[2]) > 59 ? null : Number(m[1]) * 60 + Number(m[2]);
  m = /^(\d{1,2})(\d{2})(\d{2})$/.exec(t);
  if (m) return Number(m[3]) > 59 || Number(m[2]) > 59 ? null : Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return null;
}
/** 헌그 시간 적기 (시간 · 분 · 초, 처음 1시간) + 남은 시간 시작 · 끝으로 적기: 끄면 null */
function HgPick(props: Parameters<typeof HgPickInner>[0]) {
  // 시간제 단가가 없는 일지(1%당·협의 부주일지)는 칸을 그리지 않는다
  return HG_WON ? <HgPickInner {...props} /> : null;
}
function HgPickInner({
  seconds,
  set,
  from = "",
  to = "",
  onClock,
}: {
  seconds: number | null;
  set: (s: number | null) => void;
  from?: string | null;
  to?: string | null;
  /** 남은 시간 시작 · 끝이 다 맞으면 '4:00:00 → 3:49:18', 아니면 null */
  onClock?: (c: string | null) => void;
}) {
  const [h, setH] = useState(seconds === null ? "1" : String(Math.floor(seconds / 3600)));
  const [m, setM] = useState(seconds === null ? "0" : String(Math.floor((seconds % 3600) / 60)));
  const [sc, setSc] = useState(seconds === null ? "0" : String(seconds % 60));
  // 헌그 남은 시간 시작 · 끝 (스샷에서 읽은 값, 직접 적어도 된다): 둘 다 맞으면 줄어든 만큼이 시간
  // 사진에서 읽은 '3:59:43' 도 03:59:43 으로
  const norm = (v?: string | null) => {
    const x = clockSec(v ?? "");
    return x === null ? "" : clockText(x);
  };
  const [cf, setCf] = useState(norm(from));
  const [ct, setCt] = useState(norm(to));
  // 칸은 늘 HH:MM:SS 로 다 적었을 때만 (적는 중의 '04:00' 을 4분으로 읽지 않게)
  const full = (v: string) => (v.length === 8 ? clockSec(v) : null);
  const putClock = (f: string, t: string) => {
    setCf(f);
    setCt(t);
    const a = full(f);
    const b = full(t);
    if (a === null || b === null || a <= b) {
      onClock?.(null);
      return;
    }
    onClock?.(`${clockText(a)} → ${clockText(b)}`);
    const d = a - b;
    put(String(Math.floor(d / 3600)), String(Math.floor((d % 3600) / 60)), String(d % 60));
  };
  // 사진에서 읽어 채운 남은 시간도 메모에 남게
  useEffect(() => {
    const x = clockSec(cf);
    const y = clockSec(ct);
    if (x !== null && y !== null && x > y) onClock?.(`${clockText(x)} → ${clockText(y)}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // 숫자만 받아 'HH:MM:SS' 로 (040000 -> 04:00:00, 적는 중에는 04:0 처럼, 제작자 2026-12-07 '입력 형식 강제')
  const clockIn = (v: string) => {
    const d = v.replace(/\D/g, "").slice(0, 6);
    return [d.slice(0, 2), d.slice(2, 4), d.slice(4, 6)].filter(Boolean).join(":");
  };
  const cfs = full(cf);
  const cts = full(ct);
  const put = (hs: string, ms: string, ss: string) => {
    setH(hs);
    setM(ms);
    setSc(ss);
    set((Number(hs) || 0) * 3600 + Math.min(59, Number(ms) || 0) * 60 + Math.min(59, Number(ss) || 0));
  };
  const dig = (v: string) => v.replace(/\D/g, "").slice(0, 2);
  return (
    <div className="dy-hg">
      <label className="dy-hg-on">
        <input
          type="checkbox"
          checked={seconds !== null}
          onChange={(e) => {
            if (!e.target.checked) return set(null);
            put(h || "1", m || "0", sc || "0");
          }}
        />
        <span>{HG_LABEL} (시간당 {won(HG_WON ?? 0)}원)</span>
      </label>
      {seconds !== null && (
        <div className="dy-hg-h">
          <input className="mk-input" inputMode="numeric" value={h} onChange={(e) => put(dig(e.target.value), m, sc)} />
          <em>시간</em>
          <input className="mk-input" inputMode="numeric" value={m} onChange={(e) => put(h, dig(e.target.value), sc)} />
          <em>분</em>
          <input className="mk-input" inputMode="numeric" value={sc} onChange={(e) => put(h, m, dig(e.target.value))} />
          <em>초</em>
        </div>
      )}
      {seconds !== null && (
        <div className="dy-hg-clock">
          <em>남은 시간</em>
          <input className="mk-input" inputMode="numeric" placeholder="04:00:00" value={cf} onChange={(e) => putClock(clockIn(e.target.value), ct)} />
          <em>→</em>
          <input className="mk-input" inputMode="numeric" placeholder="03:49:18" value={ct} onChange={(e) => putClock(cf, clockIn(e.target.value))} />
          {cf && ct && cf.length === 8 && ct.length === 8 && (cfs === null || cts === null || cfs <= cts) && <small className="dy-warn">시작이 끝보다 커야 해요</small>}
          {!!cf !== !!ct && <small className="dy-warn">{cf ? "끝" : "시작"} 시간도 적어 주세요</small>}
        </div>
      )}
    </div>
  );
}
/** 경험치가 가장 높은 곳에서 끝난 기록 (새 기록의 시작 = 이 기록의 끝) */
const lastRun = (runs: Run[]) =>
  runs.reduce<Run | undefined>((best, r) => (!best || posOf(r.lv_to, r.exp_to) > posOf(best.lv_to, best.exp_to) ? r : best), undefined);
const runValue = (r: Run, rates: Rate[]) => (r.settle_id !== null ? r.won : valueOf(r, rates));

export function DiaryPage({ me, book = 0 }: { me: Me; book?: number }) {
  BOOK = book;
  const [data, setData0] = useState<Data | null>(null);
  const setData = (d: Data) => {
    // 시간제 단가는 일지마다 (부주일지는 의뢰 단가가 시간당일 때만)
    HG_WON = d.hgWon === undefined ? 7500 : d.hgWon;
    HG_LABEL = d.hgLabel ?? "헌팅그라운드";
    setData0(d);
  };
  const title = book ? (data?.title ?? "부주일지") : me.diary || "일지";
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useEntryState<string>("diary.who", "");
  const load = () =>
    api<Data>(dp("/api/diary"))
      .then((d) => {
        setData(d);
        setError("");
        // 홈 일지 칸의 접속 표시는 비공개 일지만
        if (d.partners && !book) setDiaryOn(d.partners.filter((p) => p.on).map((p) => p.who));
      })
      .catch((e: Error) => setError(e.message));
  useEffect(() => {
    void load();
    // 다른 사람이 올린 기록을 보려고: 앱으로 돌아오면 다시 받는다
    const on = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", on);
    // 상대 접속 표시를 보려고 보는 동안 1분마다
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 60_000);
    return () => {
      document.removeEventListener("visibilitychange", on);
      window.clearInterval(t);
    };
  }, []);

  if (!data)
    return (
      <>
        <TopBar title={title} />
        {error ? <p className="dy-empty">{error}</p> : <Loading />}
      </>
    );

  const workers = data.workers?.length ? data.workers : [...new Set(data.runs.map((r) => r.author))];
  // 보는 사람(기록하는 사람): 고른 칸 > 나 > 첫 사람
  const who = workers.includes(pick) ? pick : data.meAs && workers.includes(data.meAs) ? data.meAs : (workers[0] ?? "");
  const mineRuns = data.runs.filter((r) => r.author === who);
  const open = mineRuns.filter((r) => r.settle_id === null);
  const others = data.runs.filter((r) => r.author !== who);
  const settlesOf = data.settles.filter((s) => (s.who ?? workers[0]) === who);
  const openWon = (w: string) =>
    data.runs.filter((r) => r.author === w && r.settle_id === null).reduce((t, r) => t + (valueOf(r, data.rates) ?? 0), 0);
  return (
    <>
      <TopBar title={title} />
      <div className="dy">
        {data.partners && data.partners.length > 0 && (
          <OnlineBar owner={data.owner} partners={data.partners} meAs={data.meAs ?? null} onChange={(partners) => setData({ ...data, partners })} />
        )}
        {workers.length > 1 && (
          <div className="pill-row dy-who" role="tablist">
            {workers.map((w) => (
              <button key={w} role="tab" aria-selected={w === who} className={"pill" + (w === who ? " pill-on" : "")} onClick={() => setPick(w)}>
                <b>{w}</b>
                <small>{won(openWon(w))}원</small>
              </button>
            ))}
          </div>
        )}
        {adding ? (
          <NewRun
            who={who}
            workers={workers}
            onWho={setPick}
            rates={data.rates}
            last={lastRun(data.runs)}
            onCancel={() => setAdding(false)}
            onSaved={() => {
              setAdding(false);
              void load();
            }}
          />
        ) : (
          <button className="dy-new" onClick={() => setAdding(true)}>
            <b>+ {workers.length > 1 ? `${who} ` : ""}기록 올리기</b>
            <small>시작 · 끝 스샷 두 장</small>
          </button>
        )}
        <OpenRuns key={"open:" + who} who={who} workers={workers} runs={open} others={others} rates={data.rates} owner={data.owner} onChange={() => void load()} />
        <Rates rates={data.rates} onChange={() => void load()} />
        <Settles key={"settle:" + who} who={who} settles={settlesOf} runs={mineRuns} others={others} rates={data.rates} owner={data.owner} onChange={() => void load()} />
      </div>
    </>
  );
}

/** 정산 안 한 기록 표와 합계, 정산 단추 */
function OpenRuns({ who, workers, runs, others, rates, owner, onChange }: { who: string; workers: string[]; runs: Run[]; others: Run[]; rates: Rate[]; owner?: string; onChange: () => void }) {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const vals = runs.map((r) => valueOf(r, rates));
  const missing = vals.some((v) => v === null);
  const sum = vals.reduce<number>((t, v) => t + (v ?? 0), 0);
  const gain = runs.reduce((t, r) => t + gainOf(r), 0);
  // 100원 아래는 절삭 (이월 없음)
  const total = sum;
  const pay = Math.max(0, Math.floor(total / UNIT) * UNIT);
  const settle = () => {
    if (!sure) {
      setSure(true);
      window.setTimeout(() => setSure(false), 4000);
      return;
    }
    setBusy(true);
    setErr("");
    api(dp("/api/diary/settle"), "POST", { who })
      .then(() => {
        setSure(false);
        onChange();
      })
      .catch((e: Error) => setErr(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <section className="dy-box">
      <header className="dy-box-head">
        <b>{workers.length > 1 ? `${who} 정산 전` : "정산 전"}</b>
        <small>{runs.length}개</small>
      </header>
      {runs.length ? <RunTable runs={runs} others={others} workers={workers} rates={rates} owner={owner} editable onChange={onChange} /> : <p className="dy-empty">정산 전 기록이 없어요</p>}
      <div className="dy-total">
        <span>
          합계 <b>{pct(gain)}</b>
        </span>
        <span>
          <b>{won(sum)}원</b>
          {missing && <em className="dy-warn"> + 단가 없음</em>}
        </span>
      </div>
      {runs.length > 0 && (
        <>
          <button className={"dy-settle" + (sure ? " dy-settle-sure" : "")} onClick={settle} disabled={busy || missing}>
            {missing ? "단가 없는 레벨이 있어요" : sure ? `${won(pay)}원 정산 확인` : `정산 ${won(pay)}원`}
            {!missing && <small>{total - pay > 0.5 ? `절삭 ${won(total - pay)}원` : "절삭 없음"}</small>}
          </button>
          {err && <p className="dy-err">{err}</p>}
        </>
      )}
    </section>
  );
}

/** 기록 표: 날짜 · 시작 · 끝 · 증감 · 금액, 줄을 누르면 사진 */
function RunTable({
  runs: list,
  others = [],
  workers = [],
  rates,
  owner,
  editable = false,
  onChange,
}: {
  runs: Run[];
  /** 다른 사람 기록 (사이 빈 구간이 그 사람 것이면 본주가 아니라 그 사람으로) */
  others?: Run[];
  workers?: string[];
  rates: Rate[];
  owner?: string;
  editable?: boolean;
  onChange: () => void;
}) {
  const [openId, setOpenId] = useState<number | null>(null);
  const otherSpans = useMemo(() => others.map((o) => ({ who: o.author, from: posOf(o.lv_from, o.exp_from), to: posOf(o.lv_to, o.exp_to) })), [others]);
  // 경험치 구간이 다른 기록과 겹치면 빨간 '구간 겹침' (제작자 2026-12-07: 늦게 올린 기록과 앞 기록 끝 사진이 섞일 때 바로 알게)
  const overlapsOf = (r: Run) => {
    const a = posOf(r.lv_from, r.exp_from);
    const b = posOf(r.lv_to, r.exp_to);
    return [...others, ...list].filter((o) => o.id !== r.id && Math.min(b, posOf(o.lv_to, o.exp_to)) - Math.max(a, posOf(o.lv_from, o.exp_from)) > 0.0005);
  };
  // 시간 흐름대로 위에서 아래로 (날짜, 같은 날은 시작 경험치 순). 앞 줄 끝보다 이 줄 시작이 높으면 그 사이는 본주가 직접 한 구간
  const runs = useMemo(() => [...list].sort((a, b) => a.day.localeCompare(b.day) || posOf(a.lv_from, a.exp_from) - posOf(b.lv_from, b.exp_from)), [list]);
  return (
    <div className="dy-table" role="table">
      <div className="dy-tr dy-th" role="row">
        <span>날짜</span>
        <span>시작</span>
        <span>끝</span>
        <span>증감</span>
        <span>금액</span>
      </div>
      {runs.map((r, i) => {
        const v = runValue(r, rates);
        const on = openId === r.id;
        const prev = runs[i - 1];
        const gap = prev ? posOf(r.lv_from, r.exp_from) - posOf(prev.lv_to, prev.exp_to) : 0;
        return (
          <Fragment key={r.id}>
          {gap > 0.0005 &&
            prev &&
            fillGap(posOf(prev.lv_to, prev.exp_to), posOf(r.lv_from, r.exp_from), otherSpans).map((g, k) => (
              <div key={k} className={"dy-gap" + (g.who ? " dy-gap-other" : "")} role="row">
                <span>{g.who ? `${g.who}님` : owner ? `${owner}님이 직접` : "본주가 직접"}</span>
                <span>
                  {posText(g.from)} → {posText(g.to)}
                </span>
                <span>+{(g.to - g.from).toFixed(3)}</span>
                <span>-</span>
              </div>
            ))}
          <div className={"dy-run" + (on ? " dy-run-on" : "")}>
            <button className="dy-tr" role="row" onClick={() => setOpenId(on ? null : r.id)} aria-expanded={on}>
              <span className="dy-td-day">
                {md(r.day)}
                <small>{weekOf(r.day)}</small>
              </span>
              <span>
                {r.lv_from} · {r.exp_from.toFixed(3)}
                {r.t_from && <small>{hm(r.t_from)}</small>}
              </span>
              <span>
                {r.lv_to} · {r.exp_to.toFixed(3)}
                {r.t_to && <small>{hm(r.t_to)}</small>}
              </span>
              <span className={"dy-td-gain" + (gainOf(r) < 0 ? " dy-minus" : "")}>{pct(gainOf(r))}</span>
              <span className="dy-td-won">{v === null ? <em className="dy-warn">단가?</em> : won(v)}</span>
            </button>
            {r.memo && <div className="dy-memo">{r.memo}</div>}
            {overlapsOf(r).map((o) => (
              <div key={o.id} className="dy-overlap">
                구간 겹침 · {o.author} {md(o.day)} {o.lv_from} · {o.exp_from.toFixed(3)} → {o.lv_to} · {o.exp_to.toFixed(3)}
              </div>
            ))}
            {on && <RunDetail r={r} workers={workers} editable={editable && r.settle_id === null} onChange={onChange} />}
          </div>
          </Fragment>
        );
      })}
    </div>
  );
}

/** 줄을 펼치면: 시작 · 끝 사진 (누르면 크게), 고치기 · 지우기 */
function RunDetail({ r, workers, editable, onChange }: { r: Run; workers: string[]; editable: boolean; onChange: () => void }) {
  const [view, setView] = useState<number | null>(null);
  const [edit, setEdit] = useState(false);
  const [sure, setSure] = useState(false);
  const shots = [
    { id: r.shots.from, name: "시작" },
    { id: r.shots.to, name: "끝" },
  ];
  const images = shots.filter((s) => s.id).map((s) => ({ src: shotUrl(s.id!), name: s.name }));
  const del = () => {
    if (!sure) {
      setSure(true);
      window.setTimeout(() => setSure(false), 3000);
      return;
    }
    void api(dp(`/api/diary/runs/${r.id}`), "DELETE").then(onChange).catch(() => undefined);
  };
  return (
    <div className="dy-detail">
      <div className="dy-shots">
        {shots.map((s) => (
          <figure key={s.name} className="dy-shot">
            {s.id ? (
              <button onClick={() => setView(images.findIndex((i) => i.name === s.name))}>
                <img src={shotUrl(s.id)} alt={s.name} loading="lazy" />
              </button>
            ) : (
              <span className="dy-shot-none">사진 없음</span>
            )}
            <figcaption>{s.name}</figcaption>
          </figure>
        ))}
      </div>
      {edit ? (
        <EditRun
          r={r}
          workers={workers}
          onCancel={() => setEdit(false)}
          onSaved={() => {
            setEdit(false);
            onChange();
          }}
        />
      ) : (
        <div className="dy-detail-foot">
          <small>
            {r.author}
            {r.fixed ? ` · ${won(r.fixed)}원 고정` : r.rate ? ` · ${won(Math.round(gainOf(r) * r.rate))}원 고정` : ""}
          </small>
          {editable && (
            <>
              <button className="dy-link" onClick={() => setEdit(true)}>
                수정
              </button>
              <button className={"dy-link" + (sure ? " dy-sure" : "")} onClick={del}>
                {sure ? "정말 삭제" : "삭제"}
              </button>
            </>
          )}
        </div>
      )}
      {view !== null && images.length > 0 && <ImageViewer images={images} start={Math.max(0, view)} onClose={() => setView(null)} />}
    </div>
  );
}

interface Side {
  lv: string;
  exp: string;
  time: string;
}
const sideOf = (lv: number | null, exp: number | null, time: string | null): Side => ({
  lv: lv === null ? "" : String(lv),
  exp: exp === null ? "" : String(exp),
  time: time ?? "",
});
const numOr = (s: string) => (s.trim() === "" || !Number.isFinite(Number(s)) ? null : Number(s));
const spanOf = (a: Side, b: Side): Span | null => {
  const [lf, ef, lt, et] = [numOr(a.lv), numOr(a.exp), numOr(b.lv), numOr(b.exp)];
  return lf === null || ef === null || lt === null || et === null ? null : { lv_from: lf, exp_from: ef, lv_to: lt, exp_to: et };
};
const onlyNum = (s: string) => s.replace(/[^\d.]/g, "");

/** 레벨 · 경험치 % · 시각 칸 */
function SideFields({ v, set }: { v: Side; set: (v: Side) => void }) {
  return (
    <div className="dy-sidef">
      <label>
        <em>Lv</em>
        <input className="mk-input" inputMode="numeric" value={v.lv} onChange={(e) => set({ ...v, lv: onlyNum(e.target.value) })} />
      </label>
      <label>
        <input className="mk-input" inputMode="decimal" value={v.exp} onChange={(e) => set({ ...v, exp: onlyNum(e.target.value) })} />
        <em>%</em>
      </label>
      <label>
        <input className="mk-input" inputMode="numeric" placeholder="시각" value={v.time} onChange={(e) => set({ ...v, time: e.target.value.replace(/[^\d:]/g, "") })} />
      </label>
    </div>
  );
}

function Preview({ span, rates }: { span: Span | null; rates: Rate[] }) {
  if (!span) return null;
  const v = valueOf(span, rates);
  const g = gainOf(span);
  return (
    <div className={"dy-preview" + (g < 0 ? " dy-minus" : "")}>
      <span>
        증감 <b>{pct(g)}</b>
      </span>
      <span>{v === null ? <em className="dy-warn">단가 없음</em> : <b>{won(v)}원</b>}</span>
    </div>
  );
}

function EditRun({ r, workers, onCancel, onSaved }: { r: Run; workers: string[]; onCancel: () => void; onSaved: () => void }) {
  const [who, setWho] = useState(r.author);
  const [a, setA] = useState(sideOf(r.lv_from, r.exp_from, r.t_from));
  const [b, setB] = useState(sideOf(r.lv_to, r.exp_to, r.t_to));
  const [hg, setHg] = useState<number | null>(hgSeconds(r));
  const [clk0, clk1] = memoClock(r.memo);
  const [clock, setClock] = useState<string | null>(clk0 ? `${clk0} → ${clk1}` : null);
  const [err, setErr] = useState("");
  const wasHg = hgSeconds(r) !== null;
  const span = spanOf(a, b);
  const save = () => {
    const s = span;
    if (!s) {
      setErr("레벨과 경험치를 적어 주세요");
      return;
    }
    if (hg !== null && hg <= 0) {
      setErr("헌그 시간을 적어 주세요");
      return;
    }
    // 헌그로 바꾸면 금액을 정해 두고 메모, 헌그를 끄면 그 메모와 단가를 지움, 그 밖에는 그대로
    const extra =
      hg !== null
        ? { fixed: hgWon(hg), memo: hgMemo(hg, clock) }
        : wasHg
          ? { memo: null }
          : { rate: r.rate };
    api(dp(`/api/diary/runs/${r.id}`), "PUT", { day: r.day, ...s, t_from: a.time, t_to: b.time, ...extra, ...(who !== r.author ? { who } : {}) })
      .then(onSaved)
      .catch((e: Error) => setErr(e.message));
  };
  return (
    <div className="dy-edit">
      <WhoPick workers={workers} who={who} set={setWho} />
      <div className="dy-side-row">
        <b>시작</b>
        <SideFields v={a} set={setA} />
      </div>
      <div className="dy-side-row">
        <b>끝</b>
        <SideFields v={b} set={setB} />
      </div>
      <HgPick seconds={hg} set={setHg} from={clk0} to={clk1} onClock={setClock} />
      {hg !== null && hg > 0 && span && <Preview span={{ ...span, fixed: hgWon(hg) }} rates={[]} />}
      {err && <p className="dy-err">{err}</p>}
      <div className="dy-row">
        <button className="btn btn-ghost" onClick={onCancel}>
          취소
        </button>
        <button className="btn" onClick={save}>
          저장
        </button>
      </div>
    </div>
  );
}

interface Shot {
  blob: Blob | null;
  url: string;
  at: number;
  read: "wait" | "ok" | "fail";
  v: Side;
  /** 헌팅그라운드 남은 시간 'HH:MM:SS' (체력바 오른쪽 시계 칸, 헌그 화면에만) */
  hg?: string | null;
}
/** 'HH:MM:SS' -> 초 */
const secOf = (t?: string | null) => {
  const m = t ? /^(\d{1,2}):(\d{2}):(\d{2})$/.exec(t) : null;
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
};
const WAITING: Shot = { blob: null, url: "", at: 0, read: "wait", v: sideOf(null, null, null) };

/** 스샷을 긴 변 1200px 로 줄인다 (WebP, 못 쓰는 브라우저는 JPEG). 경험치 글자가 읽히는 크기 */
async function shrink(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  try {
    const k = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    let blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/webp", 0.6));
    if (!blob || blob.type !== "image/webp") blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.7));
    c.width = c.height = 0;
    if (!blob) throw new Error("사진을 줄이지 못했어요");
    return blob;
  } finally {
    bmp.close();
  }
}
const toB64 = (blob: Blob) =>
  new Promise<string>((ok, fail) => {
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result).split(",")[1] ?? "");
    fr.onerror = () => fail(new Error("사진을 읽지 못했어요"));
    fr.readAsDataURL(blob);
  });

/** 새 기록: 스샷 두 장 고르기 -> AI 가 레벨·경험치·시각을 읽어 채움 -> 보고 고쳐 올리기 */
function NewRun({
  who,
  workers,
  onWho,
  rates,
  last,
  onCancel,
  onSaved,
}: {
  who: string;
  workers: string[];
  onWho: (w: string) => void;
  rates: Rate[];
  last?: Run;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [shots, setShots] = useState<(Shot | null)[]>([null, null]);
  const [hg, setHg] = useState<number | null>(null);
  const [hgKey, setHgKey] = useState(0);
  const [clock, setClock] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const both = useRef<HTMLInputElement>(null);
  const one = useRef<HTMLInputElement>(null);
  const slot = useRef(0);
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const readOne = async (file: File): Promise<Shot> => {
    const blob = await shrink(file);
    const url = URL.createObjectURL(blob);
    urls.current.push(url);
    const p: Shot = { blob, url, at: file.lastModified || Date.now(), read: "wait", v: sideOf(null, null, null) };
    try {
      const r = await api<{ level: number | null; exp: number | null; time: string | null; hg?: string | null }>(dp("/api/diary/read"), "POST", {
        image: { type: blob.type, data: await toB64(blob) },
      });
      return { ...p, read: r.level !== null && r.exp !== null ? "ok" : "fail", v: sideOf(r.level, r.exp, r.time), hg: r.hg ?? null };
    } catch {
      return { ...p, read: "fail" };
    }
  };
  const put = (i: number, s: Shot | null) => setShots((ps) => ps.map((p, k) => (k === i ? s : p)));

  /** 앞 기록의 끝 사진과 값을 시작 칸에 (AI 로 다시 읽지 않는다) */
  const takeLast = async () => {
    if (!last?.shots.to) return;
    setErr("");
    setBusy(true);
    put(0, WAITING);
    try {
      const res = await fetch(shotUrl(last.shots.to), { credentials: "same-origin", headers: apiHeaders(false) });
      if (!res.ok) throw new Error("앞 기록 사진을 받지 못했어요");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      urls.current.push(url);
      put(0, { blob, url, at: 0, read: "ok", v: sideOf(last.lv_to, last.exp_to, last.t_to || null) });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "앞 기록 사진을 받지 못했어요");
      put(0, null);
    } finally {
      setBusy(false);
    }
  };
  const lastBtn =
    last?.shots.to ? (
      <button className="dy-pick dy-pick-last" onClick={() => void takeLast()} disabled={busy}>
        <b>앞 기록 끝 사진을 시작으로</b>
        <small>
          {last.author} · {md(last.day)} · {last.lv_to} · {last.exp_to.toFixed(3)}%{last.t_to ? ` · ${hm(last.t_to)}` : ""}
        </small>
      </button>
    ) : null;

  const pickBoth = async (files: File[]) => {
    if (!files.length) return;
    setErr("");
    setBusy(true);
    try {
      if (files.length === 1) {
        // 한 장만 고르면 비어 있는 칸에
        const i = shots[0] ? 1 : 0;
        put(i, WAITING);
        put(i, await readOne(files[0]));
        return;
      }
      setShots([WAITING, WAITING]);
      const [x, y] = await Promise.all(files.slice(0, 2).map(readOne));
      // 낮은 쪽이 시작 (레벨·경험치를 읽었으면 그것으로, 못 읽었으면 찍은 때로)
      const key = (p: Shot) => {
        const lv = numOr(p.v.lv);
        const e = numOr(p.v.exp);
        return lv !== null && e !== null ? lv * 1000 + e : null;
      };
      const kx = key(x);
      const ky = key(y);
      setShots(kx !== null && ky !== null ? (kx <= ky ? [x, y] : [y, x]) : x.at <= y.at ? [x, y] : [y, x]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "사진을 열지 못했어요");
      setShots([null, null]);
    } finally {
      setBusy(false);
    }
  };

  const pickOne = async (file: File | undefined) => {
    if (!file) return;
    const i = slot.current;
    setBusy(true);
    put(i, WAITING);
    try {
      put(i, await readOne(file));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "사진을 열지 못했어요");
      put(i, null);
    } finally {
      setBusy(false);
    }
  };

  const [a, b] = shots;
  // 헌그 남은 시간이 두 사진에 다 보이면 줄어든 만큼이 한 시간 (제작자 2026-12-07 '체력바 우측 전용 시간으로 몇 분 했는지', 손으로 고쳐도 된다)
  const hgFrom = secOf(a?.hg);
  const hgTo = secOf(b?.hg);
  const hgRead = hgFrom !== null && hgTo !== null && hgFrom > hgTo ? hgFrom - hgTo : null;
  useEffect(() => {
    if (hgRead === null) return;
    setHg(hgRead);
    setHgKey((k) => k + 1);
  }, [hgRead]);
  const base = a && b ? spanOf(a.v, b.v) : null;
  const span = base && hg !== null && hg > 0 ? { ...base, fixed: hgWon(hg) } : base;
  const ready = !!(a?.blob && b?.blob && a.read !== "wait" && b.read !== "wait" && span && (hg === null || hg > 0));

  const save = async () => {
    if (!a?.blob || !b?.blob || !span) return;
    setBusy(true);
    setErr("");
    const now = Date.now();
    const day = kstDay(b.at > now - 30 * 86_400_000 && b.at <= now + 60_000 ? b.at : now);
    let id = 0;
    try {
      ({ id } = await api<{ id: number }>(dp("/api/diary/runs"), "POST", { who, day, ...span, t_from: a.v.time, t_to: b.v.time, ...(hg !== null && hg > 0 ? { memo: hgMemo(hg, clock) } : {}) }));
      for (const [side, p] of [
        ["from", a],
        ["to", b],
      ] as const) {
        const res = await fetch(dp(`/api/diary/runs/${id}/shot?side=${side}`), {
          method: "PUT",
          credentials: "same-origin",
          headers: { ...apiHeaders(false), "content-type": p.blob!.type },
          body: p.blob,
        });
        if (!res.ok) throw new Error("사진을 올리지 못했어요. 다시 해 주세요");
      }
      onSaved();
    } catch (e) {
      if (id) void api(dp(`/api/diary/runs/${id}`), "DELETE").catch(() => undefined);
      setErr(e instanceof Error ? e.message : "올리지 못했어요");
    } finally {
      setBusy(false);
    }
  };

  const setSide = (i: number, v: Side) => setShots((ps) => ps.map((p, k) => (k === i && p ? { ...p, v } : p)));
  return (
    <section className="dy-form">
      <WhoPick workers={workers} who={who} set={onWho} />
      <input
        ref={both}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          void pickBoth([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      <input
        ref={one}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          void pickOne(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {!a && !b ? (
        <>
          <button className="dy-pick" onClick={() => both.current?.click()} disabled={busy}>
            <b>스샷 두 장 고르기</b>
            <small>시작 · 끝 (순서는 알아서)</small>
          </button>
          {lastBtn}
        </>
      ) : (
        <>
          {[a, b].map((p, i) => (
            <div key={i} className="dy-side">
              <button
                className="dy-thumb"
                onClick={() => {
                  slot.current = i;
                  one.current?.click();
                }}
                disabled={busy}
              >
                {p?.url ? <img src={p.url} alt="" /> : <span>{p ? "줄이는 중" : "+ 사진"}</span>}
              </button>
              <div className="dy-side-main">
                <b>
                  {i === 0 ? "시작" : "끝"}
                  {p?.read === "wait" && <small className="dy-reading"> 읽는 중</small>}
                  {p?.read === "fail" && <small className="dy-warn"> 직접 적어 주세요</small>}
                </b>
                {p && p.read !== "wait" && <SideFields v={p.v} set={(v) => setSide(i, v)} />}
              </div>
            </div>
          ))}
          <div className="dy-row dy-row-mid">
            <button className="pill" onClick={() => setShots([b, a])} disabled={busy}>
              시작 ⇄ 끝
            </button>
            {last?.shots.to && !(a?.read === "ok" && a.at === 0) && (
              <button className="pill" onClick={() => void takeLast()} disabled={busy}>
                시작 = {last.author} 기록 끝
              </button>
            )}
          </div>
          <HgPick key={hgKey} seconds={hg} set={setHg} from={a?.hg} to={b?.hg} onClock={setClock} />
          <Preview span={span} rates={rates} />
        </>
      )}
      {err && <p className="dy-err">{err}</p>}
      <div className="dy-row">
        <button className="btn btn-ghost" onClick={onCancel}>
          취소
        </button>
        <button className="btn" onClick={() => void save()} disabled={busy || !ready}>
          올리기
        </button>
      </div>
    </section>
  );
}

/** 레벨마다 1% 단가 (1%당 원, 또는 1시간 금액 ÷ 1시간 시험 %) */
function Rates({ rates: all, onChange }: { rates: Rate[]; onChange: () => void }) {
  // level 0 = 부주일지의 기본 단가 (의뢰 단가, 레벨 단가가 없는 레벨에 쓴다. 서버 server/diary.ts readRates)
  const base = all.find((r) => r.level === 0);
  const rates = all.filter((r) => r.level > 0);
  const [open, setOpen] = useState(all.length === 0);
  const [adding, setAdding] = useState("");
  // '5%에 5,000원' 처럼 (1시간 시험으로 정한 단가는 '4.499%에 7,000원')
  const summary = [...(base?.per_pct ? [`기본 1%당 ${won(base.per_pct)}원`] : [])].concat(rates.map((r) => {
    const p = perPct(rates, r.level);
    if (p === null) return `Lv.${r.level} ?`;
    if (!(r.per_pct && r.per_pct > 0) && r.per_hour && r.test_pct) return `Lv.${r.level} ${r.test_pct}%에 ${won(r.per_hour)}원`;
    return `Lv.${r.level} 5%에 ${won(p * 5)}원`;
  }));
  return (
    <section className="dy-box">
      <button className="dy-box-head dy-fold" onClick={() => setOpen(!open)} aria-expanded={open}>
        <b>단가</b>
        <small>{summary.length ? summary.join(" · ") : "없음"}</small>
        <i>{open ? "▲" : "▼"}</i>
      </button>
      {open && (
        <div className="dy-rates">
          {rates.map((r) => (
            <RateRow key={r.level} r={r} onChange={onChange} />
          ))}
          <div className="dy-rate-add">
            <em>Lv</em>
            <input className="mk-input" inputMode="numeric" value={adding} onChange={(e) => setAdding(e.target.value.replace(/\D/g, ""))} />
            <button
              className="pill"
              disabled={!adding || rates.some((r) => r.level === Number(adding))}
              onClick={() => {
                void api(dp("/api/diary/rates"), "PUT", { level: Number(adding), per_pct: base?.per_pct ?? 1000 }).then(() => {
                  setAdding("");
                  onChange();
                });
              }}
            >
              레벨 추가
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function RateRow({ r, onChange }: { r: Rate; onChange: () => void }) {
  const [mode, setMode] = useState<"pct" | "hour">(r.per_pct === null && r.per_hour !== null ? "hour" : "pct");
  const [p, setP] = useState(r.per_pct?.toString() ?? "");
  const [h, setH] = useState(r.per_hour?.toString() ?? "");
  const [t, setT] = useState(r.test_pct?.toString() ?? "");
  const [msg, setMsg] = useState("");
  const hn = numOr(h);
  const tn = numOr(t);
  const per = mode === "pct" ? numOr(p) : hn !== null && tn !== null && tn > 0 ? hn / tn : null;
  const save = () =>
    api(dp("/api/diary/rates"), "PUT", mode === "pct" ? { level: r.level, per_pct: numOr(p) } : { level: r.level, per_hour: hn, test_pct: tn })
      .then(() => {
        setMsg("저장했어요");
        onChange();
      })
      .catch((e: Error) => setMsg(e.message));
  return (
    <div className="dy-rate">
      <div className="dy-rate-head">
        <b>Lv.{r.level}</b>
        <span className="dy-modes">
          <button className={"pill" + (mode === "pct" ? " pill-on" : "")} onClick={() => setMode("pct")}>
            1%당
          </button>
          <button className={"pill" + (mode === "hour" ? " pill-on" : "")} onClick={() => setMode("hour")}>
            1시간
          </button>
        </span>
      </div>
      {mode === "pct" ? (
        <div className="dy-rate-in">
          <input className="mk-input" inputMode="decimal" value={p} onChange={(e) => setP(onlyNum(e.target.value))} />
          <em>원 / 1%</em>
        </div>
      ) : (
        <div className="dy-rate-in">
          <input className="mk-input" inputMode="decimal" value={h} placeholder="1시간 금액" onChange={(e) => setH(onlyNum(e.target.value))} />
          <em>원 ÷</em>
          <input className="mk-input" inputMode="decimal" value={t} placeholder="시험 %" onChange={(e) => setT(onlyNum(e.target.value))} />
          <em>%</em>
        </div>
      )}
      <div className="dy-rate-foot">
        <span>{per === null ? (mode === "hour" ? "1시간 시험에서 오른 % 를 적으면 1%당 단가" : "") : `1%당 ${won(per)}원`}</span>
        {msg && <small>{msg}</small>}
        <button className="pill" onClick={() => void save()}>
          저장
        </button>
      </div>
    </div>
  );
}

/** 지난 정산: 누르면 그때 기록. 가장 최근 정산은 취소할 수 있다 */
function Settles({
  who,
  settles,
  runs,
  others,
  rates,
  owner,
  onChange,
}: {
  who: string;
  settles: Settle[];
  runs: Run[];
  others: Run[];
  rates: Rate[];
  owner?: string;
  onChange: () => void;
}) {
  const [openId, setOpenId] = useState<number | null>(null);
  const [sure, setSure] = useState(false);
  const bySettle = useMemo(() => {
    const m = new Map<number, Run[]>();
    for (const r of runs) if (r.settle_id !== null) m.set(r.settle_id, [...(m.get(r.settle_id) ?? []), r]);
    return m;
  }, [runs]);
  if (!settles.length) return null;
  const undo = () => {
    if (!sure) {
      setSure(true);
      window.setTimeout(() => setSure(false), 3000);
      return;
    }
    void api(dp(`/api/diary/settle?who=${encodeURIComponent(who)}`), "DELETE").then(() => {
      setSure(false);
      onChange();
    });
  };
  return (
    <section className="dy-box">
      <header className="dy-box-head">
        <b>정산 기록</b>
        <small>합 {won(settles.reduce((t, s) => t + s.pay, 0))}원</small>
      </header>
      {settles.map((s, i) => {
        const on = openId === s.id;
        const d = kstDay(s.at);
        return (
          <div key={s.id} className="dy-settled">
            <button className="dy-settled-row" onClick={() => setOpenId(on ? null : s.id)} aria-expanded={on}>
              <span>
                {md(d)} ({weekOf(d)})
              </span>
              <b>{won(s.pay)}원</b>
              <small>
                {s.runs}개{s.sum + s.carry_in - s.pay - s.carry_out > 0.5 ? ` · 절삭 ${won(s.sum + s.carry_in - s.pay - s.carry_out)}` : ""}
              </small>
            </button>
            {on && (
              <div className="dy-settled-body">
                <RunTable runs={bySettle.get(s.id) ?? []} others={others} rates={rates} owner={owner} onChange={onChange} />
                <div className="dy-carry">
                  <span>
                    기록 합 {won(s.sum)}원{s.carry_in > 0.5 ? ` + 이월 ${won(s.carry_in)}원` : ""}
                  </span>
                  <span>{s.by_user}</span>
                </div>
                <SendSheet s={s} onMade={onChange} />
                {i === 0 && (
                  <button className={"dy-link dy-undo" + (sure ? " dy-sure" : "")} onClick={undo}>
                    {sure ? "정말 정산 취소" : "정산 취소"}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

/** 정산서 보내기: 로그인 없이 보는 정산서 링크(/p/<토큰>)를 복사한다. 처음 누를 때 링크를 만든다 */
function SendSheet({ s, onMade }: { s: Settle; onMade: () => void }) {
  const [url, setUrl] = useState(s.share ? location.origin + "/p/" + s.share : "");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const copy = (u: string) => {
    const done = () => setMsg("링크를 복사했어요");
    const fail = () => setMsg("아래 링크를 길게 눌러 복사해 주세요");
    try {
      if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(u).then(done, fail);
      else fail();
    } catch {
      fail();
    }
  };
  const send = () => {
    if (url) return copy(url);
    setBusy(true);
    setMsg("");
    api<{ url: string }>(dp("/api/diary/share"), "POST", { settle: s.id })
      .then((r) => {
        setUrl(r.url);
        copy(r.url);
        onMade();
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <div className="dy-send">
      <button className="pill dy-send-btn" onClick={send} disabled={busy}>
        {busy ? "링크 만드는 중" : "정산서 보내기"}
      </button>
      {msg && <small>{msg}</small>}
      {url && (
        <input className="mk-input dy-send-url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="정산서 링크" />
      )}
    </div>
  );
}

/** 누구 기록인지 (기록하는 사람이 둘 넘을 때만) */
function WhoPick({ workers, who, set }: { workers: string[]; who: string; set: (w: string) => void }) {
  if (workers.length < 2) return null;
  return (
    <div className="dy-whopick">
      <em>누구 기록</em>
      {workers.map((w) => (
        <button key={w} className={"pill" + (w === who ? " pill-on" : "")} onClick={() => set(w)}>
          {w}
        </button>
      ))}
    </div>
  );
}

/** 접속 토글 (제작자 2026-12-07): 같이 하는 사람끼리 지금 본주 캐릭터에 누가 들어가 있는지만. 켜고 끄면 상대 폰에 알림. 기록·정산과는 상관없다 */
function OnlineBar({ owner, partners, meAs, onChange }: { owner?: string; partners: { who: string; on: boolean; at: number | null }[]; meAs: string | null; onChange: (p: { who: string; on: boolean; at: number | null }[]) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const toggle = async (on: boolean) => {
    if (busy || !meAs) return;
    const before = partners;
    const next = partners.map((p) => (p.who === meAs ? { ...p, on, at: Date.now() } : p));
    onChange(next);
    if (!BOOK) setDiaryOn(next.filter((p) => p.on).map((p) => p.who));
    setBusy(true);
    setErr("");
    try {
      await api(dp("/api/diary/online"), "POST", { on });
    } catch (e) {
      onChange(before);
      if (!BOOK) setDiaryOn(before.filter((p) => p.on).map((p) => p.who));
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const since = (at: number | null) => {
    if (!at) return "";
    const m = Math.max(0, Math.round((Date.now() - at) / 60_000));
    return m < 1 ? "방금" : m < 60 ? `${m}분째` : `${Math.floor(m / 60)}시간 ${m % 60}분째`;
  };
  const busyOther = partners.find((p) => p.on && p.who !== meAs);
  return (
    <div className="dy-online">
      <div className="dy-online-head">{owner ? `${owner} 캐릭터에 지금 누가 들어가 있는지` : "지금 누가 들어가 있는지"} · 켜고 끄면 나머지에게 알림</div>
      {partners.map((p) => {
        const mine = p.who === meAs;
        return (
          <div key={p.who} className={`dy-online-row${p.on ? " is-on" : ""}`}>
            <span className="dy-online-dot" />
            <span className="dy-online-name">{p.who}{mine ? " (나)" : ""}</span>
            <span className="dy-online-state">{p.on ? `접속 중 · ${since(p.at)}` : "꺼짐"}</span>
            {mine && (
              <button className={`dy-switch${p.on ? " on" : ""}`} role="switch" aria-checked={p.on} disabled={busy} onClick={() => void toggle(!p.on)}>
                <i />
              </button>
            )}
          </div>
        );
      })}
      {busyOther && meAs && <div className="dy-online-warn">{busyOther.who} 님이 접속 중이에요</div>}
      {err && <div className="dy-online-warn">{err}</div>}
    </div>
  );
}
