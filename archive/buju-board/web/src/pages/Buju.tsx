// 부주의뢰함 (#/buju, 서버 server/buju.ts, 제작자 2026-12-16): 캐릭터를 대신 키워 줄 부주러 구하기.
// 위 단추 의뢰 · 부주러 · 내 의뢰. 의뢰를 올리면 부주러가 한마디·희망 단가로 지원하고, 의뢰한 사람이 '맡기기'를 누르면 진행 중이 되며
// 그 둘만의 부주일지(#/bujubook/<의뢰>, pages/Diary.tsx 그대로)가 생긴다. 게임 비밀번호·계정 정보 칸은 두지 않는다.
// 부주일지 목록(#/bujubook)도 이 파일 (BujuBooksPage).
import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { JOBS, JOB_NAME, api, errorText } from "../auth";
import type { Job, Me } from "../auth";
import { useAsync } from "../data";
import { KakaoButton, Nick } from "../kakao";
import { ago } from "../market";
import { go, useEntryState } from "../router";
import { Loading, NewTag, NewsDot, ThingDot, TopBar } from "../ui";
import { markThingSeen, thingNew, thingSince, useNews } from "../news";
import { useBackClose } from "../backClose";
import { STATUS_NAME, TIME_CHIPS, actBuju, fetchBooks, fetchBuju, goalText, nowText, priceText } from "../buju";
import type { BujuBook, BujuData, BujuReq, BujuWorker, PriceKind } from "../buju";
import "./buju.css";

type Tab = "req" | "worker" | "mine";
type Filter = "open" | "doing" | "done";
const TABS: { key: Tab; label: string }[] = [
  { key: "req", label: "의뢰" },
  { key: "worker", label: "부주러" },
  { key: "mine", label: "내 의뢰" },
];
const FILTERS: { key: Filter; label: string }[] = [
  { key: "open", label: "모집 중" },
  { key: "doing", label: "진행 중" },
  { key: "done", label: "완료" },
];
const statusClass = (s: BujuReq["status"]) => (s === "open" ? "rq-status-open" : s === "doing" ? "rq-status-accepted" : "rq-status-done");
const onlyNum = (v: string, max = 9) => v.replace(/\D/g, "").slice(0, max);
const onlyDec = (v: string) => v.replace(/[^\d.]/g, "").slice(0, 7);

/** 단가 고르기: 1%당 · 시간당 · 협의 와 원 */
function PriceField({ kind, setKind, price, setPrice, label = "단가", none = "협의" }: { kind: PriceKind; setKind: (k: PriceKind) => void; price: string; setPrice: (v: string) => void; label?: string; none?: string }) {
  return (
    <div className="mk-field">
      <span>{label}</span>
      <div className="pill-row bj-kinds">
        {(["pct", "hour", "deal"] as PriceKind[]).map((k) => (
          <button key={k} type="button" className={"pill" + (kind === k ? " pill-on" : "")} onClick={() => setKind(k)}>
            {k === "pct" ? "1%당" : k === "hour" ? "시간당" : none}
          </button>
        ))}
      </div>
      {kind !== "deal" && (
        <div className="bj-inline">
          <input className="mk-input" inputMode="numeric" value={price ? Number(price).toLocaleString("ko-KR") : ""} onChange={(e) => setPrice(onlyNum(e.target.value, 8))} placeholder={kind === "pct" ? "1000" : "7500"} aria-label="단가" />
          <em>원 / {kind === "pct" ? "1%" : "1시간"}</em>
        </div>
      )}
    </div>
  );
}

