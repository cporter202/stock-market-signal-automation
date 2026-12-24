const test = require("node:test");
const assert = require("node:assert");

const { buildCrowdBlock } = require("./crowd-attention.js");

// Invented replies: 7 days, Wednesday to Tuesday, the newest two days before "today" (Thursday 2026-10-08).
const DATES = [
  "2026-09-30",
  "2026-10-01",
  "2026-10-02",
  "2026-10-03",
  "2026-10-04",
  "2026-10-05",
  "2026-10-06"
];
const MENTIONS = [100, 120, 110, 20, 30, 90, 150];
const MOOD = [40, 45, 50, 55, 60, 58, 62];

function payload(...tickers) {
  return {
    event: "research_watchlist.created",
    dateKey: "2026-10-08",
    data: { researchWatchlist: tickers.map((ticker) => ({ ticker })) }
  };
}

function series(values, end = values.length) {
  return values.slice(0, end).map((value, i) => ({ date: DATES[i], value }));
}

function reply(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function mockApi({ mentions = series(MENTIONS), index = series(MOOD), status = {} } = {}) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const parsed = new URL(url);
    const query = Object.fromEntries(parsed.searchParams);
    calls.push({ path: parsed.origin + parsed.pathname, query, headers: options.headers });
    const code = status[query.identifier];
    if (code) return reply(code, { success: false, error: { code: "x", message: "x" } });
    const data = { kind: query.kind, series: query.kind === "mentions" ? mentions : index };
    return reply(200, { success: true, data, meta: null });
  };
  return { calls, fetchImpl };
}

function build(input, api) {
  return buildCrowdBlock(input, { apiKey: "test-key", fetchImpl: api.fetchImpl });
}

test("asks for 7 days of mentions and index for each ticker once", async () => {
  const api = mockApi();
  await build(payload("DEMOA", "DEMOB", "DEMOA"), api);

  assert.deepStrictEqual(
    api.calls.map((c) => `${c.query.identifier} ${c.query.kind}`),
    ["DEMOA mentions", "DEMOA index", "DEMOB mentions", "DEMOB index"]
  );
  for (const call of api.calls) {
    assert.strictEqual(call.path, "https://api.assetfeed.com/api/v2/get_chart_data");
    assert.strictEqual(call.query.class, "stock");
    assert.strictEqual(call.query.days, "7");
    assert.strictEqual(call.headers.Authorization, "Bearer test-key");
  }
});

test("shows the latest day, the weekday average and the mood", async () => {
  const text = await build(payload("DEMOA"), mockApi());

  // Weekdays before Tue 10-06: 100, 120, 110, 90. The weekend (20, 30) stays out.
  assert.match(text, /^DEMOA: 150 mentions on Tue 2026-10-06 \(other weekdays average 105\) \| mood 62 on Tue 2026-10-06$/m);
  assert.match(text, /0 is very bearish, 100 is very bullish/);
  assert.match(text, /not a trading signal/i);
});

test("gives no average when the latest day is on a weekend", async () => {
  for (const end of [4, 5]) {
    const api = mockApi({ mentions: series(MENTIONS, end), index: series(MOOD, end) });
    const line = (await build(payload("DEMOA"), api)).split("\n").find((l) => l.startsWith("DEMOA"));

    assert.match(line, new RegExp(`${MENTIONS[end - 1]} mentions on (Sat|Sun) `));
    assert.doesNotMatch(line, /average/);
  }
});

test("gives no average with fewer than two earlier weekdays", async () => {
  const api = mockApi({ mentions: series(MENTIONS, 2) });

  assert.doesNotMatch(await build(payload("DEMOA"), api), /average/);
});

test("skips null days instead of counting them as zero", async () => {
  const api = mockApi({
    mentions: series([100, null, 110, 20, 30, 90, null]),
    index: series([40, 45, null, 55, 60, 58, null])
  });
  const text = await build(payload("DEMOA"), api);

  assert.match(text, /90 mentions on Mon 2026-10-05 \(other weekdays average 105\)/);
  assert.match(text, /mood 58 on Mon 2026-10-05/);
});

test("says so when a series has no days with a value", async () => {
  const api = mockApi({ index: series([null, null, null]) });
  const text = await build(payload("DEMOA"), api);

  assert.match(text, /150 mentions on Tue 2026-10-06 .*\| no mood data/);
});

test("keeps the other tickers when one lookup fails", async () => {
  const api = mockApi({ status: { DEMOA: 422 } });
  const text = await build(payload("DEMOA", "DEMOB"), api);

  assert.match(text, /^DEMOA: no crowd data \(HTTP 422\)$/m);
  assert.match(text, /^DEMOB: 150 mentions/m);
});

test("stops on a rejected key or a request limit", async () => {
  for (const code of [401, 403, 429]) {
    const api = mockApi({ status: { DEMOA: code } });
    await assert.rejects(build(payload("DEMOA", "DEMOB"), api), new RegExp(`HTTP ${code}`));
    assert.strictEqual(api.calls.length, 1);
  }
});

test("keeps going after a network error", async () => {
  const api = mockApi();
  const fetchImpl = async (url, options) => {
    if (url.includes("DEMOA")) throw new TypeError("fetch failed");
    return api.fetchImpl(url, options);
  };
  const text = await build(payload("DEMOA", "DEMOB"), { fetchImpl });

  assert.match(text, /^DEMOA: no crowd data \(fetch failed\)$/m);
  assert.match(text, /^DEMOB: 150 mentions/m);
});

test("does nothing without watchlist tickers", async () => {
  const api = mockApi();

  assert.strictEqual(await build({ event: "confirmed_buys.created", data: { confirmedBuys: [] } }, api), "");
  assert.strictEqual(await build(payload(), api), "");
  assert.strictEqual(api.calls.length, 0);
});
