// 챗봇에 붙이는 앱 자료 (챗봇 개선 2026-12-06, 제작자 '챗봇개선함 보고 개선할수잇는거 싹 하자'):
// 1) 아이템 지식: 아이템 책(data/book.json: 게임 정보·도감·톡방 값·상점·제작·쓰는 곳)과 아이템 지식(data/lore/NN.json: 카페 글·길드 자료·글로벌 서버 자료 번역·상자·공식 확률).
//    아이템 화면에 다 있는데 챗봇에는 위키 드랍표 줄만 가서 '고대의 주화는 어디에 쓰니', '용기의팬던트로 바꾸는 리엘의계약서는 뭐에 써' 를 못 답했다.
// 2) 길드 톡방 사실·줄임말 (data/chatfacts.json = 자료 제공/초보자톡방_정리): 교불·툴레·영약작, 레벨차 경험치, 경험치 물약 중복 같은 이야기.
// 3) 도감: 풀도감 능력치(도감 계산기 자료의 모든 항목 합)와 스탬프·마법서 값.
// 질문 낱말로 고르고 글자 수로 자르지 않는다 (CLAUDE.md 'AI 는 무조건 품질'). 무엇을 붙일지(아이템 4개, 사실 30줄)만 고른다.
import type { Book, BookVariant, Craft } from "./data";
import type { Lore } from "./lore";
import { nkey, shardOf } from "./lore";

