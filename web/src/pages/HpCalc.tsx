// 피축캘 계산기 (개발중, 제작자 2026-12-02 '이걸로 피축캘 계산기 하나 버튼 만들어주라'): 레벨업 한 번에 오르는 체력(성장 체력)을 거꾸로 셈해
// 피축(축복) · 피저주인지 본다. 식과 표는 카페 iOS '아이모 레벨 성장 체력 계산기'(글 345584) 엑셀 26.09.22 그대로
// (원본 자료/링크/카페/345584_아이모_성장_체력_계산기_26.09.22.xlsx, 기록 자료/제공/성장_체력.md):
//   성장 체력 = ((현재 체력 - 도감 체력 + - 이벤트 도감 체력 + - 길드 혜택 체력(1군 Lv.9 30 · 2군 Lv.6 25)) / (1 + (도감 체력 % + 체력 단련 %) / 100) - 1레벨 체력) / (레벨 - 1)
// 1레벨 체력과 등급(저주 · 이하 · 평균 · 이상 · 축복)은 직업·스탯마다 엑셀 표. 등급은 ±0.5~1 차이가 있을 수 있다 (작성자).
// 사람이 적는 계산기라 게임을 읽지 않는다. 적은 값은 계정마다 이 기기와 서버(src/userSync.ts 'sapphire.hpcalc.')에 둔다.
import { useEffect, useState } from "react";
import type { Me } from "../auth";
import { TopBar } from "../ui";

interface Build {
  key: string;
  job: string;
  name: string;
  stat: string;
  base: number;
  /** 저주 · 이하 · 평균 · 이상 · 축복(이상) */
  grade: [number, number, number, number, number];
  main?: boolean;
}

/** 엑셀 '1. 초기 체력'과 '2. 성장 체력 등급' (main = ✅ 정석 스탯) */
const BUILDS: Build[] = [
  { key: "w-str", job: "전사", name: "힘전", stat: "힘18 체14", base: 24, grade: [11, 11.5, 12, 12.5, 13] },
  { key: "w-con", job: "전사", name: "콘전", stat: "힘14 체18", base: 28, grade: [13, 13.5, 14, 14.5, 15], main: true },
  { key: "r-dex", job: "레인저", name: "덱렌", stat: "민18 체15", base: 25, grade: [8, 8.5, 9, 9.5, 10], main: true },
  { key: "r-con", job: "레인저", name: "콘렌", stat: "민15 체18", base: 28, grade: [8.5, 9, 9.5, 10, 10.5] },
  { key: "m-std", job: "마법사", name: "정석법", stat: "지18 혜18", base: 18, grade: [4, 4.5, 5, 5.5, 6], main: true },
  { key: "m-h14", job: "마법사", name: "반콘법14", stat: "지18 체14", base: 24, grade: [5, 5.5, 5.8, 6, 6.5] },
  { key: "m-h16", job: "마법사", name: "반콘법16", stat: "지16 체16", base: 26, grade: [6, 6.5, 6.5, 7, 7.5] },
  { key: "m-con", job: "마법사", name: "콘법", stat: "지14 체18", base: 28, grade: [6, 6.5, 7, 7.5, 8] },
  { key: "k-str", job: "무도가", name: "힘무도가", stat: "힘18 체13", base: 23, grade: [6, 6.5, 7, 7.5, 8] },
  { key: "k-con", job: "무도가", name: "콘무도가", stat: "힘15 체16", base: 26, grade: [7, 7.5, 8, 8.5, 9], main: true },
];
const JOBS = ["전사", "레인저", "마법사", "무도가"] as const;
const JOB_OF: Record<string, string> = { warrior: "전사", ranger: "레인저", mage: "마법사", monk: "무도가" };
const GRADES = ["저주", "이하", "평균", "이상", "축복"] as const;

