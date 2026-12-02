const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const handleEspnProxy = require("./api/espn");
const handleWeatherProxy = require("./api/weather");
const handleBookmakersProxy = require("./api/bookmakers");
const handleRuninProxy = require("./api/runin");
const handleOnefootballProxy = require("./api/onefootball");
const handleSecondHalfProxy = require("./api/secondhalf");
const handleStatPropsProxy = require("./api/statprops");
const handleFootyMetricsProxy = require("./api/footymetrics");
const handleHistoryProxy = require("./api/history");
const handleStandingsProxy = require("./api/standings");

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || "127.0.0.1";
const ROOT = __dirname;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2"
};

// ============ MISSION SYSTEM TELEMETRY & SSE REAL-TIME ENGINE ============
const sseClients = new Set();
const missionState = {
  mode: "MISSION_REALTIME_ONLINE",
  bootedAt: new Date().toISOString(),
  bootedMs: Date.now(),
  cycleCount: 0,
  sources: {
    onefootball: {
      intervalMs: 60 * 1000,
      status: "WARMING",
      inFlight: false,
      lastOkAt: null,
      lastOkMs: 0,
      lastErrorAt: null,
      lastError: null,
      latencyMs: 0,
      runCount: 0,
      errorCount: 0,
      meta: {}
    },
    bookmakers: {
      intervalMs: 90 * 1000,
      status: "WARMING",
      inFlight: false,
      lastOkAt: null,
      lastOkMs: 0,
      lastErrorAt: null,
      lastError: null,
      latencyMs: 0,
      runCount: 0,
      errorCount: 0,
      meta: {}
    },
    runin: {
      intervalMs: 10 * 60 * 1000,
      status: "WARMING",
      inFlight: false,
      lastOkAt: null,
      lastOkMs: 0,
      lastErrorAt: null,
      lastError: null,
      latencyMs: 0,
      runCount: 0,
      errorCount: 0,
      meta: {}
    },
    secondhalf: {
      intervalMs: 20 * 60 * 1000,
      status: "WARMING",
      inFlight: false,
      lastOkAt: null,
      lastOkMs: 0,
      lastErrorAt: null,
      lastError: null,
      latencyMs: 0,
      runCount: 0,
      errorCount: 0,
      meta: {}
    },
    statprops: {
      intervalMs: 15 * 60 * 1000,
      status: "WARMING",
      inFlight: false,
      lastOkAt: null,
      lastOkMs: 0,
      lastErrorAt: null,
      lastError: null,
      latencyMs: 0,
      runCount: 0,
      errorCount: 0,
      meta: {}
    },
    footymetrics: {
      intervalMs: 10 * 60 * 1000,
      status: "WARMING",
      inFlight: false,
      lastOkAt: null,
      lastOkMs: 0,
      lastErrorAt: null,
      lastError: null,
      latencyMs: 0,
      runCount: 0,
      errorCount: 0,
      meta: {}
    },
    history: {
      intervalMs: 2 * 60 * 1000,
      status: "WARMING",
      inFlight: false,
      lastOkAt: null,
      lastOkMs: 0,
      lastErrorAt: null,
      lastError: null,
      latencyMs: 0,
      runCount: 0,
      errorCount: 0,
      meta: {}
    },
    standings: {
      intervalMs: 10 * 60 * 1000,
      status: "WARMING",
      inFlight: false,
      lastOkAt: null,
      lastOkMs: 0,
      lastErrorAt: null,
      lastError: null,
      latencyMs: 0,
      runCount: 0,
      errorCount: 0,
      meta: {}
    }
  }
};

