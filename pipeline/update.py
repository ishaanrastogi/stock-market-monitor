"""Daily update: fetch prices and news, train models, write JSON for the dashboard.

Run:  python pipeline/update.py            (live data, needs internet)
      python pipeline/update.py --demo     (synthetic data, for offline testing)
"""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parent))
from config import (ASSETS, ATTACK_WORDS, CALMING, CONTEXT, DERIVED, ESCALATION, INDIA_WORDS, KEYWORDS, MARKET_ANGLE, NEWS_FEEDS,  # noqa: E402
                    WAR_EXCLUDE, WAR_FEEDS, WAR_SOURCE_BLOCK, WAR_THEMES, WAR_WORDS)

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
HIST = DATA / "history"
IST = timezone(timedelta(hours=5, minutes=30))
TEST_DAYS = 250          # ~1 trading year held out to measure accuracy honestly
NEWS_TILT_MAX = 0.04     # news can move a probability by at most 4 points
NEUTRAL_BAND = 0.03      # |p - 0.5| below this is shown as "no clear signal"
PROB_CAP = 0.85          # never show more than 85% confidence
MAX_PER_SOURCE = 20      # stop one aggregator from flooding the news list


# ----------------------------------------------------------------- prices
def fetch_prices(demo: bool) -> dict[str, pd.DataFrame]:
    symbols = {k: v[0] for k, v in ASSETS.items()} | CONTEXT
    if demo:
        return {k: _synthetic(k) for k in symbols}
    import yfinance as yf

    out: dict[str, pd.DataFrame] = {}
    tickers = list(symbols.values())
    for attempt in range(3):
        raw = yf.download(tickers, period="6y", interval="1d", group_by="ticker",
                          auto_adjust=True, progress=False, threads=True)
        for key, sym in symbols.items():
            if key in out:
                continue
            try:
                df = raw[sym].dropna(subset=["Close"])
            except Exception:
                continue
            if len(df) > 300:
                df.index = pd.to_datetime(df.index).tz_localize(None).normalize()
                out[key] = df[["Open", "High", "Low", "Close", "Volume"]].astype(float)
        missing = [k for k in symbols if k not in out]
        if not missing:
            break
        tickers = [symbols[k] for k in missing]
        print(f"retrying {len(missing)} symbols: {missing}", file=sys.stderr)
        time.sleep(5)
    for k in symbols:
        if k not in out:
            print(f"WARNING: no data for {k}", file=sys.stderr)
    return out


def _synthetic(key: str) -> pd.DataFrame:
    rng = np.random.default_rng(abs(hash(key)) % 2**32)
    idx = pd.bdate_range(end=pd.Timestamp.today().normalize(), periods=1500)
    ret = rng.normal(0.0004, 0.012, len(idx))
    close = 100 * np.exp(np.cumsum(ret))
    hi = close * (1 + np.abs(rng.normal(0, 0.006, len(idx))))
    lo = close * (1 - np.abs(rng.normal(0, 0.006, len(idx))))
    op = np.r_[close[0], close[:-1]]
    return pd.DataFrame({"Open": op, "High": np.maximum.reduce([hi, op, close]),
                         "Low": np.minimum.reduce([lo, op, close]), "Close": close,
                         "Volume": rng.integers(1e5, 1e6, len(idx))}, index=idx)


def add_derived(prices: dict[str, pd.DataFrame]) -> None:
    if "USDINR" not in prices:
        return
    fx = prices["USDINR"]["Close"]
    for key, (_, base, factor) in DERIVED.items():
        if base not in prices:
            continue
        b = prices[base]
        rate = fx.reindex(b.index, method="ffill")
        df = b[["Open", "High", "Low", "Close"]].mul(rate * factor, axis=0)
        df["Volume"] = b["Volume"]
        prices[key] = df.dropna()


# ---------------------------------------------------------------- features
def rsi(s: pd.Series, n: int = 14) -> pd.Series:
    d = s.diff()
    up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    dn = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    return 100 - 100 / (1 + up / dn.replace(0, np.nan))


def atr(df: pd.DataFrame, n: int = 14) -> pd.Series:
    pc = df["Close"].shift()
    tr = pd.concat([df["High"] - df["Low"], (df["High"] - pc).abs(), (df["Low"] - pc).abs()], axis=1).max(axis=1)
    return tr.ewm(alpha=1 / n, adjust=False).mean()


