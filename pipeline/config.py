"""What the app tracks. Edit these lists to add or remove assets and news feeds."""

# id: (yahoo symbol, display name, group, currency)
ASSETS = {
    # India indices
    "NIFTY50":   ("^NSEI",    "NIFTY 50",        "india_index", "INR"),
    "SENSEX":    ("^BSESN",   "SENSEX",          "india_index", "INR"),
    "BANKNIFTY": ("^NSEBANK", "NIFTY Bank",      "india_index", "INR"),
    "NIFTYIT":   ("^CNXIT",   "NIFTY IT",        "india_index", "INR"),
    # India stocks (large caps)
    "RELIANCE":   ("RELIANCE.NS",   "Reliance Industries", "india_stock", "INR"),
    "HDFCBANK":   ("HDFCBANK.NS",   "HDFC Bank",           "india_stock", "INR"),
    "ICICIBANK":  ("ICICIBANK.NS",  "ICICI Bank",          "india_stock", "INR"),
    "INFY":       ("INFY.NS",       "Infosys",             "india_stock", "INR"),
    "TCS":        ("TCS.NS",        "TCS",                 "india_stock", "INR"),
    "BHARTIARTL": ("BHARTIARTL.NS", "Bharti Airtel",       "india_stock", "INR"),
    "SBIN":       ("SBIN.NS",       "State Bank of India", "india_stock", "INR"),
    "ITC":        ("ITC.NS",        "ITC",                 "india_stock", "INR"),
    "LT":         ("LT.NS",         "Larsen & Toubro",     "india_stock", "INR"),
    "HINDUNILVR": ("HINDUNILVR.NS", "Hindustan Unilever",  "india_stock", "INR"),
    "KOTAKBANK":  ("KOTAKBANK.NS",  "Kotak Mahindra Bank", "india_stock", "INR"),
    "AXISBANK":   ("AXISBANK.NS",   "Axis Bank",           "india_stock", "INR"),
    "BAJFINANCE": ("BAJFINANCE.NS", "Bajaj Finance",       "india_stock", "INR"),
    "MARUTI":     ("MARUTI.NS",     "Maruti Suzuki",       "india_stock", "INR"),
    "SUNPHARMA":  ("SUNPHARMA.NS",  "Sun Pharma",          "india_stock", "INR"),
    "MM":         ("M&M.NS",        "Mahindra & Mahindra", "india_stock", "INR"),
    "TITAN":      ("TITAN.NS",      "Titan",               "india_stock", "INR"),
    "ADANIENT":   ("ADANIENT.NS",   "Adani Enterprises",   "india_stock", "INR"),
    # Global
    "SP500":   ("^GSPC",     "S&P 500 (US)",       "global", "USD"),
    "NASDAQ":  ("^IXIC",     "Nasdaq (US)",        "global", "USD"),
    "DOW":     ("^DJI",      "Dow Jones (US)",     "global", "USD"),
    "FTSE":    ("^FTSE",     "FTSE 100 (UK)",      "global", "GBP"),
    "DAX":     ("^GDAXI",    "DAX (Germany)",      "global", "EUR"),
    "NIKKEI":  ("^N225",     "Nikkei 225 (Japan)", "global", "JPY"),
    "HANGSENG":("^HSI",      "Hang Seng (HK)",     "global", "HKD"),
    "SHANGHAI":("000001.SS", "Shanghai Composite", "global", "CNY"),
    "CRUDE":   ("CL=F",      "Crude oil (WTI)",    "global", "USD"),
    "USDINR":  ("INR=X",     "USD / INR",          "global", "INR"),
    # Metals
    "GOLD":    ("GC=F", "Gold (USD/oz)",   "metal", "USD"),
    "SILVER":  ("SI=F", "Silver (USD/oz)", "metal", "USD"),
}

# Context series used as model inputs and mood gauges (not shown as cards)
CONTEXT = {"VIX": "^VIX", "INDIAVIX": "^INDIAVIX", "DXY": "DX-Y.NYB"}

# Derived rupee prices for metals (international parity, excludes import duty and GST)
TROY_OZ_G = 31.1035
DERIVED = {
    "GOLD_INR":   ("Gold ₹ / 10 g (intl. parity)",  "GOLD",   10 / TROY_OZ_G),
    "SILVER_INR": ("Silver ₹ / kg (intl. parity)",  "SILVER", 1000 / TROY_OZ_G),
}