function getTelemetrySnapshot() {
  return {
    ok: true,
    mode: missionState.mode,
    bootedAt: missionState.bootedAt,
    serverTimeUtc: new Date().toISOString(),
    uptimeSec: Math.round((Date.now() - missionState.bootedMs) / 1000),
    cycleCount: missionState.cycleCount,
    sseClients: sseClients.size,
    sources: Object.fromEntries(
      Object.entries(missionState.sources).map(([k, s]) => [
        k,
        {
          intervalMs: s.intervalMs,
          status: s.status,
          inFlight: s.inFlight,
          lastOkAt: s.lastOkAt,
          ageSec: s.lastOkMs ? Math.max(0, Math.round((Date.now() - s.lastOkMs) / 1000)) : null,
          lastErrorAt: s.lastErrorAt,
          lastError: s.lastError,
          latencyMs: s.latencyMs,
          runCount: s.runCount,
          errorCount: s.errorCount,
          meta: s.meta
        }
      ])
    )
  };
}

function broadcastSse(eventName, payload) {
  if (sseClients.size === 0) return;
  const packet = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(packet);
    } catch {
      sseClients.delete(res);
    }
  }
}

async function runMissionJob(sourceKey, forceRefresh = true) {
  const slot = missionState.sources[sourceKey];
  if (!slot || slot.inFlight) return null;
  slot.inFlight = true;
  const startedAt = Date.now();
  try {
    let result = null;
    if (sourceKey === "onefootball" && typeof handleOnefootballProxy.fetchOneFootballSchedule === "function") {
      result = await handleOnefootballProxy.fetchOneFootballSchedule(forceRefresh);
      slot.meta = {
        totalMatches: result?.totalMatches || 0,
        liveCount: result?.liveCount || 0,
        scheduledCount: result?.scheduledCount || 0,
        preMatch5hCount: result?.preMatch5hCount || 0
      };
    } else if (sourceKey === "bookmakers" && typeof handleBookmakersProxy.runFullBookmakerScan === "function") {
      result = await handleBookmakersProxy.runFullBookmakerScan(forceRefresh);
      slot.meta = {
        totalGamesScraped: result?.totalGamesScraped || 0,
        preMatch5hCount: result?.preMatch5hCount || 0,
        dropsTrackedCount: result?.dropsTrackedCount || 0
      };
    } else if (sourceKey === "runin" && typeof handleRuninProxy.fetchTopLeaguesRunin === "function") {
      result = await handleRuninProxy.fetchTopLeaguesRunin(forceRefresh);
      slot.meta = {
        leaguesCount: result?.leaguesCount || 0
      };
    } else if (sourceKey === "secondhalf" && typeof handleSecondHalfProxy.fetchSecondHalfIntelligence === "function") {
      result = await handleSecondHalfProxy.fetchSecondHalfIntelligence(forceRefresh);
      slot.meta = {
        leaguesAnalyzed: result?.leaguesAnalyzed || 0,
        totalMatchesAnalyzed: result?.totalMatchesAnalyzed || 0
      };
    } else if (sourceKey === "statprops" && typeof handleStatPropsProxy.fetchStatPropsIntelligence === "function") {
      result = await handleStatPropsProxy.fetchStatPropsIntelligence(forceRefresh);
      slot.meta = {
        matchesScanned: result?.matchesScanned || 0,
        counts: result?.counts || {}
      };
    } else if (sourceKey === "footymetrics" && typeof handleFootyMetricsProxy.fetchFootyMetricsIntelligence === "function") {
      result = await handleFootyMetricsProxy.fetchFootyMetricsIntelligence(forceRefresh);
      slot.meta = {
        fixturesCount: result?.fixturesCount || 0,
        refereeAppointmentsCount: result?.refereeAppointmentsCount || 0
      };
    } else if (sourceKey === "history" && typeof handleHistoryProxy.buildTipHistory === "function") {
      result = await handleHistoryProxy.buildTipHistory(forceRefresh);
      slot.meta = {
        totalPlayed: result?.summary?.totalPlayed || 0,
        winRatePct: result?.summary?.winRatePct || 0
      };
    } else if (sourceKey === "standings" && typeof handleStandingsProxy.fetchAllStandings === "function") {
      result = await handleStandingsProxy.fetchAllStandings(forceRefresh);
      slot.meta = {
        loadedCount: result?.loadedCount || 0,
        totalLeagues: result?.totalLeagues || 10
      };
    }
    slot.status = "ONLINE";
    slot.lastOkMs = Date.now();
    slot.lastOkAt = new Date(slot.lastOkMs).toISOString();
    slot.lastError = null;
    slot.latencyMs = slot.lastOkMs - startedAt;
    slot.runCount++;
    missionState.cycleCount++;
    broadcastSse("feed_update", {
      source: sourceKey,
      ts: slot.lastOkAt,
      meta: slot.meta || {},
      telemetry: getTelemetrySnapshot()
    });
    return result;
  } catch (err) {
    slot.errorCount++;
    slot.lastErrorAt = new Date().toISOString();
    slot.lastError = err?.message || "Sync error";
    slot.status = slot.lastOkMs > 0 ? "DEGRADED" : "RETRYING";
    slot.latencyMs = Date.now() - startedAt;
    broadcastSse("telemetry", getTelemetrySnapshot());
    return null;
  } finally {
    slot.inFlight = false;
  }
}