CROSS = ["SP500", "NASDAQ", "NIKKEI", "USDINR", "CRUDE", "GOLD", "VIX", "DXY"]


def build_features(key: str, df: pd.DataFrame, prices: dict[str, pd.DataFrame]) -> pd.DataFrame:
    c = df["Close"]
    f = pd.DataFrame(index=df.index)
    for n in (1, 2, 3, 5, 10, 20):
        f[f"ret{n}"] = c.pct_change(n)
    f["rsi"] = rsi(c) / 100
    ema12, ema26 = c.ewm(span=12).mean(), c.ewm(span=26).mean()
    macd = ema12 - ema26
    f["macd_hist"] = (macd - macd.ewm(span=9).mean()) / c
    sma20, sma50, sma200 = c.rolling(20).mean(), c.rolling(50).mean(), c.rolling(200).mean()
    f["px_sma20"] = c / sma20 - 1
    f["px_sma50"] = c / sma50 - 1
    f["px_sma200"] = c / sma200 - 1
    f["sma20_50"] = sma20 / sma50 - 1
    f["vol20"] = c.pct_change().rolling(20).std()
    f["vol_ratio"] = f["vol20"] / c.pct_change().rolling(100).std()
    f["atr_pct"] = atr(df) / c
    f["from_high"] = c / c.rolling(252).max() - 1
    f["range_pos"] = (c - df["Low"]) / (df["High"] - df["Low"]).replace(0, np.nan)
    f["dow"] = df.index.dayofweek / 4
    # Other markets, aligned by calendar date (as-of). Every value is known
    # before the next session of this asset closes, so there is no look-ahead.
    for other in CROSS:
        if other == key or other not in prices:
            continue
        oc = prices[other]["Close"]
        r = oc.pct_change().reindex(df.index.union(oc.index)).ffill().reindex(df.index)
        f[f"x_{other}"] = r
    return f.replace([np.inf, -np.inf], np.nan)


# ------------------------------------------------------------------ model
def fit_predict(f: pd.DataFrame, close: pd.Series, horizon: int) -> dict | None:
    from sklearn.ensemble import HistGradientBoostingClassifier
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    fwd = close.shift(-horizon) / close - 1
    y = (fwd > 0).astype(float).where(fwd.notna())
    X = f.copy()
    ok = X.notna().all(axis=1)
    X_all, y_all = X[ok], y[ok]
    train_mask = y_all.notna()
    Xl, yl = X_all[train_mask], y_all[train_mask].astype(int)
    if len(Xl) < TEST_DAYS + 300:
        return None

    def models():
        return [
            make_pipeline(StandardScaler(), LogisticRegression(C=0.05, max_iter=500)),
            HistGradientBoostingClassifier(max_depth=3, learning_rate=0.03, max_iter=200,
                                           min_samples_leaf=40, l2_regularization=1.0, random_state=7),
        ]

    def proba(ms, Xp):
        return np.mean([m.predict_proba(Xp)[:, 1] for m in ms], axis=0)

    # Honest out-of-sample test: train on the past, test on the most recent year.
    # A gap of `horizon` rows stops overlapping targets leaking into the test.
    cut = len(Xl) - TEST_DAYS
    Xtr, ytr = Xl.iloc[: cut - horizon], yl.iloc[: cut - horizon]
    Xte, yte = Xl.iloc[cut:], yl.iloc[cut:]
    ms = [m.fit(Xtr, ytr) for m in models()]
    p = proba(ms, Xte)
    pred = (p > 0.5).astype(int)
    acc = float((pred == yte.values).mean())
    base_up = int(ytr.mean() >= 0.5)
    baseline = float((yte.values == base_up).mean())
    conf = np.abs(p - 0.5) >= 0.06
    conf_acc = float((pred[conf] == yte.values[conf]).mean()) if conf.sum() >= 20 else None

    # Refit on everything and predict the latest row
    ms = [m.fit(Xl, yl) for m in models()]
    latest = X_all.iloc[[-1]]
    p_now = float(proba(ms, latest)[0])
    return {
        "prob_up": p_now,
        "test_accuracy": acc,
        "baseline_accuracy": baseline,
        "baseline_label": "always up" if base_up else "always down",
        "confident_accuracy": conf_acc,
        "confident_share": float(conf.mean()),
        "n_test": int(len(yte)),
        "as_of": latest.index[0].strftime("%Y-%m-%d"),
    }


