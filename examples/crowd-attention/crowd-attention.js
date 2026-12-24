const fs = require("node:fs");
const path = require("node:path");

const API_URL = "https://api.assetfeed.com/api/v2/get_chart_data";
const DAYS = 7;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function dayName(date) {
  return WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
}

function isWeekend(date) {
  return ["Sat", "Sun"].includes(dayName(date));
}

async function fetchSeries(ticker, kind, { apiKey, fetchImpl }) {
  const query = new URLSearchParams({ class: "stock", identifier: ticker, kind, days: String(DAYS) });
  const response = await fetchImpl(`${API_URL}?${query}`, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    signal: AbortSignal.timeout(15000)
  });

  if ([401, 403, 429].includes(response.status)) {
    const reason = response.status === 429 ? "request limit reached" : "API key rejected";
    throw Object.assign(new Error(`AssetFeed: ${reason} (HTTP ${response.status})`), { fatal: true });
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const body = await response.json();
  if (!body.success || !Array.isArray(body.data?.series)) throw new Error("unexpected reply");

  // A null day means there is too little to tell. It is not a zero.
  return body.data.series
    .filter((point) => typeof point.value === "number")
    .sort((a, b) => a.date.localeCompare(b.date));
}

function mentionsText(series) {
  const latest = series.at(-1);
  if (!latest) return "no mention data";

  let text = `${latest.value} mentions on ${dayName(latest.date)} ${latest.date}`;

  // Stocks are talked about much less on weekends, so only weekdays are averaged
  // and a weekend day gets no average: 7 days hold too few of them.
  const earlier = series.slice(0, -1).filter((point) => !isWeekend(point.date));
  if (!isWeekend(latest.date) && earlier.length >= 2) {
    const average = earlier.reduce((sum, point) => sum + point.value, 0) / earlier.length;
    text += ` (other weekdays average ${Math.round(average)})`;
  }
  return text;
}

function moodText(series) {
  const latest = series.at(-1);
  return latest ? `mood ${latest.value} on ${dayName(latest.date)} ${latest.date}` : "no mood data";
}

async function buildCrowdBlock(payload, { apiKey, fetchImpl = fetch }) {
  const rows = payload?.data?.researchWatchlist;
  const tickers = [...new Set((Array.isArray(rows) ? rows : []).map((row) => row.ticker).filter(Boolean))];
  if (tickers.length === 0) return "";

  const options = { apiKey, fetchImpl };
  const lines = ["Crowd attention (AssetFeed). Mood: 0 is very bearish, 100 is very bullish."];

  for (const ticker of tickers) {
    try {
      const mentions = await fetchSeries(ticker, "mentions", options);
      const index = await fetchSeries(ticker, "index", options);
      lines.push(`${ticker}: ${mentionsText(mentions)} | ${moodText(index)}`);
    } catch (error) {
      if (error.fatal) throw error;
      lines.push(`${ticker}: no crowd data (${error.message})`);
    }
  }

  lines.push("Research context only, not a trading signal.");
  return lines.join("\n");
}

async function main() {
  const inputPath = process.argv[2];
  const apiKey = process.env.ASSETFEED_API_KEY;

  if (!inputPath) throw new Error("Usage: node crowd-attention.js ../payloads/research-watchlist.json");
  if (!apiKey) throw new Error("Set the ASSETFEED_API_KEY environment variable first.");

  const payload = JSON.parse(fs.readFileSync(path.resolve(inputPath), "utf8"));
  const block = await buildCrowdBlock(payload, { apiKey });

  if (block) console.log(block);
  else console.error("No research watchlist tickers in this payload.");
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { buildCrowdBlock };