const cache = new Map<string, Promise<unknown>>();
function load<T>(url: string): Promise<T | null> {
  if (!cache.has(url)) {
    cache.set(
      url,
      fetch(url, { credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    );
  }
  return cache.get(url) as Promise<T | null>;
}

interface Fact { t: string; f: string; k: string[]; d: string; g?: string }
interface ChatFacts { facts: Fact[]; slang: Record<string, string> }
interface DexEntry { name: string; effects: [string, number, boolean][]; cat?: string | null; period?: string; to?: string; items: { name: string; n: number; plus: number | null; info?: string }[] }
interface Dex {
  order: string[];
  entries: DexEntry[];
  petRewards?: [number, string, number, boolean][];
  price?: {
    stamp?: { normal: Record<string, number>; event: Record<string, number>; abaddon: number; platGold: number; date?: string; noteNormal?: string; noteEvent?: string };
    scroll?: Record<string, Record<string, number>>;
    scrollDate?: string;
    grade?: Record<string, { med: number; lo: number; hi: number; n: number }>;
  };
}

/** 묻는 말 ('어디서', '얼마') 은 사실 찾는 낱말에서 뺀다 */
const ASK_WORD = /^(어디|어디서|얼마|뭐|무엇|무슨|어떻게|알려|알려줘|좀|해줘|있어|있나|되나|돼|나와|어떤|언제|몇|그럼|근데|이거|저거|그거|이런|저런)$/;

const gold = (v: number) => (v >= 10000 ? `${+(v / 10000).toFixed(1)}만` : Math.round(v).toLocaleString("ko-KR")) + " 골드";

function variantLine(v: BookVariant): string {
  const kind = v.t === "일반" ? (v.s ?? "아이템") : v.t + (v.s ? " " + v.s : "");
  const bits = [kind];
  if (v.g) bits.push(v.g + " 등급");
  if (v.lv) bits.push(`요구 Lv.${v.lv}`);
  if (v.jobs?.length) bits.push(v.jobs.join("·"));
  if (v.sex?.length) bits.push(v.sex.join("·"));
  if (v.st?.length) bits.push(v.st.map(([k, val]) => `${k} ${val}`).join(", "));
  if (v.set?.length) bits.push("세트: " + v.set.join(" / "));
  if (v.cd) bits.push(`쿨타임 ${v.cd}초`);
  if (v.desc) bits.push(v.desc);
  if (v.lines?.length) bits.push(v.lines.join(" / "));
  if (v.nt) bits.push("거래불가");
  if (v.cash) bits.push("캐쉬샵 " + v.cash);
  if (v.plat != null) bits.push(`게임 상점 플래티넘 ${v.plat}${v.cnt ? ` (${v.cnt}개)` : ""}${v.limit ? `, 구매 제한 ${v.limit}` : ""}`);
  if (v.parts?.length) bits.push("구성품: " + v.parts.map(([n, c]) => `${n} x${c}`).join(", "));
  if (v.dex?.length) bits.push(`도감 ${v.dex.length}곳에 들어감 (${v.dex.slice(0, 6).map((d) => d[0]).join(", ")}${v.dex.length > 6 ? " …" : ""})`);
  if (v.tk) bits.push(`톡방 팝니다 중간값 ${v.tk.med >= 1 ? `${+v.tk.med.toFixed(2)}만 원` : `${Math.round(v.tk.med * 10000).toLocaleString("ko-KR")}원`} (글 ${v.tk.n}${v.tk.to ? `, ~${v.tk.to}` : ""})`);
  return bits.join(" · ");
}

function craftLine(c: Craft, book?: Book): string {
  // 결과가 장비면 부위·요구 레벨·직업도 (챗봇 개선 2026-12-14: '가공된월광석 어디에 써?'에 Lv.46 모자 넷의 직업을 몰랐다)
  const gear = (n: string) => {
    const v = book?.items[n]?.find((x) => x.lv || x.jobs?.length);
    return v ? ` [${[v.s, v.lv ? `Lv.${v.lv}` : "", v.jobs?.join("·")].filter(Boolean).join(" ")}]` : "";
  };
  const to = c.to.map(([n, k]) => `${n}${k && k !== 1 ? ` x${k}` : ""}${gear(n)}`).join(", ");
  const ins = c.ins.map(([n, k]) => `${n} x${k}`).join(", ");
  return `${ins}${c.gold ? ` + ${gold(c.gold)}` : ""} → ${to}${c.pick ? " (중 1개 고름)" : ""}${c.rnd ? " (랜덤)" : ""} · ${c.at}`;
}

/** 질문에 나온 아이템 이름 (긴 것 먼저, 다른 이름 안에 든 것은 뺀다). 두 글자 이름은 낱말이 딱 맞을 때만 */
function namesIn(question: string, book: Book, extra: string[]): string[] {
  const q = nkey(question);
  // '8고봉', '+9고지', '크9방모' 처럼 강화·옵션 숫자가 앞에 붙은 줄임말도 (앞의 옵션 글자와 숫자를 떼어 본다)
  // '구고봉'·'팔윙' 처럼 한글 숫자 강화도 (떼어 본 낱말을 하나 더 둔다)
  const raw = question.split(/[\s,.!?·()/]+/).map((t) => t.replace(/(일때|일 때|이면|인데|에서|부터|까지|보다|이랑|으로|짜리|정도|은|는|이|가|을|를|에|의|로|랑|하고|도|면|나)$/, ""));
  const tokens = new Set(
    raw
      .flatMap((t) => [t, t.replace(/^\+?\d+(강)?/, ""), t.replace(/^[가-힣]{1,2}\d+/, "").replace(/^\+?\d+/, ""), t.replace(/^(일|이|삼|사|오|육|칠|팔|구|십)(?=[가-힣]{2})/, "")])
      .filter(Boolean),
  );
  const hits = new Map<string, string>(); // nkey -> 보일 이름
  const add = (name: string) => {
    const k = nkey(name);
    if (!hits.has(k)) hits.set(k, name);
  };
  // 제작 재료로만 나오는 이름도 ('가공된월광석': 아이템 사전·위키 드랍표에 없고 제작표에만 있다)
  for (const name of [...Object.keys(book.items), ...extra, ...Object.keys(book.use ?? {}), ...Object.keys(book.make ?? {})]) {
    const k = nkey(name);
    if (k.length >= 3 ? q.includes(k) : k.length === 2 && tokens.has(name)) add(name);
  }
  for (const [ab, names] of Object.entries(book.abbr ?? {})) {
    if (ab.length >= 2 && (tokens.has(ab) || (ab.length >= 3 && q.includes(nkey(ab))))) names.forEach(add);
  }
  const keys = [...hits.keys()].sort((a, b) => b.length - a.length);
  const kept = keys.filter((k, i) => !keys.slice(0, i).some((longer) => longer.includes(k)));
  return kept.slice(0, 4).map((k) => hits.get(k)!);
}

async function itemPart(question: string, extra: string[]): Promise<{ text: string; found: string[] } | null> {
  const book = await load<Book>("/data/book.json");
  if (!book) return null;
  const names = namesIn(question, book, extra);
  if (!names.length) return null;
  const blocks: string[] = [];
  for (const name of names) {
    const k = nkey(name);
    const lore = await load<Record<string, Lore>>(`/data/lore/${String(shardOf(name)).padStart(2, "0")}.json`).then((d) => d?.[k] ?? null);
    const vs = book.items[name] ?? Object.entries(book.items).find(([n]) => nkey(n) === k)?.[1] ?? [];
    const lines = [`### ${name}`];
    for (const v of vs) lines.push(`- 게임 정보: ${variantLine(v)}`);
    const uses = (book.use?.[k] ?? []).map((i) => book.craft?.[i]).filter(Boolean) as Craft[];
    const makes = (book.make?.[k] ?? []).map((i) => book.craft?.[i]).filter(Boolean) as Craft[];
    if (uses.length) lines.push(`- 쓰는 곳 (재료로 들어가는 제작·교환 ${uses.length}곳):\n` + uses.map((c) => "  · " + craftLine(c, book)).join("\n"));
    if (makes.length) {
      lines.push(`- 만드는 법 (${makes.length}곳):\n` + makes.map((c) => "  · " + craftLine(c, book)).join("\n"));
      // 재료를 어디서 얻는지 (챗봇 개선 2026-12-14: '권능의투구 재료 뭐 잡아야 돼'에 재료 이름만 있고 얻는 곳이 없었다)
      const mats = [...new Set(makes.slice(0, 3).flatMap((c) => c.ins.map(([n]) => n)))];
      const src = await sourcesOf(mats);
      if (src) lines.push("- 재료 얻는 곳 (위키 드랍표):\n" + src);
    }
    if (lore?.box?.length) lines.push("- 게임 상점 상자에 들어 있음: " + lore.box.map(([b, n]) => `${b} (${n}개)`).join(", "));
    if (lore?.odds?.length) lines.push("- 공식 확률 표: " + lore.odds.map(([, t, p]) => `${t} ${p}`).join(", "));
    if (lore?.posts?.length) lines.push("- 카페 드랍표 글에서:\n" + lore.posts.map(([id, t, ls]) => `  · [${t} · 글 ${id}] ${ls.join(" / ")}`).join("\n"));
    if (lore?.guild?.length) lines.push("- 길드 자료에서:\n" + lore.guild.map(([src, ls]) => `  · [${src}] ${ls.join(" / ")}`).join("\n"));
    if (lore?.fw?.length)
      lines.push(
        "- 글로벌 서버 팬 위키 번역 (한국 서버와 다를 수 있다, '해외 위키에 따르면'으로 밝히고 링크):\n" +
          lore.fw.map((d) => `  · ${d.t} (${d.url}) [${d.cat}]\n    ${d.body.join("\n    ")}`).join("\n"),
      );
    if (lines.length > 1) blocks.push(lines.join("\n"));
  }
  if (!blocks.length) return null;
  return {
    text: "[아이템 지식 · 앱의 아이템 화면과 같은 자료: 게임 도감 정보 사전, 제작·교환표(조합책·드랍표 NPC), 상점, 공식 확률, 카페 글, 길드 자료, 해외 위키 번역]\n" + blocks.join("\n\n"),
    found: names.map((n) => "아이템 지식: " + n),
  };
}

interface WikiItem { name: string; from?: string[] }
interface WikiMonster { name: string; level?: number; place?: string }
interface WikiPlace { name: string; level?: (number | null)[] }

/** 재료마다 떨구는 몬스터와 사냥터 (위키 드랍표) */
async function sourcesOf(mats: string[]): Promise<string> {
  if (!mats.length) return "";
  const [items, mons, places] = await Promise.all([
    load<Record<string, WikiItem>>("/data/items.json"),
    load<Record<string, WikiMonster>>("/data/monsters.json"),
    load<Record<string, WikiPlace>>("/data/places.json"),
  ]);
  if (!items) return "";
  const out: string[] = [];
  for (const m of mats) {
    const it = items[m] ?? Object.values(items).find((x) => nkey(x.name) === nkey(m));
    const from = it?.from ?? [];
    if (!from.length) continue;
    const where = from.slice(0, 8).map((key) => {
      const mon = mons?.[key];
      const name = mon?.name ?? key.split("@")[0];
      const pl = places?.[mon?.place ?? key.split("@")[1] ?? ""];
      return `${name}${mon?.level ? ` Lv.${mon.level}` : ""}${pl ? ` (${pl.name})` : ""}`;
    });
    out.push(`  · ${m}: ${where.join(", ")}${from.length > 8 ? " …" : ""}`);
  }
  return out.join("\n");
}

/** 길드 톡방 사실과 줄임말 */
function factPart(question: string, cf: ChatFacts): { text: string; found: string[] } | null {
  const q = nkey(question).toLowerCase();
  const parts: string[] = [];
  const found: string[] = [];
  const keys = Object.keys(cf.slang)
    .filter((k) => k.length >= 2 && q.includes(nkey(k).toLowerCase()))
    .sort((a, b) => b.length - a.length)
    .filter((k, i, all) => !all.slice(0, i).some((longer) => nkey(longer).includes(nkey(k))))
    .slice(0, 15);
  if (keys.length) {
    parts.push("[톡방 줄임말·은어 (자료 제공/초보자톡방_정리, '짐작'은 확인 전)]\n" + keys.map((k) => `- ${k} = ${cf.slang[k]}`).join("\n"));
    found.push("톡방 줄임말");
  }
  const words = question
    .split(/[\s,.!?·()]+/)
    .map((w) => w.replace(/(은|는|이|가|을|를|에|의|로|으로|랑|이랑|하고|도|야|요|해|줘)$/, ""))
    .filter((w) => w.length >= 2 && !ASK_WORD.test(w) && !/^\d+$/.test(w));
  const scored = cf.facts
    .map((f) => {
      let kw = 0;
      for (const k of f.k) if (k.length >= 2 && q.includes(nkey(k).toLowerCase())) kw += k.length >= 3 ? 2 : 1;
      let s = kw;
      for (const w of words) if (nkey(f.t).includes(nkey(w))) s += 1;
      // 찾는 말이 하나는 맞아야 (주제 이름만 맞은 줄은 뺀다)
      return { f, s: kw ? s : 0 };
    })
    .filter((x) => x.s >= 2)
    .sort((a, b) => b.s - a.s)
    .slice(0, 24);
  if (scored.length) {
    parts.push(
      "[길드원·초보자 톡방에서 모은 이야기 (2026-10 ~ 11, 말한 사람 경험이라 공식이 아니다. ❓확인 필요·⚠️엇갈림·⏳지난 정보 표시를 그대로 밝힌다)]\n" +
        scored.map(({ f }) => `- (${f.t}) ${f.f} (${f.d})${f.g ? " " + f.g : ""}`).join("\n"),
    );
    found.push(`톡방 이야기 ${scored.length}줄`);
  }
  return parts.length ? { text: parts.join("\n\n"), found } : null;
}

const ASK_FULL_DEX = /풀\s*도감|만\s*도감|도감\s*(최대|최댓값|맥스|max|능력치|효과|전부|다\s*채)|도감.{0,6}(다|모두|전부)\s*(채우|하면|찍으면)/i;
const ASK_STAMP = /스탬프|스탬|아바돈|장비\s*스탬/;
const ASK_DEX_COST = /도감.{0,12}(싸게|저렴|비용|얼마|가격|최저|채우)/;

function dexPart(question: string, dex: Dex): { text: string; found: string[] } | null {
  const parts: string[] = [];
  const found: string[] = [];
  if (ASK_FULL_DEX.test(question)) {
    const cats = ["일반", "코스튬", "펫", "라이딩"];
    const sum = new Map<string, Map<string, [number, number]>>(); // 칸 -> 능력치 -> [고정, %]
    for (const e of dex.entries) {
      const cat = e.cat ?? "일반";
      if (cat === "이벤트") continue;
      const m = sum.get(cat) ?? new Map();
      sum.set(cat, m);
      for (const [stat, val, pct] of e.effects) {
        const cur = m.get(stat) ?? [0, 0];
        cur[pct ? 1 : 0] += val;
        m.set(stat, cur);
      }
    }
    const total = new Map<string, [number, number]>();
    for (const m of sum.values()) for (const [s, [a, b]] of m) total.set(s, [(total.get(s)?.[0] ?? 0) + a, (total.get(s)?.[1] ?? 0) + b]);
    const pet = new Map<string, [number, number]>();
    for (const [, stat, val, pct] of dex.petRewards ?? []) {
      const cur = pet.get(stat) ?? [0, 0];
      cur[pct ? 1 : 0] += val;
      pet.set(stat, cur);
    }
    const fmt = (m: Map<string, [number, number]>) =>
      dex.order
        .filter((s) => m.has(s))
        .map((s) => {
          const [a, b] = m.get(s)!;
          return `${s} ${[a ? +a.toFixed(2) : "", b ? +b.toFixed(2) + "%" : ""].filter(Boolean).join(" / ")}`;
        })
        .join(", ");
    const counts = cats.map((c) => `${c} ${dex.entries.filter((e) => (e.cat ?? "일반") === c).length}개`).join(" · ");
    parts.push(
      `[풀도감 능력치 · 앱 도감 계산기 자료 (제작자 도감 영상을 옮긴 것, 기간 이벤트 도감 빼고), 항목 ${counts}]\n` +
        cats.filter((c) => sum.get(c)?.size).map((c) => `- ${c} 도감을 다 채우면: ${fmt(sum.get(c)!)}`).join("\n") +
        `\n- 모두 합: ${fmt(total)}` +
        (pet.size ? `\n- 펫 도감 달성 보상 (펫 10개마다, 위 합에는 안 넣음): ${fmt(pet)}` : "") +
        "\n앱의 [[화면:도감 계산기]] 에서 칸마다 '최대'와 지금 채운 값을 본다.",
    );
    found.push("풀도감 능력치");
  }
  const st = dex.price?.stamp;
  if (ASK_STAMP.test(question) && st) {
    const per = (v: number) => `${v}플 (≈ ${gold(v * st.platGold)})`;
    parts.push(
      `[장비스탬프 값 · 도감 계산기 자료 (${st.date ?? ""}), 플래티넘 1 = ${st.platGold}골드로 셈 (플래티넘 100 = ${gold(st.platGold * 100)})]\n` +
        `- 평소 1장: S ${per(st.normal.S)}, A ${per(st.normal.A)}, B ${per(st.normal.B)}. ${st.noteNormal ?? ""}\n` +
        `- 아바돈 이벤트 때 1장 어림: S ${per(st.event.S)}, A ${per(st.event.A)}, B ${per(st.event.B)}. 아바돈 스탬프 1장 = ${st.abaddon}플. ${st.noteEvent ?? ""}\n` +
        "앱개발자가 도감 계산기에서 값을 고쳤으면 그 값이 먼저다 ([[화면:도감 계산기]] 의 '스탬프 가격').",
    );
    found.push("스탬프 값");
  }
  if ((ASK_STAMP.test(question) || /마법서|주문서|줌/.test(question)) && dex.price?.scroll) {
    parts.push(
      `[마법서 1장 값 · 거래소 녹화 ${dex.price.scrollDate ?? ""} 어림]\n` +
        Object.entries(dex.price.scroll)
          .map(([kind, g]) => `- ${kind}마법서: ${Object.entries(g).map(([gr, v]) => `${gr} ${gold(v)}`).join(", ")}`)
          .join("\n"),
    );
    found.push("마법서 값");
  }
  if (ASK_DEX_COST.test(question) && dex.price?.grade) {
    parts.push(
      "[코스튬·펫 등급별 거래소 어림 값 (같은 등급 매물의 가운데값, 도감 계산기가 값 모르는 칸에 쓰는 것)]\n" +
        Object.entries(dex.price.grade)
          .map(([k, v]) => `- ${k.replace("|", " ")}: ${gold(v.med)} (가운데 절반 ${gold(v.lo)} ~ ${gold(v.hi)}, 매물 ${v.n})`)
          .join("\n") +
        "\n도감 비용은 [[도감:능력치=값;…]] 칸이나 [[화면:도감 계산기]] 의 '목표'로 최저가 묶음을 셈한다.",
    );
    found.push("코스튬·펫 등급 값");
  }
  return parts.length ? { text: parts.join("\n\n"), found } : null;
}

/** 질문에 나온 아이템이 들어가는 도감 항목 (아이템 책에 없는 이벤트 도감 재료도: '리엘의 계약서' -> '전장의 화신!') */
function dexItemPart(question: string, dex: Dex, covered: string[], extraItems: string[] = []): { text: string; found: string[] } | null {
  const q = nkey(question);
  const skip = new Set(covered.map(nkey));
  const extra = new Set(extraItems.map(nkey));
  const byItem = new Map<string, { e: DexEntry; n: number; plus: number | null; info?: string }[]>();
  for (const e of dex.entries)
    for (const it of e.items) {
      const k = nkey(it.name);
      if (k.length < 3 || skip.has(k) || !(q.includes(k) || extra.has(k))) continue;
      const list = byItem.get(it.name) ?? [];
      list.push({ e, n: it.n, plus: it.plus, info: it.info });
      byItem.set(it.name, list);
    }
  if (!byItem.size) return null;
  const eff = (e: DexEntry) => e.effects.map(([s2, v, pct]) => `${s2} ${v}${pct ? "%" : ""}`).join(", ");
  const lines = [...byItem].slice(0, Math.max(4, extra.size)).map(
    ([name, list]) =>
      `- ${name}${list[0].info ? ` (${list[0].info})` : ""}: ` +
      list
        .slice(0, 12)
        .map(({ e, n, plus }) => `도감 '${e.name}'(${e.cat ?? "일반"}${e.period ? `, 기간 ${e.period}` : ""}, 효과 ${eff(e)})에 ${plus ? `+${plus} ` : ""}${n}개`)
        .join(" / "),
  );
  return { text: "[도감 퀘스트에 들어가는 아이템 · 앱 도감 계산기 자료]\n" + lines.join("\n"), found: [...byItem.keys()].slice(0, Math.max(4, extra.size)).map((n) => "도감 재료: " + n) };
}

/** 사냥터 이름(또는 '헌그'·'헌팅그라운드')과 도감·재료를 같이 물으면 그 사냥터 몬스터가 떨구는 재료 (챗봇 개선 2026-12-14:
 * '헌팅그라운드 몬스터 고유 재료(이끼긴 등갑)의 도감 내용' — 재료 이름을 틀리게 적어 도감 재료를 못 찾았다) */
async function placeDrops(question: string): Promise<string[]> {
  if (!/도감|재료|드랍|드롭|사용처|어디에/.test(question)) return [];
  const [mons, places] = await Promise.all([load<Record<string, WikiMonster & { drops?: string[] }>>("/data/monsters.json"), load<Record<string, WikiPlace & { title?: string }>>("/data/places.json")]);
  if (!mons || !places) return [];
  const q = nkey(question);
  const hunt = /헌그|헌팅/.test(q);
  const ids = Object.entries(places)
    .filter(([, pl]) => (hunt && (pl.title ?? "").includes("헌팅그라운드")) || (nkey(pl.name).length >= 3 && q.includes(nkey(pl.name))))
    .map(([id]) => id);
  if (!ids.length) return [];
  return [...new Set(Object.values(mons).filter((m) => m.place && ids.includes(m.place)).flatMap((m) => m.drops ?? []))];
}

/** 질문에 맞는 아이템 지식·톡방 이야기·도감 자료. names = 위키 아이템 이름 (책에 없는 위키 아이템도 지식을 찾게) */
export async function knowContext(question: string, names: string[] = []): Promise<{ text: string; found: string[] }> {
  const [items, cf, dex, drops] = await Promise.all([
    itemPart(question, names).catch(() => null),
    load<ChatFacts>("/data/chatfacts.json"),
    load<Dex>("/data/dex.json"),
    placeDrops(question).catch(() => [] as string[]),
  ]);
  const covered = (items?.found ?? []).map((f) => f.replace("아이템 지식: ", ""));
  const outs = [items, dex && dexItemPart(question, dex, covered, drops), cf && factPart(question, cf), dex && dexPart(question, dex)].filter(Boolean) as { text: string; found: string[] }[];
  return { text: outs.map((o) => o.text).join("\n\n"), found: outs.flatMap((o) => o.found) };
}