/** 의뢰 올리기 */
function BujuForm({ me, onDone }: { me: Me; onDone: () => void }) {
  // 내 캐릭터만 (같이 쓰는 캐릭터는 고르지 않는다: 누가 누구 캐릭터에 들어가는지가 드러나지 않게)
  const mine = (me.characters ?? []).length ? me.characters! : [{ id: me.id, job: me.job ?? null, level: me.level ?? null }];
  const [pick, setPick] = useState<string>(mine[0]?.id ?? "");
  const direct = pick === "";
  const [name, setName] = useState("");
  const [job, setJob] = useState<Job | null>(null);
  const [lv, setLv] = useState("");
  const [exp, setExp] = useState("");
  const [goalLv, setGoalLv] = useState("");
  const [goalExp, setGoalExp] = useState("");
  const [hours, setHours] = useState("");
  const [place, setPlace] = useState("");
  const [goal, setGoal] = useState("");
  const [chips, setChips] = useState<string[]>([]);
  const [timeText, setTimeText] = useState("");
  const [kind, setKind] = useState<PriceKind>("pct");
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const chosen = mine.find((c) => c.id === pick);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await actCreate({
        charMine: !direct,
        charName: direct ? name.trim() : pick,
        ...(direct ? { job, level: lv ? Number(lv) : null, exp: exp ? Number(exp) : null } : {}),
        goalLv: goalLv ? Number(goalLv) : null,
        goalExp: goalExp ? Number(goalExp) : null,
        hours: hours ? Number(hours) : null,
        place: place.trim() || null,
        goal: goal.trim() || null,
        times: [...chips, timeText.trim()].filter(Boolean).join(" · ") || null,
        priceKind: kind,
        price: kind === "deal" ? null : Number(price) || null,
        note: note.trim() || null,
      });
      onDone();
    } catch (x) {
      setError(errorText(x));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="panel mk-form bj-form" onSubmit={submit}>
      <div className="mk-field">
        <span>캐릭터</span>
        <div className="mk-chips">
          {mine.map((c) => (
            <button key={c.id} type="button" className={"pill" + (pick === c.id ? " pill-on" : "")} onClick={() => setPick(c.id)}>
              {c.id}
            </button>
          ))}
          <button type="button" className={"pill" + (direct ? " pill-on" : "")} onClick={() => setPick("")}>
            직접 입력
          </button>
        </div>
        {!direct && chosen && (
          <small className="bj-hint">
            {[chosen.job ? JOB_NAME[chosen.job] : "", chosen.level ? `Lv.${chosen.level}` : ""].filter(Boolean).join(" · ") || "직업·레벨은 설정에서"}
          </small>
        )}
        {direct && (
          <>
            <input className="mk-input" value={name} onChange={(e) => setName(e.target.value.replace(/\s/g, "").slice(0, 12))} placeholder="캐릭터 닉네임" aria-label="캐릭터 닉네임" />
            <div className="pill-row bj-jobs">
              {JOBS.map((j) => (
                <button key={j} type="button" className={"pill" + (job === j ? " pill-on" : "")} onClick={() => setJob(j)}>
                  {JOB_NAME[j]}
                </button>
              ))}
            </div>
            <div className="bj-inline">
              <em>Lv</em>
              <input className="mk-input bj-lv" inputMode="numeric" value={lv} onChange={(e) => setLv(onlyNum(e.target.value, 2))} aria-label="레벨" />
              <em>경험치</em>
              <input className="mk-input" inputMode="decimal" value={exp} onChange={(e) => setExp(onlyDec(e.target.value))} placeholder="0" aria-label="경험치 %" />
              <em>%</em>
            </div>
          </>
        )}
      </div>
      <div className="mk-field">
        <span>목표 (하나 이상)</span>
        <div className="bj-inline">
          <em>Lv</em>
          <input className="mk-input bj-lv" inputMode="numeric" value={goalLv} onChange={(e) => setGoalLv(onlyNum(e.target.value, 2))} aria-label="목표 레벨" />
          <em>경험치</em>
          <input className="mk-input" inputMode="decimal" value={goalExp} onChange={(e) => setGoalExp(onlyDec(e.target.value))} placeholder="0" aria-label="목표 경험치 %" />
          <em>%까지</em>
        </div>
        <div className="bj-inline">
          <input className="mk-input bj-lv" inputMode="decimal" value={hours} onChange={(e) => setHours(onlyDec(e.target.value))} aria-label="시간" />
          <em>시간</em>
          <input className="mk-input" value={place} onChange={(e) => setPlace(e.target.value.slice(0, 30))} placeholder="사냥터" aria-label="사냥터" />
        </div>
        <input className="mk-input" value={goal} onChange={(e) => setGoal(e.target.value.slice(0, 80))} placeholder="자유롭게 (예: 퀘스트까지, 도감 재료)" aria-label="목표 글" />
      </div>
      <div className="mk-field">
        <span>시간대</span>
        <div className="mk-chips">
          {TIME_CHIPS.map((t) => (
            <button key={t} type="button" className={"pill" + (chips.includes(t) ? " pill-on" : "")} onClick={() => setChips((c) => (c.includes(t) ? c.filter((x) => x !== t) : [...c, t]))}>
              {t}
            </button>
          ))}
        </div>
        <input className="mk-input" value={timeText} onChange={(e) => setTimeText(e.target.value.slice(0, 30))} placeholder="예: 밤 10시 ~ 새벽 2시" aria-label="시간대 글" />
      </div>
      <PriceField kind={kind} setKind={setKind} price={price} setPrice={setPrice} />
      <label className="mk-field">
        <span>메모 (안 적어도 돼요)</span>
        <textarea className="mk-input rq-detail" value={note} onChange={(e) => setNote(e.target.value.slice(0, 200))} placeholder="예: 물약은 제가 채워 둘게요" />
      </label>
      {error && <p className="form-error">{error}</p>}
      <button className="btn" disabled={busy}>
        {busy ? "올리는 중…" : "의뢰 올리기"}
      </button>
    </form>
  );
}
const actCreate = (body: Record<string, unknown>) => api<{ id: number }>("/api/buju", "POST", body);