/** 적는 칸 (글자 그대로 둔다: 고치는 동안 비울 수 있게) */
interface Form {
  build: string;
  level: string;
  hp: string;
  dex: string;
  ev: string;
  pct: string;
  guild: string;
  train: string;
}
const FIELDS: { k: keyof Form; label: string; hint?: string; dec?: boolean }[] = [
  { k: "level", label: "레벨" },
  { k: "hp", label: "현재 체력 · 아이템 다 뺀 체력", hint: "장비·보석·펫·코스튬·버프 모두 뺀 값" },
  { k: "dex", label: "도감 체력 +", dec: true },
  { k: "ev", label: "이벤트 도감 +", dec: true },
  { k: "pct", label: "도감 체력 %", dec: true },
];
/** 길드 혜택 체력 (제작자 2026-12-02 '2군은 6렙 1군은 9렙이야', 게임 혜택 표: Lv.6 체력 25 · Lv.9 체력 30) */
const GUILDS = [
  { v: "main", name: "1군", lv: 9, hp: 30 },
  { v: "second", name: "2군", lv: 6, hp: 25 },
  { v: "none", name: "없음", lv: 0, hp: 0 },
] as const;
const guildHp = (g: string) => GUILDS.find((x) => x.v === g)?.hp ?? 0;

const storeKey = (id: string) => `sapphire.hpcalc.${id}`;
function load(me: Me): Form {
  const job = me.job ? JOB_OF[me.job] : "전사";
  const def: Form = {
    build: BUILDS.find((b) => b.job === job && b.main)?.key ?? "w-con",
    level: me.level ? String(me.level) : "",
    hp: "",
    dex: "",
    ev: "",
    pct: "",
    guild: me.guild ?? "main",
    train: "0",
  };
  try {
    const raw = localStorage.getItem(storeKey(me.id));
    if (raw) {
      const f = { ...def, ...(JSON.parse(raw) as Partial<Form>) };
      // 예전 판은 길드 체력을 숫자로 적었다
      if (!GUILDS.some((x) => x.v === f.guild)) f.guild = def.guild;
      return f;
    }
  } catch {
    /* 저장소를 못 쓰면 처음 값 */
  }
  return def;
}

/** 숫자만, 소수점은 한 번만 (1.2.3 이 0 으로 셈해지던 것) */
const clean = (v: string, dec?: boolean) => {
  const t = v.replace(dec ? /[^\d.]/g : /[^\d]/g, "");
  const i = t.indexOf(".");
  return (i < 0 ? t : t.slice(0, i + 1) + t.slice(i + 1).replace(/\./g, "")).slice(0, 8);
};

const n = (s: string) => {
  const v = Number(s);
  return s.trim() && Number.isFinite(v) ? v : 0;
};
const fmt = (v: number, d = 2) => v.toLocaleString("ko-KR", { minimumFractionDigits: d, maximumFractionDigits: d });

/** 성장 체력 = ((현재 - 도감 + - 이벤트 + - 길드) / (1 + (% + 단련 %) / 100) - 1렙 체력) / (레벨 - 1) */
/** 체력 단련 % 는 전사만 (다른 직업으로 바꿔도 전에 고른 값이 남아 있어 곱해지던 것, 제작자 2026-12-02 '아닌데') */
const trainOf = (f: Form, b: Build) => (b.job === "전사" ? n(f.train) : 0);

export function growthHp(f: Form, b: Build): number | null {
  const base = b.base;
  const lv = n(f.level);
  const hp = n(f.hp);
  if (lv < 2 || hp <= 0) return null;
  const mult = 1 + (n(f.pct) + trainOf(f, b)) / 100;
  return ((hp - n(f.dex) - n(f.ev) - guildHp(f.guild)) / mult - base) / (lv - 1);
}

/** 등급: 축복 값 이상이면 축복, 아니면 저주 ~ 이상 중 가장 가까운 것 (같으면 높은 쪽) */
function gradeOf(v: number, g: Build["grade"]): number {
  if (v >= g[4]) return 4;
  let best = 0;
  for (let i = 1; i < 4; i++) if (Math.abs(v - g[i]) <= Math.abs(v - g[best])) best = i;
  return best;
}

