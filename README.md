# Stock Market Monitor

A phone-friendly dashboard for the Indian market, major world markets, and gold & silver. It updates itself twice a day and gives news-aware predictions with an honest track record.

**Open it:** https://ishaanrastogi.github.io/stock-market-monitor/ (works in Chrome on Android and on Mac; on Android use *Add to Home screen* to install it like an app).

## What's inside

- **India:** NIFTY 50, SENSEX, NIFTY Bank, NIFTY IT and 18 large-cap stocks, with a heatmap of today's moves or tomorrow's odds.
- **Global:** S&P 500, Nasdaq, Dow, FTSE, DAX, Nikkei, Hang Seng, Shanghai, crude oil, USD/INR, plus the VIX, India VIX and dollar index.
- **Gold & silver:** USD prices and rupee prices (per 10 g and per kg, international parity), gold/silver ratio.
- **News:** headlines from Economic Times, Moneycontrol, Livemint, Business Standard, BusinessLine, CNBC and Google News, each scored positive / neutral / negative and linked to the assets it mentions.
- **Charts:** tap any asset for candlestick or line charts (1M to 2Y), 20 and 50-day averages, and the predicted range.
- **Accuracy:** every prediction is saved and later checked against the real close, so you can see how often it's right.

## Nova AI

Tap **Ask Nova** (bottom right) to talk to Nova, Ishaan's AI assistant. She can see everything on the dashboard (prices, trends, predictions, accuracy, headlines) and answers by text or voice (mic and speaker use Chrome's built-in speech).

- **Full chat:** tap ⚙ in Nova's panel and paste a free Groq API key from https://console.groq.com/keys. The key is stored only in that browser's local storage and is sent only to Groq. It is never in this repo.
- **Without a key:** Nova still answers quick questions about prices, predictions, movers, news and accuracy from the dashboard data.

Her code is in `nova.js`; her images are in `assets/nova/` (from the Nova-AI project).

## How predictions work

For each asset, two models (logistic regression and gradient boosting) look at recent price action (returns, RSI, MACD, moving averages, volatility) and what other markets did (US stocks, Nikkei, USD/INR, crude, gold, VIX, dollar). Recent news sentiment can nudge the result by at most 4 points.

Each model is tested on the most recent year of data it never saw, and the app shows that score next to a "lazy guess" (always calling the usual direction). Calls too close to 50/50 are shown as "no clear signal".

**No model can predict markets perfectly.** Daily moves are mostly noise, so even good models are right only a bit more than half the time. Treat predictions as odds, not certainties. This is not financial advice.

## How it updates

`.github/workflows/update.yml` runs `pipeline/update.py` at 7:00 AM IST (after the US close, before India opens) and 4:30 PM IST (after India closes) on trading days. It writes fresh JSON into `data/`, and GitHub Pages serves the static site. You can also run it by hand from the **Actions** tab ("Run workflow").

## Files

| Path | What it is |
|---|---|
| `index.html`, `style.css`, `app.js` | The dashboard (plain HTML/JS, no build step) |
| `nova.js`, `assets/nova/` | Nova AI chat assistant |
| `pipeline/config.py` | Which assets and news feeds to track |
| `pipeline/update.py` | Fetches data, trains models, writes `data/*.json` |
| `data/latest.json` | Current prices, predictions, news, mood |
| `data/history/*.json` | Two years of daily prices per asset |
| `data/track.json` | Every prediction and whether it came true |

Run locally: `pip install -r requirements.txt && python pipeline/update.py && python -m http.server`, then open http://localhost:8000. Use `--demo` for offline synthetic data.

Charts use [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts) (Apache 2.0, vendored in `assets/vendor`).

Team Alphard.