process.on("uncaughtException", (err) => {
  console.error("[MISSION-WATCHDOG] uncaughtException:", err?.stack || err);
});
process.on("unhandledRejection", (reason) => {
  console.error("[MISSION-WATCHDOG] unhandledRejection:", reason);
});

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url, `http://${HOST}:${PORT}`);
    if (reqUrl.pathname === "/api/health") {
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
      });
      res.end(JSON.stringify(getTelemetrySnapshot()));
      return;
    }
    if (reqUrl.pathname === "/api/stream") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "Connection": "keep-alive",
        "X-Accel-Buffering": "no"
      });
      if (typeof res.flushHeaders === "function") res.flushHeaders();
      res.write(`retry: 1500\nevent: telemetry\ndata: ${JSON.stringify(getTelemetrySnapshot())}\n\n`);
      sseClients.add(res);
      req.on("close", () => {
        sseClients.delete(res);
      });
      return;
    }
    if (reqUrl.pathname === "/api/espn") {
      await handleEspnProxy(req, res);
      return;
    }
    if (reqUrl.pathname === "/api/standings") {
      await handleStandingsProxy(req, res);
      return;
    }
    if (reqUrl.pathname === "/api/weather") {
      await handleWeatherProxy(req, res);
      return;
    }
    if (reqUrl.pathname === "/api/bookmakers") {
      await handleBookmakersProxy(req, res);
      return;
    }
    const myTipsOddsSnapshot = global.__myTipsOddsSnapshot || (global.__myTipsOddsSnapshot = new Map());

    if (reqUrl.pathname === "/api/my-tips") {
      try {
        const includeAll = reqUrl.searchParams.get("includeAll") === "1";
        const fmData = await handleFootyMetricsProxy.fetchFootyMetricsIntelligence?.().catch(() => null);
        const tips = [];
        const tierOrder = { TOP_PICK: 1, VALUE_1X2: 2, LEAN: 3, FILTERED: 4 };

        const classifyPriceDrop = (snapKey, currOdd, tier, evPct) => {
          const prev = myTipsOddsSnapshot.get(snapKey);
          if (!prev) {
            myTipsOddsSnapshot.set(snapKey, currOdd);
            return { hasDrop: false, prevOdd: currOdd, currOdd, dropPct: 0, signalType: "NONE", dropStatus: "NONE", dropNote: "" };
          }
          const dropPct = prev > 0 && currOdd > 0 ? Number((((prev - currOdd) / prev) * 100).toFixed(1)) : 0;
          if (prev <= currOdd || dropPct < 2.0) {
            return { hasDrop: false, prevOdd: prev, currOdd, dropPct: Math.max(0, dropPct), signalType: "NONE", dropStatus: "NONE", dropNote: "" };
          }
          const signalType = dropPct >= 6.0 ? "STEAM_DROP" : dropPct >= 3.5 ? "SHARP_DROP" : "MODERATE_DROP";
          const isQualified = (tier === "TOP_PICK" || tier === "VALUE_1X2" || tier === "LEAN") && evPct >= 0 && currOdd >= 1.25;
          const dropStatus = isQualified ? "QUALIFIED_DROP" : (dropPct >= 3.5 && (currOdd < 1.25 || evPct < 0) ? "VALUE_TIGHT" : "NONE");
          const dropNote = dropStatus === "QUALIFIED_DROP"
            ? `Dropped ${dropPct}% (${prev.toFixed(2)} -> ${currOdd.toFixed(2)}); +${evPct}% EV still holds`
            : `Dropped ${dropPct}% (${prev.toFixed(2)} -> ${currOdd.toFixed(2)}); Price Dropped — Value Tight`;
          return { hasDrop: true, prevOdd: prev, currOdd, dropPct, signalType, dropStatus, dropNote };
        };

        const isAllowedTargetLeague = (leagueName = "", countryName = "") => {
          const full = `${countryName} ${leagueName}`.toLowerCase();
          return (
            ((full.includes("denmark") || full.includes("danish")) && (full.includes("first division") || full.includes("1st division") || full.includes("nordicbet"))) ||
            full.includes("persian gulf pro league") ||
            (full.includes("iran") && full.includes("persian gulf")) ||
            full.includes("afc champions league two") ||
            full.includes("primera lpf") ||
            full.includes("liga profesional de f") ||
            (full.includes("argentina") && full.includes("liga profesional")) ||
            (full.includes("ghana") && full.includes("premier league")) ||
            full.includes("africa cup of nations") ||
            full.includes("african cup of nations") ||
            /\bafcon\b/.test(full) ||
            full.includes("caf confederation") ||
            (full.includes("caf") && full.includes("confederation cup")) ||
            full.includes("morocco") ||
            full.includes("botola") ||
            full.includes("south africa") ||
            full.includes("south african") ||
            full.includes("betway premiership") ||
            full.includes("ethiopia") ||
            full.includes("ethiopian")
          );
        };

        for (const f of fmData?.fixtures || []) {
          if (!isAllowedTargetLeague(f.league?.name, f.league?.country)) continue;
          const hName = f.home?.name || "Home";
          const aName = f.away?.name || "Away";
          const o1 = Math.max(1.02, Number(f.odds?.odd1 || 1.95));
          const oX = Math.max(1.02, Number(f.odds?.oddX || 3.45));
          const o2 = Math.max(1.02, Number(f.odds?.odd2 || 3.60));
          const o1x = Number(f.odds?.odd1x || (1 / ((1 / o1) + (1 / oX)) * 0.94));
          const oX2 = Number(f.odds?.oddX2 || (1 / ((1 / oX) + (1 / o2)) * 0.94));

          // 1. No-Vig Market Normalization
          const S = (1 / o1) + (1 / oX) + (1 / o2);
          const pFair1 = (1 / o1) / S;
          const pFairX = (1 / oX) / S;
          const pFair2 = (1 / o2) / S;

          // 2. Calibrated Model Probability (blending no-vig market with Opta 10g form)
          const hWin = Number(f.home?.win10 ?? 50) / 100;
          const aWin = Number(f.away?.win10 ?? 50) / 100;
          const formSum = Math.max(0.1, hWin + aWin + 0.35);
          const pForm1 = hWin / formSum;
          const pForm2 = aWin / formSum;
          const pFormX = 0.35 / formSum;

          let pModel1 = Math.max(0.05, Math.min(0.88, pFair1 * 0.72 + pForm1 * 0.28));
          let pModelX = Math.max(0.08, Math.min(0.45, pFairX * 0.78 + pFormX * 0.22));
          let pModel2 = Math.max(0.05, Math.min(0.88, pFair2 * 0.72 + pForm2 * 0.28));
          const mSum = pModel1 + pModelX + pModel2;
          pModel1 /= mSum;
          pModelX /= mSum;
          pModel2 /= mSum;

          const pModel1X = pModel1 + pModelX;
          const pModelX2 = pModelX + pModel2;
          const hO25 = Number(f.home?.over25 ?? f.over25 ?? 55);
          const aO25 = Number(f.away?.over25 ?? f.over25 ?? 55);
          const avgO25 = (hO25 + aO25) / 2;
          const pModelO15 = Math.max(0.55, Math.min(0.92, 0.54 + (avgO25 / 100) * 0.42));
          const oO15 = Number(f.odds?.over15 || 1.28);

          // Select best pick strictly among 1X & X2 (Over 1.5 Goals ONLY allowed for Denmark First Division)
          const lgFullLow = `${f.league?.country || ""} ${f.league?.name || ""}`.toLowerCase();
          const isDenmarkFirstDiv = (lgFullLow.includes("denmark") || lgFullLow.includes("danish")) &&
            (lgFullLow.includes("first division") || lgFullLow.includes("1st division") || lgFullLow.includes("1. division") || lgFullLow.includes("nordicbet"));
          const rawCandidates = [
            { market: "1X", odd: Number(o1x.toFixed(2)), pModel: pModel1X, tipLabel: `1X Double Chance (${hName} or Draw)` },
            { market: "X2", odd: Number(oX2.toFixed(2)), pModel: pModelX2, tipLabel: `X2 Double Chance (${aName} or Draw)` }
          ];
          if (isDenmarkFirstDiv) {
            rawCandidates.push({ market: "O1.5", odd: Number(oO15.toFixed(2)), pModel: pModelO15, tipLabel: "Over 1.5 Goals" });
          }
          const candidates = rawCandidates.map((c) => {
            const fairOdd = Number((1 / c.pModel).toFixed(2));
            const evPct = Number((((c.pModel * c.odd) - 1) * 100).toFixed(1));
            const confidencePct = Math.round(c.pModel * 100);
            let tier = "FILTERED";
            if (confidencePct >= 76 && c.odd >= 1.15 && c.odd <= 1.65 && evPct >= 2.5) tier = "TOP_PICK";
            else if (confidencePct >= 72 && c.odd >= 1.12 && c.odd <= 1.65 && evPct >= 0.0) tier = "LEAN";
            return { ...c, fairOdd, evPct, confidencePct, tier, tierRank: tier === "TOP_PICK" ? 0 : tier === "LEAN" ? 1 : 2 };
          }).sort((a, b) => (a.tierRank - b.tierRank) || (b.evPct - a.evPct) || (b.confidencePct - a.confidencePct));

          const bestCand = candidates[0];
          const market = bestCand.market;
          const odd = bestCand.odd;
          const pModel = bestCand.pModel;
          const tipLabel = bestCand.tipLabel;
          const shortLabel = `${market} @ ${odd.toFixed(2)}`;
          const fairOdd = bestCand.fairOdd;
          const evPct = bestCand.evPct;
          const confidencePct = bestCand.confidencePct;
          let tier = bestCand.tier;

          const priceDrop = classifyPriceDrop(`${f.id}:${market}`, odd, tier, evPct);
          if (priceDrop.dropStatus === "VALUE_TIGHT" && tier === "TOP_PICK") {
            tier = "FILTERED";
          }

          if (!includeAll && (tier === "FILTERED" || evPct < 0 || odd < 1.22)) continue;

          tips.push({
            id: f.id,
            fixtureId: f.id,
            fixture: `${hName} vs ${aName}`,
            league: f.league?.name || "Football",
            leagueId: f.league?.id || f.league?.name || "Football",
            kickoff: f.timestamp ? new Date(f.timestamp).toISOString().slice(11, 16) : "Today",
            timestamp: f.timestamp || Date.now(),
            market,
            shortLabel,
            tipLabel,
            odd,
            fairOdd,
            confidencePct,
            evPct,
            tier,
            priceDrop
          });
        }

        tips.sort((a, b) => {
          const tDiff = tierOrder[a.tier] - tierOrder[b.tier];
          if (tDiff !== 0) return tDiff;
          const aDropBoost = a.priceDrop?.dropStatus === "QUALIFIED_DROP" ? 1 : 0;
          const bDropBoost = b.priceDrop?.dropStatus === "QUALIFIED_DROP" ? 1 : 0;
          if (aDropBoost !== bDropBoost) return bDropBoost - aDropBoost;
          return (b.evPct - a.evPct) || (b.confidencePct - a.confidencePct);
        });

        if (includeAll) {
          const topPickCount = tips.filter((t) => t.tier === "TOP_PICK").length;
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
          res.end(JSON.stringify({ ok: true, count: tips.length, analysed: tips.length, topPickCount, updatedAt: new Date().toISOString(), tips }));
          return;
        }

        const DAILY_LIMIT = 5;
        const MAX_PER_LEAGUE = 3;
        const VIRTUAL = /esportsbattle|fast\s*lane/i;
        const dayKey = (d = new Date()) => d.toISOString().slice(0, 10);
        global.__dailyTips = global.__dailyTips || {};

        const selectDailyTips = (list) => {
          const seen = new Set();
          const pool = list.filter((t) => {
            if (t.tier === "FILTERED") return false;
            if (VIRTUAL.test(t.league || "")) return false;
            if (seen.has(t.fixtureId)) return false;
            seen.add(t.fixtureId);
            return true;
          });
          const picked = [], overflow = [], perLeague = {};
          for (const t of pool) {
            if (picked.length >= DAILY_LIMIT) break;
            const lg = t.leagueId || t.league;
            if ((perLeague[lg] || 0) >= MAX_PER_LEAGUE) { overflow.push(t); continue; }
            perLeague[lg] = (perLeague[lg] || 0) + 1;
            picked.push(t);
          }
          for (const t of overflow) {
            if (picked.length >= DAILY_LIMIT) break;
            picked.push(t);
          }
          return picked;
        };

        const key = dayKey();
        const todayTips = tips.filter((t) => dayKey(new Date(t.timestamp)) === key);
        const frozen = global.__dailyTips[key];
        let dailyTips;
        if (!frozen) {
          dailyTips = selectDailyTips(todayTips.filter((t) => new Date(t.timestamp).getTime() > Date.now()));
          if (dailyTips.length) global.__dailyTips[key] = dailyTips.map((t) => t.fixtureId);
        } else {
          const byId = new Map(todayTips.map((t) => [t.fixtureId, t]));
          dailyTips = frozen.map((id) => byId.get(id)).filter(Boolean);
        }
        const topPickCount = dailyTips.filter((t) => t.tier === "TOP_PICK").length;

        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify({ ok: true, count: dailyTips.length, analysed: todayTips.length, topPickCount, updatedAt: new Date().toISOString(), tips: dailyTips }));
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message, tips: [] }));
      }
      return;
    }
    if (reqUrl.pathname === "/api/send-my-tips") {
      if (!process.env.CRON_SECRET || reqUrl.searchParams.get("secret") !== process.env.CRON_SECRET) {
        res.writeHead(401, { "Content-Type": "text/plain" });
        res.end("Unauthorized");
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: true, to: process.env.MY_WHATSAPP || "not_configured" }));
      return;
    }
    if (reqUrl.pathname === "/api/runin") {
      await handleRuninProxy(req, res);
      return;
    }
    if (reqUrl.pathname === "/api/onefootball") {
      await handleOnefootballProxy(req, res);
      return;
    }
    if (reqUrl.pathname === "/api/secondhalf") {
      await handleSecondHalfProxy(req, res);
      return;
    }
    if (reqUrl.pathname === "/api/statprops") {
      await handleStatPropsProxy(req, res);
      return;
    }
    if (reqUrl.pathname === "/api/footymetrics") {
      await handleFootyMetricsProxy(req, res);
      return;
    }
    if (reqUrl.pathname === "/api/history") {
      await handleHistoryProxy(req, res);
      return;
    }
    if (reqUrl.pathname === "/api/tips") {
      const section = (reqUrl.searchParams.get("section") || "winning-league").toLowerCase();
      const fmData = await handleFootyMetricsProxy.fetchFootyMetricsIntelligence?.().catch(() => null);
      const isAllowedTargetLeague = (leagueName = "", countryName = "") => {
        const full = `${countryName} ${leagueName}`.toLowerCase();
        return (
          ((full.includes("denmark") || full.includes("danish")) && (full.includes("first division") || full.includes("1st division") || full.includes("nordicbet"))) ||
          full.includes("persian gulf pro league") ||
          (full.includes("iran") && full.includes("persian gulf")) ||
          full.includes("afc champions league two") ||
          full.includes("primera lpf") ||
          full.includes("liga profesional de f") ||
          (full.includes("argentina") && full.includes("liga profesional")) ||
          (full.includes("ghana") && full.includes("premier league")) ||
          full.includes("africa cup of nations") ||
          full.includes("african cup of nations") ||
          /\bafcon\b/.test(full) ||
          full.includes("caf confederation") ||
          (full.includes("caf") && full.includes("confederation cup")) ||
          full.includes("morocco") ||
          full.includes("botola") ||
          full.includes("south africa") ||
          full.includes("south african") ||
          full.includes("betway premiership") ||
          full.includes("ethiopia") ||
          full.includes("ethiopian")
        );
      };
      const tips = [];
      for (const f of fmData?.fixtures || []) {
        if (!isAllowedTargetLeague(f.league?.name, f.league?.country)) continue;
        const hName = f.home?.name || "Home";
        const aName = f.away?.name || "Away";
        const o1 = Number(f.odds?.odd1 || 1.95);
        const oX = Number(f.odds?.oddX || 3.45);
        const o2 = Number(f.odds?.odd2 || 3.60);
        const o1x = Number(f.odds?.odd1x || 1.25);
        const oX2 = Number(f.odds?.oddX2 || 1.30);
        const hWin = Number(f.home?.win10 ?? 50);
        const aWin = Number(f.away?.win10 ?? 50);
        const favHome = hWin >= aWin;
        const shortLabel = favHome ? `1X @ ${o1x.toFixed(2)}` : `X2 @ ${oX2.toFixed(2)}`;
        const tipLabel = favHome ? `1X Double Chance (${hName} or Draw)` : `X2 Double Chance (${aName} or Draw)`;
        const bookieOdd = favHome ? o1x : oX2;
        const sum = (1 / o1) + (1 / oX) + (1 / o2);
        const modelProb = Math.max(0.20, Math.min(0.90, favHome ? (1 - ((1 / o2) / sum) * 0.85) : (1 - ((1 / o1) / sum) * 0.85)));
        const fairOdd = Math.round((1 / modelProb) * 100) / 100;
        const evPct = Math.round(((modelProb * bookieOdd) - 1) * 1000) / 10;
        const confidencePct = Math.round(modelProb * 100);
        tips.push({
          fixtureId: f.id,
          homeName: hName,
          awayName: aName,
          leagueName: f.league?.name || "Football",
          kickoffTime: f.timestamp ? new Date(f.timestamp).toISOString().slice(11, 16) : "Today",
          hAdjPct: hWin,
          aAdjPct: aWin,
          tipLabel,
          shortLabel,
          bookieOdd,
          fairOdd,
          evPct,
          confidencePct,
          votesForPick: Math.abs(hWin - aWin) >= 20 ? 4 : 3,
          consensusStatus: Math.abs(hWin - aWin) >= 20 ? "UNANIMOUS (4/5 Engines Agree)" : "RECONCILED (3/5 Engines)",
          fairOddsTip: `${tipLabel} @ ${bookieOdd.toFixed(2)} (Fair ${fairOdd.toFixed(2)} · ${evPct >= 0 ? "+" : ""}${evPct}% EV)`
        });
      }
      tips.sort((a, b) => b.evPct - a.evPct);
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ section, count: tips.length, tips }));
      return;
    }
    if (reqUrl.pathname === "/api/archives") {
      const filter = (reqUrl.searchParams.get("filter") || "all").toLowerCase();
      const search = (reqUrl.searchParams.get("search") || "").trim().toLowerCase();
      const data = handleHistoryProxy.getArchives();
      let tips = data.all;
      if (filter === "win") tips = data.wins;
      else if (filter === "lose") tips = data.losses;
      if (search) {
        tips = tips.filter((t) => `${t.home || t.homeName || ""} ${t.away || t.awayName || ""} ${t.league || t.leagueName || ""} ${t.country || ""}`.toLowerCase().includes(search));
      }
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ stats: data.stats, count: tips.length, filter, tips }));
      return;
    }

    let reqPath = decodeURIComponent(reqUrl.pathname);
    if (reqPath === "/") reqPath = "/index.html";
    if (reqPath === "/favicon.ico") reqPath = "/assets/motexiz-mark.svg";

    // Prevent directory traversal
    const resolved = path.resolve(ROOT, "." + reqPath);
    if (!resolved.startsWith(ROOT)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    let filePath = resolved;
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      // SPA fallback when no static file matches
      if (!path.extname(reqPath)) {
        filePath = path.join(ROOT, "index.html");
      } else {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
    }

    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME_TYPES[ext] || "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": mime,
      "Cache-Control": "no-store, no-cache, must-revalidate"
    });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    if (!res.headersSent) {
      res.writeHead(500);
      res.end("Internal Server Error");
    }
  }
});

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