/** 두 번 눌러야 하는 단추 (맡기기, 완료, 삭제) */
function Sure({ label, sure, busy, onGo, danger }: { label: string; sure: string; busy: boolean; onGo: () => void; danger?: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(t);
  }, [armed]);
  return (
    <button type="button" className={"pill" + (armed ? (danger ? " pill-danger" : " pill-on") : "")} disabled={busy} onClick={() => (armed ? (setArmed(false), onGo()) : setArmed(true))}>
      {armed ? sure : label}
    </button>
  );
}

/** 펼친 의뢰: 자세히, 지원한 사람, 할 일 */
function ReqDetail({ data, r, dev, onChange }: { data: BujuData; r: BujuReq; dev: boolean; onChange: () => void }) {
  const ids = data.ids;
  const asker = ids.includes(r.user);
  const worker = !!r.worker && ids.includes(r.worker);
  const myOffer = r.offers.find((o) => ids.includes(o.user));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState(myOffer?.note ?? "");
  const [kind, setKind] = useState<PriceKind>(myOffer?.priceKind ?? "deal");
  const [price, setPrice] = useState(myOffer?.price ? String(myOffer.price) : "");
  const [review, setReview] = useState(r.review ?? "");
  const [since] = useState(() => thingSince(`buju:${r.id}`));
  useEffect(() => {
    markThingSeen(`buju:${r.id}`);
  }, [r.id, r.offers.length, r.status]);
  const act = async (a: string, body: Record<string, unknown> = {}) => {
    setBusy(true);
    setError("");
    try {
      await actBuju(r.id, a, body);
      onChange();
    } catch (x) {
      setError(errorText(x));
      onChange();
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      await api(`/api/buju/${r.id}`, "DELETE");
      onChange();
    } catch (x) {
      setError(errorText(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mk-detail bj-detail">
      <dl className="bj-facts">
        <dt>캐릭터</dt>
        <dd>
          {r.char} {[r.job ? JOB_NAME[r.job] : "", nowText(r)].filter(Boolean).join(" · ")}
          {r.charAccount && <i className="bj-tag">앱 계정 있음</i>}
        </dd>
        <dt>목표</dt>
        <dd>{goalText(r) || "-"}</dd>
        <dt>시간대</dt>
        <dd>{r.times || "-"}</dd>
        <dt>단가</dt>
        <dd>{priceText(r.priceKind, r.price)}</dd>
        {r.note && (
          <>
            <dt>메모</dt>
            <dd>{r.note}</dd>
          </>
        )}
        {r.worker && (
          <>
            <dt>부주러</dt>
            <dd>
              <Nick name={r.worker} /> <KakaoButton name={r.worker} mine={worker} />
            </dd>
          </>
        )}
        {r.review && (
          <>
            <dt>후기</dt>
            <dd>“{r.review}”</dd>
          </>
        )}
      </dl>
      <p className="mk-meta">
        {ago(r.createdAt)} 의뢰{r.offers.length > 0 && ` · 지원 ${r.offers.length}명`}
      </p>
      {r.offers.length > 0 && r.status === "open" && (
        <ul className="rq-offers">
          {r.offers.map((o) => (
            <li key={o.id} className="rq-offer bj-offer">
              <NewTag on={o.at > since && !ids.includes(o.user)} />
              <Nick name={o.user} /> <KakaoButton name={o.user} mine={ids.includes(o.user)} />
              {o.note && <span className="rq-offer-note">“{o.note}”</span>}
              {o.priceKind && o.price ? <span className="bj-offer-price">희망 {priceText(o.priceKind, o.price)}</span> : null}
              <small>{ago(o.at)}</small>
              {asker && <Sure label="맡기기" sure="맡기기 확인" busy={busy} onGo={() => void act("pick", { user: o.user })} />}
              {ids.includes(o.user) && (
                <button type="button" className="pill rq-offer-btn" disabled={busy} onClick={() => void act("withdraw")}>
                  지원 취소
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!asker && r.status === "open" && (
        <form
          className="bj-apply"
          onSubmit={(e) => {
            e.preventDefault();
            void act("offer", { note: note.trim() || null, priceKind: kind === "deal" ? null : kind, price: kind === "deal" ? null : Number(price) || null });
          }}
        >
          <input className="mk-input" value={note} onChange={(e) => setNote(e.target.value.slice(0, 80))} placeholder="한마디 (예: 밤마다 3시간 가능해요)" aria-label="한마디" />
          <PriceField kind={kind} setKind={setKind} price={price} setPrice={setPrice} label="희망 단가" none="의뢰대로" />
          <button className="btn" disabled={busy}>
            {myOffer ? "지원 고치기" : "지원하기"}
          </button>
        </form>
      )}
      {(asker || worker || dev) && r.worker && r.status !== "open" && (
        <a className="btn bj-book" href={`#/bujubook/${r.id}`}>
          부주일지 열기
        </a>
      )}
      {asker && r.status === "done" && (
        <form
          className="bj-apply"
          onSubmit={(e) => {
            e.preventDefault();
            void act("review", { text: review.trim() });
          }}
        >
          <input className="mk-input" value={review} onChange={(e) => setReview(e.target.value.slice(0, 80))} placeholder="후기 한 줄" aria-label="후기" />
          <button className="pill" disabled={busy}>
            후기 저장
          </button>
        </form>
      )}
      <div className="mk-actions">
        {asker && r.status === "doing" && <Sure label="완료" sure="완료 확인" busy={busy} onGo={() => void act("done")} />}
        {asker && r.status === "open" && (
          <button type="button" className="pill" disabled={busy} onClick={() => void act("close")}>
            내리기
          </button>
        )}
        {asker && r.status === "closed" && (
          <button type="button" className="pill" disabled={busy} onClick={() => void act("reopen")}>
            다시 모집
          </button>
        )}
        {(asker || data.mod) && (r.status === "open" || r.status === "closed") && <Sure label={asker ? "삭제" : "삭제 (관리)"} sure="삭제 확인" busy={busy} danger onGo={() => void remove()} />}
      </div>
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}

/** 의뢰 한 줄 */
function ReqRow({ data, r, open, onOpen, dev, onChange }: { data: BujuData; r: BujuReq; open: boolean; onOpen: () => void; dev: boolean; onChange: () => void }) {
  return (
    <li className={"mk-item" + (open ? " mk-open" : "") + (r.status === "done" || r.status === "closed" ? " mk-done" : "")}>
      <button className="mk-row" onClick={onOpen}>
        <span className={"rq-status " + statusClass(r.status)}>{STATUS_NAME[r.status]}</span>
        <span className="mk-name">
          <b>
            {r.char} <small className="bj-sub">{[r.job ? JOB_NAME[r.job] : "", nowText(r)].filter(Boolean).join(" ")}</small>
            <ThingDot k={`buju:${r.id}`} />
          </b>
          <small>
            {goalText(r) || "목표 협의"} · {priceText(r.priceKind, r.price)}
          </small>
        </span>
        <span className="mk-price">
          <small>
            <Nick name={r.user} /> <KakaoButton name={r.user} nested />
          </small>
          <small>{r.worker ? `→ ${r.worker}` : r.offers.length ? `지원 ${r.offers.length}` : ago(r.createdAt)}</small>
        </span>
      </button>
      {open && <ReqDetail data={data} r={r} dev={dev} onChange={onChange} />}
    </li>
  );
}

/** 부주러 등록 (지금 캐릭터로) */
function WorkerForm({ me, mine, onDone }: { me: Me; mine?: BujuWorker; onDone: () => void }) {
  const [jobs, setJobs] = useState<Job[]>(mine?.jobs ?? (me.job ? [me.job] : []));
  const [times, setTimes] = useState(mine?.times ?? "");
  const [kind, setKind] = useState<PriceKind>(mine?.priceKind ?? "pct");
  const [price, setPrice] = useState(mine?.price ? String(mine.price) : "");
  const [note, setNote] = useState(mine?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (del = false) => {
    setBusy(true);
    setError("");
    try {
      if (del) await api("/api/buju/worker", "DELETE");
      else await api("/api/buju/worker", "PUT", { jobs, times: times.trim() || null, priceKind: kind, price: kind === "deal" ? null : Number(price) || null, note: note.trim() || null });
      onDone();
    } catch (x) {
      setError(errorText(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="panel mk-form bj-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="mk-field">
        <span>할 수 있는 직업</span>
        <div className="pill-row bj-jobs">
          {JOBS.map((j) => (
            <button key={j} type="button" className={"pill" + (jobs.includes(j) ? " pill-on" : "")} onClick={() => setJobs((x) => (x.includes(j) ? x.filter((y) => y !== j) : [...x, j]))}>
              {JOB_NAME[j]}
            </button>
          ))}
        </div>
      </div>
      <label className="mk-field">
        <span>가능한 시간</span>
        <input className="mk-input" value={times} onChange={(e) => setTimes(e.target.value.slice(0, 60))} placeholder="예: 평일 밤 10시 ~ 2시" />
      </label>
      <PriceField kind={kind} setKind={setKind} price={price} setPrice={setPrice} label="기본 단가" />
      <label className="mk-field">
        <span>한마디</span>
        <input className="mk-input" value={note} onChange={(e) => setNote(e.target.value.slice(0, 200))} placeholder="예: 헌그 위주로 해요" />
      </label>
      {error && <p className="form-error">{error}</p>}
      <div className="mk-actions">
        <button className="btn" disabled={busy}>
          {mine ? "등록 고치기" : "부주러 등록"}
        </button>
        {mine && <Sure label="등록 빼기" sure="빼기 확인" busy={busy} danger onGo={() => void save(true)} />}
      </div>
    </form>
  );
}

function WorkerList({ data }: { data: BujuData }) {
  if (!data.workers.length) return <div className="empty">등록한 부주러가 아직 없어요.</div>;
  return (
    <ul className="mk-list">
      {data.workers.map((w) => (
        <li key={w.user} className="mk-item bj-worker">
          <div className="bj-worker-head">
            <b>
              <Nick name={w.user} />
            </b>
            <KakaoButton name={w.user} mine={data.ids.includes(w.user)} />
            <small>{w.jobs.map((j) => JOB_NAME[j]).join(" · ")}</small>
            <span className="bj-done">완료 {w.done}</span>
          </div>
          <small className="bj-worker-line">{[w.times, priceText(w.priceKind, w.price)].filter(Boolean).join(" · ")}</small>
          {w.note && <small className="bj-worker-line">“{w.note}”</small>}
          {w.reviews.map((x) => (
            <small key={x.at} className="bj-review">
              후기 “{x.text}”
            </small>
          ))}
        </li>
      ))}
    </ul>
  );
}

export function BujuPage({ me, query }: { me: Me; query: URLSearchParams }) {
  const [reload, setReload] = useState(0);
  const { data: got, error } = useAsync(useCallback(() => fetchBuju(), [reload]), "buju");
  const [data, setData] = useState<BujuData | null>(null);
  useEffect(() => {
    if (got) setData(got);
  }, [got]);
  useNews();
  const [tab, setTab] = useEntryState<Tab>("buju.tab", "req");
  const [filter, setFilter] = useEntryState<Filter>("buju.filter", "open");
  const [writing, setWriting] = useState(false);
  const [open, setOpen] = useEntryState<number | null>("buju.open", null);
  const [editWorker, setEditWorker] = useState(false);
  useBackClose(writing, () => setWriting(false));
  const dev = me.role === "developer";
  // 알림으로 들어오면 (#/buju?id=) 그 의뢰를 펼친다
  const wanted = Number(query.get("id")) || null;
  useEffect(() => {
    if (!wanted || !data) return;
    const r = data.reqs.find((x) => x.id === wanted);
    if (!r) return;
    const mine = data.ids.includes(r.user) || (!!r.worker && data.ids.includes(r.worker));
    setTab(mine ? "mine" : "req");
    if (r.status === "open" || r.status === "doing" || r.status === "done") setFilter(r.status);
    setOpen(r.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, !!data]);
  const refresh = () => setReload((n) => n + 1);
  if (!data)
    return (
      <>
        <TopBar title="부주의뢰함" />
        <Loading error={error} />
      </>
    );
  const ids = data.ids;
  const inFilter = (r: BujuReq, f: Filter) => (f === "done" ? r.status === "done" : r.status === f);
  const mineReqs = data.reqs.filter((r) => ids.includes(r.user) || (!!r.worker && ids.includes(r.worker)) || r.offers.some((o) => ids.includes(o.user)));
  const newIn = (list: BujuReq[]) => list.reduce((n, r) => n + thingNew(`buju:${r.id}`), 0);
  const myWorker = data.workers.find((w) => ids.includes(w.user));
  const rows = (list: BujuReq[]) =>
    list.length === 0 ? (
      <div className="empty">없어요.</div>
    ) : (
      <ul className="mk-list">
        {list.map((r) => (
          <ReqRow key={r.id} data={data} r={r} dev={dev} open={open === r.id} onOpen={() => setOpen(open === r.id ? null : r.id)} onChange={refresh} />
        ))}
      </ul>
    );
  return (
    <>
      <TopBar title="부주의뢰함" />
      <div className="pill-row bj-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} className={"pill" + (tab === t.key ? " pill-on" : "")} onClick={() => setTab(t.key)}>
            {t.label}
            {t.key === "req" && <NewsDot n={newIn(data.reqs.filter((r) => !mineReqs.includes(r)))} />}
            {t.key === "mine" && <NewsDot n={newIn(mineReqs)} />}
          </button>
        ))}
      </div>
      {tab === "req" && (
        <>
          <button className={"bj-new" + (writing ? " bj-new-on" : "")} onClick={() => setWriting((w) => !w)}>
            {writing ? "닫기" : "+ 부주 의뢰하기"}
          </button>
          {writing && (
            <BujuForm
              me={me}
              onDone={() => {
                setWriting(false);
                setTab("mine");
                refresh();
              }}
            />
          )}
          <div className="sub-tabs">
            {FILTERS.map((f) => (
              <button key={f.key} className={"sub-tab" + (filter === f.key ? " sub-tab-on" : "")} onClick={() => setFilter(f.key)}>
                {f.label} <small>{data.reqs.filter((r) => inFilter(r, f.key)).length}</small>
                <NewsDot n={newIn(data.reqs.filter((r) => inFilter(r, f.key) && !mineReqs.includes(r)))} />
              </button>
            ))}
          </div>
          {rows(data.reqs.filter((r) => inFilter(r, filter)))}
        </>
      )}
      {tab === "worker" && (
        <>
          {myWorker && !editWorker ? (
            <div className="panel bj-me">
              <span>
                <b>부주러로 등록했어요</b>
                <small>{[myWorker.jobs.map((j) => JOB_NAME[j]).join(" · "), priceText(myWorker.priceKind, myWorker.price)].join(" · ")}</small>
              </span>
              <button className="pill" onClick={() => setEditWorker(true)}>
                고치기
              </button>
            </div>
          ) : (
            <WorkerForm
              me={me}
              mine={myWorker}
              onDone={() => {
                setEditWorker(false);
                refresh();
              }}
            />
          )}
          <WorkerList data={data} />
        </>
      )}
      {tab === "mine" && rows(mineReqs)}
    </>
  );
}

/** 부주일지 목록 (#/bujubook): 비공개 일지(보는 사람만) 맨 위, 그 아래 성사된 의뢰마다. 하나뿐이면 바로 그 일지로 */
export function BujuBooksPage({ me }: { me: Me }) {
  const { data: books, error } = useAsync(useCallback(() => fetchBooks(), []), "bujubooks");
  const dev = me.role === "developer";
  useEffect(() => {
    if (books && books.length === 1 && !me.diary && !dev) go(`#/bujubook/${books[0].id}`, true);
  }, [books, me.diary, dev]);
  const partner = (b: BujuBook) => (b.side === "asker" ? b.worker : b.side === "worker" ? b.asker : `${b.asker} → ${b.worker}`);
  return (
    <>
      <TopBar title="부주일지" />
      {!books ? (
        <Loading error={error} />
      ) : (
        <ul className="mk-list bj-books">
          {me.diary && (
            <li className="mk-item" data-notap>
              <a className="mk-row" href="#/diary">
                <span className="mk-name">
                  <b>{me.diary}</b>
                </span>
              </a>
            </li>
          )}
          {books.map((b) => (
            <li key={b.id} className={"mk-item" + (b.status === "done" ? " mk-done" : "")}>
              <a className="mk-row" href={`#/bujubook/${b.id}`}>
                <span className={"rq-status " + (b.status === "doing" ? "rq-status-accepted" : "rq-status-done")}>{b.status === "doing" ? "진행 중" : "완료"}</span>
                <span className="mk-name">
                  <b>{b.char}</b>
                  <small>{partner(b)}</small>
                </span>
                <span className="mk-price">
                  <b>{b.openWon.toLocaleString("ko-KR")}원</b>
                  <small>정산 전 {b.openRuns}개</small>
                </span>
              </a>
            </li>
          ))}
          {!books.length && !me.diary && <div className="empty">아직 부주일지가 없어요. 부주의뢰함에서 의뢰가 성사되면 생겨요.</div>}
        </ul>
      )}
    </>
  );
}