export function HpCalcPage({ me }: { me: Me }) {
  const [f, setF] = useState<Form>(() => load(me));
  useEffect(() => {
    try {
      localStorage.setItem(storeKey(me.id), JSON.stringify(f));
    } catch {
      /* 저장 못 해도 계산은 그대로 */
    }
  }, [f, me.id]);
  const b = BUILDS.find((x) => x.key === f.build) ?? BUILDS[1];
  const set = (k: keyof Form, v: string) => setF((p) => ({ ...p, [k]: v }));
  const v = growthHp(f, b);
  const ok = v !== null && Number.isFinite(v) && v > 0 && v < 100;
  const gi = ok ? gradeOf(v!, b.grade) : -1;
  // 막대: 저주 - 1 ~ 축복 + 1 사이에서 지금 값 자리
  const lo = b.grade[0] - 1;
  const hi = b.grade[4] + 1;
  const at = (x: number) => Math.max(0, Math.min(100, ((x - lo) / (hi - lo)) * 100));
  const lv = n(f.level);
  const mult = 1 + (n(f.pct) + trainOf(f, b)) / 100;
  // 평균 성장 체력과 견준 지금 체력 차이 (레벨이 오른 만큼, 도감 % 까지 곱해서)
  const vsAvg = ok && lv > 1 ? (v! - b.grade[2]) * (lv - 1) * mult : 0;
  return (
    <>
      <TopBar title="피축캘 계산기" />
      <div className="hpc">
        <section className="enh-card hpc-card">
          <div className="mk-sub hpc-jobs" role="tablist">
            {JOBS.map((j) => (
              <button
                key={j}
                type="button"
                role="tab"
                aria-selected={b.job === j}
                className={"sub-tab" + (b.job === j ? " sub-tab-on" : "")}
                onClick={() => {
                  if (j !== b.job) set("build", BUILDS.find((x) => x.job === j && x.main)!.key);
                }}
              >
                {j}
              </button>
            ))}
          </div>
          <div className="hpc-builds">
            {BUILDS.filter((x) => x.job === b.job).map((x) => (
              <button key={x.key} type="button" className={"hpc-build" + (x.key === b.key ? " hpc-build-on" : "")} onClick={() => set("build", x.key)}>
                <b>{x.name}</b>
                <small>{x.stat}</small>
                <small>1렙 {x.base}</small>
              </button>
            ))}
          </div>
          <div className="hpc-fields">
            {FIELDS.map((fd) => (
              <label key={fd.k} className={"hpc-field" + (fd.hint ? " hpc-field-wide" : "")}>
                <span>{fd.label}</span>
                <input
                  inputMode={fd.dec ? "decimal" : "numeric"}
                  value={f[fd.k]}
                  placeholder={fd.hint ?? "0"}
                  onChange={(e) => set(fd.k, clean(e.target.value, fd.dec))}
                />
              </label>
            ))}
            <div className="hpc-field hpc-field-wide hpc-guild">
              <span>길드 혜택</span>
              <div className="pill-row">
                {GUILDS.map((g) => (
                  <button key={g.v} type="button" className={"pill" + (f.guild === g.v ? " pill-on" : "")} onClick={() => set("guild", g.v)}>
                    {g.lv ? `${g.name} · 체력 ${g.hp}` : g.name}
                  </button>
                ))}
              </div>
            </div>
            {b.job === "전사" && (
              <div className="hpc-field hpc-train">
                <span>체력 단련 %</span>
                <div className="pill-row">
                  {["0", "4", "6"].map((t) => (
                    <button key={t} type="button" className={"pill" + (f.train === t ? " pill-on" : "")} onClick={() => set("train", t)}>
                      {t}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
        <section className={"enh-card hpc-result" + (gi >= 0 ? ` hpc-g${gi}` : "")}>
          {ok ? (
            <>
              <div className="hpc-top">
                <div className="hpc-num">
                  <small>성장 체력</small>
                  <b>{fmt(v!)}</b>
                </div>
                <div className="hpc-grade">
                  <b>{gi === 4 ? "피축" : gi === 0 ? "피저주" : GRADES[gi]}</b>
                  <small>
                    {b.name} 평균 {b.grade[2]} · {vsAvg >= 0 ? "+" : "−"}
                    {fmt(Math.abs(vsAvg), 0)} 체력
                  </small>
                </div>
              </div>
              <div className="hpc-bar">
                {b.grade.map((g, i) => (
                  <span key={i} className={"hpc-tick" + (i === gi ? " hpc-tick-on" : "")} style={{ left: `${at(g)}%` }}>
                    <i />
                    <em>{GRADES[i]}</em>
                    <small>
                      {g}
                      {i === 4 ? "+" : ""}
                    </small>
                  </span>
                ))}
                <span className="hpc-me" style={{ left: `${at(v!)}%` }} />
              </div>
            </>
          ) : (
            <p className="hpc-empty">{n(f.hp) > 0 && n(f.level) >= 2 ? "값을 확인해 주세요" : "레벨과 현재 체력을 적어 주세요"}</p>
          )}
        </section>
        <Formula f={f} b={b} ok={ok} />
      </div>
    </>
  );
}

const n2 = (v: number) => fmt(v, 2);

/** 접는 칸: 계산식과 지금 값을 넣은 단계 (제작자 2026-12-02 '계산식 참조할 수 있게 접이식으로 설명과 식, 보기 쉽게') */
function Formula({ f, b, ok }: { f: Form; b: Build; ok: boolean }) {
  const [open, setOpen] = useState(false);
  const lv = n(f.level);
  const hp = n(f.hp);
  const plus = n(f.dex) + n(f.ev) + guildHp(f.guild);
  const pct = n(f.pct) + trainOf(f, b);
  const mult = 1 + pct / 100;
  const a = hp - plus;
  const c = a / mult;
  const d = c - b.base;
  const steps: [string, string][] = ok
    ? [
        ["더하기 값 빼기", `${hp} − ${n(f.dex)} − ${n(f.ev)} − ${guildHp(f.guild)} = ${n2(a)}`],
        ["% 나누기", `${n2(a)} ÷ ${mult.toFixed(4).replace(/0+$/, "").replace(/\.$/, "")} = ${n2(c)}`],
        ["1레벨 체력 빼기", `${n2(c)} − ${b.base} = ${n2(d)}`],
        ["레벨업 횟수로 나누기", `${n2(d)} ÷ ${lv - 1} = ${n2(d / (lv - 1))}`],
      ]
    : [];
  return (
    <section className="enh-card hpc-formula">
      <button type="button" className="hpc-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>계산식</span>
        <i className={open ? "hpc-fold-on" : ""}>▾</i>
      </button>
      {open && (
        <div className="hpc-fbody">
          <div className="hpc-eq">
            <b>성장 체력 =</b>
            <span className="hpc-frac">
              <span>
                ( 현재 체력 − 도감 체력 + − 이벤트 도감 + − 길드 혜택 ) ÷ ( 1 + 도감 체력 % ÷ 100 ) − 1레벨 체력
              </span>
              <span>레벨 − 1</span>
            </span>
          </div>
          <ul className="hpc-notes">
            <li>현재 체력은 장비·보석·펫·코스튬·버프를 모두 뺀 값</li>
            <li>도감 체력 % 는 1레벨 체력과 레벨업 체력 모두에 곱해지고, 도감 체력 +·길드 혜택은 % 를 받지 않는다</li>
            <li>길드 혜택 체력: 1군(길드 Lv.9) 30 · 2군(Lv.6) 25</li>
            {b.job === "전사" && <li>전사 체력 단련 % 는 도감 체력 % 에 더한다</li>}
            <li>1레벨 체력: {b.name} {b.base} ({b.stat})</li>
          </ul>
          {ok && (
            <ol className="hpc-steps">
              {steps.map(([k, v]) => (
                <li key={k}>
                  <span>{k}</span>
                  <b>{v}</b>
                </li>
              ))}
            </ol>
          )}
          <p className="hpc-src">카페 iOS 성장 체력 계산기 (26.09.22)</p>
        </div>
      )}
    </section>
  );
}