def gnews(q):
    from urllib.parse import quote
    return f"https://news.google.com/rss/search?q={quote(q)}+when:2d&hl=en-IN&gl=IN&ceid=IN:en"

# (source label, url, topic)
NEWS_FEEDS = [
    ("Economic Times", "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms", "india"),
    ("Moneycontrol", "https://www.moneycontrol.com/rss/marketreports.xml", "india"),
    ("Moneycontrol", "https://www.moneycontrol.com/rss/business.xml", "india"),
    ("Livemint", "https://www.livemint.com/rss/markets", "india"),
    ("Business Standard", "https://www.business-standard.com/rss/markets-106.rss", "india"),
    ("Hindu BusinessLine", "https://www.thehindubusinessline.com/markets/feeder/default.rss", "india"),
    ("Google News", gnews("Sensex Nifty"), "india"),
    ("Google News", gnews("Indian stock market"), "india"),
    ("Google News", gnews("RBI policy"), "india"),
    ("Google News", gnews("FII DII flows India"), "india"),
    ("CNBC", "https://www.cnbc.com/id/100003114/device/rss/rss.html", "global"),
    ("CNBC Markets", "https://www.cnbc.com/id/20910258/device/rss/rss.html", "global"),
    ("Google News", gnews("Wall Street stocks"), "global"),
    ("Google News", gnews("Federal Reserve rates"), "global"),
    ("Google News", gnews("global markets Asia Europe stocks"), "global"),
    ("Google News", gnews("crude oil prices"), "global"),
    ("Google News", gnews("gold price"), "metal"),
    ("Google News", gnews("silver price"), "metal"),
    ("Google News", gnews("gold rate India MCX"), "metal"),
]

# Keywords that link a headline to an asset (lowercase)
KEYWORDS = {
    "NIFTY50": ["nifty", "sensex", "dalal street", "indian market", "indian stock", "indian equities"],
    "SENSEX": ["sensex", "nifty", "bse", "dalal street"],
    "BANKNIFTY": ["bank nifty", "banking stocks", "psu bank", "rbi", "private bank"],
    "NIFTYIT": ["nifty it", "it stocks", "infosys", "tcs", "wipro", "hcl tech", "tech mahindra"],
    "RELIANCE": ["reliance", "ril ", "jio", "mukesh ambani"],
    "HDFCBANK": ["hdfc bank"],
    "ICICIBANK": ["icici bank"],
    "INFY": ["infosys"],
    "TCS": ["tcs", "tata consultancy"],
    "BHARTIARTL": ["airtel", "bharti"],
    "SBIN": ["sbi ", "state bank"],
    "ITC": ["itc "],
    "LT": ["larsen", "l&t"],
    "HINDUNILVR": ["hindustan unilever", "hul "],
    "KOTAKBANK": ["kotak"],
    "AXISBANK": ["axis bank"],
    "BAJFINANCE": ["bajaj finance"],
    "MARUTI": ["maruti"],
    "SUNPHARMA": ["sun pharma"],
    "MM": ["mahindra", "m&m"],
    "TITAN": ["titan"],
    "ADANIENT": ["adani"],
    "SP500": ["s&p", "wall street", "us stocks", "fed ", "federal reserve"],
    "NASDAQ": ["nasdaq", "tech stocks", "nvidia", "apple", "microsoft"],
    "DOW": ["dow"],
    "FTSE": ["ftse", "london stocks", "uk stocks", "bank of england"],
    "DAX": ["dax", "german stocks", "european stocks", "ecb"],
    "NIKKEI": ["nikkei", "japan stocks", "bank of japan", "boj"],
    "HANGSENG": ["hang seng", "hong kong stocks"],
    "SHANGHAI": ["shanghai", "china stocks", "chinese stocks", "pboc"],
    "CRUDE": ["crude", "oil price", "brent", "opec"],
    "USDINR": ["rupee", "usd/inr", "dollar index", "forex"],
    "GOLD": ["gold"],
    "SILVER": ["silver"],
    "GOLD_INR": ["gold"],
    "SILVER_INR": ["silver"],
}