# ------------------------------------------------------------------- news
FIN_LEXICON = {
    "surge": 2.5, "surges": 2.5, "soar": 2.5, "soars": 2.5, "rally": 2.2, "rallies": 2.2, "jumps": 2.0,
    "gains": 1.8, "gain": 1.5, "rises": 1.5, "rise": 1.2, "climbs": 1.6, "record": 1.2, "high": 0.6,
    "bullish": 2.5, "upgrade": 2.0, "upgraded": 2.0, "beats": 2.0, "outperform": 2.0, "buy": 1.0,
    "inflows": 1.5, "rebound": 1.8, "recovers": 1.6, "boost": 1.6, "strong": 1.4, "profit": 1.2,
    "plunge": -3.0, "plunges": -3.0, "crash": -3.2, "crashes": -3.2, "slump": -2.6, "slumps": -2.6,
    "tumble": -2.6, "tumbles": -2.6, "falls": -1.8, "fall": -1.5, "drops": -1.8, "slips": -1.4,
    "declines": -1.6, "sinks": -2.2, "bearish": -2.5, "downgrade": -2.2, "downgraded": -2.2,
    "misses": -2.0, "selloff": -2.6, "sell-off": -2.6, "outflows": -1.6, "loss": -1.6, "losses": -1.8,
    "weak": -1.4, "fears": -1.8, "recession": -2.2, "inflation": -0.8, "tariff": -1.0, "tariffs": -1.0,
    "war": -2.0, "probe": -1.6, "fraud": -2.8, "default": -2.4, "volatile": -0.8, "lower": -1.0,
    "higher": 0.8, "cut": 0.3, "hike": -0.6,
}


WAR_RE = re.compile(WAR_WORDS, re.I)
WAR_EX = re.compile(WAR_EXCLUDE, re.I)


ATTACK_RE = re.compile(ATTACK_WORDS, re.I)


def is_war(title: str) -> bool:
    if WAR_EX.search(title):
        return False
    if WAR_RE.search(title):
        return True
    low = f" {title.lower()} "
    hot_spot = any(w in low for k, words in WAR_THEMES.items() for w in words)
    return hot_spot and bool(ATTACK_RE.search(title))


def war_tone(title: str) -> int:
    """+1 calming, -1 escalation, 0 neutral update."""
    low = title.lower()
    esc = sum(w in low for w in ESCALATION)
    calm = sum(w in low for w in CALMING)
    return 1 if calm > esc else -1 if esc > calm else 0


