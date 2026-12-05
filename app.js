/* Market Monitor dashboard. Plain JS, no build step. Reads data/*.json written by pipeline/update.py */
(() => {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "#");
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

  let DATA = null, TRACK = [], byId = {};
  const state = { war: "all", warTheme: null, tab: "india", heat: "change", sort: "prob", news: "all", accH: "h1", range: 66, type: "candle", asset: null };

  // ---------- formatting
  const CUR = { INR: "₹", USD: "$", GBP: "£", EUR: "€", JPY: "¥", HKD: "HK$", CNY: "¥" };
  const nf = (x, d = 2) => (x == null ? "–" : Number(x).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const money = (a, x) => {
    const index = a.symbol?.startsWith("^") || a.symbol === "000001.SS";
    return (index ? "" : (CUR[a.currency] || "")) + nf(x, x >= 10000 ? 0 : 2);
  };
  const dir = (x) => (x > 0 ? "up" : x < 0 ? "down" : "flat");
  const arrow = (x) => (x > 0 ? "▲" : x < 0 ? "▼" : "•");
  const pct = (x) => (x == null ? "–" : `${arrow(x)} ${Math.abs(x).toFixed(2)}%`);
  const ago = (iso) => {
    const m = (Date.now() - new Date(iso).getTime()) / 60000;
    if (m < 60) return `${Math.max(1, Math.round(m))}m ago`;
    if (m < 1440) return `${Math.round(m / 60)}h ago`;
    return `${Math.round(m / 1440)}d ago`;
  };

  function pill(p) {
    if (!p) return `<span class="pill neutral">no model</span>`;
    const up = Math.round(p.prob_up * 100);
    if (p.call === "neutral") {
      const why = p.edge != null && p.edge <= 0 ? "Model had no edge in testing" : "Too close to 50/50";
      return `<span class="pill neutral" title="${why}">• ${p.edge != null && p.edge <= 0 ? "no edge" : up + "% up"}</span>`;
    }
    return p.call === "up"
      ? `<span class="pill up" title="Chance of closing higher">▲ ${up}% up</span>`
      : `<span class="pill down" title="Chance of closing lower">▼ ${100 - up}% down</span>`;
  }

  function spark(vals, cls = "spark") {
    const v = (vals || []).filter((x) => x != null);
    if (v.length < 2) return "";
    const w = 100, h = 30, mn = Math.min(...v), mx = Math.max(...v), rg = mx - mn || 1;
    const pts = v.map((y, i) => `${(i / (v.length - 1)) * w},${h - 2 - ((y - mn) / rg) * (h - 4)}`).join(" ");
    const col = v[v.length - 1] >= v[0] ? "var(--up)" : "var(--down)";
    return `<svg class="${cls}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  }

  // ---------- load
  function skeleton() {
    const c = `<div class="card skel"><div></div><div></div><div></div></div>`;
    $("#indiaIndices").innerHTML = c.repeat(4);
    $("#indiaStocks").innerHTML = `<div class="row skel"><div></div><div></div></div>`.repeat(6);
  }
  async function load() {
    $("#updated").textContent = "Loading…";
    if (!DATA) skeleton();
    try {
      const bust = `?t=${Date.now()}`;
      const [l, t] = await Promise.all([
        fetch(`data/latest.json${bust}`).then((r) => r.json()),
        fetch(`data/track.json${bust}`).then((r) => (r.ok ? r.json() : [])).catch(() => []),
      ]);
      DATA = l; TRACK = t; byId = Object.fromEntries(l.assets.map((a) => [a.id, a]));
      const d = new Date(l.generated_at);
      $("#updated").textContent = `Updated ${d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })} IST`;
      $("#demoBanner").hidden = !l.demo;
      renderAll();
    } catch (e) {
      $("#updated").textContent = "Couldn't load data. Pull down or tap ↻ to retry.";
      console.error(e);
    }
  }

  function renderAll() {
    renderMoods(); renderIndia(); renderGlobal(); renderMetals(); renderNews(); renderWar(); renderAccuracy();
  }

  // ---------- mood gauges
  function gauge(score) {
    const a = Math.PI * (1 - score / 100), cx = 60, cy = 56, r = 44;
    const x = cx + r * Math.cos(a), y = cy - r * Math.sin(a);
    const col = score >= 58 ? "var(--up)" : score <= 42 ? "var(--down)" : "var(--neutral)";
    return `<svg viewBox="0 0 120 64" role="img" aria-label="Mood ${score} of 100">
      <path d="M16 56 A44 44 0 0 1 104 56" fill="none" stroke="var(--surface-2)" stroke-width="10" stroke-linecap="round"/>
      <path d="M16 56 A44 44 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}" fill="none" stroke="${col}" stroke-width="10" stroke-linecap="round"/>
      <text x="60" y="52" text-anchor="middle" font-size="20" font-weight="700" fill="var(--text-primary)">${score}</text></svg>`;
  }
  function renderMoods() {
    const names = { india: "India", global: "Global", metal: "Gold & silver" };
    $("#moods").innerHTML = Object.entries(names).map(([k, n]) => {
      const m = DATA.mood?.[k]; if (!m) return "";
      const s = m.score, word = s >= 58 ? "▲ Bullish" : s <= 42 ? "▼ Bearish" : "• Neutral", c = s >= 58 ? "up" : s <= 42 ? "down" : "flat";
      return `<div class="mood" title="Blend of model odds (${Math.round(m.avg_prob_up * 100)}% avg up) and ${m.news_count} headlines">
        <div class="lbl">${n}</div>${gauge(s)}<div class="val ${c}">${word}</div></div>`;
    }).join("");
  }

  // ---------- India
  const card = (a) => `<div class="card" data-id="${a.id}" role="button" tabindex="0">
      <div class="name">${esc(a.name)}</div>
      <div class="price">${money(a, a.last)}</div>
      <div class="chg ${dir(a.change_pct)}">${pct(a.change_pct)}</div>
      ${spark(a.spark)}
      <div>${pill(a.prediction.h1)}</div></div>`;
  const row = (a) => `<div class="row" data-id="${a.id}" role="button" tabindex="0">
      <div><div class="nm">${esc(a.name)}</div><div class="px">${money(a, a.last)} · <span class="${dir(a.change_pct)}">${pct(a.change_pct)}</span></div></div>
      ${spark(a.spark)}
      <div class="right">${pill(a.prediction.h1)}<span class="muted small">5d: ${a.prediction.h5 ? Math.round(a.prediction.h5.prob_up * 100) + "% up" : "–"}</span></div></div>`;

  function divergingColor(v, lim) { // diverging red <- grey -> green, clamped
    const t = Math.max(-1, Math.min(1, v / lim));
    const mid = [110, 114, 122], pos = [10, 150, 40], neg = [205, 50, 52];
    const end = t >= 0 ? pos : neg, k = Math.abs(t);
    return `rgb(${mid.map((m, i) => Math.round(m + (end[i] - m) * k)).join(",")})`;
  }

  function renderIndia() {
    const g = (grp) => DATA.assets.filter((a) => a.group === grp);
    $("#indiaIndices").innerHTML = g("india_index").map(card).join("");
    const stocks = g("india_stock");
    const heatVal = (a) => state.heat === "change" ? a.change_pct ?? 0 : ((a.prediction.h1?.prob_up ?? 0.5) - 0.5) * 100;
    const lim = state.heat === "change" ? 3 : 10;
    $("#heatmap").innerHTML = [...stocks].sort((a, b) => heatVal(b) - heatVal(a)).map((a) => {
      const v = heatVal(a);
      const label = state.heat === "change" ? pct(a.change_pct) : `${Math.round((a.prediction.h1?.prob_up ?? 0.5) * 100)}% up`;
      return `<div class="heat" data-id="${a.id}" role="button" tabindex="0" style="background:${divergingColor(v, lim)}" title="${esc(a.name)}">
        <div class="t">${esc(a.id)}</div><div class="p">${label}</div></div>`;
    }).join("");
    const l = state.heat === "change" ? ["▼ 3%+", "0", "▲ 3%+"] : ["▼ likely down", "50/50", "▲ likely up"];
    $("#heatLegend").innerHTML = `<span>${l[0]}</span><span class="ramp" style="background:linear-gradient(90deg,${divergingColor(-1, 1)},${divergingColor(0, 1)},${divergingColor(1, 1)})"></span><span>${l[2]}</span>`;
    const p1 = (a) => a.prediction.h1?.prob_up ?? 0.5;
    const sorters = {
      prob: (a, b) => p1(b) - p1(a), probdown: (a, b) => p1(a) - p1(b),
      change: (a, b) => b.change_pct - a.change_pct, changedown: (a, b) => a.change_pct - b.change_pct,
      name: (a, b) => a.name.localeCompare(b.name),
    };
    $("#indiaStocks").innerHTML = [...stocks].sort(sorters[state.sort]).map(row).join("");
  }

  // ---------- Global
  function renderGlobal() {
    const gl = DATA.assets.filter((a) => a.group === "global");
    const lim = Math.max(1, ...gl.map((a) => Math.abs(a.change_pct || 0)));
    $("#globalBars").innerHTML = [...gl].sort((a, b) => b.change_pct - a.change_pct).map((a) => {
      const v = a.change_pct || 0, w = (Math.abs(v) / lim) * 30;
      const pos = v >= 0;
      const bar = pos ? `left:50%;width:${w}%` : `right:50%;width:${w}%`;
      const val = pos ? `left:calc(50% + ${w}% + 4px)` : `right:calc(50% + ${w}% + 4px)`;
      return `<div class="bar-row" data-id="${a.id}" role="button" tabindex="0" title="${esc(a.name)}: ${pct(v)}">
        <div class="lab">${esc(a.name)}</div>
        <div class="bar-track"><div class="zero"></div><div class="b ${pos ? "pos" : "neg"}" style="${bar}"></div>
        <div class="v ${dir(v)}" style="${val}">${pct(v)}</div></div></div>`;
    }).join("");
    $("#globalList").innerHTML = gl.map(row).join("");
    const names = { VIX: ["US fear index (VIX)", "Above 20 = nervous"], INDIAVIX: ["India VIX", "Above 18 = nervous"], DXY: ["US dollar index", "Strong dollar weighs on gold & EMs"] };
    $("#contextStats").innerHTML = Object.entries(DATA.context || {}).filter(([, v]) => v).map(([k, v]) =>
      `<div class="stat"><div class="k">${names[k]?.[0] || k}</div><div class="v">${nf(v.last)}</div>
       <div class="s"><span class="${dir(v.change_pct)}">${pct(v.change_pct)}</span> · ${names[k]?.[1] || ""}</div></div>`).join("");
  }

  // ---------- Metals
  function renderMetals() {
    const ids = ["GOLD_INR", "SILVER_INR", "GOLD", "SILVER"].filter((i) => byId[i]);
    $("#metalCards").innerHTML = ids.map((i) => card(byId[i])).join("");
    const g = byId.GOLD, s = byId.SILVER, stats = [];
    if (g && s) stats.push(`<div class="stat"><div class="k">Gold / silver ratio</div><div class="v">${nf(g.last / s.last, 1)}</div><div class="s">High (80+) = silver cheap vs gold</div></div>`);
    for (const a of [g, s].filter(Boolean)) {
      stats.push(`<div class="stat"><div class="k">${esc(a.name.split(" ")[0])} 1 month / 1 year</div><div class="v ${dir(a.month_pct)}">${pct(a.month_pct)}</div><div class="s">1 year: <span class="${dir(a.year_pct)}">${pct(a.year_pct)}</span></div></div>`);
    }
    $("#metalStats").innerHTML = stats.join("");
  }

  // ---------- News
  const tone = (s) => (s >= 0.15 ? ["up", "▲ Positive"] : s <= -0.15 ? ["down", "▼ Negative"] : ["flat", "• Neutral"]);
  const newsItem = (n) => {
    const [c, t] = tone(n.sentiment);
    const tags = (n.assets || []).slice(0, 3).map((id) => `<span class="tag">${esc(byId[id]?.name || id)}</span>`).join("");
    return `<li><a href="${esc(safeUrl(n.link))}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>
      <div class="meta"><span class="${c}">${t}</span><span>${esc(n.source)}</span><span>${ago(n.published)}</span>${tags}</div></li>`;
  };
  function renderNews() {
    const f = state.news;
    const items = (DATA.news || []).filter((n) => f === "all" ? true : f === "pos" ? n.sentiment >= 0.15 : f === "neg" ? n.sentiment <= -0.15 : n.topic === f);
    const all = DATA.news || [];
    const pos = all.filter((n) => n.sentiment >= 0.15).length, neg = all.filter((n) => n.sentiment <= -0.15).length, neu = all.length - pos - neg;
    const seg = (n, col, lab) => n ? `<div style="flex:${n};background:${col}" title="${lab}: ${n}">${lab} ${n}</div>` : "";
    $("#sentBar").innerHTML = all.length ? seg(pos, "var(--up)", "▲") + seg(neu, "var(--neutral)", "•") + seg(neg, "var(--down)", "▼") : "";
    $("#newsList").innerHTML = items.length ? items.slice(0, 120).map(newsItem).join("") : `<li class="empty">No headlines for this filter.</li>`;
  }

  // ---------- War & conflict
  const TONE = { "-1": ["down", "▲ Escalation"], "0": ["flat", "• Update"], "1": ["up", "▼ Calming"] };
  function renderWar() {
    const w = DATA.war;
    if (!w) { $("#warList").innerHTML = `<li class="empty">Conflict news appears after the next daily update.</li>`; return; }
    const t = w.tension, word = t >= 60 ? ["down", "▲ High"] : t >= 35 ? ["flat", "• Elevated"] : ["up", "▼ Calm"];
    const col = t >= 60 ? "var(--down)" : t >= 35 ? "#d28e05" : "var(--up)";
    const a = Math.PI * (1 - t / 100), x = 60 + 44 * Math.cos(a), y = 56 - 44 * Math.sin(a);
    $("#warGauge").innerHTML = `<div class="k">Tension meter</div>
      <svg viewBox="0 0 120 64" role="img" aria-label="Tension ${t} of 100"><path d="M16 56 A44 44 0 0 1 104 56" fill="none" stroke="var(--surface-2)" stroke-width="10" stroke-linecap="round"/>
      <path d="M16 56 A44 44 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}" fill="none" stroke="${col}" stroke-width="10" stroke-linecap="round"/>
      <text x="60" y="52" text-anchor="middle" font-size="20" font-weight="700" fill="var(--text-primary)">${t}</text></svg>
      <div class="s ${word[0]}" style="font-weight:650">${word[1]}</div>`;
    $("#warCounts").innerHTML = `
      <div class="stat"><div class="k">Last 24 hours</div><div class="v">${w.count_24h}</div><div class="s">conflict headlines</div></div>
      <div class="stat"><div class="k">Escalation vs calming</div><div class="v">${Math.round(w.escalation_share * 100)}% <span class="muted" style="font-size:14px">/ ${Math.round((w.calming_share || 0) * 100)}%</span></div><div class="s">of last day's headlines</div></div>
      <div class="stat"><div class="k">India / Global</div><div class="v">${w.india} <span class="muted" style="font-size:14px">/ ${w.global}</span></div><div class="s">headlines, last 2 days</div></div>`;
    const mv = [["CRUDE", "Oil jumps on supply fears"], ["GOLD_INR", "Safe haven in ₹"], ["USDINR", "Rupee weakens in risk-off"], ["NIFTY50", "Indian stocks"]]
      .map(([id, why]) => byId[id] ? `<div class="stat tappable" data-id="${id}" role="button" tabindex="0"><div class="k">${esc(byId[id].name)}</div><div class="v ${dir(byId[id].change_pct)}" style="font-size:17px">${pct(byId[id].change_pct)}</div><div class="s">${why}</div></div>` : "");
    const vix = DATA.context?.VIX, ivix = DATA.context?.INDIAVIX;
    if (vix) mv.push(`<div class="stat"><div class="k">US fear index (VIX)</div><div class="v ${dir(-vix.change_pct)}" style="font-size:17px">${nf(vix.last)} <span style="font-size:13px">${pct(vix.change_pct)}</span></div><div class="s">Spikes when tension rises</div></div>`);
    if (ivix) mv.push(`<div class="stat"><div class="k">India VIX</div><div class="v ${dir(-ivix.change_pct)}" style="font-size:17px">${nf(ivix.last)} <span style="font-size:13px">${pct(ivix.change_pct)}</span></div><div class="s">India's fear gauge</div></div>`);
    $("#warMovers").innerHTML = mv.join("");
    const inRegion = (w.items || []).filter((n) => state.war === "all" || n.region === state.war);
    const counts = {};
    inRegion.forEach((n) => n.themes.forEach((th) => (counts[th] = (counts[th] || 0) + 1)));
    if (state.warTheme && !counts[state.warTheme]) state.warTheme = null;
    $("#warThemes").innerHTML = `<button class="chip ${state.warTheme ? "" : "on"}" data-th="">All topics</button>` +
      Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([th, c]) => `<button class="chip ${state.warTheme === th ? "on" : ""}" data-th="${esc(th)}">${esc(th)} <span class="cnt">${c}</span></button>`).join("");
    const items = inRegion.filter((n) => !state.warTheme || n.themes.includes(state.warTheme));
    $("#warList").innerHTML = items.length ? items.slice(0, 100).map((n) => {
      const [c, lbl] = TONE[String(n.tone)] || TONE["0"];
      const tags = [n.region === "india" ? "🇮🇳 India" : "🌍 Global", ...n.themes.filter((x) => x !== "Other")].map((x) => `<span class="tag">${esc(x)}</span>`).join("");
      const angles = (n.angles || []).map((x) => `<span class="tag angle">⚡ ${esc(x)}</span>`).join("");
      return `<li><a href="${esc(safeUrl(n.link))}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>
        <div class="meta"><span class="${c}">${lbl}</span><span>${esc(n.source)}</span><span>${ago(n.published)}</span>${tags}${angles}</div></li>`;
    }).join("") : `<li class="empty">No conflict headlines for this filter.</li>`;
  }

  // ---------- Accuracy
  function renderAccuracy() {
    const done = TRACK.filter((t) => t.hit === true || t.hit === false);
    const rate = (arr) => (arr.length ? arr.filter((t) => t.hit === true).length / arr.length : null);
    const grpOf = (id) => byId[id]?.group || "";
    const blocks = [
      ["All calls (next day)", done.filter((t) => t.horizon === 1)],
      ["India", done.filter((t) => t.horizon === 1 && grpOf(t.asset).startsWith("india"))],
      ["Global", done.filter((t) => t.horizon === 1 && grpOf(t.asset) === "global")],
      ["Gold & silver", done.filter((t) => t.horizon === 1 && grpOf(t.asset) === "metal")],
      ["5-day calls", done.filter((t) => t.horizon === 5)],
    ];
    $("#liveStats").innerHTML = blocks.map(([k, arr]) => {
      const r = rate(arr);
      return `<div class="stat"><div class="k">${k}</div><div class="v">${r == null ? "–" : Math.round(r * 100) + "%"}</div><div class="s">${arr.length ? `${arr.filter((t) => t.hit === true).length} right of ${arr.length}` : "waiting for results"}</div></div>`;
    }).join("");
    const first = TRACK.length ? TRACK[0].as_of : null;
    $("#liveNote").textContent = done.length
      ? `Live track record since ${first}. Each call is checked against the real close. "No clear signal" calls are not counted.`
      : "The live track record fills in as real closes arrive after each prediction. Check back after a few trading days.";

    const h = state.accH;
    const rows = DATA.assets.filter((a) => a.prediction[h]).sort((a, b) => b.prediction[h].test_accuracy - a.prediction[h].test_accuracy);
    const lo = 0.35, hi = 0.75, x = (v) => ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * 100;
    $("#accLegend").innerHTML = `<span><i style="width:10px;height:10px;border-radius:50%;background:var(--up)"></i>Model beats lazy guess</span>
      <span><i style="width:10px;height:10px;border-radius:50%;background:var(--down)"></i>Model does worse</span>
      <span><i style="width:2px;height:12px;background:var(--neutral)"></i>Lazy guess</span>`;
    $("#accPlot").innerHTML = rows.map((a) => {
      const p = a.prediction[h], better = p.test_accuracy > p.baseline_accuracy;
      return `<div class="dp-row" data-id="${a.id}" role="button" tabindex="0" title="${esc(a.name)}: model ${Math.round(p.test_accuracy * 100)}%, lazy guess (${p.baseline_label}) ${Math.round(p.baseline_accuracy * 100)}%">
        <div class="lab">${esc(a.name)}</div>
        <div class="dp-track"><div class="axis"></div><div class="half" style="left:${x(0.5)}%"></div>
          <div class="base" style="left:${x(p.baseline_accuracy)}%"></div>
          <div class="dot" style="left:${x(p.test_accuracy)}%;background:${better ? "var(--up)" : "var(--down)"}"></div></div>
        <div class="${better ? "up" : "down"}" style="text-align:right">${Math.round(p.test_accuracy * 100)}%</div></div>`;
    }).join("") + `<div class="dp-axis"><span></span><div class="ticks"><span>35%</span><span>50% (coin flip)</span><span>75%</span></div><span></span></div>`;

    const recent = [...TRACK].filter((t) => t.horizon === 1).reverse().slice(0, 60);
    $("#callsTable").innerHTML = `<thead><tr><th>Made for</th><th>Asset</th><th>Call</th><th>Actual</th><th>Result</th></tr></thead><tbody>` +
      (recent.length ? recent.map((t) => {
        const call = t.call === "neutral" ? "• unclear" : t.call === "up" ? `<span class="up">▲ up ${Math.round(t.prob_up * 100)}%</span>` : `<span class="down">▼ down ${Math.round((1 - t.prob_up) * 100)}%</span>`;
        const act = t.actual ? `<span class="${t.actual === "up" ? "up" : "down"}">${pct(t.actual_move_pct)}</span>` : `<span class="muted">pending</span>`;
        const res = t.hit === true ? `<span class="up">✓ right</span>` : t.hit === false ? `<span class="down">✗ wrong</span>` : t.hit === "skip" ? `<span class="muted">skipped</span>` : `<span class="muted">…</span>`;
        return `<tr><td>${esc(t.target_date || "next session")}</td><td>${esc(byId[t.asset]?.name || t.asset)}</td><td>${call}</td><td>${act}</td><td>${res}</td></tr>`;
      }).join("") : `<tr><td colspan="5" class="empty">No calls yet.</td></tr>`) + "</tbody>";
  }

  // ---------- Detail sheet
  let chart = null, hist = null;
  async function openAsset(id) {
    const a = byId[id]; if (!a) return;
    state.asset = id;
    $("#sheetTitle").textContent = a.name;
    $("#sheetSub").textContent = `${a.symbol || "Derived"} · last close ${a.date}`;
    $("#sheetPrice").innerHTML = `<span class="big">${money(a, a.last)}</span>
      <span class="${dir(a.change_pct)}">${a.change > 0 ? "+" : ""}${nf(a.change)} (${pct(a.change_pct)})</span>
      <span class="muted small">1W <span class="${dir(a.week_pct)}">${pct(a.week_pct)}</span> · 1M <span class="${dir(a.month_pct)}">${pct(a.month_pct)}</span> · 1Y <span class="${dir(a.year_pct)}">${pct(a.year_pct)}</span></span>`;
    renderPred(a); renderIndicators(a);
    const rel = (DATA.news || []).filter((n) => (n.assets || []).includes(id)).slice(0, 12);
    $("#sheetNews").innerHTML = rel.length ? rel.map(newsItem).join("") : `<li class="empty">No recent headlines matched this asset.</li>`;
    $("#sheet").hidden = false; document.body.style.overflow = "hidden";
    $("#sheet .sheet-inner").scrollTop = 0;
    history.pushState({ sheet: id }, "", `#${id}`);
    try {
      hist = await fetch(`data/history/${id}.json?t=${DATA.generated_at}`).then((r) => r.json());
      drawChart();
    } catch (e) { $("#chart").innerHTML = `<div class="empty">Chart data unavailable.</div>`; }
  }
  function closeSheet(fromPop) {
    $("#sheet").hidden = true; document.body.style.overflow = "";
    if (chart) { chart.remove(); chart = null; }
    state.asset = null;
    if (!fromPop && location.hash) history.back();
  }

  function sma(vals, n) {
    const out = []; let s = 0;
    vals.forEach((v, i) => { s += v; if (i >= n) s -= vals[i - n]; out.push(i >= n - 1 ? s / n : null); });
    return out;
  }
  function drawChart() {
    if (!hist || !window.LightweightCharts) return;
    const el = $("#chart"); el.innerHTML = "";
    if (chart) chart.remove();
    const LW = window.LightweightCharts;
    chart = LW.createChart(el, {
      autoSize: true,
      layout: { background: { color: css("--surface-1") }, textColor: css("--text-secondary"), fontSize: 11 },
      grid: { vertLines: { visible: false }, horzLines: { color: css("--grid") } },
      rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false },
      crosshair: { mode: LW.CrosshairMode.Normal },
      handleScale: { axisPressedMouseMove: false }, handleScroll: { vertTouchDrag: false },
    });
    const n = Math.min(state.range, hist.t.length);
    const start = hist.t.length - n;
    const c20 = sma(hist.c, 20), c50 = sma(hist.c, 50);
    const up = css("--up"), dn = css("--down");
    let main;
    if (state.type === "candle") {
      main = chart.addCandlestickSeries({ upColor: up, downColor: dn, borderVisible: false, wickUpColor: up, wickDownColor: dn });
      main.setData(hist.t.slice(start).map((t, i) => ({ time: t, open: hist.o[start + i], high: hist.h[start + i], low: hist.l[start + i], close: hist.c[start + i] })));
    } else {
      main = chart.addAreaSeries({ lineColor: css("--accent"), topColor: css("--accent") + "55", bottomColor: css("--accent") + "05", lineWidth: 2 });
      main.setData(hist.t.slice(start).map((t, i) => ({ time: t, value: hist.c[start + i] })));
    }
    const line = (arr, color) => {
      const s = chart.addLineSeries({ color, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      s.setData(hist.t.slice(start).map((t, i) => ({ time: t, value: arr[start + i] })).filter((p) => p.value != null));
      return s;
    };
    const s20 = line(c20, css("--series-1")), s50 = line(c50, css("--series-2"));
    // Projected range for the next session, drawn as dashed price lines
    const p = byId[state.asset]?.prediction?.h1;
    if (p) {
      main.createPriceLine({ price: p.range_high, color: up, lineStyle: 2, lineWidth: 1, axisLabelVisible: true, title: "range hi" });
      main.createPriceLine({ price: p.range_low, color: dn, lineStyle: 2, lineWidth: 1, axisLabelVisible: true, title: "range lo" });
    }
    chart.timeScale().fitContent();
    const a = byId[state.asset];
    const legend = (d) => {
      const i = d ? hist.t.indexOf(d) : hist.t.length - 1;
      if (i < 0) return;
      $("#chartLegend").innerHTML = `<span>${hist.t[i]}</span><span>Close <b>${money(a, hist.c[i])}</b></span>` +
        (state.type === "candle" ? `<span>O ${nf(hist.o[i])} H ${nf(hist.h[i])} L ${nf(hist.l[i])}</span>` : "") +
        `<span><i style="background:${css("--series-1")}"></i>20-day avg ${nf(c20[i])}</span><span><i style="background:${css("--series-2")}"></i>50-day avg ${nf(c50[i])}</span>`;
    };
    legend(null);
    chart.subscribeCrosshairMove((pr) => legend(pr.time || null));
  }

  function renderPred(a) {
    const box = (key, title) => {
      const p = a.prediction[key];
      if (!p) return `<div class="pred"><div class="hd"><b>${title}</b></div><p class="empty">Not enough history to model.</p></div>`;
      const up = Math.round(p.prob_up * 100);
      const beats = p.test_accuracy - p.baseline_accuracy;
      let verdict;
      if (beats >= 0.03) verdict = `<span class="up">▲</span> Reliable-ish: in testing it was right <b>${Math.round(p.test_accuracy * 100)}%</b> of the time vs ${Math.round(p.baseline_accuracy * 100)}% for "${p.baseline_label}".`;
      else if (beats > 0) verdict = `• Slight edge: right ${Math.round(p.test_accuracy * 100)}% in testing vs ${Math.round(p.baseline_accuracy * 100)}% for "${p.baseline_label}". Treat as a weak hint.`;
      else verdict = `<span class="down">▼</span> Weak: in testing it did no better than "${p.baseline_label}" (${Math.round(p.test_accuracy * 100)}% vs ${Math.round(p.baseline_accuracy * 100)}%). Don't lean on this one.`;
      const tilt = p.news_tilt ? `${p.news_tilt > 0 ? "+" : ""}${Math.round(p.news_tilt * 100)} pts` : "none";
      return `<div class="pred"><div class="hd"><b>${title}</b>${pill(p)}</div>
        <div class="probbar" role="img" aria-label="${100 - up}% chance down, ${up}% chance up">
          <div class="dn" style="flex:${100 - up}">▼ ${100 - up}%</div><div class="upb" style="flex:${up}">${up}% ▲</div></div>
        <dl><dt>Likely range (~2 in 3 chance)</dt><dd>${money(a, p.range_low)} – ${money(a, p.range_high)}</dd>
        <dt>Price model says</dt><dd>${Math.round(p.model_prob_up * 100)}% up</dd>
        <dt>News adjustment</dt><dd>${tilt}</dd>
        ${p.confident_accuracy != null ? `<dt>When it was confident</dt><dd>${Math.round(p.confident_accuracy * 100)}% right (${Math.round(p.confident_share * 100)}% of days)</dd>` : ""}
        </dl><div class="verdict">${verdict}</div></div>`;
    };
    $("#sheetPred").innerHTML = `<h3>Prediction</h3><div class="pred-grid">${box("h1", "Next session")}${box("h5", "Next 5 sessions")}</div>`;
  }

  function renderIndicators(a) {
    const rsiTxt = a.rsi >= 70 ? "Overbought (may cool off)" : a.rsi <= 30 ? "Oversold (may bounce)" : "Normal";
    const tr = { up: ["up", "▲ Uptrend"], down: ["down", "▼ Downtrend"], sideways: ["flat", "• Sideways"] }[a.trend];
    const pos = a.high_52w > a.low_52w ? ((a.last - a.low_52w) / (a.high_52w - a.low_52w)) * 100 : 50;
    const ns = tone(a.news_sentiment || 0);
    $("#sheetIndicators").innerHTML = `<h3>Signals</h3><div class="ind-grid">
      <div class="stat"><div class="k">Trend (50 & 200-day avg)</div><div class="v ${tr[0]}" style="font-size:16px">${tr[1]}</div></div>
      <div class="stat"><div class="k">RSI (14)</div><div class="v">${nf(a.rsi, 0)}</div><div class="s">${rsiTxt}</div></div>
      <div class="stat"><div class="k">Volatility (yearly)</div><div class="v">${nf(a.volatility_pct, 0)}%</div><div class="s">Typical daily move ±${nf((a.atr / a.last) * 100, 1)}%</div></div>
      <div class="stat"><div class="k">News mood (${a.news_count} headlines)</div><div class="v ${ns[0]}" style="font-size:16px">${ns[1]}</div></div>
      <div class="stat" style="grid-column:1/-1"><div class="k">52-week range</div>
        <div class="range52"><div class="mk" style="left:${pos}%"></div></div>
        <div class="s" style="display:flex;justify-content:space-between"><span>${money(a, a.low_52w)}</span><span>${Math.round(pos)}% of the way up</span><span>${money(a, a.high_52w)}</span></div></div>
    </div>`;
  }

  // ---------- events
  // ---------- smooth navigation
  const TABS = ["india", "global", "metals", "news", "war", "accuracy"];
  const scrollPos = {};
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function haptic() { try { navigator.vibrate?.(8); } catch {} }
  function setTab(t, opts = {}) {
    if (!TABS.includes(t)) t = "india";
    const prev = state.tab;
    if (prev) scrollPos[prev] = window.scrollY;
    state.tab = t;
    $$(".tabbar button").forEach((b) => b.classList.toggle("on", b.dataset.tab === t));
    const dirn = TABS.indexOf(t) >= TABS.indexOf(prev) ? "from-right" : "from-left";
    $$(".view").forEach((v) => {
      const show = v.dataset.view === t;
      v.hidden = !show;
      v.classList.remove("enter", "from-left", "from-right");
      if (show && prev !== t && !reduceMotion && !opts.instant) { void v.offsetWidth; v.classList.add("enter", dirn); }
    });
    window.scrollTo({ top: scrollPos[t] || 0, behavior: "instant" });
    localStorage.setItem("tab", t);
    if (prev !== t && !opts.instant) haptic();
  }

  // Swipe left/right on the page to change tabs (ignored inside sideways-scrolling areas and charts).
  (() => {
    let x0 = 0, y0 = 0, t0 = 0, ok = false;
    document.addEventListener("touchstart", (e) => {
      const tgt = e.target;
      ok = e.touches.length === 1 && !tgt.closest(".chips, .table-wrap, .chart, .sheet, .nova, .lock, .tabbar, .heatmap, input, select, .seg");
      if (!ok) return;
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now();
    }, { passive: true });
    document.addEventListener("touchend", (e) => {
      if (!ok) return; ok = false;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      if (Date.now() - t0 > 600 || Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
      const i = TABS.indexOf(state.tab) + (dx < 0 ? 1 : -1);
      if (i >= 0 && i < TABS.length) setTab(TABS[i]);
    }, { passive: true });
  })();

  // Drag the detail sheet down to close it.
  (() => {
    const inner = $("#sheet .sheet-inner");
    let y0 = 0, dy = 0, drag = false;
    inner.addEventListener("touchstart", (e) => {
      if (inner.scrollTop > 0 || e.target.closest(".chart")) return;
      drag = true; dy = 0; y0 = e.touches[0].clientY; inner.style.transition = "none";
    }, { passive: true });
    inner.addEventListener("touchmove", (e) => {
      if (!drag) return;
      dy = Math.max(0, e.touches[0].clientY - y0);
      if (dy > 0) inner.style.transform = `translateY(${dy}px)`;
    }, { passive: true });
    inner.addEventListener("touchend", () => {
      if (!drag) return; drag = false;
      inner.style.transition = "transform .2s ease";
      if (dy > 110) { inner.style.transform = "translateY(100%)"; setTimeout(() => { closeSheet(); inner.style.transform = ""; inner.style.transition = ""; }, 180); }
      else inner.style.transform = "";
    });
  })();
  document.addEventListener("click", (e) => {
    const tab = e.target.closest(".tabbar button"); if (tab) return setTab(tab.dataset.tab);
    if (e.target.closest(".seg button, .chip")) haptic();
    const item = e.target.closest("[data-id]"); if (item && !e.target.closest("a")) return openAsset(item.dataset.id);
    const hm = e.target.closest("#heatMode button"); if (hm) { state.heat = hm.dataset.mode; $$("#heatMode button").forEach((b) => b.classList.toggle("on", b === hm)); return renderIndia(); }
    const nf_ = e.target.closest("#newsFilters .chip"); if (nf_) { state.news = nf_.dataset.f; $$("#newsFilters .chip").forEach((b) => b.classList.toggle("on", b === nf_)); return renderNews(); }
    const wr = e.target.closest("#warRegion button"); if (wr) { state.war = wr.dataset.r; $$("#warRegion button").forEach((b) => b.classList.toggle("on", b === wr)); haptic(); return renderWar(); }
    const wt = e.target.closest("#warThemes .chip"); if (wt) { state.warTheme = wt.dataset.th || null; haptic(); return renderWar(); }
    const ah = e.target.closest("#accHorizon button"); if (ah) { state.accH = ah.dataset.h; $$("#accHorizon button").forEach((b) => b.classList.toggle("on", b === ah)); return renderAccuracy(); }
    const rg = e.target.closest("#rangeSeg button"); if (rg) { state.range = +rg.dataset.r; $$("#rangeSeg button").forEach((b) => b.classList.toggle("on", b === rg)); return drawChart(); }
    const ty = e.target.closest("#typeSeg button"); if (ty) { state.type = ty.dataset.t; $$("#typeSeg button").forEach((b) => b.classList.toggle("on", b === ty)); return drawChart(); }
    if (e.target.id === "sheet") return closeSheet();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("#sheet").hidden) closeSheet();
    if (e.key === "Enter" && e.target.matches("[data-id]")) openAsset(e.target.dataset.id);
  });
  $("#sheetClose").onclick = () => closeSheet();
  $("#sortStocks").onchange = (e) => { state.sort = e.target.value; renderIndia(); };
  $("#refreshBtn").onclick = load;
  $("#themeBtn").onclick = () => {
    const cur = document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
    const next = cur === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next; localStorage.setItem("theme", next);
    if (state.asset) drawChart();
  };
  window.addEventListener("popstate", () => { if (!$("#sheet").hidden) closeSheet(true); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && DATA && Date.now() - new Date(DATA.generated_at) > 3 * 3600e3) load(); });

  // Read-only view of the data for Nova (nova.js)
  window.MarketData = { get: () => DATA, track: () => TRACK, openAsset: () => (state.asset ? byId[state.asset]?.name : null) };

  const savedTheme = localStorage.getItem("theme"); if (savedTheme) document.documentElement.dataset.theme = savedTheme;
  setTab(localStorage.getItem("tab") || "india", { instant: true });
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((r) => r.update()).catch(() => {});
    // When a new version takes over, reload once so the new code runs (the lock screen shows again).
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (!reloaded) { reloaded = true; location.reload(); } });
  }
  load().then(() => { const h = location.hash.slice(1); if (h && byId[h]) { history.replaceState(null, "", location.pathname); openAsset(h); } });
})();
