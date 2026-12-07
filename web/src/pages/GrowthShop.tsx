import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { JOB_NAME, avatarUrl, errorText } from "../auth";
import type { Me } from "../auth";
import { LevelEditor } from "./LevelEditor";
import {
  PrizeSheet,
  RaceBoard,
  RaceCard,
  TargetsTab,
  RecordsTab,
  goldText,
} from "./GrowthRace";
import { JobEmblem } from "../emblems";
import { HeroHalo } from "../heroHalo";
import { GrowthChart } from "./GrowthChart";
import { bookPic, useAsync, useBook } from "../data";
import { KakaoButton, Nick } from "../kakao";
import { ago } from "../market";
import { useEntryState } from "../router";
import {
  SAMPLE_HISTORY,
  SAMPLE_WALLET,
  STATUS_NAME,
  actOrder,
  addGcItem,
  adjustCoin,
  buyItem,
  nextGoal,
  pctText,
  stepOf,
  curveRows,
  deleteGcItem,
  editGcItem,
  fetchGcoin,
  itemIcon,
  itemLabel,
  coinOfGold,
  itemInfo,
  giftSeen,
  isSpecial,
  itemPic,
  itemPicBlank,
  needsBadge,
  packOf,
  qtyOf,
  saveGcSettings,
  sampleRace,
} from "../gcoin";
import type {
  GcCurve,
  GcData,
  Grp,
  GcRace,
  GcRaceEntry,
  GcItem,
  GcOrder,
  GcRankEntry,
  GcWallet,
} from "../gcoin";
import { FitLine, Loading, NewTag, NewsDot, TopBar } from "../ui";
import { useBackClose } from "../backClose";
import { refreshNews } from "../news";

type Tab = "status" | "shop" | "mine" | "staff";
/** 담당자 메뉴 안의 칸 */
type Staff = "orders" | "items" | "targets" | "members" | "coins" | "records";
const MEDAL = ["🥇", "🥈", "🥉"];

/** 바뀐 숫자가 톡 튄다 (처음 그릴 때는 안 튐) */
function PopNum({ n, className = "" }: { n: number; className?: string }) {
  const first = useRef(true);
  const [k, setK] = useState(0);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setK((x) => x + 1);
  }, [n]);
  return (
    <b key={k} className={className + (k ? " gc-pop" : "")}>
      {n.toLocaleString("ko-KR")}
    </b>
  );
}

/** 성장코인 그림 (도트 동전) */
const Coin = ({ big = false }: { big?: boolean }) => (
  <i className={"gc-coin" + (big ? " gc-coin-big" : "")} aria-hidden="true" />
);

/** 맨 위 지갑 (한 칸에 촘촘히): 왼쪽 가진 코인, 오른쪽 지금 레벨 막대와 다 채우면 받을 코인, 끝에 작은 '코인표' 단추.
 * 번 것·쓴 것 줄과 연속·첫 달성 칩은 뺐다 (제작자 2026-11-09 '성장 보너스 이거는 뭐고 불꽃 모양은 또 뭐야': 자세한 것은 내 코인의 기록표에) */
function WalletCard({
  w,
  curve,
  sample,
  race,
  me,
  onMe,
  onSaved,
}: {
  w: GcWallet;
  curve: GcCurve[];
  sample: boolean;
  /** 시범운영(레벨 코인 끔): 주간 목표 판과 내 줄 */
  race?: { race: GcRace; mine: GcRaceEntry | null } | null;
  me: Me;
  onMe?: (p: Partial<Me>) => void;
  onSaved: () => void;
}) {
  const g = race ? null : nextGoal(w, curve);
  const [table, setTable] = useState(false);
  const [edit, setEdit] = useState(false);
  // 카드에는 내 코인과 다음 이정표만 (제작자 2026-11-09 '레벨업하면 몇이 오른다, 경험치 몇 퍼 올리면 코인 몇 개, 이 정도만',
  // '지금 2% 만 더 올리면 코인 얼마 얻어요, 다음 이정표로 안내'). 성장·보너스·사용 합계는 기록표에
  return (
    <div className={"gc-wallet" + (sample ? " gc-sample" : "")}>
      <div className="gc-wallet-main">
        <Coin big />
        <span className="gc-wallet-num">
          <PopNum n={w.balance} />
          {sample && <i className="sample-tag">예시</i>}
        </span>
        <button className="gc-table-btn" onClick={() => setTable(true)}>
          {race ? "보상표" : "코인표"}
        </button>
      </div>
      {/* 시범운영: 성장 카드 = 주간 목표 달성률 (제작자 2026-11-09 '상점의 성장 카드는 달성률이 나오게', '성장 반영 버튼, 길드 랭킹에도 연동') */}
      {race && (
        <RaceCard
          entry={race.mine}
          race={race.race}
          editing={edit}
          onEdit={() => setEdit((x) => !x)}
        />
      )}
      {edit && me.job && me.guild && (
        <LevelEditor
          me={me}
          onMe={onMe}
          onSaved={onSaved}
          onClose={() => setEdit(false)}
        />
      )}
      {/* 경험치 막대 위 이정표 (제작자 2026-11-09 '텍스트 말고 퍼센트마다 수직 막대나 이정표를 가시적으로, 최소 10퍼로 너무 많지 않게'):
          코인이 들어오는 칸마다 세로 표시와 그 칸의 코인, 지난 것은 금색, 다음 것은 깜박 */}
      {g && (
        <div className="gc-ms">
          <span className="gc-ms-lv">
            Lv.{g.level}
            <small>{Math.floor(g.pct * 10) / 10}%</small>
          </span>
          <span className="gc-ms-bar">
            <i style={{ transform: `scaleX(${g.pct / 100})` }} />
            {g.marks.map((m) => (
              <span
                key={m.at}
                className={"gc-ms-mark gc-ms-" + m.state}
                style={{ left: `${m.at}%` }}
              >
                {/* 글자는 다음 이정표에만 (다 달면 320px 에서 겹친다) */}
                {m.state === "next" && (
                  <em>
                    <Coin />+{m.coin}
                  </em>
                )}
              </span>
            ))}
          </span>
          <span className="gc-ms-lv gc-ms-to">Lv.{g.level + 1}</span>
        </div>
      )}
      {table &&
        (race ? (
          <PrizeSheet race={race.race} onClose={() => setTable(false)} />
        ) : (
          <CoinTable
            curve={curve}
            top={w.top}
            onClose={() => setTable(false)}
          />
        ))}
    </div>
  );
}

/** 레벨업 코인표 창: 지갑의 '코인표' 단추로 연다 (폰 뒤로 가기·바깥 누르기로 닫힘) */
/** '2.5% 마다 1' (레벨 코인을 나눈 칸) */
function stepText(c: number) {
  const st = stepOf(c);
  return st.pct >= 100 ? "레벨업 때" : `${pctText(st.pct)}마다 ${st.coin}`;
}

function CoinTable({
  curve,
  top,
  onClose,
}: {
  curve: GcCurve[];
  top: number | null;
  onClose: () => void;
}) {
  useBackClose(true, onClose);
  const rows = curveRows(curve);
  const myNext = top !== null ? top + 1 : null;
  const max = Math.max(1, ...rows.map((x) => x.coin));
  return createPortal(
    <div className="gc-sheet-back" onClick={onClose}>
      <div
        className="gc-curve gc-sheet"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
      >
        <p className="gc-week-head">
          <b>레벨업 코인표</b>
          <button
            className="pill gc-mini gc-sheet-x"
            onClick={onClose}
            aria-label="닫기"
          >
            ✕
          </button>
        </p>
        <ul>
          {rows.map((r) => {
            const me = myNext !== null && myNext >= r.from && myNext <= r.to;
            return (
              <li key={r.from} className={me ? "gc-curve-me" : ""}>
                <span>
                  {r.from === r.to ? `Lv.${r.from}` : `Lv.${r.from}~${r.to}`}
                </span>
                <span className="gc-curve-bar">
                  <i
                    style={{
                      transform: `scaleX(${Math.min(1, r.coin / max)})`,
                    }}
                  />
                </span>
                <b>
                  <Coin />
                  {r.coin}
                </b>
                <small className="gc-curve-step">{stepText(r.coin)}</small>
              </li>
            );
          })}
        </ul>
      </div>
    </div>,
    document.body,
  );
}