def fetch_news(demo: bool) -> tuple[list[dict], list[dict]]:
    from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer

    sia = SentimentIntensityAnalyzer()
    sia.lexicon.update(FIN_LEXICON)
    if demo:
        raw = [("Demo", "Sensex surges 600 points as banks rally", "https://example.com/1", "india", datetime.now(timezone.utc)),
               ("Demo", "Gold slips as dollar firms ahead of Fed", "https://example.com/2", "metal", datetime.now(timezone.utc)),
               ("Demo", "Wall Street ends higher on tech gains", "https://example.com/3", "global", datetime.now(timezone.utc)),
               ("Demo", "Oil jumps as missile strikes escalate conflict in Middle East", "https://example.com/4", "war:global", datetime.now(timezone.utc)),
               ("Demo", "Indian Army on alert after border clash along LAC in Ladakh", "https://example.com/5", "war:india", datetime.now(timezone.utc)),
               ("Demo", "Russia Ukraine ceasefire talks resume in Geneva", "https://example.com/6", "war:global", datetime.now(timezone.utc))]
    else:
        import feedparser
        import requests

        raw = []
        cutoff = datetime.now(timezone.utc) - timedelta(hours=48)
        feeds = NEWS_FEEDS + [(s_, u_, "war:" + t_) for s_, u_, t_ in WAR_FEEDS]
        for source, url, topic in feeds:
            try:
                r = requests.get(url, timeout=15, headers={"User-Agent": "Mozilla/5.0 (stock-market-monitor)"})
                feed = feedparser.parse(r.content)
            except Exception as e:  # one dead feed must not stop the run
                print(f"news feed failed: {url}: {e}", file=sys.stderr)
                continue
            for e in feed.entries[:60]:
                t = e.get("published_parsed") or e.get("updated_parsed")
                when = datetime(*t[:6], tzinfo=timezone.utc) if t else datetime.now(timezone.utc)
                if when < cutoff:
                    continue
                title = re.sub(r"\s+", " ", e.get("title", "")).strip()
                src = source
                if source == "Google News" and " - " in title:  # "Headline - Publisher"
                    title, src = title.rsplit(" - ", 1)
                if title:
                    raw.append((src, title, e.get("link", ""), topic, when))
    seen, items, war, per_src = set(), [], [], {}
    for src, title, link, topic, when in sorted(raw, key=lambda x: x[4], reverse=True):
        norm = re.sub(r"[^a-z0-9 ]", "", title.lower())[:80]
        if norm in seen:
            continue
        from_war_feed = topic.startswith("war:")
        war_hit = is_war(title)
        if war_hit and src in WAR_SOURCE_BLOCK:
            continue
        if from_war_feed and not war_hit:
            continue  # broad world feeds: keep only real conflict stories
        bucket = "war" if war_hit else "mkt"
        if per_src.get((src, bucket), 0) >= MAX_PER_SOURCE:
            continue
        seen.add(norm)
        per_src[(src, bucket)] = per_src.get((src, bucket), 0) + 1
        low = f" {title.lower()} "
        sent = round(sia.polarity_scores(title)["compound"], 3)
        if war_hit:
            themes = [k for k, words in WAR_THEMES.items() if any(w in low for w in words)] or ["Other"]
            india = any(w in low for w in INDIA_WORDS) or topic == "war:india"
            war.append({"title": title, "link": link, "source": src, "published": when.isoformat(), "tone": war_tone(title),
                        "region": "india" if india else "global", "themes": themes,
                        "angles": [k for k, words in MARKET_ANGLE.items() if any(w in low for w in words)]})
        if not from_war_feed:
            tags = [k for k, words in KEYWORDS.items() if any(w in low for w in words)]
            items.append({"title": title, "link": link, "source": src, "topic": topic,
                          "published": when.isoformat(), "sentiment": sent, "assets": tags})
    return items[:250], war[:150]


def news_sentiment(items: list[dict], key: str | None = None, topic: str | None = None) -> tuple[float, int]:
    now = datetime.now(timezone.utc)
    w_sum = s_sum = 0.0
    n = 0
    for it in items:
        if key and key not in it["assets"]:
            continue
        if topic and it["topic"] != topic:
            continue
        age_h = (now - datetime.fromisoformat(it["published"])).total_seconds() / 3600
        w = math.exp(-age_h / 24)
        w_sum += w
        s_sum += w * it["sentiment"]
        n += 1
    return (s_sum / w_sum if w_sum else 0.0), n


def war_summary(items: list[dict]) -> dict:
    """Summarise conflict news. Tension compares today's escalation-vs-calming balance with
    previous days (once there are 10+ days of history); before that it uses a fixed scale,
    since conflict news always leans negative."""
    now = datetime.now(timezone.utc)
    recent = [i for i in items if (now - datetime.fromisoformat(i["published"])).total_seconds() < 86400]
    neg = [i for i in recent if i["tone"] < 0]
    neg_share = len(neg) / len(recent) if recent else 0.0
    # Tension 0-100: half from how negative the last day's conflict headlines are, half from how many there are.
    calm_share = sum(1 for i in recent if i["tone"] > 0) / len(recent) if recent else 0.0
    raw = neg_share - calm_share
    hist_path = DATA / "war_history.json"
    hist = json.loads(hist_path.read_text()) if hist_path.exists() else {}
    hist[datetime.now(IST).strftime("%Y-%m-%d")] = round(raw, 4)
    hist = dict(sorted(hist.items())[-90:])
    hist_path.write_text(json.dumps(hist, separators=(",", ":")))
    past = list(hist.values())[:-1]
    if len(past) >= 10:
        tension = round(100 * sum(v <= raw for v in past) / len(past))
    else:
        tension = round(max(0.0, min(100.0, 50 + 100 * (raw - 0.35))))
    themes: dict[str, int] = {}
    for i in items:
        for t in i["themes"]:
            themes[t] = themes.get(t, 0) + 1
    return {
        "tension": tension, "count_24h": len(recent), "escalation_share": round(neg_share, 3), "calming_share": round(calm_share, 3),
        "india": sum(1 for i in items if i["region"] == "india"), "global": sum(1 for i in items if i["region"] == "global"),
        "themes": dict(sorted(themes.items(), key=lambda kv: -kv[1])), "items": items,
        "tension_method": "vs last %d days" % len(past) if len(past) >= 10 else "fixed scale (history building)",
    }


