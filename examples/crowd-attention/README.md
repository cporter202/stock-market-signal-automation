# Crowd Attention

This example reads the tickers from a `research_watchlist.created` payload and prints one line per ticker: how often people wrote about the stock and what the mood was. Put these lines under the Discord alert before it goes out.

The numbers come from [AssetFeed](https://assetfeed.com/market-data/api?utm_source=github&utm_medium=pr&utm_campaign=integrations&utm_content=stock-market-signal-automation). It provides no prices, and nothing here is a trading signal.

## Run

Needs Node 18 or newer, no packages to install, and an AssetFeed API key in `ASSETFEED_API_KEY`.

```bash
export ASSETFEED_API_KEY=your_key   # PowerShell: $env:ASSETFEED_API_KEY="your_key"
node ../discord-formatter/format-discord-message.js your-watchlist.json
node crowd-attention.js your-watchlist.json
```

`your-watchlist.json` is a delivery you received. The tickers in `../payloads/research-watchlist.json` are fictional, so that file runs but has no crowd data.

## Output

The ticker and numbers below are invented:

```text
Crowd attention (AssetFeed). Mood: 0 is very bearish, 100 is very bullish.
DEMOA: 150 mentions on Tue 2026-10-06 (other weekdays average 105) | mood 62 on Tue 2026-10-06
Research context only, not a trading signal.
```

## Reading the lines

- The data is delayed. Each value carries its own date, which can be two days old.
- The script asks for the last 7 days.
- Stocks are talked about much less on weekends, so the average uses weekdays only and a weekend day is shown without one. Market holidays still count as weekdays.
- A day without a value is skipped, not counted as zero.
- Each ticker takes two requests.

## Test

The tests use made-up replies and need no key:

```bash
node --test
```