/** 순위 표시: 1~3위 메달, 그 뒤는 숫자 */
const rankMark = (i: number) => MEDAL[i] ?? String(i + 1);

/** 한 주가 시작한 때 '11/5(목) 10:00' */
function weekText(ms: number): string {
  const d = new Date(ms + 9 * 3600_000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${"일월화수목금토"[d.getUTCDay()]}) ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/**
 * 성장 현황 칸 (첫 칸, 제작자 2026-11-09 '상점에 랭킹을 나타내야 되나, 상점 누르자마자 첫 메뉴로 2군 성장 현황, 총 5위까지 추가 보상'):
 * 이번 주에 레벨·경험치로 성장코인을 번 2군 길드원 순서. 1~5위 자리는 비어도 늘 보이고 보너스 코인이 붙는다
 */
function StatusTab({ data, me }: { data: GcData; me: string }) {
  // 길드 랭킹의 성장 랭킹과 같은 모양 (제작자 2026-11-09 '이번 주 2군 성장 랭킹은 코인 획득이 많은 순서대로, 우리 길드 랭킹 디자인을 따오면 될 듯'):
  // 1위는 성장왕 카드(후광, 캐릭터 사진), 2위부터 한 줄씩, 1~5위는 보너스 코인. 닉네임을 누르면 레벨·경험치 그래프
  const list = data.week.top;
  const [openId, setOpenId] = useState<string | null>(null);
  const toggle = (id: string) => setOpenId(openId === id ? null : id);
  const [first, ...rest] = list;
  const mine = list.findIndex((e) => e.id === me);
  const lv = (e: GcRankEntry) =>
    `${JOB_NAME[e.job]} · Lv.${e.fromLevel}${e.level !== e.fromLevel ? ` → ${e.level}` : ""}`;
  const bonus = (i: number) =>
    data.rank[i] ? (
      <small className="gc-st-bonus">
        보너스 <Coin />
        {data.rank[i]}
      </small>
    ) : null;
  return (
    <div className="gc-st">
      <p className="growth-note">
        {weekText(data.week.start)} ~{" "}
        {weekText(data.week.start + 7 * 86_400_000)}
      </p>
      {!first ? (
        <div className="empty">이번 주 아직 코인을 번 사람이 없어요</div>
      ) : (
        <>
          <div className="growth-hero">
            <span className="growth-crown">👑 이번 주 2군 성장왕</span>
            <span className="growth-hero-face">
              <HeroHalo />
              <span className="gh-who">
                <Face e={first} size={96} />
              </span>
            </span>
            <button
              className="growth-hero-name gc-st-nick"
              onClick={() => toggle(first.id)}
            >
              <Nick name={first.id} />
            </button>
            <span className="growth-hero-sub">{lv(first)}</span>
            <span className="growth-hero-value gc-st-value">
              <Coin big />+{first.coins}
            </span>
            {bonus(0)}
          </div>
          {openId === first.id && <GrowthChart id={first.id} />}
          {rest.length > 0 && (
            <ol className="growth-list">
              {rest.map((e, i) => (
                <Fragment key={e.id}>
                  <li
                    className={
                      "growth-row" +
                      (e.id === me ? " growth-mine" : "") +
                      (i < 2 ? ` gc-st-podium gc-st-podium-${i + 2}` : "")
                    }
                  >
                    <span className={"growth-rank growth-rank-" + (i + 2)}>
                      {i + 2}
                    </span>
                    <span className="growth-row-face">
                      <Face e={e} size={40} />
                    </span>
                    <span className="growth-row-name">
                      <button
                        className="growth-nick gc-st-nick"
                        onClick={() => toggle(e.id)}
                      >
                        <Nick name={e.id} />
                      </button>
                      <small>{lv(e)}</small>
                    </span>
                    <span className="growth-row-value gc-st-value">
                      <span>
                        <Coin />+{e.coins}
                      </span>
                      {bonus(i + 1)}
                    </span>
                  </li>
                  {openId === e.id && (
                    <li className="rank-chart">
                      <GrowthChart id={e.id} />
                    </li>
                  )}
                </Fragment>
              ))}
            </ol>
          )}
        </>
      )}
      {mine >= 0 && (
        <p className="growth-me">
          내 이번 주: {mine + 1}등 +{list[mine].coins}코인
        </p>
      )}
    </div>
  );
}

/** 캐릭터 사진이 있으면 사진, 없으면 직업 엠블럼 (길드 랭킹 Face 와 같다) */
function Face({ e, size }: { e: GcRankEntry; size: number }) {
  return e.avatar ? (
    <img
      className="growth-face"
      src={avatarUrl(e.id, e.avatar)}
      alt=""
      style={{ maxWidth: size, maxHeight: size }}
      draggable={false}
    />
  ) : (
    <JobEmblem job={e.job} level={e.level} size={size} />
  );
}

/** 상점 칸: 물건마다 한 줄, 그 안에 묶음(10개·20개·50개)이 줄을 꽉 채워 나란히. 고르면 아래에 개수와 신청 */
function ShopTab({
  data,
  wallet,
  member,
  onDone,
}: {
  data: GcData;
  wallet: GcWallet | null;
  member: boolean;
  onDone: (msg: string) => void;
}) {
  const [picked, setPicked] = useState<GcItem | null>(null);
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useBackClose(picked !== null, () => setPicked(null));
  const balance = wallet?.balance ?? 0;
  const total = picked ? picked.price * qty : 0;
  // 한 주(월 0시 ~ 일 24시) 상한 (사나운 멧돼지 인형 30개, 제작자 2026-11-10): 남은 낱개 안에서만 묶음을 더한다
  const capOf = (it: GcItem) => {
    const k = it.name.replace(/\s/g, "");
    const cap = data.caps?.[k];
    return cap === undefined ? null : { cap, left: Math.max(0, cap - (data.weekBought?.[k] ?? 0)) };
  };
  const pickedCap = picked ? capOf(picked) : null;
  const stockOf = (it: GcItem) => (it.stock === null || it.stock === undefined ? null : it.stock);
  const maxQty = Math.min(
    picked && pickedCap ? Math.min(20, Math.floor(pickedCap.left / qtyOf(picked.unit))) : 20,
    picked && stockOf(picked) !== null ? (stockOf(picked) as number) : 20,
  );
  const groups = new Map<string, GcItem[]>();
  for (const it of data.items.filter((i) => i.active && i.price > 0))
    groups.set(it.name, [...(groups.get(it.name) ?? []), it]);
  for (const list of groups.values())
    list.sort((a, b) => qtyOf(a.unit) - qtyOf(b.unit));
  const all = [...groups.values()].flat();
  // 1군 스페셜(영웅 코스튬, 단 1개씩)은 맨 위 따로
  const special = data.grp === 1 ? all.filter((it) => isSpecial(it.name)) : [];
  const regular = all.filter((it) => !special.includes(it));

  async function buy() {
    if (!picked) return;
    if (!member) {
      setError(data.grp === 1 ? "1군 본캐만 신청할 수 있어요" : "2군 전용이에요");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await buyItem(data.grp, picked.id, qty);
      setPicked(null);
      setQty(1);
      onDone(`${itemLabel({ ...picked, qty })} 신청했어요`);
    } catch (x) {
      setError(errorText(x));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {!groups.size ? (
        <div className="empty">아직 파는 물건이 없어요</div>
      ) : (
        <>
        {special.length > 0 && (
          <section className="gc-sp-sec">
            <h3 className="gc-sp-head">
              <span className="gc-sp-head-star" aria-hidden>✦</span>
              <span className="gc-sp-head-text">SPECIAL</span>
              <small>영웅 코스튬 · 단 하나씩</small>
              <span className="gc-sp-head-star" aria-hidden>✦</span>
            </h3>
            <ul className="gc-sp-list">
              {special.map((it) => {
                const st = stockOf(it);
                const short = !!wallet && balance < it.price;
                return (
                  <li key={it.id}>
                    <button
                      className={
                        "gc-good gc-sp" +
                        (picked?.id === it.id ? " gc-picked" : "") +
                        (short ? " gc-short" : "") +
                        (st === 0 ? " gc-soldout" : "")
                      }
                      onClick={() => {
                        setPicked(picked?.id === it.id ? null : it);
                        setQty(1);
                        setError("");
                      }}
                    >
                      <span className="gc-sp-ring" aria-hidden />
                      <span className="gc-sp-body" aria-hidden />
                      <span className="gc-sp-shine" aria-hidden />
                      {[0, 1, 2, 3].map((k) => (
                        <i key={k} className={`gc-sp-spark gc-sp-spark-${k}`} aria-hidden />
                      ))}
                      <span className="gc-sp-badge">SPECIAL</span>
                      <span className={"gc-sp-stock" + (st === 0 ? " gc-stock-out" : "")}>
                        {st === 0 ? "품절" : st === 1 || st === null ? "단 1개" : `${st}개`}
                      </span>
                      <span className="gc-sp-pic">
                        <Pic name={it.name} />
                      </span>
                      <FitLine className="gc-good-name" text={it.name} wrap={false} />
                      <b className="gc-good-price">
                        <Coin />
                        {it.price}
                      </b>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {regular.length > 0 && (
        <ul className="gc-goods">
          {regular.map((it) => {
            const short = !!wallet && balance < it.price;
            const c = capOf(it);
            const st = stockOf(it);
            const per = qtyOf(it.unit);
            return (
              <li key={it.id}>
                <button
                  className={
                    "gc-good" +
                    (picked?.id === it.id ? " gc-picked" : "") +
                    (short ? " gc-short" : "") +
                    (st === 0 ? " gc-soldout" : "")
                  }
                  onClick={() => {
                    setPicked(picked?.id === it.id ? null : it);
                    setQty(1);
                    setError("");
                  }}
                >
                  {c && (
                    <span className="gc-cap-tag">
                      주간 {wallet ? `${Math.ceil((c.cap - c.left) / per)}/` : ""}
                      {Math.floor(c.cap / per)}
                    </span>
                  )}
                  {st !== null && (
                    <span className={"gc-stock-tag" + (st === 0 ? " gc-stock-out" : "")}>
                      {st === 0 ? "품절" : `재고 ${st}`}
                    </span>
                  )}
                  <Pic name={it.name} count={per} />
                  <FitLine
                    className="gc-good-name"
                    text={it.name}
                    wrap={false}
                  />
                  <b className="gc-good-price">
                    <Coin />
                    {it.price}
                    <small>{qtyOf(it.unit)}개</small>
                  </b>
                </button>
              </li>
            );
          })}
        </ul>
        )}
        </>
      )}
      {picked && (
        <div className="gc-buy">
          <ItemInfo it={picked} />
          <span className="gc-step">
            <button
              className="pill"
              disabled={qty <= 1}
              onClick={() => setQty((q) => Math.max(1, q - 1))}
              aria-label="한 묶음 빼기"
            >
              −
            </button>
            <span>
              <PopNum n={qtyOf(picked.unit) * qty} />개
            </span>
            <button
              className="pill"
              disabled={qty >= maxQty}
              onClick={() => setQty((q) => Math.min(maxQty, q + 1))}
              aria-label="한 묶음 더"
            >
              +
            </button>
          </span>
          <button
            className={
              "pill gc-buy-btn" +
              (wallet && (total > balance || maxQty < 1) ? " gc-over" : "") +
              (member ? "" : " gc-locked")
            }
            disabled={busy || (!!wallet && (total > balance || maxQty < 1))}
            onClick={buy}
          >
            <Coin />
            <PopNum n={total} />
            &nbsp;{busy ? "…" : stockOf(picked) === 0 ? "품절" : wallet && maxQty < 1 ? "한도 끝" : wallet && total > balance ? "부족" : "신청"}
          </button>
          {pickedCap && (
            <small className="gc-cap">
              이번주 구매한도 ({Math.ceil((pickedCap.cap - pickedCap.left) / qtyOf(picked.unit))}/{Math.floor(pickedCap.cap / qtyOf(picked.unit))})
            </small>
          )}
          {error && <p className="form-error">{error}</p>}
        </div>
      )}
    </>
  );
}

/** 내 코인 칸: 기록표 (들어오고 나간 것). 레벨업 코인표는 지갑의 '코인표' 단추로 */
function MineTab({
  w,
  history,
  sample,
  onChanged,
  levelCoins,
}: {
  levelCoins: boolean;
  w: GcWallet | null;
  history: GcData["history"];
  sample: boolean;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [view, setView] = useEntryState<"all" | "grow" | "prize" | "spent">("gc.hist", "all");
  const show = (k: "grow" | "prize" | "spent") => view === "all" || view === k;
  async function cancel(o: GcOrder) {
    if (sample) return setError("예시예요");
    setBusy(true);
    setError("");
    try {
      await actOrder(o.id, "cancel");
      onChanged();
    } catch (x) {
      setError(errorText(x));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {/* 신청·코인 획득 기록 (제작자 2026-11-09 '사용 기록 코인 획득 기록 이런 거는 기록표라고 따로 헤더를 달아 줘') */}
      <div className="gc-log">
        <p className="gc-week-head">
          <b>기록표</b>
        </p>
        {/* 코인 합계는 카드가 아니라 기록표에 (제작자 2026-11-09 '성장으로 얼마, 소모 얼마 이런 거 그냥 기록에 다 정리') */}
        {/* 한 줄을 꽉 채운 단추: 전체(지금 코인)가 맨 앞, 누르면 그 기록만 (제작자 2026-11-10 '상금 사용 지금 버튼이 행에 꽉 차게, 각각 누르면 각각에 맞는 거, 전체 버튼 맨 앞') */}
        {w && (
          <div className="gc-sum" style={{ gridTemplateColumns: `repeat(${levelCoins ? 4 : 3}, minmax(0, 1fr))` }}>
            <button className={"gc-sum-total" + (view === "all" ? " gc-sum-on" : "")} aria-pressed={view === "all"} onClick={() => setView("all")}>
              <small>전체</small>
              <b>
                <Coin />
                {w.balance}
              </b>
            </button>
            {levelCoins && (
              <button className={view === "grow" ? "gc-sum-on" : ""} aria-pressed={view === "grow"} onClick={() => setView("grow")}>
                <small>성장</small>
                <b className="gc-plus">+{w.earned}</b>
              </button>
            )}
            <button className={view === "prize" ? "gc-sum-on" : ""} aria-pressed={view === "prize"} onClick={() => setView("prize")}>
              <small>{levelCoins ? "보너스" : "상금"}</small>
              <b className="gc-plus">+{w.milestone + w.bonus + w.adjust}</b>
            </button>
            <button className={view === "spent" ? "gc-sum-on" : ""} aria-pressed={view === "spent"} onClick={() => setView("spent")}>
              <small>사용</small>
              <b className="gc-minus">−{w.spent}</b>
            </button>
          </div>
        )}
        <ul className="gc-hist">
          {show("spent") && history.orders.map((o) => (
            <li key={"o" + o.id} className={"gc-hist-row gc-hist-" + o.status}>
              <Pic name={o.name} small count={qtyOf(o.unit)} />
              <span className="gc-hist-main">
                {itemLabel(o)}
                <small>
                  {STATUS_NAME[o.status]} · {ago(o.at)}
                  {o.note && ` · “${o.note}”`}
                </small>
              </span>
              <span
                className={
                  "gc-delta" +
                  (o.status === "reject" || o.status === "cancel"
                    ? " gc-void"
                    : " gc-minus")
                }
              >
                −{o.price * o.qty}
              </span>
              {o.status === "pending" && (
                <button
                  className="pill gc-mini"
                  disabled={busy}
                  onClick={() => cancel(o)}
                >
                  취소
                </button>
              )}
            </li>
          ))}
          {show("prize") && history.ledger.map((l, i) => (
            <li key={"l" + i} className="gc-hist-row">
              <span className="gc-hist-icon">
                {l.kind === "rank" ? "🏆" : l.kind === "streak" ? "🔥" : "✏️"}
              </span>
              <span className="gc-hist-main">
                {l.note ?? (l.kind === "rank" ? "순위 보너스" : "조정")}
                <small>{ago(l.at)}</small>
              </span>
              <span
                className={
                  "gc-delta " + (l.delta >= 0 ? "gc-plus" : "gc-minus")
                }
              >
                {l.delta >= 0 ? `+${l.delta}` : l.delta}
              </span>
            </li>
          ))}
          {show(levelCoins ? "prize" : "grow") && history.milestones.map((m) => (
            <li key={"m" + m.level} className="gc-hist-row gc-hist-ms">
              <span className="gc-hist-icon">🎉</span>
              <span className="gc-hist-main">{m.name} · 첫 달성 보너스</span>
              <span className="gc-delta gc-plus">+{m.coin}</span>
            </li>
          ))}
          {show("grow") && history.levels.map((l) => (
            <li key={"v" + l.level + (l.pct ?? "")} className="gc-hist-row">
              <span className="gc-hist-icon">
                {l.pct === null ? "⬆️" : "📈"}
              </span>
              <span className="gc-hist-main">
                {l.pct === null
                  ? `Lv.${l.level} 달성`
                  : `Lv.${l.level} 경험치 ${l.pct}% 까지`}
              </span>
              <span className="gc-delta gc-plus">+{l.coin}</span>
            </li>
          ))}
          {!(show("spent") && history.orders.length) &&
            !(show("prize") && history.ledger.length) &&
            !(show("grow") && history.levels.length) &&
            !(show(levelCoins ? "prize" : "grow") && history.milestones.length) && (
              <li className="gc-hist-empty">아직 없어요</li>
            )}
        </ul>
      </div>
      {error && <p className="form-error">{error}</p>}
    </>
  );
}

/** '11/11 21:30' (처리 기록: 언제 건넸는지) */
function dayTime(ms: number): string {
  const d = new Date(ms + 9 * 3_600_000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/** 신청 칸 (담당자: 유어아너·길드마스터·앱개발자): 게임 안에서 준 뒤 지급 완료, 아니면 반려 */
function OrdersTab({
  admin,
  onChanged,
}: {
  admin: NonNullable<GcData["admin"]>;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [rejecting, setRejecting] = useState<number | null>(null);
  const [note, setNote] = useState("");
  // 지급 완료·되돌리기는 두 번 눌러야 (잘못 눌러 신청한 사람에게 '지급 완료' 알림이 가지 않게)
  const [sure, setSure] = useState<string | null>(null);
  const [shown, setShown] = useState(20);
  async function act(o: GcOrder, action: "done" | "reject" | "reopen") {
    if ((action === "done" || action === "reopen") && sure !== `${action}:${o.id}`) {
      setSure(`${action}:${o.id}`);
      return;
    }
    setSure(null);
    setBusy(true);
    setError("");
    try {
      await actOrder(
        o.id,
        action,
        action === "reject" ? note.trim() || null : undefined,
      );
      setRejecting(null);
      setNote("");
      onChanged();
    } catch (x) {
      setError(errorText(x));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {error && <p className="form-error">{error}</p>}
      {!admin.pending.length ? (
        <div className="empty">기다리는 신청이 없어요</div>
      ) : (
        <ul className="gc-hist">
          {admin.pending.map((o) => (
            <li key={o.id} className="gc-hist-row gc-order">
              <Pic name={o.name} small count={qtyOf(o.unit)} />
              <span className="gc-hist-main">
                <span>
                  {/* 기다리는 신청마다 'N' (배지가 줄까지 따라간다, 처리하면 사라진다) */}
                  <NewTag on />
                  <Nick name={o.user} /> <KakaoButton name={o.user} /> · {itemLabel(o)}
                </span>
                <small>
                  <Coin />
                  {o.price * o.qty} · {ago(o.at)}
                </small>
              </span>
              <span className="gc-order-act">
                {rejecting === o.id ? (
                  <>
                    <input
                      className="mk-input"
                      value={note}
                      onChange={(e) => setNote(e.target.value.slice(0, 60))}
                      placeholder="반려 의견"
                    />
                    <button
                      className="pill pill-danger gc-mini"
                      disabled={busy}
                      onClick={() => act(o, "reject")}
                    >
                      반려 확인
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className={"pill gc-mini gc-done-btn" + (sure === `done:${o.id}` ? " gc-sure" : "")}
                      disabled={busy}
                      onClick={() => act(o, "done")}
                    >
                      {sure === `done:${o.id}` ? "지급 확인" : "지급 완료"}
                    </button>
                    <button
                      className="pill gc-mini"
                      disabled={busy}
                      onClick={() => setRejecting(o.id)}
                    >
                      반려
                    </button>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {admin.recent.length > 0 && (
        <>
          <p className="gc-sub">처리 기록</p>
          <ul className="gc-hist">
            {admin.recent.slice(0, shown).map((o) => (
              <li key={o.id} className={"gc-hist-row gc-hist-" + o.status}>
                <Pic name={o.name} small count={qtyOf(o.unit)} />
                <span className="gc-hist-main">
                  <span>
                    <Nick name={o.user} /> · {itemLabel(o)}
                  </span>
                  <small>
                    {STATUS_NAME[o.status]}
                    {o.doneBy && o.doneBy !== o.user && (
                      <>
                        {" · "}
                        <Nick name={o.doneBy} />
                      </>
                    )}{" "}
                    · {dayTime(o.doneAt ?? o.at)}
                    {o.note && ` · “${o.note}”`}
                  </small>
                </span>
                <span
                  className={
                    "gc-delta" +
                    (o.status === "done" ? " gc-minus" : " gc-void")
                  }
                >
                  −{o.price * o.qty}
                </span>
                {o.status === "done" && o.doneAt && Date.now() - o.doneAt < 86_400_000 && (
                  <button
                    className={"pill gc-mini" + (sure === `reopen:${o.id}` ? " gc-sure" : "")}
                    disabled={busy}
                    onClick={() => act(o, "reopen")}
                  >
                    {sure === `reopen:${o.id}` ? "되돌리기 확인" : "되돌리기"}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {admin.recent.length > shown && (
            <button className="pill gc-more" onClick={() => setShown((n) => n + 20)}>
              더 보기
            </button>
          )}
        </>
      )}
    </>
  );
}

/** 현황 칸 (담당자): 그 군 사람(본캐와 그 판에 목표가 있는 사람)의 코인, 눌러서 손으로 더하거나 빼기 (1군은 사유를 적으면 받은 사람에게 알림·배지·팝업) */
function MembersTab({
  grp,
  admin,
  onChanged,
}: {
  grp: Grp;
  admin: NonNullable<GcData["admin"]>;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [delta, setDelta] = useState("");
  const [note, setNote] = useState("");
  const [sign, setSign] = useState<1 | -1>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(id: string) {
    setBusy(true);
    setError("");
    try {
      await adjustCoin(grp, id, sign * (Number(delta) || 0), note.trim());
      setDelta("");
      setNote("");
      onChanged();
    } catch (x) {
      setError(errorText(x));
    } finally {
      setBusy(false);
    }
  }
  // 그 군 사람만 (서버가 군마다 따로 준다)
  const members = admin.members;
  const total = members.reduce((s, m) => s + m.balance, 0);
  return (
    <>
      <p className="gc-note">
        {grp}군 {members.length}명 · 남은 코인 합{" "}
        {total.toLocaleString("ko-KR")}
      </p>
      <ul className="gc-hist">
        {members.map((m) => (
          <li
            key={m.id}
            className={"gc-member" + (open === m.id ? " gc-member-open" : "")}
          >
            <button
              className="gc-hist-row gc-member-row"
              onClick={() => setOpen(open === m.id ? null : m.id)}
            >
              <span className="gc-hist-main">
                <Nick name={m.id} />
                <small>
                  Lv.{m.base}
                  {m.top !== m.base ? ` → ${m.top}` : ""}
                </small>
              </span>
              <span className="gc-balance">
                <Coin />
                {m.balance}
              </span>
            </button>
            {open === m.id && (
              <div className="gc-member-detail">
                <p className="gc-note">
                  레벨업 +{m.earned}
                  {m.milestone > 0 && ` · 첫 달성 +${m.milestone}`} · 보너스 +
                  {m.bonus} · 조정 {m.adjust >= 0 ? `+${m.adjust}` : m.adjust} ·
                  사용 −{m.spent}
                </p>
                <div className="gc-adjust">
                  <span className="mk-unit">
                    <button
                      className={sign === 1 ? "mk-unit-on" : ""}
                      onClick={() => setSign(1)}
                    >
                      더하기
                    </button>
                    <button
                      className={sign === -1 ? "mk-unit-on" : ""}
                      onClick={() => setSign(-1)}
                    >
                      빼기
                    </button>
                  </span>
                  <input
                    className="mk-input"
                    inputMode="numeric"
                    value={delta}
                    onChange={(e) =>
                      setDelta(e.target.value.replace(/\D/g, "").slice(0, 5))
                    }
                    placeholder="코인"
                  />
                  <input
                    className="mk-input"
                    value={note}
                    onChange={(e) => setNote(e.target.value.slice(0, 60))}
                    placeholder={grp === 1 ? "사유" : "메모"}
                  />
                  <button
                    className="pill gc-mini"
                    disabled={busy || !Number(delta) || !note.trim()}
                    onClick={() => save(m.id)}
                  >
                    저장
                  </button>
                </div>
                {error && <p className="form-error">{error}</p>}
              </div>
            )}
          </li>
        ))}
        {!members.length && (
          <li className="gc-hist-empty">{grp}군 길드원이 아직 없어요</li>
        )}
      </ul>
    </>
  );
}

/** 담당자 > 코인표: 레벨업 코인표, 주간 순위 보너스 */
function CoinsTab({
  data,
  onChanged,
}: {
  data: GcData;
  onChanged: (msg: string) => void;
}) {
  const [rows, setRows] = useState(() =>
    [...data.curve]
      .sort((a, b) => a.minLevel - b.minLevel)
      .map((r) => ({ lv: String(r.minLevel), coin: String(r.coin) })),
  );
  const [rank, setRank] = useState(() => data.rank.map(String));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError("");
    try {
      await fn();
      onChanged(done);
    } catch (x) {
      setError(errorText(x));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {error && <p className="form-error">{error}</p>}
      {data.levelCoins && (
        <div className="panel gc-set">
          <p className="gc-week-head">
            <b>레벨업 코인</b>
          </p>
          {rows.map((r, i) => (
            <div className="gc-set-row" key={i}>
              <span>Lv.</span>
              <input
                className="mk-input"
                inputMode="numeric"
                value={r.lv}
                onChange={(e) =>
                  setRows((rs) =>
                    rs.map((x, j) =>
                      j === i ? { ...x, lv: digits(e.target.value, 2) } : x,
                    ),
                  )
                }
              />
              <span>부터</span>
              <input
                className="mk-input"
                inputMode="numeric"
                value={r.coin}
                onChange={(e) =>
                  setRows((rs) =>
                    rs.map((x, j) =>
                      j === i ? { ...x, coin: digits(e.target.value, 5) } : x,
                    ),
                  )
                }
              />
              <span>코인</span>
              <button
                className="pill gc-mini"
                onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                aria-label="이 줄 빼기"
              >
                ✕
              </button>
              <span className="gc-set-gold">{goldText(Number(r.coin))}</span>
            </div>
          ))}
          <div className="gc-set-actions">
            <button
              className="pill gc-mini"
              onClick={() => setRows((rs) => [...rs, { lv: "", coin: "" }])}
            >
              ＋ 줄
            </button>
            <button
              className="pill gc-mini gc-done-btn"
              disabled={busy}
              onClick={() =>
                run(
                  () =>
                    saveGcSettings({
                      levels: rows.map((r) => ({
                        minLevel: Number(r.lv),
                        coin: Number(r.coin),
                      })),
                    }),
                  "저장했어요",
                )
              }
            >
              저장
            </button>
          </div>
        </div>
      )}
      <div className="panel gc-set">
        <p className="gc-week-head">
          <b>
            {data.levelCoins ? "주간 1~5위 보너스" : "주간 목표 달성 1~5위 상금"}
          </b>
        </p>
        {rank.map((v, i) => (
          <div className="gc-set-row" key={i}>
            <span className="gc-st-rank">{rankMark(i)}</span>
            <input
              className="mk-input"
              inputMode="numeric"
              value={v}
              onChange={(e) =>
                setRank((rs) =>
                  rs.map((x, j) => (j === i ? digits(e.target.value, 5) : x)),
                )
              }
              aria-label={`${i + 1}위 상금`}
            />
            <span>코인</span>
            <span className="gc-set-gold">{goldText(Number(v))}</span>
          </div>
        ))}
        <div className="gc-set-actions">
          <button
            className="pill gc-mini gc-done-btn"
            disabled={busy}
            onClick={() =>
              run(
                () => saveGcSettings({ g: data.grp, rank: rank.map(Number) }),
                "저장했어요",
              )
            }
          >
            저장
          </button>
        </div>
      </div>
    </>
  );
}

const digits = (v: string, max: number) => v.replace(/\D/g, "").slice(0, max);

/** 물건 그림: 게임 거래소 칸 그림, 없으면 그림 글자.
 * count 를 주면 칸 오른쪽 아래 개수 표에 그 수를 쓴다 (숫자를 지운 그림 위에, 제작자 2026-12-07 '지급하는 아이템 숫자로') */
function Pic({ name, small, count }: { name: string; small?: boolean; count?: number }) {
  // 거래소 칸 그림이 없으면 게임 도감 그림 (1군 교환템 코스튬: 꿈의형태 · 펌프퀸 …)
  const book = useBook();
  const bp = bookPic(book, name);
  const cls = "gc-pic" + (small ? " gc-pic-s" : "");
  const blank = count ? itemPicBlank(name) : null;
  if (blank && count) {
    return (
      <span className={cls + " gc-pic-n"}>
        <img src={blank.src} alt="" loading="lazy" />
        <b
          className={"gc-pic-cnt" + (count >= 100 ? " gc-pic-cnt-3" : "")}
          style={{ left: `${blank.x}%`, top: `${blank.y}%` }}
        >
          {count}
        </b>
      </span>
    );
  }
  const src = itemPic(name) ?? (bp ? `/${bp.src}` : null);
  if (src && count && needsBadge(name)) {
    return (
      <span className={cls + " gc-pic-n"}>
        <img src={src} alt="" loading="lazy" />
        <b className={"gc-pic-cnt gc-pic-pill" + (count >= 100 ? " gc-pic-cnt-3" : "")}>{count}</b>
      </span>
    );
  }
  return src ? (
    <img className={cls} src={src} alt="" loading="lazy" />
  ) : (
    <span className={cls + " gc-pic-emoji"}>{itemIcon(name)}</span>
  );
}

/** 물건을 누르면 보이는 정보창 (게임 정보창처럼: 이름, 쿨타임은 파란 글씨, 옵션 한 줄씩) */
function ItemInfo({ it }: { it: GcItem }) {
  const lines = itemInfo(it.name);
  return (
    <div className="gc-info">
      <Pic name={it.name} count={qtyOf(it.unit)} />
      <div className="gc-info-text">
        {isSpecial(it.name) && <span className="gc-info-sp">SPECIAL · 단 하나뿐인 영웅 코스튬</span>}
        <b className="gc-info-name">{it.name}</b>
        {lines.map((l, i) => (
          <span
            key={i}
            className={
              /^(쿨타임|요구 레벨)/.test(l) ? "gc-info-cool" : "gc-info-line"
            }
          >
            {l}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * 담당자 > 물건 (제작자 2026-11-09 '템 뭐뭐를 골드 얼마의 가치인지, 50개에 얼마 20개에 얼마' -> '천 단위로 적게 하지 말고 그냥 원 단위로'):
 * 물건 이름마다 묶음(개수)과 골드 가치(원 단위 그대로)를 적는다. 코인은 1,000골드 = 1코인으로 반올림 (`coinOfGold`).
 * 골드 값을 아직 안 적은 묶음(0)은 상점에 안 보인다 (제작자 2026-11-09 '골드 값어치는 관리자가 쓸 거야, 그에 따라 몇 코인인지 네가 계산'). 옵션은 상점에서 누르면 보인다
 */
function ItemsTab({
  data,
  onChanged,
}: {
  data: GcData;
  onChanged: (msg: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [nName, setNName] = useState("");
  const [nQty, setNQty] = useState("");
  const [nGold, setNGold] = useState("");
  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError("");
    try {
      await fn();
      onChanged(done);
    } catch (x) {
      setError(errorText(x));
    } finally {
      setBusy(false);
    }
  }
  const groups = new Map<string, GcItem[]>();
  for (const it of data.items)
    groups.set(it.name, [...(groups.get(it.name) ?? []), it]);
  for (const list of groups.values())
    list.sort((a, b) => qtyOf(a.unit) - qtyOf(b.unit));
  return (
    <>
      {error && <p className="form-error">{error}</p>}
      {[...groups.entries()].map(([name, list]) => (
        <ItemGroup
          key={name}
          name={name}
          list={list}
          cap={data.caps?.[name.replace(/\s/g, "")] ?? 0}
          grp={data.grp}
          busy={busy}
          run={run}
        />
      ))}
      <div className="panel gc-item-new">
        <p className="gc-week-head">
          <b>새 물건</b>
        </p>
        <div className="gc-bundle">
          <input
            className="mk-input gc-in-name"
            value={nName}
            onChange={(e) => setNName(e.target.value.slice(0, 20))}
            placeholder="이름"
          />
          <input
            className="mk-input"
            inputMode="numeric"
            value={nQty}
            onChange={(e) => setNQty(digits(e.target.value, 4))}
            placeholder="개수"
          />
          <span>개</span>
          <input
            className="mk-input"
            inputMode="numeric"
            value={nGold}
            onChange={(e) => setNGold(digits(e.target.value, 9))}
            placeholder="골드"
          />
          <button
            className="pill gc-mini gc-done-btn"
            disabled={busy || !nName.trim() || !Number(nQty) || !Number(nGold)}
            onClick={() =>
              run(async () => {
                await addGcItem({
                ...(data.grp === 1 ? { g: 1 as Grp } : {}),
                  name: nName.trim(),
                  unit: `${Number(nQty)}개`,
                  gold: Number(nGold),
                });
                setNName("");
                setNQty("");
                setNGold("");
              }, "추가했어요")
            }
          >
            추가
          </button>
        </div>
      </div>
    </>
  );
}

/** 물건 하나: 이름, 묶음마다 '20개 = 35000 골드', 묶음 더하기 */
function ItemGroup({
  name,
  list,
  cap,
  grp,
  busy,
  run,
}: {
  name: string;
  list: GcItem[];
  grp: Grp;
  /** 주간 한도 (낱개, 0 = 없음) */
  cap: number;
  busy: boolean;
  run: (fn: () => Promise<unknown>, done: string) => void;
}) {
  const [nm, setNm] = useState(name);
  // 저장한 뒤 새로 받은 값으로 맞춘다 (다시 열 때 예전 목록으로 먼저 그린다)
  useEffect(() => setNm(name), [name]);
  const [qty, setQty] = useState("");
  const [gold, setGold] = useState("");
  const cap0 = cap ? String(cap) : "";
  const [capIn, setCapIn] = useState(cap0);
  useEffect(() => setCapIn(cap0), [cap0]);
  return (
    <div className="panel gc-item">
      <div className="gc-item-head">
        <Pic name={nm} small />
        <input
          className="mk-input gc-in-name"
          value={nm}
          onChange={(e) => setNm(e.target.value.slice(0, 20))}
          aria-label="물건 이름"
        />
        {nm.trim() && nm.trim() !== name && (
          <button
            className="pill gc-mini gc-done-btn"
            disabled={busy}
            onClick={() =>
              run(
                () =>
                  Promise.all(
                    list.map((it) => editGcItem(it.id, { name: nm.trim() })),
                  ),
                "이름을 바꿨어요",
              )
            }
          >
            저장
          </button>
        )}
      </div>
      {list.map((it) => (
        <Bundle key={it.id} it={it} grp={grp} busy={busy} run={run} />
      ))}
      <div className="gc-bundle gc-cap-row">
        <span>주간 한도</span>
        <input
          className="mk-input"
          inputMode="numeric"
          value={capIn}
          onChange={(e) => setCapIn(digits(e.target.value, 5))}
          placeholder="없음"
          aria-label="주간 한도"
        />
        <span>개</span>
        {capIn !== cap0 && (
          <button
            className="pill gc-mini gc-done-btn"
            disabled={busy}
            onClick={() =>
              run(
                () => saveGcSettings({ ...(grp === 1 ? { g: grp } : {}), cap: { name, n: Number(capIn) || 0 } }),
                Number(capIn) ? `주간 한도 ${Number(capIn)}개` : "주간 한도 없음",
              )
            }
          >
            저장
          </button>
        )}
      </div>
      <div className="gc-bundle gc-bundle-add">
        <input
          className="mk-input"
          inputMode="numeric"
          value={qty}
          onChange={(e) => setQty(digits(e.target.value, 4))}
          placeholder={String(packOf(name))}
        />
        <span>개</span>
        <input
          className="mk-input"
          inputMode="numeric"
          value={gold}
          onChange={(e) => setGold(digits(e.target.value, 9))}
          placeholder="골드"
        />
        <button
          className="pill gc-mini"
          disabled={busy || !Number(qty) || !Number(gold)}
          onClick={() =>
            run(async () => {
              await addGcItem({
                ...(grp === 1 ? { g: 1 as Grp } : {}),
                name,
                unit: `${Number(qty)}개`,
                gold: Number(gold),
              });
              setQty("");
              setGold("");
            }, "묶음을 더했어요")
          }
        >
          ＋ 묶음
        </button>
      </div>
    </div>
  );
}

/** 묶음 한 줄: [20]개 [35000] 골드 (= 35코인), 판매 중지, 삭제 */
function Bundle({
  it,
  grp,
  busy,
  run,
}: {
  it: GcItem;
  /** 재고 칸은 1군만 (2군은 그대로, 제작자 2026-11-15 '2군 안의 내용은 그대로') */
  grp: Grp;
  busy: boolean;
  run: (fn: () => Promise<unknown>, done: string) => void;
}) {
  const [qty, setQty] = useState(String(qtyOf(it.unit)));
  const gold0 = it.price ? String(it.gold) : "";
  const [gold, setGold] = useState(gold0);
  const qty0 = String(qtyOf(it.unit));
  useEffect(() => setGold(gold0), [gold0]);
  useEffect(() => setQty(qty0), [qty0]);
  const [del, setDel] = useState(false);
  // 재고 (묶음 수, 비우면 한도 없음. 김다혜 2026-11-15 '갯수는 재고')
  const stock0 = it.stock === null || it.stock === undefined ? "" : String(it.stock);
  const [stock, setStock] = useState(stock0);
  useEffect(() => setStock(stock0), [stock0]);
  const dirty = qty !== String(qtyOf(it.unit)) || gold !== gold0 || stock !== stock0;
  return (
    <div
      className={
        "gc-bundle" +
        (it.active ? "" : " gc-off") +
        (it.price ? "" : " gc-need")
      }
    >
      <input
        className="mk-input"
        inputMode="numeric"
        value={qty}
        onChange={(e) => setQty(digits(e.target.value, 4))}
        aria-label="개수"
      />
      <span>개</span>
      <input
        className="mk-input"
        inputMode="numeric"
        value={gold}
        onChange={(e) => setGold(digits(e.target.value, 9))}
        placeholder="골드 값"
        aria-label="골드"
      />
      <span>골드</span>
      {grp === 1 && <span>재고</span>}
      {grp === 1 && <input
        className="mk-input gc-bundle-stock"
        inputMode="numeric"
        value={stock}
        onChange={(e) => setStock(digits(e.target.value, 5))}
        placeholder="∞"
        aria-label="재고 (묶음 수, 비우면 한도 없음)"
      />}
      <small className="gc-bundle-coin">
        {Number(gold) ? (
          <>
            <Coin />
            {coinOfGold(Number(gold))}
          </>
        ) : (
          "미정"
        )}
      </small>
      {dirty ? (
        <button
          className="pill gc-mini gc-done-btn"
          disabled={busy || !Number(qty) || !Number(gold)}
          onClick={() =>
            run(
              () =>
                editGcItem(it.id, {
                  unit: `${Number(qty)}개`,
                  gold: Number(gold),
                  ...(grp === 1 ? { stock: stock === "" ? null : Number(stock) } : {}),
                }),
              "저장했어요",
            )
          }
        >
          저장
        </button>
      ) : (
        <>
          <button
            className="pill gc-mini"
            disabled={busy}
            onClick={() =>
              run(
                () => editGcItem(it.id, { active: !it.active }),
                it.active ? "판매 중지" : "다시 판매",
              )
            }
          >
            {it.active ? "중지" : "판매"}
          </button>
          {del ? (
            <button
              className="pill pill-danger gc-mini"
              disabled={busy}
              onClick={() => run(() => deleteGcItem(it.id), "삭제했어요")}
            >
              확인
            </button>
          ) : (
            <button
              className="pill gc-mini"
              onClick={() => setDel(true)}
              aria-label="삭제"
            >
              ✕
            </button>
          )}
        </>
      )}
    </div>
  );
}

/**
 * 1군 이벤트 안내 (유어아너 공지 2026-11-15, 제작자 '안의 틀은 2군과 같되 아래 내용으로'): 성장 현황 맨 위 접힌 한 줄, 누르면 펼친다.
 * 참여자는 담당자 > 목표에서 정한 사람이라 여기 적지 않는다. 보상(1~5위)은 담당자 > 보상 값 그대로
 */
function Guide1({ prizes }: { prizes: number[] }) {
  const [open, setOpen] = useEntryState("gc.guide1", false);
  return (
    <div className={"gc-guide" + (open ? " gc-guide-open" : "")}>
      <button className="gc-guide-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <b>1군 성장 이벤트 안내</b>
        <i aria-hidden="true">{open ? "▴" : "▾"}</i>
      </button>
      {open && (
        <div className="gc-guide-body">
          <p>
            <b>참여</b>본캐만 참여할 수 있어요. 사파이어 사이트를 써야 보상을 받을 수 있어요.
          </p>
          <p>
            <b>방법</b>닉네임 옆에 정해 준 목표(레벨·경험치)까지 일주일 동안 올려 주세요. 달성하면 담당자 플톡으로 인증샷을 남겨 주세요.
          </p>
          <p>
            <b>추가 코인</b>기여도 1000 이상 + 길던 잘 가시는 분 +2 · 이노워 4번 풀참 +3 (강요 아니고 불이익 없어요)
          </p>
          <p>
            <b>보상</b>선착순 {prizes.map((c, i) => `${i + 1}등 ${c}`).join(" · ")}
          </p>
          <p>
            <b>교환</b>교환템은 바뀌거나 늘거나 품절될 수 있어요. 코인을 모아 한 번에 사도 돼요. 교환은 사이트에서만, 지급은 1~2일 걸릴 수 있어요.
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * 1군 오픈 (담당자, 제작자 2026-11-15 '담당자가 오픈 설정하기 전엔 진입 못 하게 일반 길드원은'): 담당자 메뉴 맨 위 한 줄.
 * 열기 전에는 담당자·길드마스터·앱개발자만 들어오고 홈 칸도 갈라지지 않고 2군으로만 간다
 */
function OpenBar({ open, onChanged }: { open: boolean; onChanged: (msg: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sure, setSure] = useState(false);
  async function flip() {
    if (!sure) return setSure(true);
    setBusy(true);
    setError("");
    try {
      await saveGcSettings({ g: 1, open: !open });
      setSure(false);
      onChanged(open ? "1군 성장코인샵을 닫았어요" : "1군 성장코인샵을 열었어요");
    } catch (x) {
      setError(errorText(x));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={"gc-openbar" + (open ? " gc-openbar-on" : "")}>
      <span>{open ? "오픈 · 길드원이 들어와요" : "오픈 전 · 담당자만 들어와요"}</span>
      <button className={"pill gc-mini" + (open ? "" : " gc-done-btn")} disabled={busy} onClick={flip}>
        {sure ? (open ? "닫기 확인" : "오픈 확인") : open ? "닫기" : "오픈"}
      </button>
      {error && <small className="form-error">{error}</small>}
    </div>
  );
}

/**
 * 1군: 담당자가 더 준 코인 팝업 (제작자 2026-11-15 '담당자가 코인 더 주면 받은 사람은 알림과 성장코인샵 뱃지와 들어왔을 때 한 번 팝업, 어떤 이유로 받았다고').
 * 들어올 때 한 번, 닫으면 본 것으로 (서버 gift1_seen, 다른 폰에서도 다시 안 뜬다)
 */
function GiftPopup({ gifts, onClose }: { gifts: NonNullable<GcData["gifts"]>; onClose: () => void }) {
  useBackClose(true, onClose);
  const total = gifts.reduce((s, g) => s + g.delta, 0);
  const day = (t: number) => {
    const d = new Date(t + 9 * 3_600_000);
    return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  };
  return createPortal(
    <div className="gc-sheet-back gc-gift-back" onClick={onClose}>
      <div className="gc-sheet gc-gift" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="성장코인을 받았어요">
        <span className="gc-gift-rays" aria-hidden="true" />
        <span className="gc-gift-coin" aria-hidden="true">
          <Coin />
        </span>
        <b className="gc-gift-title">성장코인을 받았어요</b>
        <b className="gc-gift-total">+{total}</b>
        <ul className="gc-gift-list">
          {gifts.map((g) => (
            <li key={g.at}>
              <span className="gc-gift-delta">+{g.delta}</span>
              <span className="gc-gift-note">{g.note}</span>
              <small>{day(g.at)}</small>
            </li>
          ))}
        </ul>
        <button className="pill gc-gift-ok" onClick={onClose}>
          확인
        </button>
      </div>
    </div>,
    document.body,
  );
}

/**
 * 2군 성장코인샵 (개발중, 제작자 2026-11-09): 2군 본캐가 레벨업할 때마다 성장코인이 쌓이고(높은 레벨일수록 많이), 주간 2군 성장 1·2·3위는 보너스.
 * 코인으로 물건을 신청하면 오피서가 게임 안에서 주고 '지급 완료'를 누른다. 지금은 앱개발자만 본다
 */
export function GrowthShopPage({
  me: meInfo,
  onMe,
  grp = 2,
}: {
  me: Me;
  onMe?: (p: Partial<Me>) => void;
  /** 1 = 1군 성장코인샵 (#/gcoin1, 따로 노는 메뉴), 2 = 2군 (#/gcoin, 예전 그대로) */
  grp?: Grp;
}) {
  const me = meInfo.id;
  const [reload, setReload] = useState(0);
  const { data, error } = useAsync(
    useCallback(() => fetchGcoin(grp), [reload, grp]),
    grp === 1 ? "gcoin1" : "gcoin",
  );
  const [cur, setCur] = useState<GcData | null>(null);
  // 알림에서 '#/gcoin?t=orders' 로 오면 담당자 > 신청
  const asked = new URLSearchParams(location.hash.split("?")[1] ?? "").get("t");
  const [tab, setTab] = useEntryState<Tab>(
    "gc.tab",
    asked === "orders"
      ? "staff"
      : asked === "mine"
        ? "mine"
        : asked === "shop"
          ? "shop"
          : "status",
  );
  const [staff, setStaff] = useEntryState<Staff>("gc.staff", "orders");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (data && data.grp === grp) setCur(data);
  }, [data, grp]);
  const refresh = useCallback(() => setReload((n) => n + 1), []);
  // 1군: 담당자가 더 준 코인 팝업 (들어올 때 한 번)
  const [giftDone, setGiftDone] = useState(false);
  const gifts = grp === 1 && !giftDone ? (cur?.gifts ?? []) : [];
  const closeGift = useCallback(() => {
    setGiftDone(true);
    void giftSeen()
      .catch(() => null)
      .then(() => refreshNews());
  }, []);

  // 1군은 담당자가 열기 전에는 길드원이 못 들어온다 (서버 403 closed)
  if (!cur && grp === 1 && error && /준비 중/.test(errorText(error)))
    return (
      <>
        <TopBar title="1군 성장코인샵" />
        <div className="empty">1군 성장코인샵은 준비 중이에요</div>
      </>
    );
  if (!cur) return <Loading error={error} />;
  // 메뉴는 모두가 보고 신청은 2군 본캐만 (제작자 2026-11-09 '이 메뉴는 모두가 봐야 하지만 2군만 상점 등 구매 버튼이 활성화, 1군이 누르면 2군 전용이라고 안내').
  // 2군이 아닌 운영진은 화면을 보려고 예시 지갑을, 그 밖의 사람은 지갑과 내 코인 칸 없이 성장 현황·상점만
  // 오픈(11/11 11:00) 뒤에는 예시를 모두 뺀다 (제작자 2026-11-10 '11시 오픈일 때는 테스트 데이터 싹 빼고')
  const sample = !cur.open && !cur.member && cur.manage;
  const wallet = cur.wallet ?? (sample ? SAMPLE_WALLET : null);
  const history = cur.member ? cur.history : SAMPLE_HISTORY;
  const pending = cur.admin?.pending.length ?? 0;
  // 시범운영 주간 목표 선착순: 목표를 아무도 안 정했으면 예시 판 (제작자 2026-11-09 '테스트 데이터 몇 개 넣어 주고')
  const now = Date.now();
  const raceSample = !cur.open && !cur.race.list.length;
  // 예시는 판이 열흘쯤 지난 것처럼 (제작자 2026-11-09 '10일간 진행한 차트로, 너무 빽빽해') (첫날이면 선이 안 보인다)
  const raceNow = raceSample ? cur.race.start + 5.2 * 86_400_000 : now;
  const race = raceSample ? sampleRace(cur.race.start, raceNow) : cur.race;
  const myRace = cur.levelCoins
    ? null
    : {
        race,
        mine:
          race.list.find((e) => e.id === me) ??
          (raceSample && sample ? race.list[1] : null),
      };
  const tabs: { key: Tab; label: string; dot?: number }[] = [
    { key: "status", label: "성장 현황" },
    { key: "shop", label: "상점" },
    ...(cur.member || sample ? [{ key: "mine" as Tab, label: "내 코인" }] : []),
    ...(cur.manage
      ? [
          {
            key: "staff" as Tab,
            label: "담당자",
            dot: pending,
          },
        ]
      : []),
  ];
  const shown = tabs.some((t) => t.key === tab) ? tab : "status";
  const staffTabs: { key: Staff; label: string; dot?: number }[] = [
    { key: "orders", label: "신청", dot: pending },
    { key: "items", label: "물건" },
    ...(cur.levelCoins ? [] : [{ key: "targets" as Staff, label: "목표" }]),
    { key: "members", label: "현황" },
    { key: "coins", label: cur.levelCoins ? "코인표" : "보상" },
    ...(cur.levelCoins ? [] : [{ key: "records" as Staff, label: "기록" }]),
  ];
  const saved = (m: string) => {
    setNotice(m);
    refresh();
  };

  return (
    <>
      <TopBar title={grp === 1 ? "1군 성장코인샵" : "성장코인샵"} />
      {gifts.length > 0 && <GiftPopup gifts={gifts} onClose={closeGift} />}
      <div className="pill-row gc-tabs">
        {tabs.map((t) => (
          <button
            key={t.key}
            className={"pill" + (shown === t.key ? " pill-on" : "")}
            aria-pressed={shown === t.key}
            onClick={() => {
              setTab(t.key);
              setNotice("");
            }}
          >
            {t.label}
            <NewsDot n={t.dot ?? 0} />
          </button>
        ))}
      </div>
      {/* 담당자 메뉴: 아래 단계는 어두운 띠의 작은 단추 (위 단추와 상하위 구분, 장비대여 운영과 같은 모양) */}
      {shown === "staff" && (
        <nav className="sub-tabs">
          {staffTabs.map((t) => (
            <button
              key={t.key}
              className={"sub-tab" + (staff === t.key ? " sub-tab-on" : "")}
              onClick={() => {
                setStaff(t.key);
                setNotice("");
              }}
            >
              {t.label}
              <NewsDot n={t.dot ?? 0} />
            </button>
          ))}
        </nav>
      )}
      {grp === 1 && shown === "staff" && <OpenBar open={!!cur.g1open} onChanged={saved} />}
      {notice && <p className="form-note gc-notice">{notice}</p>}

      {(shown === "shop" || shown === "mine") && wallet && (
        <WalletCard
          w={wallet}
          curve={cur.curve}
          sample={sample}
          race={myRace}
          me={meInfo}
          onMe={onMe}
          onSaved={refresh}
        />
      )}
      {shown === "shop" && (
        <ShopTab
          data={cur}
          wallet={cur.wallet}
          member={cur.member}
          onDone={saved}
        />
      )}
      {shown === "status" && grp === 1 && <Guide1 prizes={race.prizes} />}
      {shown === "status" &&
        (cur.levelCoins ? (
          <StatusTab data={cur} me={me} />
        ) : (
          <RaceBoard race={race} me={me} sample={raceSample} now={raceNow} grp={grp} />
        ))}
      {shown === "mine" && (
        <MineTab
          w={wallet}
          history={history}
          sample={sample}
          onChanged={refresh}
          levelCoins={cur.levelCoins}
        />
      )}
      {shown === "staff" && cur.admin && staff === "orders" && (
        <OrdersTab admin={cur.admin} onChanged={refresh} />
      )}
      {shown === "staff" && cur.admin && staff === "targets" && (
        <TargetsTab
          key={grp}
          grp={grp}
          people={cur.admin.people ?? []}
          hidden={cur.admin.hidden ?? []}
          race={cur.race}
          onChanged={saved}
        />
      )}
      {shown === "staff" && cur.manage && staff === "items" && (
        <ItemsTab key={reload} data={cur} onChanged={saved} />
      )}
      {shown === "staff" && cur.admin && staff === "members" && (
        <MembersTab grp={grp} admin={cur.admin} onChanged={refresh} />
      )}
      {shown === "staff" && cur.admin && staff === "records" && (
        <RecordsTab results={cur.admin.results ?? []} />
      )}
      {shown === "staff" && cur.manage && staff === "coins" && (
        <CoinsTab key={`${grp}-${reload}`} data={cur} onChanged={saved} />
      )}
    </>
  );
}