# ---------------------------------------------------------- track record
def update_track(track: list[dict], prices: dict[str, pd.DataFrame], new_preds: list[dict]) -> list[dict]:
    by_key = {(t["asset"], t["horizon"], t["as_of"]): t for t in track}
    for p in new_preds:  # newest prediction for the same starting day wins until resolved
        k = (p["asset"], p["horizon"], p["as_of"])
        if k not in by_key or by_key[k].get("hit") is None:
            by_key[k] = p
    for t in by_key.values():
        if t.get("hit") is not None or t["asset"] not in prices:
            continue
        c = prices[t["asset"]]["Close"]
        after = c[c.index > pd.Timestamp(t["as_of"])]
        if len(after) >= t["horizon"]:
            end = after.iloc[t["horizon"] - 1]
            move = end / t["last_close"] - 1
            t["target_date"] = after.index[t["horizon"] - 1].strftime("%Y-%m-%d")
            t["actual_move_pct"] = round(move * 100, 3)
            t["actual"] = "up" if move > 0 else "down"
            t["hit"] = "skip" if t["call"] == "neutral" else (t["call"] == t["actual"])
    cutoff = (datetime.now() - timedelta(days=400)).strftime("%Y-%m-%d")
    return sorted([t for t in by_key.values() if t["as_of"] >= cutoff], key=lambda t: (t["as_of"], t["asset"]))