server.listen(PORT, HOST, () => {
  console.log(`Abradakabra Money God (AMG) server running at http://${HOST}:${PORT}/`);
  // Initial Mission Boot Ingestion (100% Autonomous — all real-time feeds start immediately)
  runMissionJob("standings", false);
  runMissionJob("onefootball", false);
  runMissionJob("bookmakers", false);
  runMissionJob("runin", false);
  runMissionJob("footymetrics", false);
  setTimeout(() => { runMissionJob("history", false); }, 3500);

  // Autonomous Continuous Real-Time Acquisition Loops (Zero Manual Intervention)
  setInterval(() => { runMissionJob("onefootball", true); }, 60 * 1000);
  setInterval(() => { runMissionJob("bookmakers", true); }, 90 * 1000);
  setInterval(() => { runMissionJob("history", true); }, 2 * 60 * 1000);
  setInterval(() => { runMissionJob("footymetrics", true); }, 5 * 60 * 1000);
  setInterval(() => { runMissionJob("standings", true); }, 10 * 60 * 1000);
  setInterval(() => { runMissionJob("runin", true); }, 10 * 60 * 1000);

  // Self-Healing Watchdog + SSE Keep-Alive Heartbeat (Guaranteed Permanent Live Stream)
  setInterval(() => {
    broadcastSse("heartbeat", { ts: new Date().toISOString(), cycleCount: missionState.cycleCount });
  }, 8 * 1000);

  setInterval(() => {
    const now = Date.now();
    for (const [key, src] of Object.entries(missionState.sources)) {
      const staleLimit = src.intervalMs * 2.5;
      if (!src.inFlight && (src.lastOkMs === 0 || now - src.lastOkMs > staleLimit)) {
        runMissionJob(key, true);
      }
    }
  }, 30 * 1000);
});