# ------------------------------------------------------------------- main
def r(x, n=2):
    return None if x is None or (isinstance(x, float) and not math.isfinite(x)) else round(float(x), n)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--demo", action="store_true")
    args = ap.parse_args()
    HIST.mkdir(parents=True, exist_ok=True)

    prices = fetch_prices(args.demo)
    add_derived(prices)
    news, war_news = fetch_news(args.demo)
    print(f"prices for {len(prices)} series, {len(news)} headlines, {len(war_news)} conflict headlines")

    catalog = {k: (v[1], v[2], v[3]) for k, v in ASSETS.items()}
    catalog |= {k: (v[0], "metal", "INR") for k, v in DERIVED.items()}

    assets, preds = [], []
    for key, (name, group, ccy) in catalog.items():
        if key not in prices:
            continue
        df = prices[key]
        c = df["Close"]
        feats = build_features(key, df, prices)
        sent, n_news = news_sentiment(news, key=key)
        tilt = max(-NEWS_TILT_MAX, min(NEWS_TILT_MAX, sent * 0.08)) if n_news >= 2 else 0.0
        a_atr = float(atr(df).iloc[-1])
        last = float(c.iloc[-1])
        pred_out = {}
        for h in (1, 5):
            m = fit_predict(feats, c, h)
            if not m:
                continue
            # Cap extremes: a daily market model that says 95% is overconfident, not insightful.
            p = min(PROB_CAP, max(1 - PROB_CAP, m["prob_up"] + tilt))
            edge = m["test_accuracy"] - m["baseline_accuracy"]
            # Only make a directional call where the model beat the lazy guess in testing.
            if edge <= 0 or abs(p - 0.5) < NEUTRAL_BAND:
                call = "neutral"
            else:
                call = "up" if p > 0.5 else "down"
            band = a_atr * math.sqrt(h)
            pred_out[f"h{h}"] = {
                "prob_up": r(p, 3), "model_prob_up": r(m["prob_up"], 3), "news_tilt": r(tilt, 3),
                "call": call, "edge": r(edge, 3), "range_low": r(last - band), "range_high": r(last + band),
                "test_accuracy": r(m["test_accuracy"], 3), "baseline_accuracy": r(m["baseline_accuracy"], 3),
                "baseline_label": m["baseline_label"], "confident_accuracy": r(m["confident_accuracy"], 3),
                "confident_share": r(m["confident_share"], 3), "n_test": m["n_test"],
            }
            preds.append({"asset": key, "horizon": h, "as_of": m["as_of"], "last_close": r(last, 4),
                          "prob_up": r(p, 3), "call": call, "made_at": datetime.now(IST).isoformat(timespec="minutes"),
                          "target_date": None, "actual": None, "actual_move_pct": None, "hit": None})
        f_last = feats.iloc[-1]
        sma50 = c.rolling(50).mean().iloc[-1]
        sma200 = c.rolling(200).mean().iloc[-1]
        trend = "up" if last > sma50 > sma200 else "down" if last < sma50 < sma200 else "sideways"
        assets.append({
            "id": key, "name": name, "group": group, "currency": ccy, "symbol": ASSETS.get(key, ("",))[0],
            "last": r(last), "date": c.index[-1].strftime("%Y-%m-%d"),
            "change_pct": r((c.iloc[-1] / c.iloc[-2] - 1) * 100), "change": r(c.iloc[-1] - c.iloc[-2]),
            "week_pct": r((c.iloc[-1] / c.iloc[-6] - 1) * 100), "month_pct": r((c.iloc[-1] / c.iloc[-22] - 1) * 100),
            "year_pct": r((c.iloc[-1] / c.iloc[-253] - 1) * 100) if len(c) > 253 else None,
            "high_52w": r(c.iloc[-252:].max()), "low_52w": r(c.iloc[-252:].min()),
            "rsi": r(f_last["rsi"] * 100, 1), "trend": trend, "atr": r(a_atr),
            "volatility_pct": r(f_last["vol20"] * math.sqrt(252) * 100, 1),
            "news_sentiment": r(sent, 3), "news_count": n_news,
            "spark": [r(x) for x in c.iloc[-30:].tolist()],
            "prediction": pred_out,
        })
        h = df.iloc[-520:]
        (HIST / f"{key}.json").write_text(json.dumps({
            "id": key, "t": [d.strftime("%Y-%m-%d") for d in h.index],
            "o": [r(x) for x in h["Open"]], "h": [r(x) for x in h["High"]],
            "l": [r(x) for x in h["Low"]], "c": [r(x) for x in h["Close"]],
            "v": [int(x) if math.isfinite(x) else 0 for x in h["Volume"]],
        }, separators=(",", ":")))

    track_path = DATA / "track.json"
    track = json.loads(track_path.read_text()) if track_path.exists() else []
    track = update_track(track, prices, preds)
    track_path.write_text(json.dumps(track, separators=(",", ":")))

    def ctx(k):
        if k not in prices:
            return None
        c = prices[k]["Close"]
        return {"last": r(c.iloc[-1]), "change_pct": r((c.iloc[-1] / c.iloc[-2] - 1) * 100)}

    mood = {}
    for topic in ("india", "global", "metal"):
        s, n = news_sentiment(news, topic=topic)
        grp = [a for a in assets if (a["group"].startswith(topic)) and a["prediction"].get("h1")]
        breadth = np.mean([a["prediction"]["h1"]["prob_up"] for a in grp]) if grp else 0.5
        score = 50 + 60 * (breadth - 0.5) + 25 * s
        mood[topic] = {"score": r(max(0, min(100, score)), 0), "news_sentiment": r(s, 3), "news_count": n,
                       "avg_prob_up": r(breadth, 3)}

    latest = {
        "generated_at": datetime.now(IST).isoformat(timespec="minutes"),
        "demo": args.demo,
        "assets": assets,
        "context": {k: ctx(k) for k in CONTEXT},
        "mood": mood,
        "news": news,
        "war": war_summary(war_news),
    }
    (DATA / "latest.json").write_text(json.dumps(latest, ensure_ascii=False, separators=(",", ":")))
    print(f"wrote {len(assets)} assets, {len(preds)} predictions, {len(track)} tracked")


if __name__ == "__main__":
    main()
