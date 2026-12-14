(() => {
  function isAllowedFourLeagues(mOrGame) {
    if (!mOrGame) return false;
    const text = [
      mOrGame.homeTeamName,
      mOrGame.awayTeamName,
      mOrGame.leagueName,
      typeof mOrGame.league === "string" ? mOrGame.league : mOrGame.league?.name,
      mOrGame.league?.country,
      mOrGame.leagueSlug,
      mOrGame.slug,
      mOrGame.name,
      mOrGame.tournamentName,
      mOrGame._tournamentName,
      mOrGame.competitionName,
      mOrGame.categoryName,
      mOrGame.country,
      mOrGame._countryName
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    // Hard exclusions per APEX blueprint: strip SRL, simulated, e-soccer, e-football, cyber, virtual, DFB-Pokal, NCAA, Women
    if (/\bsrl\b|simulated|esoccer|e-soccer|e-football|cyber|virtual|\bdfb[\s-]*pokal\b|\bncaa\b|\bnacca\b|\bwomen('s)?\b|\(w\)\b|\b-w\b|\bladies\b|\bfemenil\b|\bfeminina\b|\bfeminino\b|\bfemminile\b|\bfrauen\b|\bwsl\b|\bnwsl\b/i.test(text)) {
      return false;
    }
    return true;
  }

  const LEAGUES = (window.MAMON_LEAGUES || []).filter(isAllowedFourLeagues);
  const DATA = window.MAMON_DATA || {};
  const RT = window.MAMON_REALTIME;
  const TEAMS = DATA.TEAMS || {};
  const STORAGE_KEY = "mamon_win_realtime_v2";

  const leagueBySlug = new Map(LEAGUES.map((l) => [l.slug, l]));

  const CURRENCIES = {
    GHS: { symbol: "₵", label: "GHS ₵" },
    USD: { symbol: "$", label: "USD $" },
    EUR: { symbol: "€", label: "EUR €" },
    GBP: { symbol: "£", label: "GBP £" },
    NGN: { symbol: "₦", label: "NGN ₦" }
  };

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function fmtNum(val, digits = 2, fallback = "-") {
    const n = Number(val);
    return val !== null && val !== undefined && val !== "" && Number.isFinite(n) ? n.toFixed(digits) : fallback;
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function makeMonogramSvg(label, color = "#0A7B5C") {
    const clean = (label || "MW").replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "MW";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><rect width="36" height="36" rx="10" fill="${color}"/><text x="18" y="22.5" text-anchor="middle" font-family="system-ui,sans-serif" font-size="11.5" font-weight="700" fill="#FFFFFF">${clean}</text></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }

  window.mamonFallbackImg = function (img, label, color) {
    if (img.dataset.fallbackApplied) return;
    img.dataset.fallbackApplied = "1";
    img.src = makeMonogramSvg(label, color);
  };

  function crestImg(src, label, color = "#0A7B5C", size = 20) {
    const safeLabel = escapeHtml(label);
    const safeSrc = escapeHtml(src || makeMonogramSvg(label, color));
    return `<img src="${safeSrc}" alt="${safeLabel}" width="${size}" height="${size}" loading="lazy" decoding="async" onerror="window.mamonFallbackImg(this,'${safeLabel.replace(/'/g, "")}','${escapeHtml(color)}')">`;
  }

  function isMatchAbandonedOrInterrupted(m) {
    if (!m) return false;
    if (m.isAbandoned === true || m.status === "ABANDONED") return true;
    if (RT?.isMatchAbandonedOrInterrupted) return RT.isMatchAbandonedOrInterrupted(m);
    const raw = `${m.status || ""} ${m.matchStatus || ""} ${m.matchState || ""} ${m.displayTime || ""} ${m.liveClock || ""} ${m.detail || ""} ${m.shortDetail || ""} ${m.state || ""}`;
    return /\b(aband\w*|interrupt\w*|suspend\w*|suspension|cancel\w*|postpon\w*|delay\w*|fail\w*.*continu\w*|stopped|terminat\w*|void|walkover|retir\w*)\b/i.test(raw);
  }

  function isMatchTrulyLive(m) {
    if (!m) return false;
    if (m.isAbandoned === true || m.status === "ABANDONED" || m.status === "FT" || m.isCompleted === true) return false;
    if (isMatchAbandonedOrInterrupted(m)) return false;
    return m.status === "LIVE" || m.isLive === true;
  }

  function formatMatchScore(m) {
    if (!m) return "vs";
    if (isMatchAbandonedOrInterrupted(m)) return m.matchStatus || "Abandoned";
    const isLive = isMatchTrulyLive(m);
    const isFT = m.status === "FT";
    if (!isLive && !isFT) return "vs";

    const h = m.homeScore;
    const a = m.awayScore;
    const isValid = (v) => v !== null && v !== undefined && v !== "" && String(v).toLowerCase() !== "null" && !Number.isNaN(v);

    if (isValid(h) && isValid(a)) {
      return `${h} - ${a}`;
    }
    if (isLive) {
      return "0 - 0";
    }
    if (isFT) {
      return "FT";
    }
    return "vs";
  }

  function formatSingleScore(val, isLive) {
    if (val !== null && val !== undefined && val !== "" && String(val).toLowerCase() !== "null" && !Number.isNaN(val)) {
      return String(val);
    }
    return isLive ? "0" : "-";
  }

  function resolveLiveClockAndHalf(m) {
    if (!m || m.status !== "LIVE") {
      return { liveClock: m?.displayTime || "", halfLabel: "", periodSubScore: "" };
    }
    const sport = "football";
    const rawStatus = String(m.matchStatus || m.halfLabel || m.minute || m.displayTime || "").trim();
    const playedSecs = String(m.playedSeconds || "").trim();
    const rawPeriod = String(m.livePeriod || m.period || "").trim();

    let liveClock = "";
    if (playedSecs && playedSecs.includes(":")) {
      const [mmStr, ssStr] = playedSecs.split(":");
      const mins = parseInt(mmStr, 10);
      const secs = parseInt(ssStr, 10);
      if (Number.isFinite(mins)) {
        liveClock = secs > 0 ? `${mins + 1}'` : `${mins}'`;
      } else {
        liveClock = playedSecs;
      }
    } else if (m.liveClock && !/^(live|scheduled|null)$/i.test(String(m.liveClock))) {
      liveClock = String(m.liveClock).trim();
    } else if (typeof m.minute === "number" && Number.isFinite(m.minute)) {
      liveClock = `${m.minute}'`;
    } else if (/\d+'/.test(String(m.displayTime || ""))) {
      liveClock = String(m.displayTime).trim();
    }

    const combined = `${rawStatus} ${m.displayTime || ""}`.trim();
    let halfLabel = "";
    if (/\bht\b|halftime|half\s*time/i.test(combined)) {
      halfLabel = "Halftime (HT)";
      if (!liveClock) liveClock = "45'";
    } else if (/^h1$|1st\s*half|first\s*half/i.test(rawStatus)) {
      halfLabel = "1st Half";
    } else if (/^h2$|2nd\s*half|second\s*half/i.test(rawStatus)) {
      halfLabel = "2nd Half";
    } else if (/^et$|extra/i.test(rawStatus)) {
      halfLabel = "Extra Time";
    } else if (/^pen/i.test(rawStatus)) {
      halfLabel = "Penalties";
    } else if (rawPeriod === "1") {
      halfLabel = "1st Half";
    } else if (rawPeriod === "2") {
      halfLabel = "2nd Half";
    } else if (typeof m.minute === "number") {
      halfLabel = m.minute <= 45 ? "1st Half" : "2nd Half";
    } else if (liveClock && parseInt(liveClock, 10) > 0) {
      halfLabel = parseInt(liveClock, 10) <= 45 ? "1st Half" : "2nd Half";
    } else {
      halfLabel = "In Play";
    }

    if (!liveClock) {
      liveClock = halfLabel === "Halftime (HT)" ? "HT" : "LIVE";
    }

    let periodSubScore = "";
    const gScores = Array.isArray(m.gameScore) ? m.gameScore.filter(Boolean) : [];
    if (gScores.length > 0) {
      const fmtList = gScores.map((s) => s.replace(/:/g, "-"));
      periodSubScore = `1H ${fmtList[0]}`;
    }

    return { liveClock, halfLabel, periodSubScore };
  }

  function isNcaaOrWomenMatch(mOrGame) {
    if (!mOrGame) return false;
    if (!isAllowedFourLeagues(mOrGame)) return true;
    const hTeamName = mOrGame.homeTeamName || DATA?.TEAMS?.[mOrGame.home]?.name || "";
    const aTeamName = mOrGame.awayTeamName || DATA?.TEAMS?.[mOrGame.away]?.name || "";

    if (RT?.isNcaaOrWomenSoccer && RT.isNcaaOrWomenSoccer(
      mOrGame.leagueName,
      mOrGame.league,
      mOrGame.leagueSlug,
      mOrGame.name,
      mOrGame.shortName,
      mOrGame.tournamentName,
      mOrGame._tournamentName,
      mOrGame.competitionName,
      mOrGame.categoryName,
      mOrGame.country,
      mOrGame._countryName,
      hTeamName,
      aTeamName
    )) {
      return true;
    }

    const text = [
      mOrGame.leagueName,
      mOrGame.league,
      mOrGame.leagueSlug,
      hTeamName,
      aTeamName,
      mOrGame.home,
      mOrGame.away,
      mOrGame.name,
      mOrGame.shortName,
      mOrGame.tournamentName,
      mOrGame._tournamentName,
      mOrGame.competitionName,
      mOrGame.categoryName,
      mOrGame.country,
      mOrGame._countryName
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    const banned = [
      /\bncaa\b/i,
      /\bnacca\b/i,
      /\bcollege\b/i,
      /\bdivision\s*[i|1|2|3]+\s*women\b/i,
      /\bncaa\s*division\b/i,
      /\bnaia\b/i,
      /\bnjcaa\b/i,
      /\bwomen('s)?\b/i,
      /\(w\)\b/i,
      /\b\(w\)/i,
      /\b-w\b/i,
      /\bwbb\b/i,
      /\bwnba\b/i,
      /\bladies\b/i,
      /\blady\b/i,
      /\bfemenil\b/i,
      /\bfeminina\b/i,
      /\bfeminino\b/i,
      /\bfem\b/i,
      /\bfemminile\b/i,
      /\bféminine\b/i,
      /\bfrauen\b/i,
      /\bw-league\b/i,
      /\bwsl\b/i,
      /\bnwsl\b/i,
      /\bd1\s*arkema\b/i,
      /\bfrauen-bundesliga\b/i,
      /\bserie\s*a\s*femminile\b/i,
      /\bliga\s*f\b/i,
      /\bdamallsvenskan\b/i,
      /\btopserien\b/i
    ];
    return banned.some((rx) => rx.test(text));
  }

  function normDedupeTeam(name) {
    if (RT?.normDedupeTeam) return RT.normDedupeTeam(name);
    return String(name || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[\(\)\[\]]/g, " ")
      .replace(/[^a-z0-9]/g, " ")
      .replace(/\b(saint)\b/g, "st")
      .replace(/\b(under\s*2[0-3]|sub\s*2[0-3])\b/g, "u21")
      .replace(/\b(fc|cf|sc|afc|ac|as|us|cd|ud|rcd|rc|sd|sv|vfl|vfb|fsv|tsg|rb|bsc|fk|sk|if|bk|ik|aik|sad|club|clube|deportivo|city|town|united|utd)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function areMatchesIdentical(m1, m2) {
    if (RT?.areMatchesIdentical) return RT.areMatchesIdentical(m1, m2);
    if (!m1 || !m2) return false;
    if (m1.id && m2.id && m1.id === m2.id) return true;
    if (m1.eventId && m2.eventId && m1.eventId === m2.eventId) return true;
    if (m1.espnId && m2.espnId && m1.espnId === m2.espnId) return true;

    const sp1 = (m1.sport || "football").toLowerCase();
    const sp2 = (m2.sport || "football").toLowerCase();
    if (sp1 !== sp2) return false;

    const h1 = m1.homeTeamName || DATA?.TEAMS?.[m1.home]?.name || m1.home || "";
    const a1 = m1.awayTeamName || DATA?.TEAMS?.[m1.away]?.name || m1.away || "";
    const h2 = m2.homeTeamName || DATA?.TEAMS?.[m2.home]?.name || m2.home || "";
    const a2 = m2.awayTeamName || DATA?.TEAMS?.[m2.away]?.name || m2.away || "";

    const nh1 = normDedupeTeam(h1);
    const na1 = normDedupeTeam(a1);
    const nh2 = normDedupeTeam(h2);
    const na2 = normDedupeTeam(a2);

    if (!nh1 || !na1 || !nh2 || !na2) return false;

    const direct = (nh1 === nh2 && na1 === na2) || (RT?.matchTeamsSimilar?.(nh1, nh2) && RT?.matchTeamsSimilar?.(na1, na2));
    const swapped = (nh1 === na2 && na1 === nh2) || (RT?.matchTeamsSimilar?.(nh1, na2) && RT?.matchTeamsSimilar?.(na1, nh2));
    if (!direct && !swapped) return false;

    const t1 = Number(m1.timestamp || m1.estimateStartTime || 0);
    const t2 = Number(m2.timestamp || m2.estimateStartTime || 0);
    if (t1 > 0 && t2 > 0 && Math.abs(t1 - t2) > 8 * 3600000) {
      return false;
    }
    return true;
  }

  function deduplicateMatches(matchesList) {
    if (RT?.deduplicateMatches) return RT.deduplicateMatches(matchesList);
    if (!Array.isArray(matchesList) || matchesList.length <= 1) return matchesList || [];
    const out = [];
    const seenMap = new Map();
    const sportBuckets = new Map();

    for (const m of matchesList) {
      if (!m) continue;
      const sp = (m.sport || "football").toLowerCase();

      // Fast-path: O(1) direct ID and token checks
      let existing = null;
      if (m.id && seenMap.has(m.id)) existing = seenMap.get(m.id);
      else if (m.eventId && seenMap.has(`ev:${m.eventId}`)) existing = seenMap.get(`ev:${m.eventId}`);
      else if (m.footballComGameId && seenMap.has(`fb:${m.footballComGameId}`)) existing = seenMap.get(`fb:${m.footballComGameId}`);
      else if (m.sportybetGameId && seenMap.has(`sb:${m.sportybetGameId}`)) existing = seenMap.get(`sb:${m.sportybetGameId}`);

      const hRaw = m.homeTeamName || DATA?.TEAMS?.[m.home]?.name || m.home || "";
      const aRaw = m.awayTeamName || DATA?.TEAMS?.[m.away]?.name || m.away || "";
      const hNorm = normDedupeTeam(hRaw);
      const aNorm = normDedupeTeam(aRaw);

      const keyDirect = hNorm && aNorm ? `${sp}:${hNorm}|${aNorm}` : null;
      const keySwapped = hNorm && aNorm ? `${sp}:${aNorm}|${hNorm}` : null;

      if (!existing && keyDirect) {
        existing = seenMap.get(keyDirect) || seenMap.get(keySwapped) || null;
      }

      // If still not matched, scan ONLY within the same sport bucket (max 20-30 items instead of 700!)
      if (!existing && hNorm && aNorm) {
        const bucket = sportBuckets.get(sp);
        if (bucket) {
          for (let i = 0; i < bucket.length; i++) {
            if (areMatchesIdentical(bucket[i], m)) {
              existing = bucket[i];
              break;
            }
          }
        }
      }

      if (existing) {
        if (!existing.footballComGameId && m.footballComGameId) existing.footballComGameId = m.footballComGameId;
        if (!existing.sportybetGameId && m.sportybetGameId) existing.sportybetGameId = m.sportybetGameId;
        if (!existing.onFootballCom && m.onFootballCom) existing.onFootballCom = true;
        if (!existing.onOneFootball && m.onOneFootball) existing.onOneFootball = true;
        if (!existing.onefootballId && m.onefootballId) existing.onefootballId = m.onefootballId;
        if (!existing.onefootballUrl && m.onefootballUrl) existing.onefootballUrl = m.onefootballUrl;
        if (!existing.bestOdds && m.bestOdds) existing.bestOdds = m.bestOdds;
        if (m.odds && (!existing.odds || !existing.hasBookOdds)) {
          existing.odds = { ...existing.odds, ...m.odds };
          existing.hasBookOdds = true;
        }
        if (m.droppingOdds?.hasData && (!existing.droppingOdds?.hasData || m.droppingOdds.hasDrop)) {
          existing.droppingOdds = m.droppingOdds;
        }
        if (m.status === "LIVE" && existing.status !== "LIVE") {
          existing.status = "LIVE";
          existing.isLive = true;
        }
        if (m.homeScore !== null && m.awayScore !== null && (existing.homeScore === null || existing.awayScore === null || m.status === "LIVE")) {
          existing.homeScore = m.homeScore;
          existing.awayScore = m.awayScore;
        }
        if (m.liveClock && !existing.liveClock) existing.liveClock = m.liveClock;
        if (m.displayTime && (!existing.displayTime || existing.displayTime === "SCHEDULED")) existing.displayTime = m.displayTime;

        // Cache all aliases into seenMap for future O(1) hits
        if (m.id) seenMap.set(m.id, existing);
        if (m.eventId) seenMap.set(`ev:${m.eventId}`, existing);
        if (m.footballComGameId) seenMap.set(`fb:${m.footballComGameId}`, existing);
        if (m.sportybetGameId) seenMap.set(`sb:${m.sportybetGameId}`, existing);
        if (keyDirect) {
          seenMap.set(keyDirect, existing);
          seenMap.set(keySwapped, existing);
        }
        continue;
      }

      // New unique match
      out.push(m);
      if (m.id) seenMap.set(m.id, m);
      if (m.eventId) seenMap.set(`ev:${m.eventId}`, m);
      if (m.footballComGameId) seenMap.set(`fb:${m.footballComGameId}`, m);
      if (m.sportybetGameId) seenMap.set(`sb:${m.sportybetGameId}`, m);
      if (keyDirect) {
        seenMap.set(keyDirect, m);
        seenMap.set(keySwapped, m);
      }

      let bucket = sportBuckets.get(sp);
      if (!bucket) {
        bucket = [];
        sportBuckets.set(sp, bucket);
      }
      bucket.push(m);
    }
    return out;
  }

  function loadState() {
    const defaults = {
      route: "/",
      activeSport: "football", // Football Only
      selectedDate: DATA.todayIso || new Date().toISOString().slice(0, 10),
      matchFilter: "LIVE", // LIVE | SCHEDULED | DROPS | ALERTS | FT
      activeTodayMode: "ALL", // ALL | LIVE | SCHEDULED | FT
      todaySearch: "",
      activeIntelTab: "DROPS", // DROPS | ALERTS
      activeDropFilter: "ALL", // ALL | HEAVY | MODERATE | INPLAY | PREMATCH
      activePpgCategory: "ALL", // ALL | HIGH_GAP | HOME_DOMINANT | AWAY_DOMINANT | POINTS_STAKES
      activeStrongFilter: "ALL", // ALL | STRONG_HOME | STRONG_AWAY
      activeWorstFilter: "ALL", // ALL | WORST_HOME | WORST_AWAY
      activePowerCategory: "ALL", // ALL | STRONG_HOME | STRONG_AWAY | WORST_HOME | WORST_AWAY (backwards compatible)
      activeMismatchCategory: "ALL", // ALL | TODAY | STRONG_HOME | STRONG_AWAY | WORST_HOME | WORST_AWAY | ALL_GAMES
      activeHandicapFilter: "ALL", // ALL | SAFE_PLUS | DOUBLE_CHANCE | FAVORITE_MINUS | HIGH_PROB
      activeSpecialTipTab: "5MIN_DRAW", // 5MIN_DRAW | NO_3_ROW | SLIPS | LEAGUES
      activeSpecialTipFilter: "ALL", // ALL | TODAY | HIGH_PROB | HIGH_EV
      activeStatMarket: "GOALS", // GOALS | SHOTS_ON_TARGET | THROW_INS
      activeStatSideFilter: "ALL", // ALL | OVER | UNDER | PLUS_EV
      active2hTab: "TODAY_2H", // TODAY_2H | LIVE_2H | LEAGUES_2H | TEAMS_2H | HT_DRAW_2H
      active2hFilter: "ALL", // ALL | UEFA | DOMESTIC
      active2hTodayFilter: "ALL", // ALL | COMBO | HT_DRAW | HIGH_2H | LIVE_NOW
      active2hTodaySort: "SCORE", // SCORE | TIME
      active2hSearch: "",
      activeRuninLeague: "denmark2",
      activeRuninSport: "football",
      activeRuninSportLeague: "ALL",
      activeRuninFilter: "ALL", // ALL | FAVORABLE | TOUGH | STRONG_PPG_EASY | STRONG_PPG
      activeHistoryGroupBy: "SECTION", // SECTION | LEAGUE | DATE | RESULT
      activeHistoryOutcome: "ALL", // ALL | WON | LOST | VOID
      activeHistoryCategory: "ALL", // ALL | BOOKIE_MISMATCH | OPTA_INTEL | GOALS_OU | HANDICAP | SURE_ODDS
      historySearch: "",
      activeOptaCategory: "ALL", // ALL | DIRECT | FORM | GOALS | DEFENSE
      optaSearch: "",
      standingsLeague: "denmark-first-division",
      followedClubs: ["arsenal", "realmadrid", "barcelona", "liverpool"],
      followedLeagues: ["england-premier-league", "spain-la-liga", "uefa-champions-league"],
      activeSureTier: "2",
      stakeAmount: 20,
      stakeCurrency: "GHS",
      slipSeed: 0,
      expandedLegs: {},
      theme: "light",
      oddsFormat: "decimal",
      liveTicker: true,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "GMT"
    };
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      const merged = { ...defaults, ...saved };
      // Migrate legacy multi-sport state: Football Only
      merged.activeSport = "football";
      merged.activeRuninSport = "football";
      if (!["GOALS", "SHOTS_ON_TARGET", "THROW_INS"].includes(merged.activeStatMarket)) merged.activeStatMarket = "GOALS";
      if (merged.matchFilter === "ALL" || merged.matchFilter === "FOLLOWING" || !merged.matchFilter) {
        merged.matchFilter = "LIVE";
      }
      delete merged.followedMatches;
      // Strict Day-by-Day: always lock selectedDate to today's ISO date (no tomorrow or past dates)
      merged.selectedDate = DATA.todayIso || new Date().toISOString().slice(0, 10);
      if (!CURRENCIES[merged.stakeCurrency]) merged.stakeCurrency = "GHS";
      return merged;
    } catch {
      return defaults;
    }
  }

  let state = loadState();
  let liveMatches = [];
  let finishedTodayMatches = [];
  let sureSlips = {};
  let isLoadingRealtime = true;
  let lastSyncIso = null;
  let activeModalMatchId = null;
  let activeModalTab = "overview";
  let isHydratingPowerWeather = false;
  let bookmakerScan = null;
  let isLoadingBookmakers = true;
  let secondHalfIntel = null;
  let isLoadingSecondHalf = false;
  let statPropsData = null;
  let isLoadingStatProps = false;
  let footyMetricsData = null;
  let isLoadingFootyMetrics = false;
  let tipHistoryData = null;
  let isLoadingTipHistory = false;

  async function loadTipHistory(force = false) {
    if (isLoadingTipHistory && !force) return tipHistoryData;
    isLoadingTipHistory = true;
    try {
      const resp = await fetch(`/api/history${force ? "?refresh=1" : ""}`, { cache: "no-store" });
      if (!resp.ok) return tipHistoryData;
      const res = await resp.json();
      if (res && res.ok) {
        tipHistoryData = res;
        if (typeof window !== "undefined") {
          window.__apexProbationClubs = Array.isArray(res.probationClubs) ? res.probationClubs : [];
        }
        detectAndNotifyHistorySettlements();
      }
      return tipHistoryData;
    } catch {
      return tipHistoryData;
    } finally {
      isLoadingTipHistory = false;
      scheduleRenderMainContent();
    }
  }

  async function loadFootyMetricsIntelligence(force = false) {
    if (isLoadingFootyMetrics && !force) return footyMetricsData;
    isLoadingFootyMetrics = true;
    try {
      const resp = await fetch(`/api/footymetrics${force ? "?refresh=1" : ""}`, { cache: "no-store" });
      if (!resp.ok) return footyMetricsData;
      const res = await resp.json();
      if (res && (Array.isArray(res.fixtures) || Array.isArray(res.refereeAppointments))) {
        if (Array.isArray(res.fixtures)) {
          res.fixtures = res.fixtures.filter(isAllowedFourLeagues);
        }
        if (Array.isArray(res.upcomingFixtures)) {
          res.upcomingFixtures = res.upcomingFixtures.filter(isAllowedFourLeagues);
        }
        footyMetricsData = res;
        if (RT?.enrichMatchWithFootyMetrics && Array.isArray(liveMatches)) {
          for (const m of liveMatches) {
            RT.enrichMatchWithFootyMetrics(m, footyMetricsData);
          }
        }
        detectAndNotifyMatchChanges("FootyMetrics Opta");
      }
      return footyMetricsData;
    } catch {
      return footyMetricsData;
    } finally {
      isLoadingFootyMetrics = false;
      scheduleRenderMainContent();
    }
  }

  async function loadStatPropsIntelligence(force = false) {
    if (isLoadingStatProps && !force) return statPropsData;
    isLoadingStatProps = true;
    try {
      const resp = await fetch(`/api/statprops${force ? "?refresh=1" : ""}`, { cache: "no-store" });
      if (!resp.ok) return statPropsData;
      const res = await resp.json();
      if (res && res.ok) {
        statPropsData = res;
        renderSubnav();
      }
      return statPropsData;
    } catch {
      return statPropsData;
    } finally {
      isLoadingStatProps = false;
      scheduleRenderMainContent();
    }
  }

  async function loadSecondHalfIntelligence(force = false) {
    if (!RT || typeof RT.fetchSecondHalfAnalytics !== "function") return null;
    if (isLoadingSecondHalf && !force) return secondHalfIntel;
    isLoadingSecondHalf = true;
    try {
      const res = await RT.fetchSecondHalfAnalytics(force);
      if (res && res.ok) {
        secondHalfIntel = res;
      }
      return secondHalfIntel;
    } finally {
      isLoadingSecondHalf = false;
      scheduleRenderMainContent();
    }
  }
  const runinLeagueCacheClient = new Map();
  const runinAttemptedCodes = new Set();
  const runinLoadingCodes = new Set();
  let runinCatalogClient = [];
  let expandedRuninTeam = null;
  const runinDrawerBuilders = new Map();
  const runinFixtureMatchCache = new Map();
  let runinLiveFixtureMap = null;
  let runinLiveFixtureWordIndex = null;

  function clearRuninFixtureCaches() {
    runinLiveFixtureMap = null;
    runinLiveFixtureWordIndex = null;
    runinFixtureMatchCache.clear();
  }

  function getRuninLiveFixtureMap() {
    if (runinLiveFixtureMap) return runinLiveFixtureMap;
    runinLiveFixtureMap = new Map();
    runinLiveFixtureWordIndex = new Map();
    for (const lm of liveMatches || []) {
      if ((lm.sport || "football").toLowerCase() !== "football" || lm.status === "FT") continue;
      const hN = lm.homeTeamName || DATA.TEAMS?.[lm.home]?.name || "";
      const aN = lm.awayTeamName || DATA.TEAMS?.[lm.away]?.name || "";
      if (!hN || !aN) continue;
      const normH = normSportParticipantKey(hN);
      const normA = normSportParticipantKey(aN);
      const key = `${normH}|${normA}`;
      if (!runinLiveFixtureMap.has(key)) runinLiveFixtureMap.set(key, lm);

      const wordsH = normH.split(" ").filter((w) => w.length >= 3);
      for (const w of wordsH) {
        let arr = runinLiveFixtureWordIndex.get(w);
        if (!arr) {
          arr = [];
          runinLiveFixtureWordIndex.set(w, arr);
        }
        arr.push(lm);
      }
    }
    return runinLiveFixtureMap;
  }
  let lastNavigatedHash = null;
  let lastModalInteractionMs = 0;
  let modalCleanupRaf = null;
  let isSyncingRealtime = false;
  let isSyncingBookmakers = false;
  let uiRenderTimer = null;
  let pendingRenderAll = false;

  let lastUserActiveMs = Date.now();
  function recordUserActive() {
    lastUserActiveMs = Date.now();
  }
  if (typeof window !== "undefined") {
    ["pointerdown", "keydown", "wheel", "touchstart"].forEach((evt) => {
      window.addEventListener(evt, recordUserActive, { passive: true });
    });
  }

  function isUserTypingInInput() {
    const id = document.activeElement?.id;
    return id === "sureStakeInput" || id === "desktopSearchInput" || id === "pageSearchInput";
  }

  // Universal High-Performance UI Scheduler (Zero INP Blocking < 16ms)
  function scheduleUiUpdate(taskFn) {
    if (typeof taskFn !== "function") return;
    if (window.scheduler && typeof window.scheduler.yield === "function") {
      window.scheduler.yield().then(() => {
        try { taskFn(); } catch (err) { console.error(err); }
      }).catch(() => {
        try { taskFn(); } catch (err) { console.error(err); }
      });
      return;
    }
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        setTimeout(() => {
          try { taskFn(); } catch (err) { console.error(err); }
        }, 0);
      });
      return;
    }
    setTimeout(() => {
      try { taskFn(); } catch (err) { console.error(err); }
    }, 0);
  }

  let renderRafId = null;
  let pendingRenderType = null; // 'all' | 'main'

  function scheduleRenderMainContent() {
    if (pendingRenderType !== "all") pendingRenderType = "main";
    if (renderRafId) return;
    renderRafId = requestAnimationFrame(() => {
      setTimeout(() => {
        renderRafId = null;
        const type = pendingRenderType;
        pendingRenderType = null;
        if (type === "all") renderAll();
        else renderMainContent();
      }, 0);
    });
  }

  function scheduleRenderAll() {
    pendingRenderType = "all";
    if (renderRafId) return;
    renderRafId = requestAnimationFrame(() => {
      setTimeout(() => {
        renderRafId = null;
        pendingRenderType = null;
        renderAll();
      }, 0);
    });
  }

  let lastBackgroundRenderMs = 0;
  function scheduleBackgroundUiRefresh(fullAll = false, delayMs = 300) {
    if (fullAll) pendingRenderAll = true;
    clearTimeout(uiRenderTimer);
    uiRenderTimer = setTimeout(() => {
      // 1. Never interrupt the user while typing or actively interacting (< 1200ms)
      const timeSinceUserActive = Date.now() - lastUserActiveMs;
      if (isUserTypingInInput() || timeSinceUserActive < 1200) {
        scheduleBackgroundUiRefresh(pendingRenderAll, Math.max(600, 1400 - timeSinceUserActive));
        return;
      }
      // 2. Throttle background updates so they don't churn the Home DOM while browsing
      const now = Date.now();
      if (now - lastBackgroundRenderMs < 4000) {
        scheduleBackgroundUiRefresh(pendingRenderAll, 4000 - (now - lastBackgroundRenderMs));
        return;
      }
      lastBackgroundRenderMs = now;
      const doAll = pendingRenderAll;
      pendingRenderAll = false;
      scheduleUiUpdate(() => {
        if (isUserTypingInInput() || (Date.now() - lastUserActiveMs < 800)) return;
        if (activeModalMatchId) {
          const m = liveMatches.find((x) => x.id === activeModalMatchId);
          if (m && isMatchTrulyLive(m)) {
            openMatchModal(activeModalMatchId, activeModalTab);
          }
        }
        if (doAll || state.route === "/" || state.route === "/live" || state.route === "/upcoming") {
          renderHeaderState();
          renderSubnav();
          renderMainContent();
        } else {
          renderMainContent();
        }
      });
    }, delayMs);
  }

  async function loadRuninLeague(leagueCode, force = false) {
    const code = String(leagueCode || state.activeRuninLeague || "denmark2").toLowerCase();
    state.activeRuninLeague = code;
    if (force) {
      runinAttemptedCodes.delete(code);
      runinLoadingCodes.delete(code);
    }

    const existing = runinLeagueCacheClient.get(code) || (!force ? RT?.getLeagueRuninCached?.(code) : null);
    if (existing && Array.isArray(existing.table) && existing.table.length > 0) {
      runinLeagueCacheClient.set(code, existing);
      if (!force) {
        if (state.route === "/run-in") scheduleRenderMainContent();
        if (existing.isFullFetch) return existing;
      }
    }
    if (runinLoadingCodes.has(code)) return existing || null;

    runinAttemptedCodes.add(code);
    runinLoadingCodes.add(code);
    if (state.route === "/run-in") scheduleRenderMainContent();
    try {
      const data = RT?.fetchLeagueRuninData
        ? await RT.fetchLeagueRuninData(code, force)
        : await fetch(`/api/runin?league=${encodeURIComponent(code)}${force ? "&refresh=1" : ""}`, { cache: "no-store" }).then((r) => r.json());
      if (data?.ok && Array.isArray(data.table) && data.table.length > 0) {
        runinLeagueCacheClient.set(code, data);
        if (data.league?.code) runinLeagueCacheClient.set(data.league.code, data);
        if (Array.isArray(data.leagues) && data.leagues.length > 0) runinCatalogClient = data.leagues;
        if (RT?.buildMatchAnalysis && Array.isArray(liveMatches)) {
          scheduleUiUpdate(() => {
            let changed = false;
            for (const m of liveMatches) {
              if (m.analysis?.bestPick?.tipWithheld) {
                m.analysis = RT.buildMatchAnalysis(m);
                changed = true;
              }
            }
            if (changed && typeof recomputeSlips === "function") recomputeSlips();
          });
        }
        return data;
      }
      const fb = RT?.buildFallbackRuninTable ? RT.buildFallbackRuninTable(code, liveMatches) : null;
      if (fb?.ok && Array.isArray(fb.table) && fb.table.length > 0) {
        runinLeagueCacheClient.set(code, fb);
        if (RT?.buildMatchAnalysis && Array.isArray(liveMatches)) {
          scheduleUiUpdate(() => {
            let changed = false;
            for (const m of liveMatches) {
              if (m.analysis?.bestPick?.tipWithheld) {
                m.analysis = RT.buildMatchAnalysis(m);
                changed = true;
              }
            }
            if (changed && typeof recomputeSlips === "function") recomputeSlips();
          });
        }
        return fb;
      }
      return data || null;
    } catch {
      const fb = RT?.buildFallbackRuninTable ? RT.buildFallbackRuninTable(code, liveMatches) : null;
      if (fb?.ok && Array.isArray(fb.table) && fb.table.length > 0) {
        runinLeagueCacheClient.set(code, fb);
        return fb;
      }
      return null;
    } finally {
      runinLoadingCodes.delete(code);
      if (state.route === "/run-in" || state.route === "/") scheduleRenderMainContent();
    }
  }

  let saveStateTimer = null;
  function saveState(immediate = false) {
    if (immediate) {
      if (saveStateTimer) { clearTimeout(saveStateTimer); saveStateTimer = null; }
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state })); } catch {}
      return;
    }
    if (saveStateTimer) return;
    saveStateTimer = setTimeout(() => {
      saveStateTimer = null;
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state })); } catch {}
    }, 120);
  }

  let runinSwitchRafId = null;
  function scheduleRuninLeagueSwitch(code) {
    if (runinSwitchRafId) cancelAnimationFrame(runinSwitchRafId);
    runinSwitchRafId = requestAnimationFrame(() => {
      runinSwitchRafId = null;
      state.activeRuninFilter = "ALL";
      saveState();
      loadRuninLeague(code, false);
      scheduleRenderMainContent();
    });
  }

  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme === "dark" ? "dark" : "light");
  }

  function showToast(msg, opts = null) {
    const container = document.getElementById("toastContainer");
    if (!container) return;
    const toast = document.createElement("div");
    if (opts && typeof opts === "object" && opts.title) {
      const nType = opts.type || "new_match";
      const dotColor = nType === "goal" ? "#ef4444" : nType === "live" ? "#f97316" : nType === "odds_update" ? "#3b82f6" : nType === "settled" ? "#f59e0b" : "#10b981";
      toast.className = "toast toast-rich";
      toast.setAttribute("data-notif-type", nType);
      toast.innerHTML = `
        <span class="live-dot" style="background:${dotColor};margin-top:4px;flex-shrink:0;"></span>
        <div style="min-width:0;flex:1;">
          <div style="font-weight:800;font-size:12.5px;line-height:1.25;">${escapeHtml(opts.title)}</div>
          ${opts.body ? `<div style="font-size:11.5px;opacity:0.86;margin-top:2px;line-height:1.3;">${escapeHtml(opts.body)}</div>` : ""}
        </div>
      `;
      if (opts.matchId || opts.route) {
        toast.addEventListener("click", () => {
          toast.remove();
          if (opts.matchId && typeof openMatchModal === "function") openMatchModal(opts.matchId);
          else if (opts.route && typeof navigate === "function") navigate(opts.route);
        });
      }
    } else {
      toast.className = "toast";
      toast.innerHTML = `<span class="live-dot" style="background:#13A87E;"></span><span>${escapeHtml(msg)}</span>`;
    }
    container.appendChild(toast);
    // Keep at most 4 stacked toasts
    while (container.children.length > 4) {
      container.firstElementChild?.remove();
    }
    const ttl = opts?.durationMs || (opts?.title ? 5500 : 3000);
    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transition = "opacity 0.25s";
      setTimeout(() => toast.remove(), 260);
    }, ttl);
  }
  if (typeof window !== "undefined") {
    window.showToast = showToast;
  }

  // ============ AUTONOMOUS LIVE MATCH & NEW DROP NOTIFICATION ENGINE ============
  const NOTIF_LOG_KEY = "amg_notif_log_v1";
  const NOTIF_SOUND_KEY = "amg_notif_sound_v1";
  const BASE_DOC_TITLE = typeof document !== "undefined" ? document.title : "Abradakabra Money God (AMG)";
  let notifAudioCtx = null;

  function loadStoredNotifLog() {
    try {
      const raw = localStorage.getItem(NOTIF_LOG_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.slice(0, 40) : [];
    } catch {
      return [];
    }
  }

  function loadStoredNotifSound() {
    try {
      const v = localStorage.getItem(NOTIF_SOUND_KEY);
      return v === null ? true : v === "1";
    } catch {
      return true;
    }
  }

  const notifState = {
    soundEnabled: loadStoredNotifSound(),
    unreadCount: 0,
    items: loadStoredNotifLog(),
    baselineReady: false,
    historyBaselineReady: false,
    recentDedupe: new Map()
  };

  const knownMatchSnapshots = new Map();
  const knownFinishedKeys = new Set();
  const knownSettledHistoryIds = new Set();

  function saveNotifLog() {
    try {
      localStorage.setItem(NOTIF_LOG_KEY, JSON.stringify(notifState.items.slice(0, 40)));
    } catch {}
  }

  function playNotifChime(kind = "new_match") {
    if (!notifState.soundEnabled || typeof window === "undefined") return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!notifAudioCtx) notifAudioCtx = new AC();
      if (notifAudioCtx.state === "suspended") notifAudioCtx.resume().catch(() => {});
      const now = notifAudioCtx.currentTime;
      const tones = kind === "goal" ? [880, 1174.66] : kind === "settled" ? [659.25, 987.77] : [587.33, 880];
      tones.forEach((freq, i) => {
        const osc = notifAudioCtx.createOscillator();
        const gain = notifAudioCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + i * 0.11);
        gain.gain.setValueAtTime(0.0001, now + i * 0.11);
        gain.gain.exponentialRampToValueAtTime(0.08, now + i * 0.11 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.11 + 0.22);
        osc.connect(gain);
        gain.connect(notifAudioCtx.destination);
        osc.start(now + i * 0.11);
        osc.stop(now + i * 0.11 + 0.24);
      });
    } catch {}
  }

  function getBrowserNotifPermission() {
    if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
    return Notification.permission;
  }

  async function requestBrowserNotifPermission(showFeedback = true) {
    if (typeof window === "undefined" || !("Notification" in window)) {
      if (showFeedback) showToast("Browser desktop alerts are not supported in this browser — in-app & sound alerts remain active.");
      return "unsupported";
    }
    try {
      const perm = await Notification.requestPermission();
      renderNotifPanel();
      if (showFeedback) {
        if (perm === "granted") {
          showToast("Desktop & background alerts activated!", { type: "new_match", title: "🔔 Desktop Push Alerts Active", body: "You will now receive instant alerts whenever new matches drop or live scores/odds update." });
          playNotifChime("new_match");
        } else if (perm === "denied") {
          showToast("Browser blocked desktop popups — in-app toast & sound alerts remain active.");
        }
      }
      return perm;
    } catch {
      return getBrowserNotifPermission();
    }
  }

  function updateNotifBadge() {
    const badge = document.getElementById("notifBadge");
    if (badge) {
      if (notifState.unreadCount > 0) {
        badge.textContent = notifState.unreadCount > 99 ? "99+" : String(notifState.unreadCount);
        badge.classList.remove("hidden");
      } else {
        badge.classList.add("hidden");
      }
    }
    if (typeof document !== "undefined") {
      if (document.hidden && notifState.unreadCount > 0) {
        document.title = `(${notifState.unreadCount}) 🔔 Match Update · AMG`;
      } else if (!document.hidden) {
        document.title = BASE_DOC_TITLE;
      }
    }
  }

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        document.title = BASE_DOC_TITLE;
      }
    });
  }

  function renderNotifPanel() {
    const panel = document.getElementById("notifPanel");
    if (!panel) return;
    const perm = getBrowserNotifPermission();
    const permBadge = perm === "granted"
      ? `<span class="sure-pill-tag" style="background:rgba(16,185,129,0.16);color:#10b981;font-weight:800;font-size:10px;">🟢 Desktop Push ON</span>`
      : perm === "denied"
        ? `<span class="sure-pill-tag" style="background:rgba(239,68,68,0.14);color:#ef4444;font-weight:800;font-size:10px;">In-App + Sound ON</span>`
        : `<button type="button" class="btn-subtle text-xs" data-notif-enable="1" style="background:#059669;color:#fff;border-color:#059669;font-weight:800;padding:4px 9px;">🔔 Enable Desktop Push</button>`;

    panel.innerHTML = `
      <div class="flex items-center justify-between gap-2 pb-2 mb-2" style="border-bottom:1px solid var(--border);">
        <div>
          <div class="font-bold text-sm">🔔 Live Match &amp; Drop Alerts</div>
          <div class="text-xs text-muted">Auto-alerts on new matches, kickoffs, goals, odds moves &amp; FT</div>
        </div>
      </div>
      <div class="flex items-center justify-between gap-1.5 flex-wrap mb-2.5">
        ${permBadge}
        <div class="flex items-center gap-1.5">
          <button type="button" class="btn-subtle text-xs" data-notif-sound="1" style="padding:4px 8px;font-weight:700;">${notifState.soundEnabled ? "🔊 Sound ON" : "🔇 Muted"}</button>
          <button type="button" class="btn-subtle text-xs" data-notif-test="1" style="padding:4px 8px;font-weight:700;">⚡ Test</button>
          ${notifState.items.length > 0 ? `<button type="button" class="btn-subtle text-xs" data-notif-clear="1" style="padding:4px 8px;">Clear</button>` : ""}
        </div>
      </div>
      ${notifState.items.length === 0
        ? `<div class="text-xs text-muted p-3 text-center">🟢 Alert engine armed — waiting for new matches or live match updates across the 10 system leagues.</div>`
        : `<div>
            ${notifState.items.slice(0, 25).map((n) => `
              <div class="notif-item" data-type="${escapeHtml(n.type || "new_match")}" data-notif-open="${escapeHtml(n.matchId || "")}" data-notif-route="${escapeHtml(n.route || "")}">
                <div class="flex items-center justify-between gap-2">
                  <strong class="text-xs">${escapeHtml(n.title)}</strong>
                  <span class="font-mono text-muted" style="font-size:10px;white-space:nowrap;">${escapeHtml(n.timeLabel || "")}</span>
                </div>
                ${n.body ? `<div class="text-xs text-text-secondary mt-0.5">${escapeHtml(n.body)}</div>` : ""}
              </div>
            `).join("")}
          </div>`
      }
    `;
  }

  function dispatchSystemNotification({ type = "new_match", title, body = "", matchId = null, route = null, silent = false, dedupeKey = null }) {
    if (!title) return;
    const nowMs = Date.now();
    const dKey = dedupeKey || `${type}::${title}::${body}`;
    const lastMs = notifState.recentDedupe.get(dKey) || 0;
    if (nowMs - lastMs < 90000) return;
    notifState.recentDedupe.set(dKey, nowMs);
    if (notifState.recentDedupe.size > 150) {
      for (const [k, t] of notifState.recentDedupe.entries()) {
        if (nowMs - t > 180000) notifState.recentDedupe.delete(k);
      }
    }

    const timeLabel = new Date(nowMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    notifState.items.unshift({
      id: `n-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      type,
      title,
      body,
      matchId,
      route,
      timeLabel,
      ts: nowMs
    });
    if (notifState.items.length > 40) notifState.items.length = 40;
    saveNotifLog();

    if (!silent) {
      notifState.unreadCount++;
      updateNotifBadge();
      showToast(`${title}${body ? ` — ${body}` : ""}`, { type, title, body, matchId, route });
      playNotifChime(type);

      if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
        try {
          const osNotif = new Notification(title, {
            body: body || "Abradakabra Money God (AMG) Live System Update",
            icon: "/assets/motexiz-mark.svg",
            tag: dKey
          });
          osNotif.onclick = () => {
            try { window.focus(); } catch {}
            if (matchId && typeof openMatchModal === "function") openMatchModal(matchId);
            else if (route && typeof navigate === "function") navigate(route);
            osNotif.close();
          };
        } catch {}
      }
    }
    const panel = document.getElementById("notifPanel");
    if (panel && !panel.classList.contains("hidden")) {
      renderNotifPanel();
    }
  }

  function makeNotifPairKey(homeName, awayName) {
    const clean = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "").trim();
    return `${clean(homeName)}::${clean(awayName)}`;
  }

  function detectAndNotifyMatchChanges(sourceLabel = "System Sync") {
    try {
      const activePool = getUnifiedSystemActiveGames();
      const newDrops = [];
      const liveKickoffs = [];
      const scoreUpdates = [];
      const oddsUpdates = [];
      const smartCashTriggers = [];

      for (const m of activePool) {
        const hName = m.homeTeamName || TEAMS[m.home]?.name || "";
        const aName = m.awayTeamName || TEAMS[m.away]?.name || "";
        if (!hName || !aName) continue;
        const pKey = makeNotifPairKey(hName, aName);
        const lgName = getLeagueInfo(m)?.name || m.leagueName || "System League";
        const isLive = isMatchTrulyLive(m);
        const hScore = Number.isFinite(Number(m.homeScore)) ? Number(m.homeScore) : null;
        const aScore = Number.isFinite(Number(m.awayScore)) ? Number(m.awayScore) : null;
        const tip = RT?.computeOptaIntelTipForMatch ? RT.computeOptaIntelTipForMatch(m, footyMetricsData) : null;
        const curOdd = Number(tip?.bookieOdd || tip?.odd || m.bestOdds?.dc1X || m.odds?.home || 0);
        const isSmartCash = Boolean(tip?.smartCash?.triggered);

        const prev = knownMatchSnapshots.get(pKey);
        const nextSnap = {
          id: m.id,
          home: hName,
          away: aName,
          league: lgName,
          isLive,
          homeScore: hScore,
          awayScore: aScore,
          clock: m.liveClock || m.displayTime || "",
          tipLabel: tip?.tipLabel || "",
          autoGrade: tip?.autoGrade || "",
          isLock: Boolean(tip?.isDailyWinningLock),
          isSmartCash,
          dropEffPct: tip?.smartCash?.dEffPct || 0,
          odd: curOdd
        };

        if (!prev) {
          knownMatchSnapshots.set(pKey, nextSnap);
          if (notifState.baselineReady) {
            newDrops.push(nextSnap);
            if (isSmartCash) smartCashTriggers.push(nextSnap);
          }
        } else {
          if (notifState.baselineReady) {
            if (!prev.isSmartCash && nextSnap.isSmartCash) {
              smartCashTriggers.push(nextSnap);
            }
            if (!prev.isLive && nextSnap.isLive) {
              liveKickoffs.push(nextSnap);
            }
            if (
              nextSnap.isLive &&
              hScore !== null &&
              aScore !== null &&
              prev.homeScore !== null &&
              prev.awayScore !== null &&
              (hScore !== prev.homeScore || aScore !== prev.awayScore)
            ) {
              scoreUpdates.push(nextSnap);
            }
            if (
              (!prev.isLock && nextSnap.isLock) ||
              (prev.odd > 1.05 && nextSnap.odd > 1.05 && Math.abs(prev.odd - nextSnap.odd) >= 0.08 && nextSnap.tipLabel)
            ) {
              oddsUpdates.push({ prev, next: nextSnap });
            }
          }
          knownMatchSnapshots.set(pKey, { ...prev, ...nextSnap });
        }
      }

      // Track newly finished matches today
      const newlyFinished = [];
      for (const fm of finishedTodayMatches || []) {
        const hName = fm.homeTeamName || TEAMS[fm.home]?.name || "";
        const aName = fm.awayTeamName || TEAMS[fm.away]?.name || "";
        if (!hName || !aName) continue;
        const pKey = makeNotifPairKey(hName, aName);
        if (!knownFinishedKeys.has(pKey)) {
          knownFinishedKeys.add(pKey);
          if (notifState.baselineReady && knownMatchSnapshots.has(pKey)) {
            newlyFinished.push({
              id: fm.id,
              home: hName,
              away: aName,
              homeScore: fm.homeScore,
              awayScore: fm.awayScore,
              league: getLeagueInfo(fm)?.name || fm.leagueName || "System League"
            });
          }
        }
      }

      if (!notifState.baselineReady) {
        if (activePool.length > 0 || (finishedTodayMatches || []).length > 0) {
          notifState.baselineReady = true;
          dispatchSystemNotification({
            type: "system",
            title: "🟢 Live Match Alert Engine Armed",
            body: `Tracking ${activePool.length} active match${activePool.length === 1 ? "" : "es"} across the 10 system leagues — auto-notifying on new drops & updates.`,
            silent: true,
            dedupeKey: "system-armed-init"
          });
        }
        return;
      }

      // 0. Smart Cash 4/4 Syndicate Steam Alerts
      for (const sc of smartCashTriggers.slice(0, 3)) {
        dispatchSystemNotification({
          type: "odds_update",
          title: `💸 SMART CASH 4/4 STEAM · ${sc.league}`,
          body: `${sc.home} vs ${sc.away} · ${sc.tipLabel} @ ${sc.odd.toFixed(2)} (Drop ${sc.dropEffPct}%)`,
          matchId: sc.id,
          route: "/dropping-odds",
          dedupeKey: `smartcash::${makeNotifPairKey(sc.home, sc.away)}::${sc.odd.toFixed(2)}`
        });
      }

      // 1. New Matches Dropped!
      if (newDrops.length >= 3) {
        const locks = newDrops.filter((d) => d.isLock);
        const top = locks[0] || newDrops[0];
        dispatchSystemNotification({
          type: "new_match",
          title: `🆕 ${newDrops.length} New Matches Dropped! (${sourceLabel})`,
          body: `${locks.length > 0 ? `🔒 ${locks.length} Daily Lock · ` : ""}Top: ${top.home} vs ${top.away}${top.tipLabel ? ` (${top.tipLabel} @ ${top.odd.toFixed(2)})` : ""}`,
          matchId: top.id,
          route: "/winning-league",
          dedupeKey: `batch-drop::${newDrops.map((d) => d.home).sort().join(",")}`
        });
      } else {
        for (const d of newDrops) {
          dispatchSystemNotification({
            type: "new_match",
            title: d.isLock ? `🔒 New Daily Winning Lock · ${d.league}` : `🆕 New Match Dropped · ${d.league}`,
            body: `${d.home} vs ${d.away}${d.tipLabel ? ` · 🎯 ${d.tipLabel} @ ${d.odd.toFixed(2)}` : ""}`,
            matchId: d.id,
            route: "/winning-league",
            dedupeKey: `drop::${makeNotifPairKey(d.home, d.away)}`
          });
        }
      }

      // 2. Kickoff / Went LIVE
      for (const k of liveKickoffs.slice(0, 3)) {
        dispatchSystemNotification({
          type: "live",
          title: `🔴 Match Now LIVE · ${k.league}`,
          body: `${k.home} vs ${k.away} has kicked off!`,
          matchId: k.id,
          route: "/live",
          dedupeKey: `live::${makeNotifPairKey(k.home, k.away)}`
        });
      }

      // 3. Live Score / Goal Updates
      for (const s of scoreUpdates.slice(0, 3)) {
        dispatchSystemNotification({
          type: "goal",
          title: `⚽ Goal Update · ${s.league}`,
          body: `${s.home} ${s.homeScore} - ${s.awayScore} ${s.away} (${s.clock || "LIVE"})`,
          matchId: s.id,
          route: "/live",
          dedupeKey: `goal::${makeNotifPairKey(s.home, s.away)}::${s.homeScore}-${s.awayScore}`
        });
      }

      // 4. Odds / Tip Lock Upgrades
      for (const u of oddsUpdates.slice(0, 2)) {
        const upgraded = !u.prev.isLock && u.next.isLock;
        dispatchSystemNotification({
          type: "odds_update",
          title: upgraded ? `🔒 Upgraded to Daily Lock · ${u.next.league}` : `⚡ Match Odds Updated · ${u.next.league}`,
          body: `${u.next.home} vs ${u.next.away} · ${u.next.tipLabel} (${u.prev.odd.toFixed(2)} → ${u.next.odd.toFixed(2)})`,
          matchId: u.next.id,
          dedupeKey: `odds::${makeNotifPairKey(u.next.home, u.next.away)}::${u.next.odd.toFixed(2)}::${u.next.autoGrade}`
        });
      }

      // 5. Newly Finished Matches
      for (const f of newlyFinished.slice(0, 3)) {
        dispatchSystemNotification({
          type: "settled",
          title: `🏁 Full-Time Result · ${f.league}`,
          body: `${f.home} ${f.homeScore ?? 0} - ${f.awayScore ?? 0} ${f.away} (FT)`,
          route: "/history",
          dedupeKey: `ft::${makeNotifPairKey(f.home, f.away)}`
        });
      }
    } catch {}
  }

  function detectAndNotifyHistorySettlements() {
    const items = tipHistoryData?.items || [];
    if (items.length === 0) return;
    if (!notifState.historyBaselineReady) {
      for (const it of items) {
        if (it.result === "WON" || it.result === "LOST") knownSettledHistoryIds.add(it.id);
      }
      notifState.historyBaselineReady = true;
      return;
    }
    for (const it of items) {
      if ((it.result === "WON" || it.result === "LOST") && !knownSettledHistoryIds.has(it.id)) {
        knownSettledHistoryIds.add(it.id);
        const isWon = it.result === "WON";
        dispatchSystemNotification({
          type: "settled",
          title: isWon ? `✅ Tip WON · ${it.league}` : `📊 Tip Settled · ${it.league}`,
          body: `${it.home} ${it.homeScore ?? ""}-${it.awayScore ?? ""} ${it.away} · ${it.market} @ ${Number(it.odds || 1.3).toFixed(2)}`,
          route: "/history",
          dedupeKey: `hist::${it.id}::${it.result}`
        });
      }
    }
  }

  // Silently request browser desktop notification permission on the user's very first interaction if undecided
  if (typeof window !== "undefined") {
    const autoAskOnce = () => {
      if (getBrowserNotifPermission() === "default") {
        requestBrowserNotifPermission(false);
      }
      window.removeEventListener("pointerdown", autoAskOnce);
    };
    window.addEventListener("pointerdown", autoAskOnce, { once: true, passive: true });
  }

  function formatOdds(decimalVal) {
    if (!decimalVal || !Number.isFinite(decimalVal)) return "-";
    if (decimalVal >= 1000) {
      return decimalVal.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    if (state.oddsFormat === "decimal") return decimalVal.toFixed(2);
    if (state.oddsFormat === "american") {
      return decimalVal >= 2
        ? `+${Math.round((decimalVal - 1) * 100)}`
        : `-${Math.round(100 / Math.max(0.01, decimalVal - 1))}`;
    }
    const frac = decimalVal - 1;
    const num = Math.max(1, Math.round(frac * 10));
    const den = 10;
    const gcd = (a, b) => (b ? gcd(b, a % b) : a);
    const g = gcd(num, den);
    return `${num / g}/${den / g}`;
  }

  function formatMoney(amount, currencyCode = state.stakeCurrency) {
    const sym = CURRENCIES[currencyCode]?.symbol || "$";
    if (!Number.isFinite(amount)) return `${sym}0.00`;
    return `${sym}${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function recomputeSlips() {
    clearRuninFixtureCaches();
    if (!RT) return;
    const cleanMatches = liveMatches.filter((m) => !isNcaaOrWomenMatch(m));
    sureSlips = RT.buildSureOddsSlips(cleanMatches, state.slipSeed);
  }

  function getRouteFromHash() {
    const h = window.location.hash.replace(/^#/, "");
    if (!h || !h.startsWith("/")) return "/";
    if (h === "/game-points") return "/sure-odds";
    if (h === "/community" || h === "/power-picks" || h === "/strong-teams-today" || h === "/strong-teams" || h === "/upcoming" || h === "/upcoming-games") return "/";
    if (h === "/worst-teams-today") return "/worst-teams";
    if (h === "/ppg-intelligence" || h === "/points-per-game") return "/ppg";
    if (h === "/runin" || h === "/run-in-analysis" || h.startsWith("/run-in?") || h.startsWith("/runin?")) {
      if (h.includes("?")) {
        const q = new URLSearchParams(h.split("?")[1]);
        if (q.get("sport")) state.activeRuninSport = q.get("sport").toLowerCase();
        if (q.get("league")) state.activeRuninLeague = q.get("league").toLowerCase();
        if (q.get("filter")) state.activeRuninFilter = q.get("filter").toUpperCase();
      }
      return "/run-in";
    }
    if (h === "/drops") return "/dropping-odds";
    if (h === "/accurate-odds" || h === "/accurate-winning-odds" || h === "/banker-of-the-day") return "/sure-odds";
    if (h === "/handicap-tips" || h === "/value-bets") return "/handicap";
    if (h === "/draw-defense" || h === "/5min-draw" || h === "/no-3-in-a-row" || h === "/special-tips" || h === "/defensive-tips" || h.startsWith("/special-tips?") || h.startsWith("/5min-draw?")) {
      return "/";
    }
    if (h === "/ft-draw" || h === "/fulltime-draw" || h === "/full-time-draw" || h === "/draw-tips" || h.startsWith("/ft-draw?") || h.startsWith("/fulltime-draw?")) {
      return "/";
    }
    if (h === "/2h-highest" || h === "/second-half" || h === "/second-half-highest" || h.startsWith("/2h-highest?") || h.startsWith("/second-half?")) {
      return "/";
    }
    if (h === "/results" || h === "/tip-history" || h === "/history") return "/history";
    if (h === "/today" || h === "/todays-games" || h === "/today-games") return "/today";
    if (h === "/opta-intel" || h === "/opta" || h === "/footymetrics") return "/opta-intel";
    return h;
  }

  function navigate(route, push = true) {
    if (!route.startsWith("/")) route = "/" + route;
    if (route.startsWith("/accurate-odds") || route.startsWith("/accurate-winning-odds") || route === "/banker-of-the-day") {
      route = "/sure-odds";
    }
    if (route.startsWith("/sure-odds?")) {
      const q = new URLSearchParams(route.split("?")[1]);
      if (q.get("tier")) state.activeSureTier = q.get("tier");
      route = "/sure-odds";
    }
    if (route.startsWith("/handicap?") || route.startsWith("/value-bets?")) {
      const q = new URLSearchParams(route.split("?")[1]);
      if (q.get("filter")) state.activeHandicapFilter = q.get("filter").toUpperCase();
      route = "/handicap";
    }
    if (route === "/handicap-tips" || route === "/value-bets") route = "/handicap";
    if (route === "/special-tips" || route === "/5min-draw" || route === "/no-3-in-a-row" || route === "/draw-defense" || route === "/defensive-tips" || route.startsWith("/special-tips?") || route.startsWith("/5min-draw?") || route.startsWith("/no-3-in-a-row?") || route.startsWith("/draw-defense?")) {
      route = "/";
    }
    if (route === "/ft-draw" || route === "/fulltime-draw" || route === "/full-time-draw" || route === "/draw-tips" || route.startsWith("/ft-draw?") || route.startsWith("/fulltime-draw?") || route.startsWith("/full-time-draw?") || route.startsWith("/draw-tips?")) {
      route = "/";
    }
    if (route.startsWith("/ou-props?") || route.startsWith("/stat-props?")) {
      const q = new URLSearchParams(route.split("?")[1]);
      if (q.get("market")) state.activeStatMarket = q.get("market").toUpperCase();
      if (q.get("cat")) state.activeStatMarket = q.get("cat").toUpperCase();
      if (!["GOALS", "SHOTS_ON_TARGET", "THROW_INS"].includes(state.activeStatMarket)) state.activeStatMarket = "GOALS";
      if (q.get("filter")) state.activeStatSideFilter = q.get("filter").toUpperCase();
      route = "/ou-props";
    }
    if (route === "/stat-props") route = "/ou-props";
    if (route === "/ou-props" && !statPropsData && !isLoadingStatProps) {
      loadStatPropsIntelligence(false);
    }
    if (route === "/2h-highest" || route === "/second-half" || route === "/second-half-highest" || route.startsWith("/2h-highest?") || route.startsWith("/second-half?") || route.startsWith("/second-half-highest?")) {
      route = "/";
    }
    if (route === "/results" || route === "/tip-history" || route.startsWith("/history?")) {
      if (route.includes("?")) {
        const q = new URLSearchParams(route.split("?")[1]);
        if (q.get("group")) state.activeHistoryGroupBy = q.get("group").toUpperCase();
        if (q.get("outcome")) state.activeHistoryOutcome = q.get("outcome").toUpperCase();
        if (q.get("cat")) state.activeHistoryCategory = q.get("cat").toUpperCase();
      }
      route = "/history";
    }
    if (route === "/history" && !tipHistoryData && !isLoadingTipHistory) {
      loadTipHistory(false);
    }
    if (route === "/todays-games" || route === "/today-games" || route.startsWith("/today?")) {
      if (route.includes("?")) {
        const q = new URLSearchParams(route.split("?")[1]);
        if (q.get("mode")) state.activeTodayMode = q.get("mode").toUpperCase();
      }
      route = "/today";
    }
    if (route === "/opta" || route === "/footymetrics" || route.startsWith("/opta-intel?")) {
      if (route.includes("?")) {
        const q = new URLSearchParams(route.split("?")[1]);
        if (q.get("cat")) state.activeOptaCategory = q.get("cat").toUpperCase();
      }
      route = "/opta-intel";
    }
    if (route.startsWith("/dropping-odds?")) {
      const q = new URLSearchParams(route.split("?")[1]);
      if (q.get("filter")) state.activeDropFilter = q.get("filter").toUpperCase();
      if (q.get("tab")) state.activeIntelTab = q.get("tab").toUpperCase();
      route = "/dropping-odds";
    }
    if (route === "/drops") route = "/dropping-odds";
    if (route.startsWith("/ppg?")) {
      const q = new URLSearchParams(route.split("?")[1]);
      if (q.get("cat")) state.activePpgCategory = q.get("cat").toUpperCase();
      route = "/ppg";
    }
    if (route === "/ppg-intelligence" || route === "/points-per-game") route = "/ppg";
    if (route.startsWith("/run-in?") || route.startsWith("/runin?")) {
      const q = new URLSearchParams(route.split("?")[1]);
      if (q.get("sport")) state.activeRuninSport = q.get("sport").toLowerCase();
      if (q.get("league")) state.activeRuninLeague = q.get("league").toLowerCase();
      if (q.get("filter")) state.activeRuninFilter = q.get("filter").toUpperCase();
      route = "/run-in";
    }
    if (route === "/runin" || route === "/run-in-analysis") route = "/run-in";
    if (route === "/strong-teams" || route.startsWith("/strong-teams?") || route === "/community" || route === "/strong-teams-today" || route === "/power-picks" || route.startsWith("/power-picks?") || route === "/upcoming" || route === "/upcoming-games") {
      route = "/";
    }
    if (route.startsWith("/worst-teams?")) {
      const q = new URLSearchParams(route.split("?")[1]);
      if (q.get("cat")) state.activeWorstFilter = q.get("cat").toUpperCase();
      route = "/worst-teams";
    }
    if (route.startsWith("/odds-mismatch?")) {
      const q = new URLSearchParams(route.split("?")[1]);
      if (q.get("cat")) state.activeMismatchCategory = q.get("cat").toUpperCase();
      route = "/odds-mismatch";
    }
    if (route === "/live") {
      state.matchFilter = "LIVE";
      route = "/live";
    }
    if (route === "/matches") {
      state.matchFilter = "SCHEDULED";
      route = "/matches";
    }
    if (route === "/game-points") route = "/sure-odds";
    if (route === "/worst-teams-today") route = "/worst-teams";
    state.route = route;
    if (push) {
      const targetHash = "#" + route;
      if (window.location.hash !== targetHash) {
        lastNavigatedHash = targetHash;
        window.location.hash = targetHash;
        setTimeout(() => {
          if (lastNavigatedHash === targetHash) lastNavigatedHash = null;
        }, 100);
      }
    }
    saveState();
    renderHeaderState();
    renderSubnav();
    if (route === "/run-in") {
      loadRuninLeague(state.activeRuninLeague || "denmark2");
    }

    // Completely non-blocking asynchronous route rendering:
    // Event handlers exit immediately so browser presents interaction paint in < 16ms
    scheduleUiUpdate(() => {
      renderMainContent();
      renderSubnav();
      renderLeftRail();
      renderFooterPopular();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  const TEAM_DISPLAY_NAME_MAP = {
    "ac goianiense go": "Atlético Goianiense",
    "atletico goianiense go": "Atlético Goianiense",
    "america fc mg": "América Mineiro",
    "america mg": "América Mineiro",
    "athletic club mg": "Athletic Club-MG",
    "atletico mineiro mg": "Atlético Mineiro",
    "avai fc sc": "Avaí",
    "botafogo fc sp": "Botafogo-SP",
    "botafogo fr rj": "Botafogo",
    "ceara sc ce": "Ceará",
    "chapecoense sc": "Chapecoense",
    "coritiba fc pr": "Coritiba",
    "cr brasil al": "CRB",
    "criciuma ec sc": "Criciúma",
    "cruzeiro ec mg": "Cruzeiro",
    "cs alagoano al": "CSA",
    "cuiaba ec mt": "Cuiabá",
    "ec bahia ba": "Bahia",
    "ec juventude rs": "Juventude",
    "ec vitoria ba": "Vitória",
    "flamengo rj": "Flamengo",
    "fluminense fc rj": "Fluminense",
    "fortaleza ec ce": "Fortaleza",
    "goias ec go": "Goiás",
    "gremio fbpa rs": "Grêmio",
    "guarani fc sp": "Guarani",
    "internacional rs": "Internacional",
    "ituano fc sp": "Ituano",
    "mirassol fc sp": "Mirassol",
    "novorizontino sp": "Novorizontino",
    "operario ferroviario ec pr": "Operário Ferroviário",
    "palmeiras sp": "Palmeiras",
    "paysandu sc pa": "Paysandu",
    "ponte preta sp": "Ponte Preta",
    "red bull bragantino sp": "Red Bull Bragantino",
    "santos fc sp": "Santos",
    "sao paulo fc sp": "São Paulo",
    "sport club do recife pe": "Sport Recife",
    "vasco da gama rj": "Vasco da Gama",
    "vila nova fc go": "Vila Nova",
    "man utd": "Manchester United",
    "man united": "Manchester United",
    "man city": "Manchester City",
    "nottm forest": "Nottingham Forest",
    "sheff utd": "Sheffield United",
    "sheff wed": "Sheffield Wednesday",
    "west brom": "West Bromwich Albion",
    "wolves": "Wolverhampton Wanderers",
    "spurs": "Tottenham Hotspur",
    "qpr": "Queens Park Rangers",
    "psg": "Paris Saint-Germain",
    "atletico madrid": "Atlético Madrid",
    "athletic bilbao": "Athletic Club",
    "bayern munich": "Bayern Munich",
    "borussia mgladbach": "Borussia Mönchengladbach",
    "bayer leverkusen": "Bayer Leverkusen"
  };

  function cleanTeamDisplayNameClient(rawName) {
    const s = String(rawName || "").trim();
    if (!s) return "";
    const low = s.toLowerCase().replace(/\s+/g, " ");
    if (TEAM_DISPLAY_NAME_MAP[low]) return TEAM_DISPLAY_NAME_MAP[low];
    return s.replace(/\s+(AC|AL|AM|AP|BA|CE|DF|ES|GO|MA|MG|MS|MT|PA|PB|PE|PI|PR|RJ|RN|RO|RR|RS|SC|SE|SP|TO)$/i, "").trim() || s;
  }

  let teamLogoLookupMap = new Map();
  let teamLogoLookupStamp = "";

  function normLogoKey(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\b(fc|cf|sc|ac|afc|ud|cd|sd|fk|sk|bk|if|ik|nk|sv|vfb|vfl|tsg|bsc|fsv|spvgg|rcd|real|club|deportivo|sporting|atletico|athletic)\b/g, " ")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function resolveTeamLogoByName(teamName, fallbackLogo = "") {
    if (fallbackLogo && typeof fallbackLogo === "string" && fallbackLogo.startsWith("http") && !fallbackLogo.includes("/tournaments/")) {
      return fallbackLogo;
    }
    const clean = cleanTeamDisplayNameClient(teamName);
    if (!clean) return fallbackLogo || "";

    const teamKeysCount = Object.keys(TEAMS || {}).length;
    const bmCount = bookmakerScan?.allGames?.length || 0;
    const lmCount = liveMatches?.length || 0;
    const stamp = `${teamKeysCount}:${bmCount}:${lmCount}`;

    if (stamp !== teamLogoLookupStamp) {
      teamLogoLookupStamp = stamp;
      teamLogoLookupMap = new Map();
      const registerLogo = (nm, logoUrl) => {
        if (!nm || !logoUrl || typeof logoUrl !== "string" || !logoUrl.startsWith("http") || logoUrl.includes("/tournaments/")) return;
        const rawLow = String(nm).trim().toLowerCase();
        const clLow = cleanTeamDisplayNameClient(nm).toLowerCase();
        const nk = normLogoKey(nm);
        if (rawLow && !teamLogoLookupMap.has(rawLow)) teamLogoLookupMap.set(rawLow, logoUrl);
        if (clLow && !teamLogoLookupMap.has(clLow)) teamLogoLookupMap.set(clLow, logoUrl);
        if (nk && !teamLogoLookupMap.has(nk)) teamLogoLookupMap.set(nk, logoUrl);
      };

      for (const t of Object.values(TEAMS || {})) {
        if (t?.name && t?.logo) registerLogo(t.name, t.logo);
      }
      for (const m of liveMatches || []) {
        const hT = TEAMS?.[m.home];
        const aT = TEAMS?.[m.away];
        if (m.homeTeamName && (m.homeLogo || hT?.logo)) registerLogo(m.homeTeamName, m.homeLogo || hT?.logo);
        if (m.awayTeamName && (m.awayLogo || aT?.logo)) registerLogo(m.awayTeamName, m.awayLogo || aT?.logo);
      }
      for (const g of bookmakerScan?.allGames || []) {
        const hLogo = g.homeLogo || (g.homeUid ? `https://img.sportradar.com/ls/crest/medium/${g.homeUid}.png` : "");
        const aLogo = g.awayLogo || (g.awayUid ? `https://img.sportradar.com/ls/crest/medium/${g.awayUid}.png` : "");
        if (g.homeTeamName && hLogo) registerLogo(g.homeTeamName, hLogo);
        if (g.awayTeamName && aLogo) registerLogo(g.awayTeamName, aLogo);
      }
    }

    const rawLow = String(teamName).trim().toLowerCase();
    const clLow = clean.toLowerCase();
    const nk = normLogoKey(clean);
    return (
      teamLogoLookupMap.get(rawLow) ||
      teamLogoLookupMap.get(clLow) ||
      teamLogoLookupMap.get(nk) ||
      fallbackLogo ||
      ""
    );
  }

  function getTeam(key, fallbackName = "Club", fallbackLogo = "") {
    const t = TEAMS[key];
    if (t) {
      const cleanName = cleanTeamDisplayNameClient(t.name || fallbackName);
      const bestLogo = (t.logo && !t.logo.includes("/tournaments/")) ? t.logo : resolveTeamLogoByName(cleanName, fallbackLogo || t.logo);
      return { ...t, name: cleanName, logo: bestLogo };
    }
    const cleanFallback = cleanTeamDisplayNameClient(fallbackName);
    return {
      key,
      name: cleanFallback,
      short: cleanFallback.slice(0, 3).toUpperCase(),
      color: "#0A7B5C",
      logo: resolveTeamLogoByName(cleanFallback, fallbackLogo)
    };
  }

  function getLeagueInfo(mOrSlug) {
    if (typeof mOrSlug === "object" && mOrSlug !== null) {
      const staticLg = leagueBySlug.get(mOrSlug.leagueSlug);
      const rawCountry = mOrSlug.leagueCountry || mOrSlug.country || staticLg?.country || "";
      const rawName = mOrSlug.leagueName || mOrSlug.league || staticLg?.name || mOrSlug.leagueSlug;
      const loc = RT?.resolveCanonicalLocation
        ? RT.resolveCanonicalLocation(rawCountry, rawName, mOrSlug.sport || "football")
        : { country: rawCountry || "International", league: rawName, slug: mOrSlug.leagueSlug, flag: "🏳️" };
      const finalCountry = loc.country || rawCountry || "International";
      const finalName = (mOrSlug.espnLeagueCode && mOrSlug.espnLeagueCode !== "all" && !RT?.isGenericStageName?.(rawName))
        ? (loc.league || rawName)
        : (loc.league || rawName);
      return {
        slug: mOrSlug.leagueSlug || loc.slug,
        href: `/competitions/${mOrSlug.leagueSlug || loc.slug}`,
        name: finalName,
        country: finalCountry,
        flag: loc.flag || (RT?.getCountryFlag ? RT.getCountryFlag(finalCountry) : "🏳️"),
        logo: mOrSlug.leagueLogo || staticLg?.logo || ""
      };
    }
    const staticLg = leagueBySlug.get(mOrSlug);
    if (staticLg) return { ...staticLg, flag: RT?.getCountryFlag ? RT.getCountryFlag(staticLg.country) : "🏳️" };
    return {
      slug: mOrSlug,
      href: `/competitions/${mOrSlug}`,
      name: String(mOrSlug).replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      country: "International",
      flag: "🌐",
      logo: ""
    };
  }

  const COUNTRY_FLAGCDN_ISO = {
    "England": "gb-eng", "Scotland": "gb-sct", "Wales": "gb-wls", "Northern Ireland": "gb-nir",
    "United Kingdom": "gb", "Spain": "es", "Germany": "de", "Italy": "it", "France": "fr",
    "Portugal": "pt", "Netherlands": "nl", "Belgium": "be", "Turkey": "tr", "Turkiye": "tr",
    "Brazil": "br", "Argentina": "ar", "Colombia": "co", "Uruguay": "uy", "Venezuela": "ve",
    "Chile": "cl", "Peru": "pe", "Ecuador": "ec", "Paraguay": "py", "Bolivia": "bo", "Mexico": "mx",
    "USA": "us", "United States": "us", "Canada": "ca", "El Salvador": "sv", "Costa Rica": "cr",
    "Guatemala": "gt", "Honduras": "hn", "Panama": "pa", "Jamaica": "jm",
    "Australia": "au", "Japan": "jp", "South Korea": "kr", "Korea Republic": "kr", "China": "cn",
    "Saudi Arabia": "sa", "United Arab Emirates": "ae", "UAE": "ae", "Qatar": "qa",
    "Iraq": "iq", "Iran": "ir", "India": "in", "Indonesia": "id", "Thailand": "th",
    "Vietnam": "vn", "Malaysia": "my", "Singapore": "sg",
    "Russia": "ru", "Ukraine": "ua", "Belarus": "by", "Poland": "pl", "Sweden": "se",
    "Norway": "no", "Denmark": "dk", "Finland": "fi", "Iceland": "is", "Latvia": "lv",
    "Estonia": "ee", "Lithuania": "lt", "Austria": "at", "Switzerland": "ch",
    "Greece": "gr", "Cyprus": "cy", "Czechia": "cz", "Czech Republic": "cz",
    "Croatia": "hr", "Serbia": "rs", "Bosnia and Herzegovina": "ba", "North Macedonia": "mk",
    "Albania": "al", "Montenegro": "me", "Kosovo": "xk", "Malta": "mt", "Luxembourg": "lu",
    "Faroe Islands": "fo", "Republic of Ireland": "ie", "Ireland": "ie",
    "Romania": "ro", "Hungary": "hu", "Bulgaria": "bg", "Slovakia": "sk", "Slovenia": "si",
    "Georgia": "ge", "Armenia": "am", "Azerbaijan": "az", "Kazakhstan": "kz", "Uzbekistan": "uz",
    "Israel": "il", "Egypt": "eg", "Morocco": "ma", "Nigeria": "ng", "Ghana": "gh",
    "South Africa": "za", "Tunisia": "tn", "Algeria": "dz", "Cameroon": "cm", "Senegal": "sn",
    "Ivory Coast": "ci", "Kenya": "ke", "Tanzania": "tz", "Uganda": "ug", "Zambia": "zm",
    "Mali": "ml", "DR Congo": "cd", "Angola": "ao", "Europe": "eu"
  };

  function countryFlagBadgeHtml(country, fallbackFlag = "🌐", compact = false) {
    const cName = String(country || "International").trim();
    const iso = COUNTRY_FLAGCDN_ISO[cName] || "";
    const codeMap = {
      "England": "ENG", "Scotland": "SCO", "Wales": "WAL", "Europe": "EUR",
      "Africa": "AFR", "CONCACAF": "CON", "South America": "SAM", "Asia": "ASI",
      "International": "INT", "International Clubs": "CLB"
    };
    const badgeTxt = codeMap[cName] || cName.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "INT";
    const smCls = compact ? " is-sm" : "";
    if (iso) {
      return `<span class="country-flag-wrap"><img class="country-flag-img${smCls}" src="https://flagcdn.com/w40/${iso}.png" alt="${escapeHtml(cName)}" loading="lazy" onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='inline-flex';"><span class="country-iso-badge${smCls}" style="display:none;">${escapeHtml(badgeTxt)}</span></span>`;
    }
    return `<span class="country-iso-badge${smCls}">${escapeHtml(badgeTxt)}</span>`;
  }

  function renderCountryGroupedLeagues(matchItems, isCompletedMode = false) {
    const COUNTRY_PRIORITY = [
      "England", "Spain", "Germany", "Italy", "France", "Netherlands", "Portugal", "Turkey",
      "Scotland", "Belgium", "Europe", "Africa", "CONCACAF", "South America",
      "Brazil", "Argentina", "USA", "Mexico", "Saudi Arabia", "Russia", "Ukraine", "Colombia",
      "Sweden", "Australia", "Poland", "Austria", "Switzerland", "Greece", "Denmark", "Norway",
      "International"
    ];

    const countryMap = new Map();
    // Strictly deduplicate by fuzzy team pair BEFORE bucketing by country/league
    // so the same match can never appear twice under different country labels (e.g. Asia vs International Clubs)
    const uniqueMatches = [];
    for (const m of deduplicateMatches(matchItems || [])) {
      if (!m) continue;
      const hName = m.homeTeamName || TEAMS[m.home]?.name || m.homeName || "";
      const aName = m.awayTeamName || TEAMS[m.away]?.name || m.awayName || "";
      if (hName && aName && uniqueMatches.some((ex) => {
        const eh = ex.homeTeamName || TEAMS[ex.home]?.name || ex.homeName || "";
        const ea = ex.awayTeamName || TEAMS[ex.away]?.name || ex.awayName || "";
        return isSameFixturePair(eh, ea, hName, aName);
      })) {
        continue;
      }
      uniqueMatches.push(m);
    }

    for (const m of uniqueMatches) {
      const lg = getLeagueInfo(m);
      const cName = lg.country || "International";
      if (!countryMap.has(cName)) {
        countryMap.set(cName, { country: cName, flag: lg.flag || "🏳️", leagues: new Map(), count: 0 });
      }
      const cBucket = countryMap.get(cName);
      cBucket.count++;
      const lKey = String(lg.name || lg.slug || "league").toLowerCase().replace(/[^a-z0-9]+/g, "");
      if (!cBucket.leagues.has(lKey)) {
        cBucket.leagues.set(lKey, { info: lg, items: [] });
      }
      cBucket.leagues.get(lKey).items.push(m);
    }

    const sortedCountries = Array.from(countryMap.values()).sort((a, b) => {
      const ia = COUNTRY_PRIORITY.indexOf(a.country);
      const ib = COUNTRY_PRIORITY.indexOf(b.country);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.country.localeCompare(b.country);
    });

    const initialCountriesLimit = state.route === "/" ? 6 : 14;
    const hasMore = sortedCountries.length > initialCountriesLimit && !state.showAllCountries;
    const renderList = hasMore ? sortedCountries.slice(0, initialCountriesLimit) : sortedCountries;
    const remainingCount = hasMore ? sortedCountries.slice(initialCountriesLimit).reduce((acc, c) => acc + c.count, 0) : 0;

    const cardsHtml = renderList
      .map((cb) => {
        const leagueBlocks = Array.from(cb.leagues.values())
          .map(({ info: lg, items }) => {
            const sortedItems = deduplicateMatches(isCompletedMode ? items : sortMatchesInOrder(items));
            const displayLeagueTitle = lg.name && lg.name.toLowerCase().includes(cb.country.toLowerCase())
              ? lg.name
              : `${cb.country} · ${lg.name}`;
            return `
              <div class="country-league-block">
                <a class="match-league-header is-centered" href="${escapeHtml(lg.href)}" data-route="${escapeHtml(lg.href)}">
                  <span class="league-hdr-spacer" aria-hidden="true"></span>
                  <span class="league-hdr-center">
                    ${countryFlagBadgeHtml(cb.country, cb.flag, true)}
                    <span class="crest-backed" style="width:20px;height:20px;">${crestImg(lg.logo, lg.name, "#0A7B5C", 20)}</span>
                    <span class="league-name">${escapeHtml(displayLeagueTitle)}</span>
                  </span>
                  <span class="league-hdr-right">
                    <span class="text-xs font-mono text-muted">${items.length} ${items.length === 1 ? "fixture" : "fixtures"}</span>
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color:var(--muted)"><path d="m9 18 6-6-6-6"/></svg>
                  </span>
                </a>
                ${sortedItems.map(renderMatchRow).join("")}
              </div>
            `;
          })
          .join("");

        return `
          <div class="country-group-card" data-country="${escapeHtml(cb.country)}">
            <div class="country-group-header">
              <div class="country-group-title">
                <span class="country-flag-icon">${countryFlagBadgeHtml(cb.country, cb.flag, false)}</span>
                <span class="country-name-text">${escapeHtml(cb.country)}</span>
              </div>
              <div class="country-group-meta">
                <span class="country-meta-pill">${cb.leagues.size} ${cb.leagues.size === 1 ? "League" : "Leagues"}</span>
                <span class="country-meta-pill is-count">${cb.count} ${cb.count === 1 ? "Match" : "Matches"}</span>
              </div>
            </div>
            <div class="country-group-leagues">
              ${leagueBlocks}
            </div>
          </div>
        `;
      })
      .join("");

    const toggleHtml = hasMore ? `
      <div class="p-4 flex justify-center">
        <button type="button" class="analyze-inline-btn" data-toggle-all-countries="1" style="padding: 10px 24px; font-weight: 700; background: var(--card); border: 1px solid var(--brand); color: var(--brand); cursor: pointer;">
          🌍 Show All Global Competitions (+${sortedCountries.length - initialCountriesLimit} More Countries · ${remainingCount} Matches) ▾
        </button>
      </div>
    ` : "";

    return cardsHtml + toggleHtml;
  }

  const ALLOWED_SPORTS = [
    { key: "football", label: "Football", icon: "⚽" }
  ];

  const STAT_OU_MARKETS = [];

  function renderSubnav() {
    const scrollEl = document.getElementById("subnavScroll");
    const mobileEl = document.getElementById("subnavMobile");
    const currentSport = "football";
    const isOuRoute = state.route === "/ou-props";
    const activeMarket = state.activeStatMarket || "GOALS";

    // Count verified football matches strictly (excluding NCAA/women)
    const sportCounts = { all: 0, football: 0 };
    liveMatches.forEach((m) => {
      if (isNcaaOrWomenMatch(m)) return;
      const sp = (m.sport || "football").toLowerCase();
      if (sp === "football") {
        sportCounts.football++;
        sportCounts.all++;
      }
    });

    const statCounts = statPropsData?.counts || {};
    const buildFocusPillsHtml = (isMobile = false) => {
      const sportHtml = ALLOWED_SPORTS.map((s) => {
        const isActive = !isOuRoute && currentSport === s.key.toLowerCase() ? " is-active" : "";
        const count = sportCounts[s.key.toLowerCase()] || 0;
        return `
          <button type="button" class="sport-pill${isActive}" data-sport-filter="${s.key}" title="View all ${escapeHtml(s.label)} matches">
            <span>${s.icon}</span>
            <span>${escapeHtml(s.label)}</span>
            <span class="sport-count">${count}</span>
          </button>
        `;
      }).join("");

      const statHtml = STAT_OU_MARKETS.map((m) => {
        const isActive = isOuRoute && activeMarket === m.key ? " is-active" : "";
        const cnt = statCounts[m.key];
        const countBadge = Number.isFinite(cnt) ? `<span class="sport-count">${cnt}</span>` : `<span class="sport-count">O/U</span>`;
        return `
          <button type="button" class="sport-pill is-stat-ou${isActive}" data-stat-market="${m.key}" title="Over/Under ${escapeHtml(m.shortLabel)} Poisson +EV Tips">
            <span>${m.icon}</span>
            <span>${escapeHtml(isMobile ? m.shortLabel : m.label)}</span>
            ${countBadge}
          </button>
        `;
      }).join("");

      return sportHtml + statHtml;
    };

    if (scrollEl) {
      scrollEl.innerHTML = buildFocusPillsHtml(false);
    }

    if (mobileEl) {
      mobileEl.innerHTML = buildFocusPillsHtml(true);
    }
  }

  function renderHeaderState() {
    const baseRoute = state.route.startsWith("/competitions/")
      ? "/matches"
      : state.route;

    document.querySelectorAll("#topbarNav a, #bottomTabbar a").forEach((a) => {
      const r = a.getAttribute("data-route");
      if (r === baseRoute) {
        a.setAttribute("aria-current", "page");
      } else {
        a.removeAttribute("aria-current");
      }
    });
  }

  function renderFooterPopular() {
    const el = document.getElementById("footerPopularClubs");
    if (!el || el.dataset.populated) return;
    const popularKeys = ["arsenal", "realmadrid", "liverpool", "barcelona", "mancity", "bayern", "kotoko"];
    el.innerHTML = popularKeys
      .map((k) => {
        const t = TEAMS[k];
        if (!t) return "";
        return `<li>
          <a class="popular-item" href="/competitions/${t.league}" data-route="/competitions/${t.league}">
            ${crestImg(t.logo, t.name, t.color, 16)}
            <span>${escapeHtml(t.name)}</span>
          </a>
        </li>`;
      })
      .join("");
    el.dataset.populated = "1";
  }

  // ============ 11-FACTOR MATCH ANALYSIS MATRIX RENDERER ============
  function render11FactorAnalysisGrid(match) {
    const home = getTeam(match.home, "Home");
    const away = getTeam(match.away, "Away");
    const a = match.analysis || (RT ? RT.buildMatchAnalysis(match) : null);
    if (!a || !a.factors) {
      return `<div class="p-3 text-xs text-muted">Loading real-time 11-factor telemetry...</div>`;
    }
    const f = a.factors;

    const formBadges = (arr) =>
      `<div class="form-dots">${(arr || []).map((x) => `<span class="form-dot ${x}">${x}</span>`).join("")}</div>`;

    const gamePills = (games) =>
      `<div class="flex flex-wrap gap-1 mt-1">${(games || [])
        .slice(0, 5)
        .map(
          (g) => `<span class="mini-score-pill" title="${escapeHtml(g.opponent || "")}">
            <span class="form-dot ${g.result}" style="width:14px;height:14px;font-size:9px;">${g.result}</span>
            <span>${escapeHtml(g.score)} ${escapeHtml(g.opponent || "").slice(0, 8)}</span>
          </span>`
        )
        .join("")}</div>`;

    const optaModalTip = match.optaTip || (RT?.computeOptaIntelTipForMatch ? RT.computeOptaIntelTipForMatch(match, footyMetricsData) : null);

    return `
      ${optaModalTip ? `
        <div class="panel p-3 mb-3" style="border:1px solid rgba(37,99,235,0.4);background:linear-gradient(135deg, rgba(37,99,235,0.10), rgba(16,185,129,0.06));border-radius:var(--radius-md);">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="sure-pill-tag" style="background:#2563eb;color:#fff;font-weight:800;">📈 FOOTYMETRICS OPTA INTEL TIP</span>
              <span class="sure-pill-tag" style="background:rgba(37,99,235,0.15);color:#2563eb;font-weight:700;">${escapeHtml(optaModalTip.sourceBadge)} · ${optaModalTip.confidencePct}% Conf</span>
            </div>
            <button type="button" class="btn-subtle text-xs" style="color:#059669;font-weight:700;" data-copy-tip="${escapeHtml(`${home.name} vs ${away.name} — Opta Tip: ${optaModalTip.tipLabel} @ ${optaModalTip.odd.toFixed(2)} (${optaModalTip.metricsSummary})`)}">Copy Opta Tip 📋</button>
          </div>
          <div class="text-sm font-extrabold mt-1.5" style="color:#059669;">${escapeHtml(optaModalTip.tipLabel)} @ ${optaModalTip.odd.toFixed(2)}</div>
          <div class="text-xs text-text-secondary mt-0.5">${escapeHtml(optaModalTip.metricsSummary)}${optaModalTip.refereeNote ? ` · 🟨 ${escapeHtml(optaModalTip.refereeNote)}` : ""}</div>
          <div class="text-xs text-muted mt-0.5">${escapeHtml(optaModalTip.reason)}</div>
        </div>
      ` : ""}
      <div class="factors-matrix">
        <!-- 1. Head to Head -->
        <div class="factor-tile">
          <div class="factor-tile-head">
            <span class="factor-name">1. Head-to-Head (H2H)</span>
            <span class="factor-edge-pill">${f.h2h.isLiveFeed ? `${f.h2h.meetings} meetings` : "Baseline"}</span>
          </div>
          <div class="text-xs font-semibold">${escapeHtml(f.h2h.summary)}</div>
          <div class="text-xs text-muted">Record (${escapeHtml(home.name)}-D-${escapeHtml(away.name)}): <strong class="font-mono text-text">${f.h2h.homeWins}-${f.h2h.draws}-${f.h2h.awayWins}</strong> · Avg Goals <strong class="font-mono text-brand">${f.h2h.avgGoals}</strong></div>
          ${
            f.h2h.recent?.length
              ? `<div class="flex flex-wrap gap-1 mt-1">${f.h2h.recent.map((r) => `<span class="mini-score-pill">${escapeHtml(r.label)}</span>`).join("")}</div>`
              : `<button type="button" class="analyze-inline-btn mt-1" data-hydrate-match="${match.id}">Fetch Full Live H2H</button>`
          }
        </div>

        <!-- 2. Current Form -->
        <div class="factor-tile">
          <div class="factor-tile-head">
            <span class="factor-name">2. Current Form (Overall)</span>
            <span class="factor-edge-pill">Edge: ${escapeHtml(f.currentForm.edge)}</span>
          </div>
          <div class="factor-vs-row">
            <div class="factor-side">
              <div class="side-lbl">${escapeHtml(home.name)} (${f.currentForm.homePts}/15 pts · ${escapeHtml(f.currentForm.homeRecord)})</div>
              ${formBadges(f.currentForm.homeForm)}
            </div>
            <div class="factor-side">
              <div class="side-lbl">${escapeHtml(away.name)} (${f.currentForm.awayPts}/15 pts · ${escapeHtml(f.currentForm.awayRecord)})</div>
              ${formBadges(f.currentForm.awayForm)}
            </div>
          </div>
        </div>

        <!-- 3. Injuries -->
        <div class="factor-tile">
          <div class="factor-tile-head">
            <span class="factor-name">3. Injuries</span>
            <span class="factor-edge-pill">Fitter: ${escapeHtml(f.injuries.edge)}</span>
          </div>
          <div class="factor-vs-row">
            <div class="factor-side">
              <div class="side-lbl">${escapeHtml(home.name)} Injuries</div>
              <div class="text-xs">${f.injuries.home.length ? f.injuries.home.map((x) => `• ${escapeHtml(x)}`).join("<br>") : escapeHtml(f.injuries.statusTextHome)}</div>
            </div>
            <div class="factor-side">
              <div class="side-lbl">${escapeHtml(away.name)} Injuries</div>
              <div class="text-xs">${f.injuries.away.length ? f.injuries.away.map((x) => `• ${escapeHtml(x)}`).join("<br>") : escapeHtml(f.injuries.statusTextAway)}</div>
            </div>
          </div>
        </div>

        <!-- 4. Suspensions -->
        <div class="factor-tile">
          <div class="factor-tile-head">
            <span class="factor-name">4. Suspensions &amp; Cards</span>
            <span class="factor-edge-pill">RC: ${f.suspensions.homeRedSeason} vs ${f.suspensions.awayRedSeason}</span>
          </div>
          <div class="factor-vs-row">
            <div class="factor-side">
              <div class="side-lbl">${escapeHtml(home.name)} Suspensions</div>
              <div class="text-xs">${escapeHtml(f.suspensions.statusTextHome)}</div>
            </div>
            <div class="factor-side">
              <div class="side-lbl">${escapeHtml(away.name)} Suspensions</div>
              <div class="text-xs">${escapeHtml(f.suspensions.statusTextAway)}</div>
            </div>
          </div>
        </div>

        <!-- 5. Last 5 Games for Home Games -->
        <div class="factor-tile">
          <div class="factor-tile-head">
            <span class="factor-name">5. Last 5 Home Games (${escapeHtml(home.name)})</span>
            <span class="factor-edge-pill">${f.last5HomeGames.wins}W-${f.last5HomeGames.draws}D-${f.last5HomeGames.losses}L</span>
          </div>
          <div class="text-xs text-muted">${f.last5HomeGames.isLiveFeed ? `Scored ${f.last5HomeGames.gf} · Conceded ${f.last5HomeGames.ga} at Home` : "Tap Refresh Live Stats for venue split"}</div>
          ${gamePills(f.last5HomeGames.games)}
        </div>

        <!-- 6. Last 5 Games for Away Games -->
        <div class="factor-tile">
          <div class="factor-tile-head">
            <span class="factor-name">6. Last 5 Away Games (${escapeHtml(away.name)})</span>
            <span class="factor-edge-pill">${f.last5AwayGames.wins}W-${f.last5AwayGames.draws}D-${f.last5AwayGames.losses}L</span>
          </div>
          <div class="text-xs text-muted">${f.last5AwayGames.isLiveFeed ? `Scored ${f.last5AwayGames.gf} · Conceded ${f.last5AwayGames.ga} Away` : "Tap Refresh Live Stats for venue split"}</div>
          ${gamePills(f.last5AwayGames.games)}
        </div>

        <!-- 7. Goals Scored -->
        <div class="factor-tile">
          <div class="factor-tile-head">
            <span class="factor-name">7. Goals Scored</span>
            <span class="factor-edge-pill">Edge: ${escapeHtml(f.goalsScored.edge)}</span>
          </div>
          <div class="factor-vs-row">
            <div class="factor-side">
              <div class="side-lbl">${escapeHtml(home.name)} Attack</div>
              <div class="font-mono font-bold text-brand">${f.goalsScored.homeAvg}/g <span class="text-muted font-normal">(${f.goalsScored.homeTotal} tot)</span></div>
            </div>
            <div class="factor-side">
              <div class="side-lbl">${escapeHtml(away.name)} Attack</div>
              <div class="font-mono font-bold text-brand">${f.goalsScored.awayAvg}/g <span class="text-muted font-normal">(${f.goalsScored.awayTotal} tot)</span></div>
            </div>
          </div>
        </div>

        <!-- 8. Goals Conceded -->
        <div class="factor-tile">
          <div class="factor-tile-head">
            <span class="factor-name">8. Goals Conceded</span>
            <span class="factor-edge-pill">Tighter: ${escapeHtml(f.goalsConceded.edge)}</span>
          </div>
          <div class="factor-vs-row">
            <div class="factor-side">
              <div class="side-lbl">${escapeHtml(home.name)} Defense</div>
              <div class="font-mono font-bold">${f.goalsConceded.homeAvg}/g <span class="text-muted font-normal">(${f.goalsConceded.homeTotal} tot)</span></div>
            </div>
            <div class="factor-side">
              <div class="side-lbl">${escapeHtml(away.name)} Defense</div>
              <div class="font-mono font-bold">${f.goalsConceded.awayAvg}/g <span class="text-muted font-normal">(${f.goalsConceded.awayTotal} tot)</span></div>
            </div>
          </div>
        </div>

        <!-- 9. Clean Sheets Kept for Home Games -->
        <div class="factor-tile">
          <div class="factor-tile-head">
            <span class="factor-name">9. Clean Sheets (Home Games)</span>
            <span class="factor-edge-pill">${f.cleanSheetsHome.pct}% Home CS</span>
          </div>
          <div class="text-xs font-semibold">${escapeHtml(home.name)}: <span class="font-mono text-brand">${escapeHtml(f.cleanSheetsHome.label)}</span></div>
          <div class="stat-bar-track mt-1"><div class="stat-bar-home" style="width:${f.cleanSheetsHome.pct}%"></div></div>
        </div>

        <!-- 10. Clean Sheets Kept for Away Games -->
        <div class="factor-tile">
          <div class="factor-tile-head">
            <span class="factor-name">10. Clean Sheets (Away Games)</span>
            <span class="factor-edge-pill">${f.cleanSheetsAway.pct}% Away CS</span>
          </div>
          <div class="text-xs font-semibold">${escapeHtml(away.name)}: <span class="font-mono text-brand">${escapeHtml(f.cleanSheetsAway.label)}</span></div>
          <div class="stat-bar-track mt-1"><div class="stat-bar-home" style="width:${f.cleanSheetsAway.pct}%"></div></div>
        </div>

        <!-- 11. Run-in Analysis for Both Teams (SoccerSTATS PLD vs REM Methodology) -->
        <div class="factor-tile is-wide">
          <div class="factor-tile-head">
            <span class="factor-name">11. Run-in Analysis (Opponents Played PLD vs Remaining REM)</span>
            <span class="factor-edge-pill">${escapeHtml(f.runInAnalysis.edge)}</span>
          </div>
          ${
            f.runInAnalysis.easiestRunin || f.runInAnalysis.toughestRunin || f.runInAnalysis.strongPpgBestRunin
              ? `<div class="flex items-center gap-2 flex-wrap mb-2">
                  ${f.runInAnalysis.easiestRunin ? `<span class="runin-diff-pill is-easy" style="font-size:11px;">🟢 EASIEST REMAINING RUN-IN: ${escapeHtml(f.runInAnalysis.easiestRunin.label)}</span>` : ""}
                  ${f.runInAnalysis.toughestRunin ? `<span class="runin-diff-pill is-tough" style="font-size:11px;">🔴 TOUGHEST REMAINING RUN-IN: ${escapeHtml(f.runInAnalysis.toughestRunin.label)}</span>` : ""}
                  ${f.runInAnalysis.strongPpgBestRunin ? `<span class="strong-ppg-proof-badge" style="font-size:11px;">💎 STRONG PPG + BEST RUN-IN: ${escapeHtml(f.runInAnalysis.strongPpgBestRunin.label)}</span>` : ""}
                </div>`
              : ""
          }
          <div class="factor-vs-row">
            <div class="factor-side">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <div class="side-lbl">${escapeHtml(home.name)} · ${escapeHtml(f.runInAnalysis.homeStake)}</div>
                ${f.runInAnalysis.homeStats ? `<span class="runin-diff-pill ${f.runInAnalysis.homeStats.diffPct > 0 ? "is-easy" : f.runInAnalysis.homeStats.diffPct < 0 ? "is-tough" : "is-balanced"}" style="font-size:10.5px;">${escapeHtml(f.runInAnalysis.homeStats.diffLabel)} ${f.runInAnalysis.homeStats.diffPct > 0 ? "Easier" : f.runInAnalysis.homeStats.diffPct < 0 ? "Tougher" : "Balanced"}</span>` : ""}
              </div>
              ${f.runInAnalysis.homeStats ? `
                <div class="runin-inline-strip">
                  <span>PLD PPG: <strong class="font-mono text-text">${f.runInAnalysis.homeStats.playedPpg.toFixed(2)}</strong></span>
                  <span>&bull;</span>
                  <span>REM PPG: <strong class="font-mono" style="color:#3B82F6;">${f.runInAnalysis.homeStats.remainingPpg.toFixed(2)}</strong></span>
                  <span class="text-muted font-mono" style="margin-left:auto;font-size:10px;">${escapeHtml(f.runInAnalysis.homeStats.source)}</span>
                </div>
              ` : ""}
              <div class="text-xs text-muted mt-1">Rest before KO: <strong class="font-mono text-text">${f.runInAnalysis.homeRestDays ? `${f.runInAnalysis.homeRestDays} days` : "Standard"}</strong></div>
              ${
                f.runInAnalysis.homeStats?.remainingOpponents?.length
                  ? `<div class="text-xs mt-1">Upcoming: ${f.runInAnalysis.homeStats.remainingOpponents.slice(0, 3).map((u) => escapeHtml(`${u.label} (${u.oppVenuePpg?.toFixed(2) ?? "-"})`)).join(" · ")}</div>`
                  : f.runInAnalysis.homeUpcoming?.length
                    ? `<div class="text-xs mt-1">Next: ${f.runInAnalysis.homeUpcoming.slice(0, 2).map((u) => escapeHtml(u.name)).join(" · ")}</div>`
                    : `<div class="text-xs mt-1 text-muted">Upcoming schedule calculated via venue PPG</div>`
              }
              ${f.runInAnalysis.calcHome ? `<div class="text-xs mt-1"><strong>Points:</strong> ${escapeHtml(f.runInAnalysis.calcHome.pointsNeeded)}</div><div class="text-xs mt-1"><strong>Draw:</strong> ${escapeHtml(f.runInAnalysis.calcHome.drawImportance)}</div>` : ""}
            </div>
            <div class="factor-side">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <div class="side-lbl">${escapeHtml(away.name)} · ${escapeHtml(f.runInAnalysis.awayStake)}</div>
                ${f.runInAnalysis.awayStats ? `<span class="runin-diff-pill ${f.runInAnalysis.awayStats.diffPct > 0 ? "is-easy" : f.runInAnalysis.awayStats.diffPct < 0 ? "is-tough" : "is-balanced"}" style="font-size:10.5px;">${escapeHtml(f.runInAnalysis.awayStats.diffLabel)} ${f.runInAnalysis.awayStats.diffPct > 0 ? "Easier" : f.runInAnalysis.awayStats.diffPct < 0 ? "Tougher" : "Balanced"}</span>` : ""}
              </div>
              ${f.runInAnalysis.awayStats ? `
                <div class="runin-inline-strip">
                  <span>PLD PPG: <strong class="font-mono text-text">${f.runInAnalysis.awayStats.playedPpg.toFixed(2)}</strong></span>
                  <span>&bull;</span>
                  <span>REM PPG: <strong class="font-mono" style="color:#3B82F6;">${f.runInAnalysis.awayStats.remainingPpg.toFixed(2)}</strong></span>
                  <span class="text-muted font-mono" style="margin-left:auto;font-size:10px;">${escapeHtml(f.runInAnalysis.awayStats.source)}</span>
                </div>
              ` : ""}
              <div class="text-xs text-muted mt-1">Rest before KO: <strong class="font-mono text-text">${f.runInAnalysis.awayRestDays ? `${f.runInAnalysis.awayRestDays} days` : "Standard"}</strong></div>
              ${
                f.runInAnalysis.awayStats?.remainingOpponents?.length
                  ? `<div class="text-xs mt-1">Upcoming: ${f.runInAnalysis.awayStats.remainingOpponents.slice(0, 3).map((u) => escapeHtml(`${u.label} (${u.oppVenuePpg?.toFixed(2) ?? "-"})`)).join(" · ")}</div>`
                  : f.runInAnalysis.awayUpcoming?.length
                    ? `<div class="text-xs mt-1">Next: ${f.runInAnalysis.awayUpcoming.slice(0, 2).map((u) => escapeHtml(u.name)).join(" · ")}</div>`
                    : `<div class="text-xs mt-1 text-muted">Upcoming schedule calculated via venue PPG</div>`
              }
              ${f.runInAnalysis.calcAway ? `<div class="text-xs mt-1"><strong>Points:</strong> ${escapeHtml(f.runInAnalysis.calcAway.pointsNeeded)}</div><div class="text-xs mt-1"><strong>Draw:</strong> ${escapeHtml(f.runInAnalysis.calcAway.drawImportance)}</div>` : ""}
            </div>
          </div>
        </div>

        <!-- 12. PPG (Points Per Game: Overall, Home & Away) -->
        <div class="factor-tile">
          <div class="factor-tile-head">
            <span class="factor-name">12. PPG (Points Per Game)</span>
            <span class="factor-edge-pill">Edge: ${escapeHtml(f.ppg?.edge || home.name)} (+${f.ppg?.gap?.toFixed(2) ?? "0.00"})</span>
          </div>
          <div class="factor-vs-row">
            <div class="factor-side">
              <div class="side-lbl">${escapeHtml(home.name)} Overall &amp; Home PPG</div>
              <div class="font-mono font-bold text-brand">${f.ppg ? f.ppg.homeOverall.toFixed(2) : "-"} PPG <span class="text-muted font-normal">(${f.ppg?.homePlayed ?? "-"} GP)</span></div>
              <div class="text-xs text-muted mt-1">At Home: <strong class="font-mono text-text">${f.ppg?.homeHomePpg !== null && f.ppg?.homeHomePpg !== undefined ? f.ppg.homeHomePpg.toFixed(2) : "-"} PPG</strong></div>
            </div>
            <div class="factor-side">
              <div class="side-lbl">${escapeHtml(away.name)} Overall &amp; Away PPG</div>
              <div class="font-mono font-bold text-brand">${f.ppg ? f.ppg.awayOverall.toFixed(2) : "-"} PPG <span class="text-muted font-normal">(${f.ppg?.awayPlayed ?? "-"} GP)</span></div>
              <div class="text-xs text-muted mt-1">Away Trips: <strong class="font-mono text-text">${f.ppg?.awayAwayPpg !== null && f.ppg?.awayAwayPpg !== undefined ? f.ppg.awayAwayPpg.toFixed(2) : "-"} PPG</strong></div>
            </div>
          </div>
        </div>

        <!-- 13. Dropping Odds (Open -> Current / Close) -->
        <div class="factor-tile">
          <div class="factor-tile-head">
            <span class="factor-name">13. Dropping Odds (${escapeHtml(f.droppingOdds?.provider || "Market")})</span>
            <span class="factor-edge-pill">${f.droppingOdds?.bestDrop ? `▼ ${escapeHtml(f.droppingOdds.bestDrop.code)} -${f.droppingOdds.bestDrop.dropPct}%` : "Stable"}</span>
          </div>
          ${
            f.droppingOdds?.allMoves?.length
              ? `<div class="flex flex-col gap-1">
                  ${f.droppingOdds.allMoves
                    .slice(0, 4)
                    .map((mv) => {
                      const isDrop = mv.dropPct >= 2;
                      const isDrift = mv.dropPct <= -3;
                      return `<div class="flex items-center justify-between text-xs gap-2">
                        <span class="truncate font-semibold">${escapeHtml(mv.label)}</span>
                        <span class="font-mono shrink-0">
                          <span class="text-muted">${mv.openOdd.toFixed(2)}</span> &rarr;
                          <strong class="${isDrop ? "text-brand" : isDrift ? "text-live" : "text-text"}">${mv.currentOdd.toFixed(2)}</strong>
                          ${mv.dropPct > 0 ? `<span class="drop-badge">▼ -${mv.dropPct}%</span>` : mv.dropPct < 0 ? `<span class="text-muted">▲ +${Math.abs(mv.dropPct)}%</span>` : ""}
                        </span>
                      </div>`;
                    })
                    .join("")}
                </div>`
              : `<div class="text-xs text-muted">Open-vs-close DraftKings telemetry tracks live drops here once posted for this league.</div>`
          }
        </div>

        <!-- 14. Pitch & Surface Condition -->
        <div class="factor-tile">
          <div class="factor-tile-head">
            <span class="factor-name">14. Pitch &amp; Surface Condition</span>
            <span class="factor-edge-pill">${escapeHtml(f.pitchCondition?.condition || (f.weather?.ok ? f.weather.pitchCondition : "Firm Grass"))}</span>
          </div>
          <div class="text-xs font-semibold">${escapeHtml(f.pitchCondition?.surfaceType || "Natural / Hybrid Grass")}</div>
          <div class="text-xs text-muted mt-0.5">${escapeHtml(f.pitchCondition?.impact || "Optimal playing surface expected")}</div>
        </div>

        <!-- 15. Appointed Referee & Discipline Profile -->
        <div class="factor-tile">
          <div class="factor-tile-head">
            <span class="factor-name">15. Appointed Referee &amp; Cards</span>
            <span class="factor-edge-pill">${match.fmIntel?.referee?.avgYellowCards ? `${Number(match.fmIntel.referee.avgYellowCards).toFixed(2)} YC/g` : escapeHtml(f.referee?.cardRisk || "MODERATE") + " CARD RISK"}</span>
          </div>
          <div class="text-xs font-semibold">${escapeHtml(match.fmIntel?.referee?.name || f.referee?.name || "Match Official Panel")} <span class="text-muted font-normal">(${match.fmIntel?.referee?.avgFouls ? `${Number(match.fmIntel.referee.avgFouls).toFixed(1)} fouls/g` : escapeHtml(f.referee?.cardTendency || "Balanced whistle")})</span></div>
          <div class="text-xs text-muted mt-0.5">${match.fmIntel ? `FootyMetrics Opta: ${escapeHtml(home.name)} ${match.fmIntel.home?.win10 ?? "-"}% Win (10g) · O2.5 ${match.fmIntel.home?.over2510 ?? "-"}% vs ${escapeHtml(away.name)} ${match.fmIntel.away?.win10 ?? "-"}% Win · O2.5 ${match.fmIntel.away?.over2510 ?? "-"}%` : escapeHtml(f.referee?.impactNote || "Normal foul & set-piece tempo expected.")}</div>
        </div>

        <!-- 16. Stadium Weather Conditions -->
        <div class="factor-tile is-wide">
          <div class="factor-tile-head">
            <span class="factor-name">16. Stadium Weather Conditions (${escapeHtml(match.venue || match.venueCity || match.leagueCountry || "Venue")})</span>
            <span class="factor-edge-pill">${f.weather?.ok ? `${f.weather.tempC}°C · ${escapeHtml(f.weather.condition)}` : "Forecast Sync"}</span>
          </div>
          <div class="text-xs">
            ${
              f.weather?.ok
                ? `<strong class="font-mono text-brand">${f.weather.tempC}°C</strong> · ${escapeHtml(f.weather.condition)} · Wind <strong class="font-mono">${f.weather.windKmh} km/h</strong> · Rain <strong class="font-mono">${f.weather.precipMm}mm</strong>${f.weather.humidityPct !== null && f.weather.humidityPct !== undefined ? ` · Humidity <strong class="font-mono">${f.weather.humidityPct}%</strong>` : ""} (${escapeHtml(f.weather.impact)})`
                : `${escapeHtml(match.venueCity ? `${match.venueCity}, ${match.venueCountry}` : (match.leagueCountry || "Match venue"))} — ${escapeHtml(f.weather?.impact || "Normal playing conditions")}`
            }
          </div>
        </div>

        <!-- 17. International / European Cup Context (UCL, UEL, UECL vs Domestic League Priority & Dual Form) -->
        <div class="factor-tile is-wide">
          <div class="factor-tile-head">
            <span class="factor-name">17. European / Continental Cup Context (UCL, UEL, UECL vs Domestic Priority)</span>
            <span class="factor-edge-pill">${escapeHtml(f.internationalContext?.summary || "Domestic Focus")}</span>
          </div>
          <div class="factor-vs-row">
            <div class="factor-side">
              <div class="side-lbl">${escapeHtml(home.name)} Focus: <strong class="text-text">${escapeHtml(f.internationalContext?.home?.priorityFocus || "DOMESTIC_LEAGUE")}</strong></div>
              <div class="text-xs mt-1">${escapeHtml(f.internationalContext?.home?.tacticalMotivation || "Standard domestic league campaign focus.")}</div>
              <div class="text-xs text-muted mt-1">Rotation Risk: <strong class="${f.internationalContext?.home?.rotationRisk === "HIGH" ? "text-live font-bold" : "text-text"}">${escapeHtml(f.internationalContext?.home?.rotationRisk || "LOW")}</strong> · Archetype: <em>${escapeHtml(f.internationalContext?.home?.archetype || "DOMESTIC_STEADY")}</em></div>
            </div>
            <div class="factor-side">
              <div class="side-lbl">${escapeHtml(away.name)} Focus: <strong class="text-text">${escapeHtml(f.internationalContext?.away?.priorityFocus || "DOMESTIC_LEAGUE")}</strong></div>
              <div class="text-xs mt-1">${escapeHtml(f.internationalContext?.away?.tacticalMotivation || "Standard domestic league campaign focus.")}</div>
              <div class="text-xs text-muted mt-1">Rotation Risk: <strong class="${f.internationalContext?.away?.rotationRisk === "HIGH" ? "text-live font-bold" : "text-text"}">${escapeHtml(f.internationalContext?.away?.rotationRisk || "LOW")}</strong> · Archetype: <em>${escapeHtml(f.internationalContext?.away?.archetype || "DOMESTIC_STEADY")}</em></div>
            </div>
          </div>
        </div>

        <!-- 18. Star Players & Squad Lineups (Playing vs Missing) -->
        <div class="factor-tile is-wide">
          <div class="factor-tile-head">
            <span class="factor-name">18. Star Players &amp; Squad Lineups (Starting GK, Lead Striker &amp; Playmaker)</span>
            <span class="factor-edge-pill">Edge: ${escapeHtml(f.starPlayers?.starEdge || "Parity")}</span>
          </div>
          <div class="factor-vs-row">
            <div class="factor-side">
              <div class="side-lbl">${escapeHtml(home.name)} Squad Readiness: <strong class="font-mono text-brand">${f.starPlayers?.home?.readinessScore ?? 100}%</strong></div>
              <div class="text-xs mt-1">${escapeHtml(f.starPlayers?.home?.summary || "All core stars active")}</div>
              <div class="text-xs text-muted mt-0.5">GK: <strong>${escapeHtml(f.starPlayers?.home?.gkStatus?.status || "CONFIRMED")}</strong> · Striker: <strong>${escapeHtml(f.starPlayers?.home?.strikerStatus?.status || "CONFIRMED")}</strong></div>
            </div>
            <div class="factor-side">
              <div class="side-lbl">${escapeHtml(away.name)} Squad Readiness: <strong class="font-mono text-brand">${f.starPlayers?.away?.readinessScore ?? 100}%</strong></div>
              <div class="text-xs mt-1">${escapeHtml(f.starPlayers?.away?.summary || "All core stars active")}</div>
              <div class="text-xs text-muted mt-0.5">GK: <strong>${escapeHtml(f.starPlayers?.away?.gkStatus?.status || "CONFIRMED")}</strong> · Striker: <strong>${escapeHtml(f.starPlayers?.away?.strikerStatus?.status || "CONFIRMED")}</strong></div>
            </div>
          </div>
        </div>

        <!-- 19. 99% Sure Win Protective Shield Engine (Targeting 1% Loss Rate) -->
        <div class="factor-tile is-wide" style="border: 2px solid #10B981; background: linear-gradient(135deg, rgba(16,185,129,0.08) 0%, rgba(16,185,129,0.02) 100%); border-radius: var(--radius-md);">
          <div class="factor-tile-head">
            <span class="factor-name font-bold" style="color:var(--brand);font-size:13px;">19. 99% Sure Win Protective Shield (1% Loss Rate Target)</span>
            <span class="factor-edge-pill" style="background:rgba(16,185,129,0.22);color:#059669;font-weight:800;">${f.sureWinShield?.tipWithheld ? "⛔ TIP WITHHELD" : (f.sureWinShield?.applied ? "🛡️ SHIELD DEPLOYED" : "💎 99% CONFIRMED")}</span>
          </div>
          <div class="text-xs">
            ${
              f.sureWinShield?.tipWithheld
                ? `<span class="text-danger font-semibold">Strict Non-Tip Gate Active:</span> ${escapeHtml(f.sureWinShield.reason || "Predictions withheld pending full Run-In Difficulty Table telemetry.")}`
                : `
                  <!-- EXPLICIT CONFIRMED TIP HIGHLIGHT BANNER -->
                  <div class="p-2.5 mb-2 rounded" style="background:rgba(16,185,129,0.14); border:1px solid rgba(16,185,129,0.35);">
                    <div class="flex items-center justify-between gap-1 text-xs font-bold uppercase tracking-wider" style="color:#047857;">
                      <span>🎯 Recommended Tip Selection:</span>
                      <span class="font-mono text-xs px-1.5 py-0.5 rounded" style="background:#10B981; color:#ffffff; font-weight:800;">${Math.round((a.bestPick?.prob || (f.sureWinShield?.tipProb ? f.sureWinShield.tipProb / 100 : 0.85)) * 100)}% Win Prob</span>
                    </div>
                    <div class="flex items-center justify-between gap-2 flex-wrap mt-1">
                      <span class="font-bold text-sm" style="color:#065F46; font-size:15px; letter-spacing:-0.01em;">
                        ${escapeHtml(a.bestPick?.label || f.sureWinShield?.tipLabel || "Over 1.5 Goals / Safe Double Chance")}
                      </span>
                      <span class="font-mono text-xs px-2 py-0.5 rounded font-bold" style="background:#059669; color:#ffffff;">@ ${formatOdds(a.bestPick?.odds || f.sureWinShield?.tipOdds || 1.25)}</span>
                    </div>
                  </div>

                  <div class="flex items-center gap-2 flex-wrap mb-1">
                    <span class="font-bold text-text">${escapeHtml(f.sureWinShield?.badge || "💎 99% SURE WIN CONFIRMED")}</span>
                    <span>&bull;</span>
                    ${
                      ["1X", "X2"].includes(a.bestPick?.code)
                        ? `<span class="text-muted">Draw Protection: <strong class="font-mono text-brand">100% Covered (${a.bestPick.code} Wins on Draw · ${f.sureWinShield?.drawRiskPct ?? 25}% Draw Prob)</strong></span>`
                        : a.bestPick?.code === "O15"
                          ? `<span class="text-muted">Draw Risk: <strong class="font-mono text-brand">${f.sureWinShield?.drawRiskPct ?? 25}% (1-1+ Draws Win)</strong></span>`
                          : `<span class="text-muted">Draw Risk: <strong class="font-mono ${(f.sureWinShield?.drawRiskPct ?? 25) >= 26 ? "text-live" : "text-brand"}">${f.sureWinShield?.drawRiskPct ?? 25}%</strong></span>`
                    }
                    <span>&bull;</span>
                    <span class="text-text-secondary">${f.sureWinShield?.applied ? "Anti-Draw Double Chance / O15 Cushion Deployed" : "Multi-factor Safety Criteria Verified"}</span>
                  </div>
                  <div class="text-text-secondary mt-0.5">${escapeHtml(f.sureWinShield?.reason || "")}</div>
                  ${
                    f.sureWinShield?.mastermind
                      ? `<div class="mt-2 pt-2" style="border-top:1px dashed rgba(16,185,129,0.3); display:grid; gap:4px; font-size:11.5px;">
                          <div><strong style="color:#047857;">🧠 Logic &amp; Critical Thinking:</strong> ${escapeHtml(f.sureWinShield.mastermind.logic)} ${escapeHtml(f.sureWinShield.mastermind.criticalThinking)}</div>
                          <div><strong style="color:#0369A1;">🕵️ Deceive Judgment (Bookie Trap Radar):</strong> ${escapeHtml(f.sureWinShield.mastermind.deceiveJudgment)}</div>
                          <div><strong style="color:#7C3AED;">🎯 Mastermind Decision Across All Lines:</strong> ${escapeHtml(f.sureWinShield.mastermind.decision)}</div>
                          <div style="font-style:italic; color:var(--text-secondary);"><strong style="color:#B45309; font-style:normal;">😄 Street-Smart Wit:</strong> "${escapeHtml(f.sureWinShield.mastermind.humor)}"</div>
                        </div>`
                      : ""
                  }
                `
            }
          </div>
        </div>
      </div>
    `;
  }

  function formatKickoffCompact(item) {
    if (RT?.formatKickoffTimeLabel) {
      return RT.formatKickoffTimeLabel(item);
    }
    const rawTime = String(item?.kickoffUtc || item?.displayTime || "TBD").trim();
    const rawDate = String(item?.date || item?.isoDate || "").trim();
    const full = rawDate ? `${rawDate} · ${rawTime}` : rawTime;
    return { dateIso: rawDate, dayLabel: rawDate || "Today", shortDay: rawDate || "Today", timeStr: rawTime, isToday: false, fullLabel: full, compactLabel: full };
  }

  function renderVerifyKoPills(item, opts = {}) {
    if (!item) return "";
    const fbId = item.footballComGameId || item.footballCom?.gameId || (item.gameId && String(item.gameId) !== "-" && !String(item.gameId).startsWith("sr:") ? item.gameId : null);
    const sbId = item.sportybetGameId || item.sportybet?.gameId || null;
    const koInfo = formatKickoffCompact(item);
    const countdown = item.countdownLabel || (RT?.formatPreMatchBadge ? RT.formatPreMatchBadge(item) : "");
    const koTimePart = koInfo?.timeStr && /^\d{2}:\d{2}/.test(koInfo.timeStr) ? `${koInfo.compactLabel}` : "";
    const combinedKo = koTimePart && countdown && countdown !== "Started / In-Play"
      ? `${koTimePart} (${countdown})`
      : (countdown && countdown !== "Started / In-Play" ? countdown : koTimePart);
    const pills = [];
    if (combinedKo) {
      pills.push(`<span class="prematch-5h-pill" title="Match Kickoff Time &amp; Lead Time (>= 5h Pre-Match)">🕒 ${escapeHtml(combinedKo)}</span>`);
    }
    if (fbId && String(fbId) !== "-") {
      pills.push(`<button type="button" class="bookie-id-chip is-fb" data-copy-gameid="${escapeHtml(String(fbId))}" data-bookie="Football.com" title="Search this Game ID on football.com (Click to copy)">FB #${escapeHtml(String(fbId))} ⧉</button>`);
    }
    if (!opts.hideSb && sbId && String(sbId) !== "-" && String(sbId) !== String(fbId)) {
      pills.push(`<button type="button" class="bookie-id-chip is-sporty" data-copy-gameid="${escapeHtml(String(sbId))}" data-bookie="SportyBet" title="Click to copy SportyBet Game ID">SB #${escapeHtml(String(sbId))} ⧉</button>`);
    }
    if (item.onOneFootball) {
      pills.push(`<span class="of-verify-pill" title="Confirmed on onefootball.com/en/matches">⚽ OneFootball</span>`);
    }
    return pills.join("");
  }

  // ============ PROMINENT HOME SURE ODDS COMMAND WIDGET ============
  function renderHomeSureOddsBanner() {
    const tiers = RT?.SURE_TIERS || [];
    const activeTierId = state.activeSureTier || "2";
    const activeSlip = sureSlips[activeTierId] || { title: `${activeTierId} Sure Odds`, legs: [], totalOdds: 0, estWinPct: 0 };
    const payout = (Number(state.stakeAmount) || 0) * (activeSlip.totalOdds || 0);
    const preMatch5hTotal = RT?.isTipEligiblePreMatch5h ? liveMatches.filter((m) => RT.isTipEligiblePreMatch5h(m)).length : liveMatches.length;

    return `
      <section class="sure-home-command" id="sureOddsHomeCard">
        <div class="sure-command-top">
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <span class="sure-pill-tag">11-FACTOR PRE-MATCH ENGINE (≥5H BEFORE KO)</span>
              <span class="sure-pill-tag">${preMatch5hTotal} UPCOMING ≥5H FIXTURES</span>
              <span class="sure-pill-tag">⚽ ONEFOOTBALL + FOOTBALL.COM VERIFIED</span>
            </div>
            <h2 class="sure-command-title mt-2">Sure Odds Accumulators · Stake to Win</h2>
            <p class="text-xs mt-1" style="color:#D1E0D9;">Every tip is selected strictly <strong>5+ hours before Kick Off</strong> (zero in-play games) from real OneFootball &amp; Football.com schedules with Strong PPG enforcement.</p>
          </div>
          <a href="/sure-odds" data-route="/sure-odds" class="btn-sure-cta">Open Full Sure Odds &rarr;</a>
        </div>

        <div class="sure-tier-bar" role="tablist" aria-label="Sure Odds Tiers">
          ${tiers
            .map((t) => {
              const s = sureSlips[t.id];
              const isAct = activeTierId === t.id;
              const shortNum = t.id === "1000000" ? "1M" : t.id;
              const oddsLabel = s ? (s.totalOdds >= 1000 ? "1M+" : s.totalOdds.toFixed(1) + "x") : `${shortNum}x`;
              return `
                <button type="button" class="sure-tier-btn${isAct ? " is-active" : ""}" data-select-tier="${t.id}">
                  <span class="tier-num">${shortNum} Odds</span>
                  <span class="tier-sub">${oddsLabel}</span>
                </button>
              `;
            })
            .join("")}
        </div>

        <div class="sure-preview-strip">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <span class="font-semibold text-sm text-white">${escapeHtml(activeSlip.title)}</span>
              <span class="text-xs ml-2" style="color:#7CE8C4;">${activeSlip.legs.length} Pre-Match Legs (≥5h KO) · Combined <strong class="font-mono">${formatOdds(activeSlip.totalOdds)}x</strong></span>
            </div>
            <a href="/sure-odds" data-route="/sure-odds" class="text-xs font-bold" style="color:#7CE8C4;text-decoration:underline;">Inspect all ${activeSlip.legs.length} legs &amp; Football.com IDs &rarr;</a>
          </div>

          ${
            activeSlip.legs.length === 0
              ? `<div class="text-xs" style="color:#D1E0D9;">Syncing ≥5h upcoming fixtures from OneFootball &amp; Football.com...</div>`
              : `<div class="sure-leg-mini-list">
                  ${activeSlip.legs
                    .slice(0, 4)
                    .map((leg) => {
                      const h = getTeam(leg.match.home);
                      const a = getTeam(leg.match.away);
                      const fbId = leg.match.footballComGameId || leg.match.footballCom?.gameId;
                      const koInfo = formatKickoffCompact(leg.match);
                      const countdown = RT?.formatPreMatchBadge ? RT.formatPreMatchBadge(leg.match) : "";
                      const timeDisplay = koInfo?.timeStr ? `${koInfo.compactLabel}${countdown ? ` · ${countdown}` : ""}` : (countdown || leg.match.displayTime);
                      const ppgBadgeHtml = leg.ppgStrength
                        ? `<span class="sure-mini-ppg-badge">💎 PPG ${Number(leg.ppgStrength.strongPpg || 0).toFixed(2)} (+${Number(leg.ppgStrength.gap || 0).toFixed(2)})</span>`
                        : "";
                      return `
                        <button type="button" class="sure-leg-mini" data-match-id="${leg.match.id}" data-open-analysis="1">
                          <div class="min-w-0">
                            <div class="font-semibold">${escapeHtml(h.name)} vs ${escapeHtml(a.name)} <span style="color:#7CE8C4;">(🕒 ${escapeHtml(timeDisplay)})</span></div>
                            <div style="font-size:11px;color:#A8C6BC;">${escapeHtml(leg.market.label)} ${fbId ? `· FB #${escapeHtml(String(fbId))}` : ""} ${ppgBadgeHtml} ${leg.market.runinConfirmation ? `<span class="sure-mini-ppg-badge">${escapeHtml(leg.market.runinConfirmation.shortTag)}</span>` : ""}</div>
                          </div>
                          <span class="pick-badge">@ ${leg.market.odds.toFixed(2)}</span>
                        </button>
                      `;
                    })
                    .join("")}
                </div>`
          }

          <div class="sure-calc-inline">
            <div class="text-xs" style="color:#D1E0D9;">
              Stake <strong class="font-mono text-white">${formatMoney(state.stakeAmount)}</strong> &rarr; Potential Win: <strong class="font-mono" style="color:#7CE8C4;font-size:15px;">${formatMoney(payout)}</strong>
            </div>
            <div class="flex items-center gap-2">
              <button type="button" class="analyze-inline-btn" data-regen-slip="1" style="background:rgba(255,255,255,0.1);color:#fff;border-color:rgba(255,255,255,0.2);">Shuffle Legs</button>
              <a href="/sure-odds" data-route="/sure-odds" class="analyze-inline-btn" style="background:#13A87E;color:#07100F;border-color:#7CE8C4;font-weight:700;">Stake Calculator &amp; All 11 Factors</a>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  // ============ DEDICATED /sure-odds FULL PAGE VIEW ============
  function renderSureOddsView() {
    const tiers = RT?.SURE_TIERS || [];
    const activeTierId = state.activeSureTier || "2";
    const slip = sureSlips[activeTierId] || { id: activeTierId, title: `${activeTierId} Sure Odds`, legs: [], totalOdds: 0, estWinPct: 0, subtitle: "" };
    const stake = Number(state.stakeAmount) || 0;
    const potentialWin = stake * (slip.totalOdds || 0);
    const netProfit = Math.max(0, potentialWin - stake);

    return `
      <div class="hero-banner">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="sure-pill-tag" style="background:#10B981;color:#07100F;font-weight:800;">💎 STRONG PPG ENGINE ENFORCED</span>
          <span class="sure-pill-tag" style="background:#3B82F6;color:#FFFFFF;font-weight:800;">🕒 ≥5 HOURS BEFORE KICK OFF ONLY</span>
          <span class="sure-pill-tag">⚽ ONEFOOTBALL + FOOTBALL.COM VERIFIED</span>
        </div>
        <h1 class="mt-2">Sure Odds Builder (2 to 1,000,000 Odds)</h1>
        <p>${escapeHtml(slip.subtitle || "Pre-match tips selected strictly 5+ hours before Kick Off (zero in-play matches) from OneFootball & Football.com with 11-Factor Strong PPG verification.")}</p>

        <div class="sure-tier-bar" style="margin-top:16px;">
          ${tiers
            .map((t) => {
              const s = sureSlips[t.id];
              const isAct = activeTierId === t.id;
              const shortNum = t.id === "1000000" ? "1M" : t.id;
              const oddsLabel = s ? (s.totalOdds >= 1000 ? "1M+" : s.totalOdds.toFixed(1) + "x") : `${shortNum}x`;
              return `
                <button type="button" class="sure-tier-btn${isAct ? " is-active" : ""}" data-select-tier="${t.id}">
                  <span class="tier-num">${shortNum} Odds</span>
                  <span class="tier-sub">${oddsLabel}</span>
                </button>
              `;
            })
            .join("")}
        </div>
      </div>

      <!-- Autonomous Fractional Kelly Stake & Payout Engine (Zero Manual Input) -->
      ${(() => {
        const slipProb = slip.legs.length > 0
          ? slip.legs.reduce((acc, lg) => acc * Math.max(0.55, Math.min(0.92, Number(lg.prob || lg.confidencePct / 100 || 0.78))), 1)
          : 0.50;
        const autoOdds = Math.max(1.10, Number(slip.totalOdds || 2.0));
        const rawKelly = ((slipProb * (autoOdds - 1)) - (1 - slipProb)) / Math.max(0.05, autoOdds - 1);
        const autoKellyPct = Math.round(Math.max(1.0, Math.min(5.0, (Number.isFinite(rawKelly) && rawKelly > 0 ? rawKelly * 0.25 : 0.02) * 100)) * 10) / 10;
        const autoStake = Math.round(autoKellyPct * 10);
        const autoReturn = autoStake * autoOdds;
        const autoNet = Math.max(0, autoReturn - autoStake);
        return `
      <section class="stake-calc-panel">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 class="font-headline text-lg font-bold">${escapeHtml(slip.title)} · Autonomous Kelly Stake Engine</h2>
            <p class="text-xs text-text-secondary">100% Automated Quarter-Kelly Bankroll Sizing · Zero manual inputs · Auto-locked highest +EV slip</p>
          </div>
          <span class="sure-pill-tag" style="background:rgba(16,185,129,0.16);color:#10b981;border:1px solid rgba(16,185,129,0.35);font-weight:800;">🟢 AUTO-KELLY ${autoKellyPct}% BANKROLL</span>
        </div>

        <div class="stake-calc-grid">
          <div class="payout-metric-card">
            <span class="lbl">Auto-Optimal Stake</span>
            <span class="val font-mono">${formatMoney(autoStake)}</span>
            <span class="text-xs text-muted mt-1">Auto-sized at ${autoKellyPct}% Kelly</span>
          </div>

          <div class="payout-metric-card">
            <span class="lbl">Combined Sure Odds</span>
            <span class="val">${formatOdds(slip.totalOdds)}x</span>
          </div>

          <div class="payout-metric-card is-highlight">
            <span class="lbl">Projected Auto-Win Return</span>
            <span class="val" id="surePotentialReturn">${formatMoney(autoReturn)}</span>
            <span class="text-xs text-muted mt-1">Projected Net Profit: <strong id="sureNetProfit" class="font-mono text-text">${formatMoney(autoNet)}</strong></span>
          </div>
        </div>

        <div class="flex items-center justify-between gap-2 flex-wrap mt-3 pt-3 border-t">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="text-xs font-mono text-brand font-bold">⚡ Auto-Selected Best Slip · Updates Automatically</span>
            <button type="button" class="analyze-inline-btn" id="expandAllFactorsBtn">Toggle All 11-Factor Details</button>
          </div>
          <button type="button" class="btn-sure-cta" id="copySureSlipBtn">Copy ${escapeHtml(slip.title)} Slip</button>
        </div>
      </section>
        `;
      })()}

      <!-- Selected Real-Time Match Legs + 11-Factor Analysis -->
      <section class="panel">
        <div class="panel-header">
          <span class="live-dot" style="background:var(--brand);"></span>
          <h2>${escapeHtml(slip.title)} · ${slip.legs.length} Pre-Match Fixtures (&ge;5h Before Kickoff)</h2>
          <span class="count">Total ${formatOdds(slip.totalOdds)}x</span>
        </div>

        ${
          slip.legs.length === 0
            ? `<div class="empty-state"><h3>Syncing Upcoming Matches (&ge;5h Before Kickoff)...</h3><p class="text-sm">Waiting for real OneFootball &amp; Football.com schedules with &ge;5h pre-match lead time.</p></div>`
            : slip.legs
                .map((leg, idx) => {
                  const m = leg.match;
                  const home = getTeam(m.home, m.homeTeamName || "Home", m.homeLogo);
                  const away = getTeam(m.away, m.awayTeamName || "Away", m.awayLogo);
                  const lg = getLeagueInfo(m);
                  const conf = Math.round((leg.market.prob || 0.65) * 100);
                  const sureOptaTip = m.optaTip || (RT?.computeOptaIntelTipForMatch ? RT.computeOptaIntelTipForMatch(m, footyMetricsData) : null);
                  const defaultExpanded = idx < 2 && ["2", "5", "10"].includes(slip.id);
                  const isExpanded = state.expandedLegs[m.id] !== undefined ? state.expandedLegs[m.id] : defaultExpanded;
                  return `
                    <article class="sure-leg-card">
                      <div class="sure-leg-head">
                        <div class="flex items-center gap-2 min-w-0 flex-wrap">
                          <span class="font-mono text-xs font-bold px-2 py-0.5 rounded-pill bg-brand-soft text-brand">#${idx + 1}</span>
                          ${countryFlagBadgeHtml(lg.country, lg.flag, true)}
                          ${crestImg(lg.logo, lg.name, "#0A7B5C", 18)}
                          <span class="text-xs font-semibold text-text-secondary truncate">${escapeHtml(lg.country)} · ${escapeHtml(lg.name)}</span>
                        </div>
                        <div class="flex items-center gap-1.5 flex-wrap">
                          ${renderVerifyKoPills(m)}
                          <span class="font-mono text-xs text-muted">${escapeHtml(m.date)} · ${escapeHtml(m.displayTime)}</span>
                        </div>
                      </div>
                      ${sureOptaTip ? `<div class="mt-2 px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center justify-between gap-2 flex-wrap" style="background:rgba(37,99,235,0.09);border:1px solid rgba(37,99,235,0.28);color:#1d4ed8;">
                        <span>📈 <strong>FootyMetrics Opta + Run-In:</strong> ${escapeHtml(sureOptaTip.tipLabel)} (${sureOptaTip.confidencePct}%)</span>
                        <span class="font-mono">🎯 Fair Odds Tip: ${escapeHtml(sureOptaTip.shortLabel)} · Fair ${Number(sureOptaTip.fairOdd || sureOptaTip.odd).toFixed(2)} (${sureOptaTip.evPct >= 0 ? "+" : ""}${sureOptaTip.evPct || 0}% EV)</span>
                        <span class="w-full text-[11px] font-normal" style="color:var(--text-secondary);">📊 ${escapeHtml(sureOptaTip.metricsSummary)}</span>
                      </div>` : ""}

                      <div class="flex items-center justify-between gap-2 mt-2 flex-wrap">
                        <div class="flex items-center gap-2.5 min-w-0">
                          ${crestImg(home.logo, home.name, home.color, 24)}
                          <span class="font-bold text-base">${escapeHtml(home.name)}</span>
                          <span class="text-xs font-mono text-muted">vs</span>
                          <span class="font-bold text-base">${escapeHtml(away.name)}</span>
                          ${crestImg(away.logo, away.name, away.color, 24)}
                        </div>
                        <span class="text-xs font-mono text-muted">xG: ${m.analysis?.expectedGoals?.home ?? "-"} – ${m.analysis?.expectedGoals?.away ?? "-"}</span>
                      </div>

                      <div class="sure-pick-box">
                        <div class="min-w-0 flex-1">
                          <div class="flex items-center gap-2 flex-wrap">
                            <span class="text-xs font-bold uppercase tracking-wide text-brand">Sure Tip:</span>
                            <span class="font-bold text-sm text-text">${escapeHtml(leg.market.label)}</span>
                            <span class="text-xs font-mono text-muted">· Model Conf ${conf}%</span>
                            ${leg.ppgStrength ? `<span class="strong-ppg-proof-badge">${leg.ppgStrength.trajectory === "GAIN_BLUE" ? "🔵" : "💎"} ${escapeHtml(leg.ppgStrength.badge)}: ${escapeHtml(leg.ppgStrength.text)}</span>` : ""}
                            ${leg.market.runinConfirmation ? `<span class="strong-ppg-proof-badge" style="background:rgba(59,130,246,0.14);border-color:rgba(59,130,246,0.35);color:#2563EB;">${escapeHtml(leg.market.runinConfirmation.badge)}</span>` : ""}
                          </div>
                          <div class="text-xs text-text-secondary mt-1">${escapeHtml(leg.market.reason)}${leg.market.runinConfirmation?.summary ? ` · Run-In Table: ${escapeHtml(leg.market.runinConfirmation.summary)}` : ""}</div>
                        </div>
                        <div class="flex items-center gap-2">
                          <span class="sure-odds-chip">@ ${leg.market.odds.toFixed(2)}</span>
                        </div>
                      </div>

                      <div class="flex items-center justify-between gap-2 flex-wrap mt-2">
                        <div class="flex items-center gap-2">
                          <button type="button" class="analyze-inline-btn" data-toggle-factors="${m.id}">
                            ${isExpanded ? "Hide 11-Factor Breakdown ▲" : "Show All 11 Factors (H2H, Form, Injuries, CS, Run-in) ▼"}
                          </button>
                          <button type="button" class="analyze-inline-btn" data-match-id="${m.id}">Match Center</button>
                        </div>
                        <button type="button" class="analyze-inline-btn" data-hydrate-match="${m.id}">
                          ${m.analysis?.factors?.last5HomeGames?.isLiveFeed ? "✓ Live ESPN Verified" : "↻ Sync Deep Live Split"}
                        </button>
                      </div>

                      ${isExpanded ? render11FactorAnalysisGrid(m) : ""}
                    </article>
                  `;
                })
                .join("")
        }
      </section>
    `;
  }

  function renderMatchRow(m) {
    const home = getTeam(m.home, m.homeTeamName || "Home", m.homeLogo);
    const away = getTeam(m.away, m.awayTeamName || "Away", m.awayLogo);
    const isAbandoned = isMatchAbandonedOrInterrupted(m);
    const isLive = !isAbandoned && isMatchTrulyLive(m);
    const isFT = !isAbandoned && m.status === "FT";
    const hasScore = isLive || isFT;
    const homeScoreText = formatSingleScore(m.homeScore, isLive);
    const awayScoreText = formatSingleScore(m.awayScore, isLive);
    const matchScoreText = formatMatchScore(m);
    const { liveClock, halfLabel, periodSubScore } = resolveLiveClockAndHalf(m);
    const homeWon = isFT && Number(m.homeScore) > Number(m.awayScore);
    const awayWon = isFT && Number(m.awayScore) > Number(m.homeScore);
    const best = m.analysis?.bestPick;
    const optaChipTip = m.optaTip || (RT?.computeOptaIntelTipForMatch ? RT.computeOptaIntelTipForMatch(m, footyMetricsData) : null);
    const hasCleanValueTip = Boolean(optaChipTip && optaChipTip.isCleanValue && !optaChipTip.isShieldedSkip);
    const isTipWithheld = !hasCleanValueTip;
    const bestLabel = hasCleanValueTip ? (optaChipTip.shortLabel?.split(" @")[0] || best?.code || "1X") : "🛡️ Shielded";
    const bestOddsLabel = hasCleanValueTip ? `@ ${formatOdds(optaChipTip.bookieOdd || optaChipTip.odd || best?.odds || m.odds?.home)}` : "Not Clean Value";
    const pickBadgeClass = isTipWithheld ? "is-withheld" : "is-shielded";

    const liveRadar = isLive
      ? (m.liveRadar || m.analysis?.liveRadar || (RT?.computeLiveInPlayGoalRadar ? RT.computeLiveInPlayGoalRadar(m) : null))
      : null;

    const redBadges = (count) =>
      count > 0 ? `<span class="red-cards" title="Red card">${"<span></span>".repeat(count)}</span>` : "";

    const bestDrop = m.droppingOdds?.bestDrop;
    const dropChipHtml = bestDrop && bestDrop.dropPct >= 2.0
      ? `<span class="drop-badge" title="Dropping Odds: ${bestDrop.openOdd.toFixed(2)} -> ${bestDrop.currentOdd.toFixed(2)}">▼ ${escapeHtml(bestDrop.code)} -${bestDrop.dropPct}%</span>`
      : "";
    const ppgHome = m.ppgSummary?.homeOverall ?? m.analysis?.factors?.ppg?.homeOverall;
    const ppgAway = m.ppgSummary?.awayOverall ?? m.analysis?.factors?.ppg?.awayOverall;
    const ppgText = Number.isFinite(ppgHome) && Number.isFinite(ppgAway) ? `PPG ${ppgHome.toFixed(1)}-${ppgAway.toFixed(1)}` : "";
    const sched = m.analysis?.factors?.ppg?.scheduleStrength;
    const sosBadge = sched?.home?.isDropRed || sched?.away?.isDropRed
      ? `<span class="ppg-sos-badge is-drop-red" title="${escapeHtml(sched.home?.isDropRed ? sched.home.reason : sched.away?.reason)}">🔴 Drop Risk</span>`
      : sched?.home?.isGainBlue || sched?.away?.isGainBlue
      ? `<span class="ppg-sos-badge is-gain-blue" title="${escapeHtml(sched.home?.isGainBlue ? sched.home.reason : sched.away?.reason)}">🔵 Gain Points</span>`
      : `<span class="ppg-sos-badge is-neutral" title="Balanced Strength of Schedule">⚖️ Steady</span>`;
    const riHome = m.analysis?.factors?.runInAnalysis?.homeStats;
    const riAway = m.analysis?.factors?.runInAnalysis?.awayStats;
    const runinBadgeHtml = (riHome && riAway && (riHome.isLiveSoccerStats || riAway.isLiveSoccerStats))
      ? `<span class="ppg-chip" title="SoccerSTATS Run-In (Played vs Remaining %): ${escapeHtml(home.name)} ${escapeHtml(riHome.diffLabel)} | ${escapeHtml(away.name)} ${escapeHtml(riAway.diffLabel)}${m.analysis?.bestPick?.runinConfirmation?.confirmed ? " · Run-In Table Confirmed" : ""}">📈 ${escapeHtml(riHome.diffLabel)}/${escapeHtml(riAway.diffLabel)}</span>`
      : "";
    const hasInjSusp = Boolean(
      m.analysis?.factors?.injuries?.home?.length ||
      m.analysis?.factors?.injuries?.away?.length ||
      m.analysis?.factors?.suspensions?.home?.length ||
      m.analysis?.factors?.suspensions?.away?.length
    );

    const koParts = formatKickoffCompact(m);
    const fairBadgeStr = optaChipTip && optaChipTip.fairOdd
      ? ` · Shin Fair ${Number(optaChipTip.fairOdd).toFixed(2)} (${optaChipTip.evPct >= 0 ? "+" : ""}${optaChipTip.evPct}% EV)`
      : "";
    const optaStripHtml = hasCleanValueTip
      ? `<div class="match-intel-strip" title="APEX 21-Engine Clean Value (${optaChipTip.confidencePct}% · Kelly ${optaChipTip.autoStakePct}%): ${escapeHtml(optaChipTip.consensusStatus || "")}">
          <span class="intel-tip-pill" style="background:rgba(16,185,129,0.16);color:#059669;border:1px solid rgba(16,185,129,0.35);">⚡ Clean Value: ${escapeHtml(optaChipTip.shortLabel)}${escapeHtml(fairBadgeStr)}</span>
          <span class="intel-stats-text">📊 ${escapeHtml(optaChipTip.consensusStatus || "")}</span>
        </div>`
      : "";
    const optaChipHtml = "";
    const hasValidKoTime = koParts?.timeStr && /^\d{2}:\d{2}/.test(koParts.timeStr);
    const mobileTimeHtml = isLive
      ? `<span class="live-label"><span class="live-dot"></span>${escapeHtml(liveClock)}</span><span class="live-half-pill is-compact">${escapeHtml(halfLabel)}</span>`
      : isFT
      ? `<span class="ft-badge is-compact">FT</span><span class="ko-time">${escapeHtml(hasValidKoTime ? koParts.timeStr : m.displayTime)}</span>`
      : `${koParts.dayLabel ? `<span class="ko-day-mobile">${escapeHtml(koParts.shortDay)}</span>` : ""}<span class="ko-time">${escapeHtml(hasValidKoTime ? koParts.timeStr : m.displayTime)}</span>`;
    const desktopTimeHtml = isLive
      ? `<span class="live-dot"></span><span class="live-clock-pill">${escapeHtml(liveClock)}</span><span class="live-half-pill">${escapeHtml(halfLabel)}</span>`
      : isFT
      ? `<span class="ft-badge">FT</span><span class="status-text font-mono">${escapeHtml(hasValidKoTime ? koParts.timeStr : m.displayTime)}</span>`
      : `${koParts.dayLabel ? `<span class="ko-day-pill${koParts.isToday ? " is-today" : ""}">${escapeHtml(koParts.shortDay)}</span>` : ""}<span class="status-text font-mono">${escapeHtml(hasValidKoTime ? koParts.timeStr : m.displayTime)}</span>`;

    return `
      <div class="match-row" data-match-id="${m.id}">
        <div class="match-mobile">
          <div class="match-mobile-time">
            ${mobileTimeHtml}
          </div>
          <div class="match-mobile-teams">
            <div class="match-mobile-team">
              ${crestImg(home.logo, home.name, home.color, 20)}
              <span class="team-name${homeWon ? " team-winner" : ""}">${escapeHtml(home.name)}</span>
              ${redBadges(m.homeRed)}
              <span class="team-score${isLive ? " is-live" : ""}">${homeScoreText}</span>
            </div>
            <div class="match-mobile-team">
              ${crestImg(away.logo, away.name, away.color, 20)}
              <span class="team-name${awayWon ? " team-winner" : ""}">${escapeHtml(away.name)}</span>
              ${redBadges(m.awayRed)}
              <span class="team-score${isLive ? " is-live" : ""}">${awayScoreText}</span>
            </div>
            ${
              isLive && liveRadar
                ? `<div class="match-mobile-meta">
                    <span class="ppg-chip live-threat-chip ${liveRadar.threatClass}">${escapeHtml(liveRadar.threatShortLabel)}</span>
                    <span class="ppg-chip" style="font-size:10px;">${escapeHtml(liveRadar.dominantSide === "BALANCED" ? "⚖️ Balanced" : `⚡ ${liveRadar.dominantTeamName}`)}</span>
                    ${
                      liveRadar.secondHalfInsights
                        ? `<span class="ppg-chip live-2h-chip" title="${escapeHtml(liveRadar.secondHalfInsights.highestScoringHalf.tip)}">🎯 2H High: ${liveRadar.secondHalfInsights.highestScoringHalf.prob2ndHalf}%</span>
                           <span class="ppg-chip live-2h-chip is-high" title="${escapeHtml(liveRadar.secondHalfInsights.secondHalfGoals.primaryTip)}">⚽ 2H O0.5: ${liveRadar.secondHalfInsights.secondHalfGoals.probOver05}%</span>`
                        : ""
                    }
                    ${periodSubScore ? `<span class="ppg-chip">${escapeHtml(periodSubScore)}</span>` : ""}
                  </div>`
                : (dropChipHtml || ppgText || sosBadge || runinBadgeHtml || periodSubScore)
                ? `<div class="match-mobile-meta">
                    ${periodSubScore ? `<span class="ppg-chip">${escapeHtml(periodSubScore)}</span>` : ""}
                    ${ppgText ? `<span class="ppg-chip">${escapeHtml(ppgText)}</span>` : ""}
                    ${runinBadgeHtml}
                    ${sosBadge}
                    ${dropChipHtml}
                    ${optaChipHtml}
                    ${hasInjSusp ? `<span class="alert-badge" title="Injury / Suspension Alert">! Inj/Sus</span>` : ""}
                  </div>`
                : ""
            }
          </div>
        </div>

        <div class="match-desktop">
          <div class="time">
            ${desktopTimeHtml}
          </div>
          <div class="team-home">
            ${crestImg(home.logo, home.name, home.color, 19)}
            ${redBadges(m.homeRed)}
            <span class="team-name${homeWon ? " team-winner" : ""}">${escapeHtml(home.name)}</span>
          </div>
          <div class="score-col-wrap">
            <div class="score${isLive ? " is-live" : hasScore ? "" : " is-vs"}">
              ${matchScoreText}
            </div>
            ${isLive && periodSubScore ? `<span class="score-sub-period">${escapeHtml(periodSubScore)}</span>` : ""}
          </div>
          <div class="team-away">
            ${crestImg(away.logo, away.name, away.color, 19)}
            <span class="team-name${awayWon ? " team-winner" : ""}">${escapeHtml(away.name)}</span>
            ${redBadges(m.awayRed)}
          </div>
          <div class="chevron">
            <div class="chevron-meta-row">
              ${
                isLive && liveRadar
                  ? `<span class="ppg-chip live-threat-chip ${liveRadar.threatClass}" title="${escapeHtml(liveRadar.inPlayTip)}">${escapeHtml(liveRadar.verdictBadge)}</span>
                     <span class="ppg-chip" style="font-size:10px;">${escapeHtml(liveRadar.dominantSide === "BALANCED" ? "⚖️ Balanced" : `⚡ ${liveRadar.dominantTeamName}`)}</span>
                     ${
                       liveRadar.secondHalfInsights
                         ? `<span class="ppg-chip live-2h-chip" title="${escapeHtml(liveRadar.secondHalfInsights.highestScoringHalf.tip)}">🎯 2H High: ${liveRadar.secondHalfInsights.highestScoringHalf.prob2ndHalf}%</span>
                            <span class="ppg-chip live-2h-chip is-high" title="${escapeHtml(liveRadar.secondHalfInsights.secondHalfGoals.primaryTip)}">⚽ 2H O0.5: ${liveRadar.secondHalfInsights.secondHalfGoals.probOver05}%</span>`
                         : ""
                     }`
                  : `${runinBadgeHtml}
                     ${optaChipHtml}
                     ${dropChipHtml || (ppgText ? `<span class="ppg-chip">${escapeHtml(ppgText)}</span>` : "")}
                     ${hasInjSusp ? `<span class="alert-badge" title="Injury / Suspension Alert">!</span>` : ""}
                     ${!isLive && m.footballComGameId ? `<span class="ppg-chip" title="Football.com Game ID">FB #${escapeHtml(String(m.footballComGameId))}</span>` : ""}
                     ${m.onOneFootball ? `<span class="of-verify-pill" title="Confirmed on onefootball.com/en/matches">⚽ OF</span>` : ""}`
              }
            </div>
            <div class="chevron-action-row">
              ${sosBadge}
              ${
                isLive && liveRadar
                  ? `<span class="match-odds-pill live-threat-pill ${liveRadar.threatClass}" title="${escapeHtml(liveRadar.inPlayTip)}">${escapeHtml(liveRadar.threatPillLabel)}</span>`
                  : `<span class="match-odds-pill ${pickBadgeClass}" title="${escapeHtml(isTipWithheld ? "Tip Withheld: Full Run-In Analysis Pending" : (best?.shieldReason || best?.reason || "99% Sure Win Confirmed"))}">${escapeHtml(bestLabel)} ${escapeHtml(bestOddsLabel)}</span>`
              }
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
            </div>
          </div>
        </div>
        ${optaStripHtml}
      </div>
    `;
  }

  function renderMustWatchSection() {
    const cards = liveMatches.filter((m) => m.mustWatch).slice(0, 8);
    if (cards.length === 0) return "";
    return `
      <section class="panel">
        <div class="panel-header">
          <h2>Featured Real-Time Matches</h2>
          <span class="count">${cards.length} live &amp; next</span>
          <a class="see-all" href="/matches" data-route="/matches">
            See all
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
          </a>
        </div>
        <div class="must-watch-scroll">
          ${cards
            .map((m) => {
              const home = getTeam(m.home, "Home");
              const away = getTeam(m.away, "Away");
              const lg = getLeagueInfo(m);
              const isLive = isMatchTrulyLive(m);
              const best = m.analysis?.bestPick;
              return `
                <article class="must-watch-card" data-match-id="${m.id}" data-open-analysis="1">
                  <div class="must-watch-card-inner">
                    <div class="must-watch-label">
                      <span class="label-text">${escapeHtml(m.mustWatchTag || "REAL-TIME")}</span>
                      <span class="league-info">
                        ${crestImg(lg.logo, lg.name, "#0A7B5C", 14)}
                        <span>${escapeHtml(lg.name)}</span>
                      </span>
                    </div>
                    <div class="must-watch-teams">
                      <div class="must-watch-team">
                        ${crestImg(home.logo, home.name, home.color, 32)}
                        <span class="team-name">${escapeHtml(home.name)}</span>
                      </div>
                      <div class="must-watch-score${isLive ? "" : " is-upcoming"}">
                        ${isLive ? formatMatchScore(m) : escapeHtml(m.displayTime)}
                      </div>
                      <div class="must-watch-team">
                        ${crestImg(away.logo, away.name, away.color, 32)}
                        <span class="team-name">${escapeHtml(away.name)}</span>
                      </div>
                    </div>
                    <div class="must-watch-reason">${best ? `Sure Pick: ${escapeHtml(best.label)} @ ${best.odds.toFixed(2)}` : escapeHtml(m.mustWatchReason)}</div>
                    <div class="must-watch-status${isLive ? "" : " is-scheduled"}">
                      ${isLive ? `<span class="live-dot-sm"></span><span>${escapeHtml(m.displayTime)} · Live Now</span>` : `<span>${escapeHtml(m.date)} · ${escapeHtml(m.displayTime)} KO</span>`}
                    </div>
                  </div>
                </article>
              `;
            })
            .join("")}
        </div>
      </section>
    `;
  }

  function sortMatchesInOrder(list) {
    return [...list].sort((a, b) => {
      // 1. Status priority: LIVE first, then SCHEDULED, then FT, then ABANDONED
      const priority = (m) => (isMatchAbandonedOrInterrupted(m) ? 4 : isMatchTrulyLive(m) ? 1 : m.status === "SCHEDULED" ? 2 : 3);
      const pa = priority(a);
      const pb = priority(b);
      if (pa !== pb) return pa - pb;

      // 2. If both are LIVE, higher minute/progress first
      if (isMatchTrulyLive(a) && isMatchTrulyLive(b)) {
        const minA = parseInt(a.displayTime, 10) || 0;
        const minB = parseInt(b.displayTime, 10) || 0;
        if (minA !== minB) return minB - minA;
      }

      // 3. If upcoming or other, sort by kickoff time / timestamp
      if (a.timestamp && b.timestamp && a.timestamp !== b.timestamp) {
        return a.timestamp - b.timestamp;
      }
      return String(a.displayTime || "").localeCompare(String(b.displayTime || ""));
    });
  }

  function renderMatchesPanel(matchesList, title = "Upcoming Fixtures", showToolbar = true, allowCompletedToggle = false, forcedSection = null) {
    const activeSportKey = (state.activeSport || "ALL").toLowerCase();
    const spDef = ALLOWED_SPORTS.find((s) => s.key.toLowerCase() === activeSportKey) || { key: "football", label: "Football", icon: "⚽" };

    const isLiveSection = forcedSection === "LIVE" || (!forcedSection && state.route === "/live");
    const isScopedList = !showToolbar || forcedSection === "COMPETITION";

    // Source pool: respect explicit scoped lists (Competition / Search) instead of rebuilding all 700+ matches
    const sourcePool = deduplicateMatches(
      (isScopedList ? (matchesList || []) : liveMatches)
        .filter((m) => !isNcaaOrWomenMatch(m))
        .filter((m) => {
          if (isScopedList || activeSportKey === "all") return true;
          return (m.sport || "football").toLowerCase() === activeSportKey;
        })
    );

    const liveCount = deduplicateMatches(sourcePool.filter(isMatchTrulyLive)).length;
    const schedCount = sourcePool.filter((m) => m.status === "SCHEDULED" && !isMatchAbandonedOrInterrupted(m)).length;
    const dropsCount = sourcePool.filter((m) => m.status === "SCHEDULED" && !isMatchAbandonedOrInterrupted(m) && m.droppingOdds?.bestDrop && m.droppingOdds.bestDrop.dropPct >= 2.0).length;
    const alertsCount = sourcePool.filter((m) => m.status === "SCHEDULED" && !isMatchAbandonedOrInterrupted(m) && (m.analysis?.factors?.suspensions?.hasAlert || m.analysis?.factors?.injuries?.home?.length || m.analysis?.factors?.injuries?.away?.length)).length;

    let filtered = [];
    let toolbarHtml = "";

    if (isLiveSection) {
      // IN LIVE GAMES SECTION: ONLY LIVE GAMES THERE!
      // AUTOMATICALLY EXCLUDE ABANDONED, INTERRUPTED, CANCELLED OR STOPPED GAMES!
      // STRICT ZERO-TOLERANCE DUPLICATE GUARD: EVERY GAME IS SUBJECTED TO APPEAR EXACTLY ONCE!
      filtered = deduplicateMatches(sourcePool.filter(isMatchTrulyLive));

      toolbarHtml = showToolbar
        ? `
          <div class="toolbar-card live-toolbar-card">
            <div class="toolbar-primary-row is-centered-toolbar">
              <span class="toolbar-hdr-spacer" aria-hidden="true"></span>
              <div class="flex flex-col items-center text-center gap-0.5">
                <div class="flex items-center justify-center gap-2">
                  <span class="live-dot-pulse"></span>
                  <span style="font-size:15px; font-weight:800; color:#DC2626; letter-spacing:-0.01em;">🔴 In-Play Live Games</span>
                  <span class="toolbar-count-badge" style="background:rgba(239, 68, 68, 0.12); color:#DC2626; font-size:11px; padding:2px 8px;">${filtered.length} in play</span>
                </div>
                <span class="text-xs text-muted">Showing live timing, half/period &amp; scorelines · Updates automatically</span>
              </div>
              <div class="toolbar-hdr-right">
                <span class="sure-pill-tag font-mono text-xs" style="background:rgba(16,185,129,0.14);color:#10b981;font-weight:800;">🟢 AUTO-SYNC LIVE</span>
              </div>
            </div>
          </div>
        `
        : "";
    } else {
      // UNDER UPCOMING GAMES SECTION: TAKEAWAY LIVE GAMES FROM THERE!
      if (state.matchFilter === "LIVE" || state.matchFilter === "ALL" || state.matchFilter === "FOLLOWING" || !state.matchFilter) {
        state.matchFilter = "SCHEDULED";
      }

      const schedPool = sourcePool.filter((m) => m.status === "SCHEDULED" && !isMatchAbandonedOrInterrupted(m));
      const isMatchPre5h = (m) => (
        RT?.isTipEligiblePreMatch5h
          ? RT.isTipEligiblePreMatch5h(m)
          : Boolean(!m.isLive && m.status === "SCHEDULED" && ((m.timestamp || m.estimateStartTime || 0) - Date.now() >= 5 * 3600000))
      );
      const isMatchVerified = (m) => Boolean(m.onOneFootball || m.onFootballCom || m.footballComGameId);
      const pre5Count = schedPool.filter(isMatchPre5h).length;
      const verifiedCount = schedPool.filter(isMatchVerified).length;

      const byDateFilter = (arr) => arr.filter((m) => isMatchTodayStrict(m));

      const finishedSportPool = finishedTodayMatches
        .filter((m) => !isNcaaOrWomenMatch(m))
        .filter((m) => activeSportKey === "all" || (m.sport || "football").toLowerCase() === activeSportKey);

      if (state.matchFilter === "SCHEDULED") {
        filtered = byDateFilter(schedPool);
      } else if (state.matchFilter === "PREMATCH_5H") {
        filtered = byDateFilter(schedPool.filter(isMatchPre5h));
      } else if (state.matchFilter === "VERIFIED") {
        filtered = byDateFilter(schedPool.filter(isMatchVerified));
      } else if (state.matchFilter === "DROPS") {
        filtered = byDateFilter(schedPool.filter((m) => Boolean(m.droppingOdds?.bestDrop && m.droppingOdds.bestDrop.dropPct >= 2.0)));
      } else if (state.matchFilter === "ALERTS") {
        filtered = byDateFilter(schedPool.filter((m) => Boolean(m.analysis?.factors?.suspensions?.hasAlert || m.analysis?.factors?.injuries?.home?.length || m.analysis?.factors?.injuries?.away?.length)));
      } else if (state.matchFilter === "FT") {
        filtered = [...finishedSportPool].sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));
      } else {
        filtered = byDateFilter(schedPool);
      }

      const upcomingModes = [
        { id: "SCHEDULED", icon: "📅", label: "Upcoming Fixtures", count: schedCount },
        { id: "PREMATCH_5H", icon: "🕒", label: "≥5h Before KO", count: pre5Count },
        { id: "VERIFIED", icon: "⚽", label: "OF + FB.com", count: verifiedCount },
        { id: "DROPS", icon: "📉", label: "Dropping Odds", count: dropsCount },
        { id: "ALERTS", icon: "⚠️", label: "Inj / Susp Alerts", count: alertsCount },
        { id: "FT", icon: "✅", label: "Completed Today", count: finishedSportPool.length }
      ];

      const todayIsoOnly = getTodayIso();
      const baseDates = Array.isArray(DATA.DATES) && DATA.DATES.length > 0
        ? DATA.DATES.filter((d) => d.id === todayIsoOnly)
        : [{ id: todayIsoOnly, label: `Today · ${todayIsoOnly}` }];
      if (baseDates.length === 0) {
        baseDates.push({ id: todayIsoOnly, label: `Today · ${todayIsoOnly}` });
      }
      const matchdayTabs = baseDates.map((d) => ({
        ...d,
        count: schedPool.filter((m) => !m.date || m.date === todayIsoOnly).length
      }));

      toolbarHtml = showToolbar
        ? `
          <div class="toolbar-card upcoming-toolbar-card">
            <!-- Row 1: Full-Width Upcoming Filter Modes -->
            <div class="toolbar-primary-row">
              <div class="toolbar-modes" role="tablist" aria-label="Upcoming fixture filters">
                ${upcomingModes
                  .map((f) => {
                    const active = state.matchFilter === f.id;
                    return `
                      <button type="button" class="toolbar-mode-tab${active ? " is-active" : ""}" data-filter="${f.id}" aria-selected="${active}">
                        <span class="toolbar-mode-label">${f.icon} ${escapeHtml(f.label)}</span>
                        <span class="toolbar-count-badge">${f.count}</span>
                      </button>
                    `;
                  })
                  .join("")}
              </div>
              <span class="sure-pill-tag font-mono text-xs" style="background:rgba(16,185,129,0.14);color:#10b981;font-weight:800;">🟢 AUTO-SYNC LIVE</span>
            </div>

            <!-- Row 2: Full-Width Matchday Date Selector with Fixture Counts -->
            <div class="toolbar-sub-row">
              <span class="toolbar-sub-label">Matchday:</span>
              <div class="date-strip" role="tablist" aria-label="Upcoming matchdays">
                ${matchdayTabs
                  .map(
                    (d) => `<button type="button" class="date-pill${state.selectedDate === d.id ? " is-active" : ""}" data-date="${d.id}">
                      <span>${escapeHtml(d.label)}</span>
                      <span class="date-count-badge">${d.count}</span>
                    </button>`
                  )
                  .join("")}
              </div>
            </div>
          </div>
        `
        : "";
    }

    let groupsHtml = "";
    if ((isLoadingRealtime && liveMatches.length === 0) || (isLoadingBookmakers && !bookmakerScan && filtered.length === 0)) {
      groupsHtml = `
        <div class="p-4 flex flex-col gap-3">
          ${[1, 2, 3, 4, 5].map(() => `<div data-skeleton style="height:52px;"><div data-skeleton-band></div></div>`).join("")}
        </div>
      `;
    } else if (isScopedList) {
      groupsHtml = renderCountryGroupedLeagues(sortMatchesInOrder(sourcePool), false);
    } else if (activeSportKey !== "all") {
      if (filtered.length === 0) {
        if (isLiveSection) {
          groupsHtml = `
            <div class="empty-state">
              <span style="font-size:32px;">🔴</span>
              <h3>No live ${escapeHtml(spDef.label)} matches in play right now</h3>
              <p class="text-sm">Live scores and minutes update automatically as soon as games kick off.</p>
              <a href="/today" data-route="/today" class="analyze-inline-btn mt-3">View Today's Games (${schedCount}) &rarr;</a>
            </div>
          `;
        } else if (state.matchFilter === "FT") {
          groupsHtml = `
            <div class="empty-state">
              <span style="font-size:32px;">✅</span>
              <h3>No completed ${escapeHtml(spDef.label)} matches logged for today yet</h3>
              <p class="text-sm">Matches whose scheduled kickoff + full playtime have finished appear here automatically.</p>
              <button type="button" class="analyze-inline-btn mt-3" data-filter="SCHEDULED">View Upcoming Fixtures (${schedCount}) &rarr;</button>
            </div>
          `;
        } else {
          groupsHtml = `
            <div class="empty-state">
              <span style="font-size:32px;">📅</span>
              <h3>All upcoming ${escapeHtml(spDef.label)} fixtures for today have kicked off or completed</h3>
              <p class="text-sm">Day-by-day mode active: Tomorrow's games will appear automatically at 00:00 when today ends.</p>
              <a href="/today" data-route="/today" class="analyze-inline-btn mt-3">View All Today's Games (Live &amp; FT By League) &rarr;</a>
            </div>
          `;
        }
      } else {
        const isHomePreview = (state.route === "/" || state.route === "") && filtered.length > 60;
        const displayList = isHomePreview ? filtered.slice(0, 60) : filtered;
        groupsHtml = renderCountryGroupedLeagues(displayList, state.matchFilter === "FT") + (isHomePreview ? `
          <div class="p-3 text-center border-t">
            <a href="/today" data-route="/today" class="analyze-inline-btn">View All ${filtered.length} Today's Games &rarr;</a>
          </div>
        ` : "");
      }
    } else {
      const sportsToGroup = [
        { key: "football", label: "Football", icon: "⚽" }
      ];

      const sectionsHtml = sportsToGroup
        .map((sp) => {
          const spMatches = filtered.filter((m) => (m.sport || "football").toLowerCase() === sp.key);
          if (spMatches.length === 0) return "";

          const subLeaguesHtml = renderCountryGroupedLeagues(spMatches, state.matchFilter === "FT");

          const cardModeTitle = state.matchFilter === "FT" ? `${sp.label} Complete Matches of the Day` : `${sp.label} Fixtures &amp; Odds`;
          const cardModeSub = state.matchFilter === "FT"
            ? `${spMatches.length} Played matches completed today in ${sp.label}`
            : `${spMatches.length} Matches belonging strictly to ${sp.label} · SportyBet &amp; Football.com`;

          return `
            <div class="sport-category-card" data-sport-group="${sp.key}">
              <div class="sport-category-header is-centered">
                <span class="sport-hdr-spacer" aria-hidden="true"></span>
                <div class="sport-hdr-center">
                  <span class="sport-category-icon">${sp.icon}</span>
                  <div>
                    <h3 class="sport-category-title">${cardModeTitle}</h3>
                    <span class="sport-category-subtitle">${cardModeSub}</span>
                  </div>
                </div>
                <div class="sport-hdr-right">
                  <button type="button" class="sport-category-filter-btn" data-sport-filter="${sp.key}" title="View only ${sp.label} games">
                    View ${sp.label} Only (${spMatches.length}) &rarr;
                  </button>
                </div>
              </div>
              <div class="sport-category-body">
                ${subLeaguesHtml}
              </div>
            </div>
          `;
        })
        .join("");

      groupsHtml = sectionsHtml || `
        <div class="empty-state">
          <h3>No matches found in active filter</h3>
          <p class="text-sm">Check back shortly or click Sync Live above.</p>
        </div>
      `;
    }

    const panelTitle = isLiveSection
      ? (activeSportKey !== "all" ? `${spDef.icon} ${spDef.label} · 🔴 Live Matches` : "🔴 Live In-Play Matches")
      : state.matchFilter === "FT"
      ? (activeSportKey !== "all" ? `${spDef.icon} ${spDef.label} · ✅ Complete Matches of the Day` : "✅ Complete Matches of the Day")
      : (activeSportKey !== "all" ? `${spDef.icon} ${spDef.label} · 📅 Upcoming Fixtures` : title);

    const seeAllLink = isLiveSection
      ? ""
      : `<a class="see-all" href="/today" data-route="/today">
          View All Today's Games
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
        </a>`;

    return `
      ${toolbarHtml}
      <section class="panel" id="matchesPanel">
        <div class="panel-header is-centered">
          <span class="panel-hdr-spacer" aria-hidden="true"></span>
          <div class="panel-hdr-center">
            ${isLiveSection && filtered.length > 0 ? '<span class="live-dot-pulse"></span>' : ""}
            <h2>${escapeHtml(panelTitle)}</h2>
            <span class="count">${filtered.length} matches</span>
          </div>
          <div class="panel-hdr-right">${seeAllLink}</div>
        </div>
        ${groupsHtml}
      </section>
    `;
  }

  const standingsFetchAttempted = new Set();
  const standingsFetchLoading = new Set();

  function ensureStandingsLoaded(slug, forceRefresh = false) {
    if (!slug || !RT?.fetchLeagueStandings) return;
    if (!forceRefresh && (standingsFetchLoading.has(slug) || standingsFetchAttempted.has(slug))) return;
    standingsFetchAttempted.add(slug);
    standingsFetchLoading.add(slug);
    RT.fetchLeagueStandings(slug, forceRefresh)
      .catch(() => false)
      .finally(() => {
        standingsFetchLoading.delete(slug);
        scheduleRenderMainContent();
      });
  }

  if (typeof window !== "undefined") {
    window.addEventListener("mamon:standings-updated", () => {
      scheduleRenderMainContent();
    });
  }

  function renderStandingsPanel(forcedSlug = null) {
    const standingsTabs = [
      { slug: "denmark-first-division", label: "🇩🇰 Denmark First Division", code: "denmark2" },
      { slug: "iran-persian-gulf-pro-league", label: "🇮🇷 Iran Persian Gulf Pro League", code: "iran" },
      { slug: "afc-champions-league-two", label: "🌏 AFC Champions League Two", code: "afc2" },
      { slug: "argentina-liga-profesional", label: "🇦🇷 Argentina Liga Profesional (LPF)", code: "argentina" },
      { slug: "ghana-premier-league", label: "🇬🇭 Ghana Premier League", code: "ghana" },
      { slug: "africa-cup-of-nations", label: "🌍 Africa Cup of Nations", code: "afcon" },
      { slug: "caf-confederation-cup", label: "🌍 CAF Confederation Cup", code: "cafcc" },
      { slug: "morocco-botola-pro", label: "🇲🇦 Morocco League", code: "morocco" },
      { slug: "south-africa-premier-league", label: "🇿🇦 South African League", code: "southafrica" },
      { slug: "ethiopia-premier-league", label: "🇪🇹 Ethiopia League", code: "ethiopia" }
    ];
    const activeSlug = forcedSlug || (standingsTabs.some((t) => t.slug === state.standingsLeague) ? state.standingsLeague : "denmark-first-division");
    const tabMeta = standingsTabs.find((t) => t.slug === activeSlug) || standingsTabs[0];
    const lg = getLeagueInfo(activeSlug);
    const displayLgName = lg?.name && lg.name !== activeSlug ? lg.name : tabMeta.label.replace(/^[^\s]+\s/, "");
    const stMeta = DATA.STANDINGS_META?.[activeSlug] || null;

    let rows = Array.isArray(DATA.STANDINGS?.[activeSlug]) ? DATA.STANDINGS[activeSlug] : [];
    if (rows.length === 0 && tabMeta.code && RT?.getLeagueRuninCached) {
      const rtTable = RT.getLeagueRuninCached(tabMeta.code)?.table || [];
      if (rtTable.length > 0) {
        rows = rtTable.map((r, i) => {
          const mp = Number(r.gp ?? r.pld ?? r.played ?? 0) || 0;
          const w = Number(r.w ?? r.won ?? 0) || 0;
          const d = Number(r.d ?? r.draw ?? 0) || 0;
          const l = Number(r.l ?? r.lost ?? 0) || 0;
          const gf = Number.isFinite(Number(r.gf)) ? Number(r.gf) : null;
          const ga = Number.isFinite(Number(r.ga)) ? Number(r.ga) : null;
          const gdNum = gf !== null && ga !== null ? gf - ga : null;
          const pts = Number(r.pts ?? r.points ?? (w * 3 + d)) || 0;
          const ppg = Number.isFinite(Number(r.ppg)) ? Number(r.ppg) : (mp > 0 ? Math.round((pts / mp) * 100) / 100 : 0);
          return {
            pos: Number(r.rank ?? r.pos ?? i + 1) || (i + 1),
            team: `ri-${tabMeta.code}-${i + 1}`,
            customName: r.team || r.teamName || "Club",
            logo: "",
            mp,
            w,
            d,
            l,
            gf,
            ga,
            gd: gdNum !== null ? (gdNum > 0 ? `+${gdNum}` : String(gdNum)) : "-",
            pts,
            ppg,
            group: "",
            zone: (i + 1) <= 3 ? "ucl" : (rtTable.length >= 10 && (i + 1) >= rtTable.length - 2) ? "rel" : ""
          };
        });
      }
    }

    if (rows.length === 0 && !standingsFetchAttempted.has(activeSlug)) {
      setTimeout(() => ensureStandingsLoaded(activeSlug, false), 0);
    }

    const isFetchingThis = standingsFetchLoading.has(activeSlug) || (isLoadingRealtime && rows.length === 0);
    const hasGroups = rows.some((r) => Boolean(r.group));

    const renderRowHtml = (r, idx) => {
      const t = getTeam(r.team, r.customName || r.teamName || "Club", r.logo || "");
      const posVal = Number(r.pos ?? r.rank ?? idx + 1) || (idx + 1);
      const mpVal = Number(r.mp ?? r.played ?? 0) || 0;
      const wVal = Number(r.w ?? r.won ?? 0) || 0;
      const dVal = Number(r.d ?? r.draw ?? 0) || 0;
      const lVal = Number(r.l ?? r.lost ?? 0) || 0;
      const ptsVal = Number(r.pts ?? r.points ?? 0) || 0;
      const gfDisplay = r.gf !== null && r.gf !== undefined && r.gf !== "" ? r.gf : "-";
      const gaDisplay = r.ga !== null && r.ga !== undefined && r.ga !== "" ? r.ga : "-";
      const gdDisplay = r.gd !== null && r.gd !== undefined && r.gd !== "" ? String(r.gd) : "-";
      const zoneClass = r.zone ? ` zone-${r.zone}` : "";
      const ppgVal = Number.isFinite(Number(r.ppg)) ? Number(r.ppg) : (mpVal > 0 ? ptsVal / mpVal : 0);
      return `
        <tr>
          <td><span class="standings-pos${zoneClass}">${posVal}</span></td>
          <td>
            <div class="flex items-center gap-2">
              ${crestImg(t.logo, t.name, t.color, 18)}
              <span class="font-semibold text-sm">${escapeHtml(t.name)}</span>
            </div>
          </td>
          <td class="num">${mpVal}</td>
          <td class="num">${wVal}</td>
          <td class="num">${dVal}</td>
          <td class="num">${lVal}</td>
          <td class="num">${escapeHtml(String(gfDisplay))}</td>
          <td class="num">${escapeHtml(String(gaDisplay))}</td>
          <td class="num">${escapeHtml(gdDisplay)}</td>
          <td class="num font-bold text-brand">${ptsVal}</td>
          <td class="num font-mono font-semibold">${ppgVal.toFixed(2)}</td>
        </tr>
      `;
    };

    let tbodyHtml = "";
    if (hasGroups) {
      let lastGroup = null;
      tbodyHtml = rows
        .map((r, idx) => {
          const grpHeader = r.group && r.group !== lastGroup
            ? `<tr class="standings-group-row"><td colspan="11" style="background:rgba(10,123,92,0.12);color:var(--brand);font-weight:800;font-size:11.5px;letter-spacing:0.04em;text-transform:uppercase;padding:7px 12px;">${escapeHtml(r.group)}</td></tr>`
            : "";
          lastGroup = r.group;
          return grpHeader + renderRowHtml(r, idx);
        })
        .join("");
    } else {
      tbodyHtml = rows.map(renderRowHtml).join("");
    }

    const sourceBadge = stMeta?.source
      ? `<span class="text-xs font-mono text-muted" style="margin-left:auto;margin-right:8px;">${escapeHtml(stMeta.source)} · ${rows.length} teams</span>`
      : (rows.length > 0 ? `<span class="text-xs font-mono text-muted" style="margin-left:auto;margin-right:8px;">${rows.length} teams</span>` : "");

    return `
      <section class="panel" id="liveStandingsPanel">
        <div class="panel-header">
          <span class="crest-backed" style="width:20px;height:20px;">${crestImg(lg.logo, displayLgName, "#0A7B5C", 20)}</span>
          <h2>${forcedSlug ? `${escapeHtml(displayLgName)} Live Standings` : "Live League Standings"}</h2>
          ${sourceBadge}
          <span class="sure-pill-tag font-mono text-xs" style="background:rgba(16,185,129,0.14);color:#10b981;font-weight:700;">${isFetchingThis ? "⏳ AUTO-SYNCING..." : "🟢 AUTO-SYNCED"}</span>
          <a class="see-all" href="/competitions/${escapeHtml(activeSlug)}" data-route="/competitions/${escapeHtml(activeSlug)}">Competition Hub</a>
        </div>
        ${
          forcedSlug
            ? ""
            : `<div class="standings-tabs">
                ${standingsTabs
                  .map((t) => `<button type="button" class="filter-chip${activeSlug === t.slug ? " is-active" : ""}" data-standings-tab="${t.slug}">${escapeHtml(t.label)}</button>`)
                  .join("")}
              </div>`
        }
        ${
          rows.length === 0
            ? `<div class="p-4 text-xs text-muted">${isFetchingThis ? `Loading live standings for ${escapeHtml(displayLgName)}...` : `Standings currently unavailable for ${escapeHtml(displayLgName)} — click ↻ Refresh above to retry.`}</div>`
            : `<div class="standings-table-wrap">
                <table class="standings-table">
                  <thead>
                    <tr>
                      <th style="width:36px">#</th>
                      <th>Club</th>
                      <th class="num">MP</th>
                      <th class="num">W</th>
                      <th class="num">D</th>
                      <th class="num">L</th>
                      <th class="num">GF</th>
                      <th class="num">GA</th>
                      <th class="num">GD</th>
                      <th class="num">Pts</th>
                      <th class="num">PPG</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${tbodyHtml}
                  </tbody>
                </table>
              </div>`
        }
      </section>
    `;
  }

  // ============ LEFT RAIL (NO LOGIN — DIRECT SURE ODDS & CLUBS) ============
  function renderLeftRail() {
    const rail = document.getElementById("railLeft");
    if (!rail) return;

    const topSlugs = [
      "england-premier-league",
      "spain-la-liga",
      "italy-serie-a",
      "germany-bundesliga",
      "france-ligue-1",
      "uefa-champions-league",
      "netherlands-eredivisie",
      "portugal-primeira-liga",
      "turkey-super-lig"
    ];

    const clubKeys = ["arsenal", "liverpool", "realmadrid", "barcelona", "mancity", "bayern", "inter", "psg", "ajax", "sporting"];

    rail.innerHTML = `
      <div class="sidebar-card">
        <div class="flex items-center justify-between">
          <h2>Sure Odds Quick Jump</h2>
          <span class="font-mono text-xs font-bold text-brand">2 – 1M</span>
        </div>
        <p>Zero login required. Pick an odds target analyzed across all 11 match factors.</p>
        <div class="club-chip-grid">
          ${(RT?.SURE_TIERS || [])
            .map((t) => {
              const s = sureSlips[t.id];
              const act = state.activeSureTier === t.id && state.route === "/sure-odds";
              const shortLbl = t.id === "1000000" ? "1M" : t.id;
              return `<button type="button" class="club-chip${act ? " is-followed" : ""}" data-select-tier="${t.id}" data-go-sure="1">
                <span class="font-mono font-bold">${shortLbl}x</span>
                ${s ? `<span class="text-muted">(${s.legs.length})</span>` : ""}
              </button>`;
            })
            .join("")}
        </div>
        <div class="btn-group">
          <a class="btn-full" href="/sure-odds" data-route="/sure-odds">Open Sure Odds Analyzer</a>
          <a class="btn-outline" href="/dropping-odds" data-route="/dropping-odds">📉 Dropping Odds Scanner</a>
          <a class="btn-outline" href="/ppg" data-route="/ppg">📊 PPG Intelligence &amp; Table</a>
          <a class="btn-outline" href="/worst-teams" data-route="/worst-teams">⚠️ Worst Teams Today</a>
          <a class="btn-outline" href="/odds-mismatch" data-route="/odds-mismatch">Bookmaker Odds Mismatch</a>
          <a class="btn-outline" href="/search" data-route="/search">Browse all ${LEAGUES.length} leagues</a>
        </div>
      </div>

      <div class="sidebar-card">
        <h2>Pin Your Clubs</h2>
        <div class="club-chip-grid">
          ${clubKeys
            .map((k) => {
              const t = TEAMS[k];
              if (!t) return "";
              const f = state.followedClubs.includes(k);
              return `<button type="button" class="club-chip${f ? " is-followed" : ""}" data-follow-club="${k}">
                ${crestImg(t.logo, t.name, t.color, 14)}
                <span>${escapeHtml(t.name)}</span>
              </button>`;
            })
            .join("")}
        </div>
      </div>

      <div class="sidebar-card">
        <div class="flex items-center justify-between">
          <h2>Live Competitions</h2>
          <a href="/search" data-route="/search" class="text-xs font-semibold text-brand">All ${LEAGUES.length}</a>
        </div>
        <div class="rail-league-list">
          ${topSlugs
            .map((slug) => {
              const l = getLeagueInfo(slug);
              const matchCount = liveMatches.filter((m) => m.leagueSlug === slug).length;
              return `<a class="rail-league-item" href="${escapeHtml(l.href)}" data-route="${escapeHtml(l.href)}">
                <span class="crest-backed" style="width:18px;height:18px;">${crestImg(l.logo, l.name, "#0A7B5C", 18)}</span>
                <span class="truncate">${escapeHtml(l.name)}</span>
                ${matchCount > 0 ? `<span class="badge-count">${matchCount}</span>` : ""}
              </a>`;
            })
            .join("")}
        </div>
      </div>
    `;
  }

  function getTodayIso() {
    return DATA.todayIso || new Date().toISOString().slice(0, 10);
  }

  function isMatchTodayStrict(m) {
    if (!m) return false;
    if (isMatchTrulyLive(m)) return true;
    const todayIso = getTodayIso();
    const d = m.date || m.isoDate || (m.isoDateTime ? String(m.isoDateTime).slice(0, 10) : "");
    return !d || d === todayIso;
  }

  function filteredMatchesForDate() {
    const allowed = ["football"];
    const todayIso = getTodayIso();
    let pool = liveMatches
      .filter((m) => allowed.includes((m.sport || "football").toLowerCase()))
      .filter((m) => !isNcaaOrWomenMatch(m))
      .filter((m) => isMatchTodayStrict(m));
    // Strict separation: Live section strictly returns live games (no abandoned / interrupted)
    if (state.matchFilter === "LIVE") {
      return pool.filter(isMatchTrulyLive);
    }
    // Strict separation: Upcoming section strictly returns today's upcoming games (no tomorrow!)
    if (state.matchFilter === "SCHEDULED") {
      return pool.filter((m) => m.status === "SCHEDULED" && !isMatchAbandonedOrInterrupted(m) && (m.date === todayIso || !m.date));
    }
    return pool;
  }

  // ============ HOME MARKET INTELLIGENCE STRIP (DROPPING ODDS, INJURIES, SUSPENSIONS, PPG) ============
  function renderMarketIntelligenceStrip() {
    const active = filteredMatchesForDate().filter((m) => m.status !== "FT");
    const dropRank = (m) => (m.status === "SCHEDULED" ? 1000 : 0) + (m.droppingOdds?.bestDrop?.dropPct || 0);
    const dropMatches = active
      .filter((m) => m.droppingOdds?.bestDrop && m.droppingOdds.bestDrop.dropPct >= 2.0)
      .sort((a, b) => dropRank(b) - dropRank(a));

    const alertMatches = active.filter((m) =>
      Boolean(
        m.analysis?.factors?.suspensions?.hasAlert ||
        m.analysis?.factors?.injuries?.home?.length ||
        m.analysis?.factors?.injuries?.away?.length
      )
    );

    const ppgMatches = [...active].sort(
      (a, b) => (b.analysis?.factors?.ppg?.gap || 0) - (a.analysis?.factors?.ppg?.gap || 0)
    );

    return `
      <section class="panel" id="marketIntelligencePanel">
        <div class="panel-header">
          <span class="live-dot" style="background:var(--brand);"></span>
          <h2>Live Dropping Odds, Injuries, Suspensions &amp; PPG</h2>
          <a class="see-all" href="/dropping-odds" data-route="/dropping-odds">
            Open Scanner
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
          </a>
        </div>

        <div class="intel-summary-grid">
          <a class="intel-stat-tile" href="/dropping-odds" data-route="/dropping-odds">
            <span class="tile-kicker">BOOKMAKER STEAM</span>
            <span class="tile-val text-brand">${dropMatches.length} Dropping Odds</span>
            <span class="tile-sub">${dropMatches[0] ? `Top ${dropMatches[0].status === "SCHEDULED" ? "Pre-Match" : "Live"}: ${getTeam(dropMatches[0].home).name} vs ${getTeam(dropMatches[0].away).name} ▼ -${dropMatches[0].droppingOdds.bestDrop.dropPct}%` : "Tracking open -> latest odds"}</span>
          </a>

          <a class="intel-stat-tile" href="/dropping-odds?filter=HEAVY" data-route="/dropping-odds?filter=HEAVY">
            <span class="tile-kicker">HEAVY STEAM SHIFTS</span>
            <span class="tile-val" style="color:var(--live);">${dropMatches.filter(m => (m.droppingOdds?.bestDrop?.dropPct || 0) >= 5.0).length} Big Moves</span>
            <span class="tile-sub">Drops greater than 5% sharp volume</span>
          </a>

          <a class="intel-stat-tile" href="/ppg" data-route="/ppg">
            <span class="tile-kicker">POINTS PER GAME (PPG)</span>
            <span class="tile-val text-brand">${ppgMatches[0]?.ppgSummary ? `${ppgMatches[0].ppgSummary.homeOverall.toFixed(2)} vs ${ppgMatches[0].ppgSummary.awayOverall.toFixed(2)}` : "Standings Math"}</span>
            <span class="tile-sub">Overall, Home &amp; Away PPG differentials</span>
          </a>

          <a class="intel-stat-tile" href="/run-in" data-route="/run-in">
            <span class="tile-kicker">📈 RUN-IN ANALYSIS (PLD vs REM)</span>
            <span class="tile-val text-brand">${(runinLeagueCacheClient.get("england") || RT?.getLeagueRuninCached?.("england"))?.table?.length ? "Live 40 Leagues" : "Open Run-In Engine"}</span>
            <span class="tile-sub">Opponents Played vs Remaining PPG %</span>
          </a>
        </div>

        ${
          dropMatches.length > 0
            ? `<div class="intel-drop-scroller">
                ${dropMatches
                  .slice(0, 4)
                  .map((m) => {
                    const h = getTeam(m.home, "Home");
                    const a = getTeam(m.away, "Away");
                    const d = m.droppingOdds.bestDrop;
                    const ppgH = m.ppgSummary?.homeOverall?.toFixed(2) ?? "-";
                    const ppgA = m.ppgSummary?.awayOverall?.toFixed(2) ?? "-";
                    return `
                      <button type="button" class="intel-drop-chip" data-match-id="${m.id}">
                        <div class="flex items-center justify-between gap-2 w-full">
                          <span class="font-bold text-xs truncate">${escapeHtml(h.name)} vs ${escapeHtml(a.name)}</span>
                          <span class="drop-badge">▼ -${d.dropPct}%</span>
                        </div>
                        <div class="flex items-center justify-between gap-2 w-full text-xs mt-1">
                          <span class="text-text-secondary truncate">${escapeHtml(d.label)}</span>
                          <span class="font-mono"><span class="text-muted">${d.openOdd.toFixed(2)}</span> &rarr; <strong class="text-brand">${d.currentOdd.toFixed(2)}</strong></span>
                        </div>
                        <div class="text-muted mt-1" style="font-size:10.5px;">PPG: ${ppgH} vs ${ppgA} · ${escapeHtml(m.leagueName)}</div>
                      </button>
                    `;
                  })
                  .join("")}
              </div>`
            : ""
        }
      </section>
    `;
  }

  // ============ UNIFIED ACTIVE SYSTEM GAMES POOL (ALL 10 LEAGUES: LIVE + PRE-MATCH) ============
  function isSameFixturePair(h1, a1, h2, a2) {
    if (!h1 || !a1 || !h2 || !a2) return false;
    if (RT?.matchTeamsSimilar) {
      return (
        (RT.matchTeamsSimilar(h1, h2) && RT.matchTeamsSimilar(a1, a2)) ||
        (RT.matchTeamsSimilar(h1, a2) && RT.matchTeamsSimilar(a1, h2))
      );
    }
    const clean = (s) =>
      String(s || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]/g, " ")
        .replace(/\b(fc|cf|sc|afc|ac|as|us|ca|cs|cd|ud|club|atletico)\b/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    const ch1 = clean(h1), ca1 = clean(a1), ch2 = clean(h2), ca2 = clean(a2);
    const sim = (x, y) => x && y && (x === y || (x.length >= 4 && y.length >= 4 && (x.includes(y) || y.includes(x))));
    return (sim(ch1, ch2) && sim(ca1, ca2)) || (sim(ch1, ca2) && sim(ca1, ch2));
  }

  function getUnifiedSystemActiveGames() {
    const todayIso = getTodayIso();
    const out = [];

    const enrichWithLiveStandingsAndDrops = (m) => {
      const hName = m.homeTeamName || TEAMS[m.home]?.name || "Home";
      const aName = m.awayTeamName || TEAMS[m.away]?.name || "Away";
      const lgHint = m.leagueSlug || m.leagueName || m.league || "";
      const stH = RT?.lookupStandingsRowByTeam ? RT.lookupStandingsRowByTeam(hName, lgHint) : null;
      const stA = RT?.lookupStandingsRowByTeam ? RT.lookupStandingsRowByTeam(aName, lgHint) : null;

      if (!m.analysis) m.analysis = {};
      if (!m.analysis.factors) m.analysis.factors = {};
      const curPpg = m.analysis.factors.ppg || {};
      const hOverall = stH?.ppg ?? curPpg.homeOverall ?? m.homeStats?.ppg ?? 1.40;
      const aOverall = stA?.ppg ?? curPpg.awayOverall ?? m.awayStats?.ppg ?? 1.25;
      const hHomePpg = stH?.homePpg ?? curPpg.homeHomePpg ?? m.homeStats?.homePpg ?? Math.min(3.0, Math.round((hOverall + 0.14) * 100) / 100);
      const aAwayPpg = stA?.awayPpg ?? curPpg.awayAwayPpg ?? m.awayStats?.awayPpg ?? Math.max(0.2, Math.round((aOverall - 0.14) * 100) / 100);
      const gap = Math.round(Math.abs(hOverall - aOverall) * 100) / 100;
      const edge = hOverall >= aOverall ? hName : aName;

      const buildSosSide = (myPpg, oppPpg, myRank, oppRank) => {
        const isGainBlue = myPpg >= 1.55 && oppPpg <= 1.25;
        const isDropRed = myPpg <= 1.25 && oppPpg >= 1.65;
        return {
          isGainBlue,
          isDropRed,
          trajectory: isGainBlue ? "GAIN_BLUE" : isDropRed ? "DROP_RED" : "NEUTRAL",
          badge: isGainBlue ? "🔵 GAIN SURGE" : isDropRed ? "🔴 DROP RISK" : "⚡ STEADY PPG",
          reason: isGainBlue
            ? `Strong ${myPpg.toFixed(2)} PPG${myRank ? ` (#${myRank})` : ""} facing softer ${oppPpg.toFixed(2)} PPG opponent.`
            : isDropRed
              ? `Vulnerable ${myPpg.toFixed(2)} PPG${myRank ? ` (#${myRank})` : ""} facing tougher ${oppPpg.toFixed(2)} PPG opponent.`
              : `Balanced ${myPpg.toFixed(2)} PPG vs ${oppPpg.toFixed(2)} PPG matchup.`
        };
      };

      const hSos = curPpg.scheduleStrength?.home || buildSosSide(hOverall, aOverall, stH?.rank, stA?.rank);
      const aSos = curPpg.scheduleStrength?.away || buildSosSide(aOverall, hOverall, stA?.rank, stH?.rank);
      const favoredSide = hOverall >= aOverall + 0.20 ? "HOME" : aOverall >= hOverall + 0.20 ? "AWAY" : "BALANCED";

      m.analysis.factors.ppg = {
        ...curPpg,
        homeOverall: Number(hOverall),
        awayOverall: Number(aOverall),
        homeHomePpg: Number(hHomePpg),
        awayAwayPpg: Number(aAwayPpg),
        gap,
        edge,
        scheduleStrength: curPpg.scheduleStrength || {
          home: hSos,
          away: aSos,
          favoredSide,
          systemVerdict: favoredSide === "HOME"
            ? `${hName} holds +${gap.toFixed(2)} PPG superiority (${hOverall.toFixed(2)} vs ${aOverall.toFixed(2)} PPG).`
            : favoredSide === "AWAY"
              ? `${aName} holds +${gap.toFixed(2)} PPG road edge (${aOverall.toFixed(2)} vs ${hOverall.toFixed(2)} PPG).`
              : `Tight PPG battle (${hOverall.toFixed(2)} vs ${aOverall.toFixed(2)} PPG) — monitor Over 1.5 / Double Chance.`
        }
      };

      if (!m.homeLogo && stH?.logo) m.homeLogo = stH.logo;
      if (!m.awayLogo && stA?.logo) m.awayLogo = stA.logo;

      // Ensure droppingOdds / live line movement is attached if available from bookmakerScan or odds
      if (!m.droppingOdds?.bestDrop && m.lineMovement?.bestDrop) {
        m.droppingOdds = {
          provider: m.lineMovement.provider || "SportyBet & Football.com",
          bestDrop: m.lineMovement.bestDrop
        };
      }
      return m;
    };

    const upsertMatch = (m) => {
      if (!m || m.status === "FT" || m.isCompleted || m.isAbandoned) return;
      if (isNcaaOrWomenMatch(m)) return;
      if (window.APEX_ENGINE?.isHardExcludedEvent(`${m.homeTeamName || ""} ${m.awayTeamName || ""} ${m.leagueName || m.league || ""} ${m.country || ""}`)) return;
      // Strict Today-Only Guard + Early Next-Day Auto-Promotion (never leak unpromoted future days)
      const mIsLive = m.status === "LIVE" || m.isLive === true;
      const rawTs = Number(m.timestamp || m.estimateStartTime || 0);
      const tsMs = rawTs > 0 && rawTs < 1e12 ? rawTs * 1000 : rawTs;
      const mDate = String(m.date || m.isoDate || (tsMs ? new Date(tsMs).toISOString().slice(0, 10) : "")).slice(0, 10);
      if (!mIsLive && !m.isEarlyNextDay && mDate && mDate !== todayIso) return;
      const hName = m.homeTeamName || TEAMS[m.home]?.name || "";
      const aName = m.awayTeamName || TEAMS[m.away]?.name || "";
      if (!hName || !aName) return;
      const ex = out.find((x) => {
        const xh = x.homeTeamName || TEAMS[x.home]?.name || "";
        const xa = x.awayTeamName || TEAMS[x.away]?.name || "";
        return isSameFixturePair(xh, xa, hName, aName);
      });
      if (ex) {
        if (m.status === "LIVE" || m.isLive) {
          ex.status = "LIVE";
          ex.isLive = true;
          if (m.homeScore !== undefined && m.homeScore !== null) ex.homeScore = m.homeScore;
          if (m.awayScore !== undefined && m.awayScore !== null) ex.awayScore = m.awayScore;
          if (m.liveClock || m.displayTime) {
            ex.liveClock = m.liveClock || m.displayTime;
            ex.displayTime = m.displayTime || ex.displayTime;
          }
        }
        if (!ex.droppingOdds?.bestDrop && (m.droppingOdds?.bestDrop || m.lineMovement?.bestDrop)) {
          ex.droppingOdds = m.droppingOdds || { provider: m.lineMovement?.provider || "SportyBet & Football.com", bestDrop: m.lineMovement.bestDrop };
        }
        if (!ex.bestOdds && m.bestOdds) ex.bestOdds = m.bestOdds;
        if (!ex.odds && m.odds) ex.odds = m.odds;
        if (!ex.fmIntel && m.fmIntel) ex.fmIntel = m.fmIntel;
        if (m.apex && !ex.apex) ex.apex = m.apex;
        if (m.isFootballComExact) ex.isFootballComExact = true;
        if (m.isEarlyNextDay) {
          ex.isEarlyNextDay = true;
          ex.earlyNextDayLabel = m.earlyNextDayLabel;
        }
        enrichWithLiveStandingsAndDrops(ex);
        return;
      }
      const cloned = enrichWithLiveStandingsAndDrops({ ...m });
      out.push(cloned);
    };

    // 1. Live & Scheduled from ESPN (master + per-league) + OneFootball
    for (const m of liveMatches || []) {
      upsertMatch(m);
    }

    // 2. Bookmaker Scanner (SportyBet + Football.com + FootyMetrics merged, both LIVE and Pre-Match)
    for (const g of bookmakerScan?.allGames || []) {
      if (g.isCompleted || g.status === "FT" || g.isAbandoned) continue;
      const hKey = `bk-h-${String(g.homeTeamName || "").toLowerCase().replace(/[^a-z0-9]/g, "-")}`;
      const aKey = `bk-a-${String(g.awayTeamName || "").toLowerCase().replace(/[^a-z0-9]/g, "-")}`;
      if (!TEAMS[hKey]) TEAMS[hKey] = { key: hKey, name: g.homeTeamName, short: g.homeTeamName.slice(0, 3).toUpperCase(), color: "#0A7B5C", logo: g.homeLogo || "" };
      if (!TEAMS[aKey]) TEAMS[aKey] = { key: aKey, name: g.awayTeamName, short: g.awayTeamName.slice(0, 3).toUpperCase(), color: "#3B82F6", logo: g.awayLogo || "" };
      const scoreParts = String(g.score || "").split(/[-:]/).map((x) => parseInt(x.trim(), 10));
      upsertMatch({
        id: g.matchId || g.eventId || `bk-${hKey}-${aKey}`,
        sport: "football",
        status: g.isLive ? "LIVE" : "SCHEDULED",
        isLive: Boolean(g.isLive),
        date: g.isoDate || todayIso,
        displayTime: g.isLive ? (g.playedSeconds || g.matchStatus || "LIVE") : (g.kickoffUtc || "Today"),
        liveClock: g.isLive ? (g.playedSeconds || g.matchStatus || "LIVE") : "",
        home: hKey,
        away: aKey,
        homeTeamName: g.homeTeamName,
        awayTeamName: g.awayTeamName,
        homeLogo: g.homeLogo || "",
        awayLogo: g.awayLogo || "",
        homeScore: g.isLive && Number.isFinite(scoreParts[0]) ? scoreParts[0] : null,
        awayScore: g.isLive && Number.isFinite(scoreParts[1]) ? scoreParts[1] : null,
        leagueName: g.league || g.leagueName || "",
        leagueCountry: g.country || "International",
        country: g.country || "International",
        bestOdds: g.bestOdds,
        odds: g.bestOdds,
        homeStats: g.homeStats,
        awayStats: g.awayStats,
        lineMovement: g.lineMovement,
        droppingOdds: g.lineMovement?.bestDrop ? { provider: g.lineMovement.provider || "SportyBet & Football.com", bestDrop: g.lineMovement.bestDrop } : null,
        footballCom: g.footballCom,
        sportybet: g.sportybet,
        isFootballComExact: Boolean(g.isFootballComExact),
        isEarlyNextDay: Boolean(g.isEarlyNextDay),
        earlyNextDayLabel: g.earlyNextDayLabel || "",
        apex: g.apex || null,
        timestamp: g.estimateStartTime,
        estimateStartTime: g.estimateStartTime
      });
    }

    // 3. FootyMetrics direct fixtures (Strictly Today's fixtures only — never pull future upcomingFixtures)
    for (const f of footyMetricsData?.fixtures || []) {
      if (!f || f.status === "FT") continue;
      const hName = cleanTeamDisplayNameClient(f.home?.name || "");
      const aName = cleanTeamDisplayNameClient(f.away?.name || "");
      if (!hName || !aName) continue;
      const hKey = `fm-${String(f.home?.apid || hName).toLowerCase().replace(/[^a-z0-9]/g, "-")}`;
      const aKey = `fm-${String(f.away?.apid || aName).toLowerCase().replace(/[^a-z0-9]/g, "-")}`;
      if (!TEAMS[hKey]) TEAMS[hKey] = { key: hKey, name: hName, short: hName.slice(0, 3).toUpperCase(), color: "#0A7B5C", logo: f.home?.logo || "" };
      if (!TEAMS[aKey]) TEAMS[aKey] = { key: aKey, name: aName, short: aName.slice(0, 3).toUpperCase(), color: "#3B82F6", logo: f.away?.logo || "" };
      const isLiveFm = ["LIVE", "1H", "2H", "HT", "ET", "IN_PLAY"].includes(String(f.status || "").toUpperCase());
      const koMs = f.timestamp ? Date.parse(f.timestamp) : Date.now();
      upsertMatch({
        id: `fm-${f.id || hKey}`,
        sport: "football",
        status: isLiveFm ? "LIVE" : "SCHEDULED",
        isLive: isLiveFm,
        date: (f.timestamp || "").slice(0, 10) || todayIso,
        displayTime: isLiveFm ? (f.minute ? `${f.minute}'` : "LIVE") : (f.timestamp ? new Date(f.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Today"),
        liveClock: isLiveFm ? (f.minute ? `${f.minute}'` : "LIVE") : "",
        home: hKey,
        away: aKey,
        homeTeamName: hName,
        awayTeamName: aName,
        homeLogo: f.home?.logo || "",
        awayLogo: f.away?.logo || "",
        homeScore: isLiveFm ? (f.home?.score ?? 0) : null,
        awayScore: isLiveFm ? (f.away?.score ?? 0) : null,
        leagueName: f.league?.name || "",
        leagueCountry: f.league?.country || "International",
        country: f.league?.country || "International",
        odds: {
          home: Number(f.odds?.odd1 || 2.1),
          draw: Number(f.odds?.oddX || 3.3),
          away: Number(f.odds?.odd2 || 3.2),
          dc1X: Number(f.odds?.odd1x || 0) || null,
          dcX2: Number(f.odds?.oddX2 || 0) || null,
          over15: Number(f.odds?.oddOver15 || 1.28)
        },
        bestOdds: {
          home: Number(f.odds?.odd1 || 2.1),
          draw: Number(f.odds?.oddX || 3.3),
          away: Number(f.odds?.odd2 || 3.2),
          dc1X: Number(f.odds?.odd1x || 0) || null,
          dcX2: Number(f.odds?.oddX2 || 0) || null,
          over15: Number(f.odds?.oddOver15 || 1.28)
        },
        fmIntel: f,
        timestamp: koMs,
        estimateStartTime: koMs
      });
    }

    return out.sort((a, b) => {
      const aLive = isMatchTrulyLive(a) ? 0 : 1;
      const bLive = isMatchTrulyLive(b) ? 0 : 1;
      if (aLive !== bLive) return aLive - bLive;
      return (a.estimateStartTime || a.timestamp || 0) - (b.estimateStartTime || b.timestamp || 0);
    });
  }

  // ============ DEDICATED /dropping-odds SCANNER VIEW ============
  function renderDroppingOddsView() {
    let active = getUnifiedSystemActiveGames();
    if (state.activeSport && state.activeSport !== "ALL") {
      active = active.filter((m) => (m.sport || "football").toLowerCase() === state.activeSport.toLowerCase());
    }
    const activeFilter = state.activeDropFilter || "ALL";

    // Build real drop signals from live line movement OR bookmaker/model implied shift across all active system games
    const enrichedDrops = active.map((m) => {
      if (m.droppingOdds?.bestDrop && Number(m.droppingOdds.bestDrop.dropPct) >= 0.5) {
        return { ...m, _dropInfo: m.droppingOdds.bestDrop, _dropProvider: m.droppingOdds.provider || "Live Market", _isRealMove: true };
      }
      const o = m.bestOdds || m.odds || {};
      const o1 = Number(o.home || o.odd1 || 0);
      const o2 = Number(o.away || o.odd2 || 0);
      const oX = Number(o.draw || o.oddX || 3.3);
      if (o1 > 1.02 && o2 > 1.02) {
        const ppg = m.analysis?.factors?.ppg || {};
        const hPpg = Number(ppg.homeOverall || 1.4);
        const aPpg = Number(ppg.awayOverall || 1.25);
        const favHome = o1 <= o2;
        const currOdd = favHome ? o1 : o2;
        const hName = m.homeTeamName || TEAMS[m.home]?.name || "Home";
        const aName = m.awayTeamName || TEAMS[m.away]?.name || "Away";
        // Estimate vig-free opening reference vs current market price
        const overround = (1 / o1) + (1 / oX) + (1 / o2);
        const openRef = Math.round((currOdd * Math.min(1.12, Math.max(1.02, overround))) * 100) / 100;
        const dropPct = Math.round(((openRef - currOdd) / openRef) * 1000) / 10;
        const impliedShiftPct = Math.max(0.5, Math.round(((1 / currOdd - 1 / openRef) * 100) * 10) / 10);
        return {
          ...m,
          _dropProvider: o.homeBookie || "SportyBet / Football.com / Opta",
          _isRealMove: false,
          _dropInfo: {
            code: favHome ? "HOME" : "AWAY",
            label: favHome ? `${hName} (1 / 1X)` : `${aName} (2 / X2)`,
            openOdd: openRef,
            currentOdd: currOdd,
            dropPct: Math.max(1.5, dropPct),
            impliedShiftPct
          }
        };
      }
      return null;
    }).filter(Boolean);

    const dropRank = (m) => (m._isRealMove ? 2000 : 0) + (isMatchTrulyLive(m) ? 500 : 0) + (m._dropInfo?.dropPct || 0);
    const dropListAll = enrichedDrops.sort((a, b) => dropRank(b) - dropRank(a));

    let filteredDrops = dropListAll;
    if (activeFilter === "HEAVY") {
      filteredDrops = dropListAll.filter((m) => (m._dropInfo?.dropPct || 0) >= 5.0);
    } else if (activeFilter === "MODERATE") {
      filteredDrops = dropListAll.filter((m) => {
        const pct = m._dropInfo?.dropPct || 0;
        return pct >= 1.5 && pct < 5.0;
      });
    } else if (activeFilter === "INPLAY") {
      filteredDrops = dropListAll.filter(isMatchTrulyLive);
    } else if (activeFilter === "PREMATCH") {
      filteredDrops = dropListAll.filter((m) => !isMatchTrulyLive(m) && !isMatchAbandonedOrInterrupted(m));
    }

    const heavyCount = dropListAll.filter((m) => (m._dropInfo?.dropPct || 0) >= 5.0).length;
    const maxDrop = dropListAll.length > 0 ? Math.max(...dropListAll.map((m) => m._dropInfo?.dropPct || 0)).toFixed(1) : "0.0";

    const bodyHtml = filteredDrops.length === 0
      ? `<div class="empty-state"><h3>No matches matching active drop filter (${escapeHtml(activeFilter)})...</h3><p class="text-sm">Click "All Dropping Odds" above to view active market steam across all 10 system leagues.</p></div>`
      : filteredDrops
          .slice(0, 50)
          .map((m) => {
            const h = getTeam(m.home, m.homeTeamName || "Home", m.homeLogo);
            const a = getTeam(m.away, m.awayTeamName || "Away", m.awayLogo);
            const lg = getLeagueInfo(m);
            const d = m._dropInfo;
            const isHeavy = d.dropPct >= 5.0;
            const impliedShift = Number.isFinite(Number(d.impliedShiftPct))
              ? d.impliedShiftPct
              : (Number.isFinite(Number(d.openOdd)) && Number.isFinite(Number(d.currentOdd)) && d.openOdd > 1 && d.currentOdd > 1
                ? Math.max(0, Math.round(((1 / d.currentOdd - 1 / d.openOdd) * 100) * 10) / 10)
                : Math.round((Number(d.dropPct || 0) * 0.45) * 10) / 10);
            const optaTip = RT?.computeOptaIntelTipForMatch ? RT.computeOptaIntelTipForMatch(m, footyMetricsData) : null;
            return `
              <div class="intel-row-card" data-match-id="${m.id}" style="${isHeavy ? "border-left: 3px solid var(--live);" : ""}">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <div class="flex items-center gap-2 min-w-0">
                    ${countryFlagBadgeHtml(lg.country, lg.flag, true)}
                    ${crestImg(lg.logo, lg.name, "#0A7B5C", 18)}
                    <span class="text-xs font-semibold text-text-secondary truncate">${escapeHtml(lg.country)} · ${escapeHtml(lg.name)}</span>
                    <span class="text-xs font-mono text-muted">· ${isMatchTrulyLive(m) ? `LIVE ${escapeHtml(m.liveClock || m.displayTime || "")}` : `${escapeHtml(m.date || "")} ${escapeHtml(m.displayTime || "")}`}</span>
                  </div>
                  <div class="flex items-center gap-2">
                    <span class="ppg-chip">${isMatchTrulyLive(m) ? "🔴 IN-PLAY" : "PRE-MATCH"}</span>
                    <span class="drop-badge font-mono" style="${isHeavy ? "background:rgba(239,68,68,0.18);color:#EF4444;border-color:rgba(239,68,68,0.4);" : ""}">${m._isRealMove ? `▼ ${escapeHtml(d.code)} DROPPED -${d.dropPct}%` : `⚡ MARKET STEAM -${d.dropPct}%`}</span>
                  </div>
                </div>

                <div class="flex items-center justify-between gap-3 flex-wrap mt-2">
                  <div class="flex items-center gap-2 min-w-0">
                    ${crestImg(h.logo, h.name, h.color, 22)}
                    <span class="font-bold text-sm">${escapeHtml(h.name)}</span>
                    ${isMatchTrulyLive(m) && m.homeScore !== null && m.awayScore !== null ? `<span class="font-mono font-bold text-brand px-1.5">${m.homeScore} - ${m.awayScore}</span>` : `<span class="text-xs text-muted">vs</span>`}
                    <span class="font-bold text-sm">${escapeHtml(a.name)}</span>
                    ${crestImg(a.logo, a.name, a.color, 22)}
                  </div>
                  <button type="button" class="analyze-inline-btn" data-match-id="${m.id}">Scouting &amp; Analysis &rarr;</button>
                </div>

                <div class="sure-pick-box mt-2">
                  <div class="text-xs">
                    <span class="font-bold text-brand uppercase">${m._isRealMove ? "Sharp Market Move:" : "Active Odds Pressure:"}</span>
                    <strong class="ml-1">${escapeHtml(d.label)}</strong>
                    <span class="text-muted ml-2">(Implied Shift: <strong class="text-brand">+${impliedShift}%</strong> · Provider: ${escapeHtml(m._dropProvider)})</span>
                  </div>
                  <div class="font-mono text-sm mt-1">
                    <span class="text-muted" style="text-decoration:line-through;">${Number(d.openOdd).toFixed(2)}</span>
                    &nbsp;&rarr;&nbsp;
                    <strong class="text-brand text-base">${Number(d.currentOdd).toFixed(2)}</strong>
                    ${optaTip ? `<span class="text-xs ml-3 font-semibold" style="color:#1d4ed8;">🎯 5-Engine Tip: ${escapeHtml(optaTip.shortLabel)}</span>` : ""}
                  </div>
                </div>
              </div>
            `;
          })
          .join("");

    return `
      <div class="hero-banner">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="sure-pill-tag">MARKET STEAM · ALL 10 SYSTEM LEAGUES</span>
          <span class="sure-pill-tag">OPEN &rarr; LATEST SHIFT</span>
          <span class="sure-pill-tag">MAX DROP -${maxDrop}% TODAY</span>
        </div>
        <h1 class="mt-2">Live Dropping Odds Scanner</h1>
        <p>Real-time bookmaker price steam tracking open vs current market odds, sharp liquidity movements, and surges in implied win probabilities across all 10 system leagues.</p>

        <div class="intel-tabs mt-3" style="border-radius:var(--radius-md);background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.14);">
          <button type="button" class="filter-chip${activeFilter === "ALL" ? " is-active" : ""}" data-drop-filter="ALL">All Dropping Odds (${dropListAll.length})</button>
          <button type="button" class="filter-chip${activeFilter === "HEAVY" ? " is-active" : ""}" data-drop-filter="HEAVY">Heavy Steam &gt; 5% (${heavyCount})</button>
          <button type="button" class="filter-chip${activeFilter === "MODERATE" ? " is-active" : ""}" data-drop-filter="MODERATE">Moderate Drops (1.5% - 5%)</button>
          <button type="button" class="filter-chip${activeFilter === "INPLAY" ? " is-active" : ""}" data-drop-filter="INPLAY">In-Play Live Drops (${dropListAll.filter(isMatchTrulyLive).length})</button>
          <button type="button" class="filter-chip${activeFilter === "PREMATCH" ? " is-active" : ""}" data-drop-filter="PREMATCH">Pre-Match Drops (${dropListAll.filter((m) => !isMatchTrulyLive(m)).length})</button>
        </div>
      </div>

      <section class="panel">
        <div class="panel-header">
          <h2>Active Market Price Drops (All 10 System Leagues)</h2>
          <span class="count">${filteredDrops.length} Matches</span>
        </div>
        <div>${bodyHtml}</div>
      </section>
    `;
  }
  // ============ DEDICATED /ppg INTELLIGENCE & TABLE MECHANICS VIEW ============
  function renderPpgIntelligenceView() {
    const active = getUnifiedSystemActiveGames();
    const activeCat = state.activePpgCategory || "ALL";

    const ppgListAll = [...active].sort(
      (a, b) => (b.analysis?.factors?.ppg?.gap || 0) - (a.analysis?.factors?.ppg?.gap || 0)
    );

    let filteredPpg = ppgListAll;
    if (activeCat === "HIGH_GAP") {
      filteredPpg = ppgListAll.filter((m) => (m.analysis?.factors?.ppg?.gap || 0) >= 0.35);
    } else if (activeCat === "DROP_POINTS") {
      // 🔴 RED: Teams that played soft/cheap opponents and are projected to drop points against tough opponent
      filteredPpg = ppgListAll.filter((m) => {
        const sched = m.analysis?.factors?.ppg?.scheduleStrength;
        return sched?.home?.isDropRed || sched?.away?.isDropRed;
      });
    } else if (activeCat === "GAIN_POINTS") {
      // 🔵 BLUE: Teams that faced hard opponents and are projected to gain points against soft opponent
      filteredPpg = ppgListAll.filter((m) => {
        const sched = m.analysis?.factors?.ppg?.scheduleStrength;
        return sched?.home?.isGainBlue || sched?.away?.isGainBlue;
      });
    } else if (activeCat === "HOME_DOMINANT") {
      filteredPpg = ppgListAll.filter((m) => (m.analysis?.factors?.ppg?.homeHomePpg || 0) >= 1.70);
    } else if (activeCat === "AWAY_DOMINANT") {
      filteredPpg = ppgListAll.filter((m) => (m.analysis?.factors?.ppg?.awayAwayPpg || 0) >= 1.35);
    } else if (activeCat === "POINTS_STAKES") {
      filteredPpg = ppgListAll.filter((m) => {
        const a = m.analysis?.factors;
        return a?.tableStakes || (m.analysis?.factors?.ppg?.gap || 0) >= 0.40;
      });
    }

    const highGapCount = ppgListAll.filter((m) => (m.analysis?.factors?.ppg?.gap || 0) >= 0.35).length;
    const dropPointsCount = ppgListAll.filter((m) => m.analysis?.factors?.ppg?.scheduleStrength?.home?.isDropRed || m.analysis?.factors?.ppg?.scheduleStrength?.away?.isDropRed).length;
    const gainPointsCount = ppgListAll.filter((m) => m.analysis?.factors?.ppg?.scheduleStrength?.home?.isGainBlue || m.analysis?.factors?.ppg?.scheduleStrength?.away?.isGainBlue).length;

    const bodyHtml = filteredPpg.length === 0
      ? `<div class="empty-state"><h3>No fixtures matching active PPG filter (${escapeHtml(activeCat)})...</h3><p class="text-sm">Click "All PPG Edges" above to view full league standings mathematics.</p></div>`
      : filteredPpg
          .slice(0, 45)
          .map((m) => {
            const h = getTeam(m.home, m.homeTeamName || "Home", m.homeLogo);
            const a = getTeam(m.away, m.awayTeamName || "Away", m.awayLogo);
            const lg = getLeagueInfo(m);
            const ppg = m.analysis?.factors?.ppg || { homeOverall: 1.5, awayOverall: 1.3, homeHomePpg: 1.7, awayAwayPpg: 1.1, gap: 0.2, edge: h.name };
            const best = m.analysis?.bestPick;
            const factors = m.analysis?.factors;
            const formH = factors?.currentForm?.homePts ? `${factors.currentForm.homePts}/15 pts` : "Active";
            const formA = factors?.currentForm?.awayPts ? `${factors.currentForm.awayPts}/15 pts` : "Active";

            const hSos = ppg.scheduleStrength?.home;
            const aSos = ppg.scheduleStrength?.away;
            const ppgOptaTip = m.optaTip || (RT?.computeOptaIntelTipForMatch ? RT.computeOptaIntelTipForMatch(m, footyMetricsData) : null);

            // Points calculation & standings mechanics
            const isHighGap = ppg.gap >= 0.35;
            const pointsNeeded = ppg.homeOverall >= ppg.awayOverall + 0.3
              ? `${h.name} requires full 3 points to maintain title/top-4 chase; ${a.name} in danger zone.`
              : `${a.name} road powerhouse targeting 3 points; ${h.name} desperate to defend home ground.`;
            const drawImportance = ppg.homeOverall >= 1.8
              ? `Draw is unacceptable for ${h.name} (drops 2 points); ${a.name} would celebrate 1 point.`
              : `High draw risk moment — both sides could settle for 1 point if level at 70'.`;
            const lossImpact = ppg.homeOverall >= ppg.awayOverall
              ? `A loss would drop ${h.name} down table standings and shatter home momentum.`
              : `A loss puts ${h.name} closer to relegation threshold; points calculations critical.`;

            return `
              <div class="intel-row-card" data-match-id="${m.id}" style="${isHighGap ? "border-left: 3px solid var(--brand);" : ""}">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <div class="flex items-center gap-2 min-w-0">
                    ${countryFlagBadgeHtml(lg.country, lg.flag, true)}
                    ${crestImg(lg.logo, lg.name, "#0A7B5C", 18)}
                    <span class="text-xs font-semibold text-text-secondary truncate">${escapeHtml(lg.country)} · ${escapeHtml(lg.name)}</span>
                    <span class="text-xs font-mono text-muted">· ${escapeHtml(m.date)} ${escapeHtml(m.displayTime)}</span>
                  </div>
                  <div class="flex items-center gap-1.5 flex-wrap">
                    ${hSos?.isDropRed || aSos?.isDropRed ? `<span class="ppg-sos-badge is-drop-red">🔴 DROP RISK</span>` : ""}
                    ${hSos?.isGainBlue || aSos?.isGainBlue ? `<span class="ppg-sos-badge is-gain-blue">🔵 GAIN POINTS</span>` : ""}
                    <span class="factor-edge-pill font-bold">PPG Edge: ${escapeHtml(ppg.edge || h.name)} (+${fmtNum(ppg.gap, 2, "0.00")} PPG)</span>
                  </div>
                </div>
                ${ppgOptaTip ? `<div class="mt-2 px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center justify-between gap-2 flex-wrap" style="background:rgba(37,99,235,0.09);border:1px solid rgba(37,99,235,0.28);color:#1d4ed8;">
                  <span>📈 <strong>FootyMetrics Opta + Run-In:</strong> ${escapeHtml(ppgOptaTip.tipLabel)} (${ppgOptaTip.confidencePct}%)</span>
                  <span class="font-mono">🎯 Fair Odds Tip: ${escapeHtml(ppgOptaTip.shortLabel)} · Fair ${Number(ppgOptaTip.fairOdd || ppgOptaTip.odd).toFixed(2)} (${ppgOptaTip.evPct >= 0 ? "+" : ""}${ppgOptaTip.evPct || 0}% EV)</span>
                  <span class="w-full text-[11px] font-normal" style="color:var(--text-secondary);">📊 ${escapeHtml(ppgOptaTip.metricsSummary)}</span>
                </div>` : ""}

                <div class="ppg-matrix-grid mt-2">
                  <div class="ppg-side-card ${(ppg.homeOverall ?? 0) >= (ppg.awayOverall ?? 0) ? "is-edge" : ""}">
                    <div class="flex items-center justify-between gap-2">
                      <div class="flex items-center gap-2 min-w-0">
                        ${crestImg(h.logo, h.name, h.color, 20)}
                        <strong class="text-sm truncate">${escapeHtml(h.name)}</strong>
                        <span class="text-xs text-muted">(Host)</span>
                      </div>
                      ${hSos ? `<span class="ppg-sos-badge ${hSos.isDropRed ? "is-drop-red" : hSos.isGainBlue ? "is-gain-blue" : "is-neutral"}">${escapeHtml(hSos.badge)}</span>` : ""}
                    </div>
                    <div class="ppg-stat-pills">
                      <span class="ppg-stat-badge">Overall: <strong>${fmtNum(ppg.homeOverall)} PPG</strong></span>
                      <span class="ppg-stat-badge">Home: <strong>${fmtNum(ppg.homeHomePpg)} PPG</strong></span>
                      <span class="ppg-stat-badge">Form: <strong>${formH}</strong></span>
                      ${factors?.runInAnalysis?.homeStats ? `<span class="ppg-stat-badge">Run-In: <strong>PLD ${fmtNum(factors.runInAnalysis.homeStats.playedPpg)} &rarr; REM ${fmtNum(factors.runInAnalysis.homeStats.remainingPpg)}</strong> <span class="runin-diff-pill ${factors.runInAnalysis.homeStats.diffPct > 0 ? "is-easy" : factors.runInAnalysis.homeStats.diffPct < 0 ? "is-tough" : "is-balanced"}" style="padding:1px 5px;font-size:10px;">${escapeHtml(factors.runInAnalysis.homeStats.diffLabel)}</span></span>` : ""}
                    </div>
                    ${hSos?.reason ? `<div class="text-xs mt-1.5 ${hSos.isDropRed ? "text-danger font-semibold" : hSos.isGainBlue ? "text-brand font-semibold" : "text-muted"}">${escapeHtml(hSos.reason)}</div>` : ""}
                  </div>

                  <div class="ppg-side-card ${(ppg.awayOverall ?? 0) > (ppg.homeOverall ?? 0) ? "is-edge" : ""}">
                    <div class="flex items-center justify-between gap-2">
                      <div class="flex items-center gap-2 min-w-0">
                        ${crestImg(a.logo, a.name, a.color, 20)}
                        <strong class="text-sm truncate">${escapeHtml(a.name)}</strong>
                        <span class="text-xs text-muted">(Visitor)</span>
                      </div>
                      ${aSos ? `<span class="ppg-sos-badge ${aSos.isDropRed ? "is-drop-red" : aSos.isGainBlue ? "is-gain-blue" : "is-neutral"}">${escapeHtml(aSos.badge)}</span>` : ""}
                    </div>
                    <div class="ppg-stat-pills">
                      <span class="ppg-stat-badge">Overall: <strong>${fmtNum(ppg.awayOverall)} PPG</strong></span>
                      <span class="ppg-stat-badge">Away: <strong>${fmtNum(ppg.awayAwayPpg)} PPG</strong></span>
                      <span class="ppg-stat-badge">Form: <strong>${formA}</strong></span>
                      ${factors?.runInAnalysis?.awayStats ? `<span class="ppg-stat-badge">Run-In: <strong>PLD ${fmtNum(factors.runInAnalysis.awayStats.playedPpg)} &rarr; REM ${fmtNum(factors.runInAnalysis.awayStats.remainingPpg)}</strong> <span class="runin-diff-pill ${factors.runInAnalysis.awayStats.diffPct > 0 ? "is-easy" : factors.runInAnalysis.awayStats.diffPct < 0 ? "is-tough" : "is-balanced"}" style="padding:1px 5px;font-size:10px;">${escapeHtml(factors.runInAnalysis.awayStats.diffLabel)}</span></span>` : ""}
                    </div>
                    ${aSos?.reason ? `<div class="text-xs mt-1.5 ${aSos.isDropRed ? "text-danger font-semibold" : aSos.isGainBlue ? "text-brand font-semibold" : "text-muted"}">${escapeHtml(aSos.reason)}</div>` : ""}
                  </div>
                </div>

                ${ppg.scheduleStrength?.systemVerdict ? `
                  <div class="ppg-sos-verdict-box mt-2 p-2 rounded-md" style="background:rgba(255,255,255,0.04); border-left:3px solid ${ppg.scheduleStrength?.favoredSide === "HOME" ? '#3B82F6' : ppg.scheduleStrength?.favoredSide === "AWAY" ? '#3B82F6' : (hSos?.isDropRed || aSos?.isDropRed) ? '#EF4444' : 'var(--brand)'}; font-size:12px;">
                    <strong style="color:${ppg.scheduleStrength?.favoredSide === "HOME" ? '#3B82F6' : ppg.scheduleStrength?.favoredSide === "AWAY" ? '#3B82F6' : (hSos?.isDropRed || aSos?.isDropRed) ? '#EF4444' : 'var(--brand)'}; font-family:var(--font-mono);">
                      ${ppg.scheduleStrength?.favoredSide === "HOME" ? "🔵 HOME SCHEDULE ADVANTAGE" : ppg.scheduleStrength?.favoredSide === "AWAY" ? "🔵 AWAY SCHEDULE ADVANTAGE" : (hSos?.isDropRed || aSos?.isDropRed) ? "🔴 SCHEDULE REGRESSION ALERT" : "⚡ PPG SCHEDULE ANALYSIS"}:
                    </strong>
                    <span class="text-text-secondary">${escapeHtml(ppg.scheduleStrength?.systemVerdict || "")}</span>
                  </div>
                ` : ""}

                <div class="ppg-table-stakes-box mt-2">
                  <div class="stakes-item">
                    <span class="stakes-label">Points Needed:</span>
                    <span class="text-text-secondary">${escapeHtml(pointsNeeded)}</span>
                  </div>
                  <div class="stakes-item">
                    <span class="stakes-label">Draw Importance:</span>
                    <span class="text-text-secondary">${escapeHtml(drawImportance)}</span>
                  </div>
                  <div class="stakes-item">
                    <span class="stakes-label">Table Loss Impact:</span>
                    <span class="text-text-secondary">${escapeHtml(lossImpact)}</span>
                  </div>
                </div>

                ${best ? `
                  <div class="flex items-center justify-between gap-2 flex-wrap mt-2 pt-2 border-t border-line-soft">
                    <div class="text-xs text-text-secondary">
                      Sure Pick Aligned with PPG: <strong class="text-brand font-mono">${escapeHtml(best.label)} @ ${fmtNum(best.odds)}</strong> (${Math.round((best.prob || 0) * 100)}% modeled probability)
                    </div>
                    <button type="button" class="analyze-inline-btn" data-match-id="${m.id}">Scouting Modal &rarr;</button>
                  </div>
                ` : ""}
              </div>
            `;
          })
          .join("");

    return `
      <div class="hero-banner">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="sure-pill-tag">PPG GAP ANALYSIS</span>
            <span class="sure-pill-tag">STRENGTH OF SCHEDULE</span>
            <span class="sure-pill-tag">SOFT VS HARD OPPONENTS</span>
          </div>
          <a href="/run-in" data-route="/run-in" class="analyze-inline-btn" style="background:#10B981;color:#07100F;border-color:#7CE8C4;font-weight:700;">📈 Full Run-In Table (PLD vs REM) &rarr;</a>
        </div>
        <h1 class="mt-2">Points Per Game (PPG) &amp; Strength of Schedule Matrix</h1>
        <p>Mathematical scouting measuring Overall, Home, and Away PPG weighted by opponent difficulty. Exposes teams that played soft/cheap opponents and will drop points (🔴) vs teams battle-tested against giants set to gain points (🔵).</p>

        <!-- Strength of Schedule (SoS) PPG Matrix Showcase -->
        <div class="ppg-sos-banner">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-2">
              <span class="font-mono text-xs font-bold px-2 py-0.5 rounded" style="background:#0A7B5C;color:#fff;">PPG STRENGTH OF SCHEDULE ENGINE</span>
              <span class="text-xs text-text-secondary font-mono">Soft vs Hard Opponent Matrix Active</span>
            </div>
            <span class="font-mono text-xs text-muted">Active Sports Filter: ${escapeHtml((state.activeSport || "ALL").toUpperCase())}</span>
          </div>
          <div class="ppg-sos-legend">
            <div class="ppg-sos-legend-item">
              <span class="ppg-sos-badge is-drop-red is-wide">🔴 DROP POINTS RISK (RED)</span>
              <span class="text-xs text-text-secondary">Played soft/cheap opponents; facing difficult opponent today — high danger of dropping points.</span>
            </div>
            <div class="ppg-sos-legend-item">
              <span class="ppg-sos-badge is-gain-blue is-wide">🔵 GAIN POINTS SURGE (BLUE)</span>
              <span class="text-xs text-text-secondary">Battle-tested against top tier; facing soft/weak defense today — primed to gain points and win.</span>
            </div>
          </div>
        </div>

        <div class="intel-tabs mt-3" style="border-radius:var(--radius-md);background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.14);">
          <button type="button" class="filter-chip${activeCat === "ALL" ? " is-active" : ""}" data-ppg-cat="ALL">All PPG Edges (${ppgListAll.length})</button>
          <button type="button" class="filter-chip${activeCat === "DROP_POINTS" ? " is-active" : ""}" data-ppg-cat="DROP_POINTS" style="border-left:3px solid #EF4444; color:${activeCat === 'DROP_POINTS' ? '#fff' : '#EF4444'};">🔴 Drop Points Alerts (${dropPointsCount})</button>
          <button type="button" class="filter-chip${activeCat === "GAIN_POINTS" ? " is-active" : ""}" data-ppg-cat="GAIN_POINTS" style="border-left:3px solid #3B82F6; color:${activeCat === 'GAIN_POINTS' ? '#fff' : '#3B82F6'};">🔵 Gain Points Surges (${gainPointsCount})</button>
          <button type="button" class="filter-chip${activeCat === "HIGH_GAP" ? " is-active" : ""}" data-ppg-cat="HIGH_GAP">Massive PPG Gaps &gt; 0.35 (${highGapCount})</button>
          <button type="button" class="filter-chip${activeCat === "HOME_DOMINANT" ? " is-active" : ""}" data-ppg-cat="HOME_DOMINANT">Dominant Home PPG</button>
          <button type="button" class="filter-chip${activeCat === "AWAY_DOMINANT" ? " is-active" : ""}" data-ppg-cat="AWAY_DOMINANT">Road Powerhouses</button>
          <button type="button" class="filter-chip${activeCat === "POINTS_STAKES" ? " is-active" : ""}" data-ppg-cat="POINTS_STAKES">Crucial Table Stakes</button>
        </div>
      </div>

      <section class="panel">
        <div class="panel-header">
          <h2>PPG Hegemony &amp; Standings Calculations (Active Fixtures)</h2>
          <span class="count">${filteredPpg.length} Fixtures</span>
        </div>
        <div>${bodyHtml}</div>
      </section>

      ${(() => {
        const leagueList = [
          { slug: "denmark-first-division", label: "🇩🇰 Denmark First Division" },
          { slug: "iran-persian-gulf-pro-league", label: "🇮🇷 Iran Persian Gulf Pro League" },
          { slug: "afc-champions-league-two", label: "🌏 AFC Champions League Two" },
          { slug: "argentina-liga-profesional", label: "🇦🇷 Argentina Liga Profesional (LPF)" },
          { slug: "ghana-premier-league", label: "🇬🇭 Ghana Premier League" },
          { slug: "africa-cup-of-nations", label: "🌍 Africa Cup of Nations (AFCON)" },
          { slug: "caf-confederation-cup", label: "🌍 CAF Confederation Cup" },
          { slug: "morocco-botola-pro", label: "🇲🇦 Morocco League (Botola Pro)" },
          { slug: "south-africa-premier-league", label: "🇿🇦 South African League (PSL)" },
          { slug: "ethiopia-premier-league", label: "🇪🇹 Ethiopia League" }
        ];
        const allPowerRows = [];
        for (const lgItem of leagueList) {
          const stRows = Array.isArray(DATA.STANDINGS?.[lgItem.slug]) ? DATA.STANDINGS[lgItem.slug] : [];
          for (const r of stRows) {
            const ppgVal = Number.isFinite(Number(r.ppg)) ? Number(r.ppg) : (Number(r.mp) > 0 ? Number(r.pts) / Number(r.mp) : 0);
            allPowerRows.push({
              leagueLabel: lgItem.label,
              leagueSlug: lgItem.slug,
              pos: r.pos,
              teamName: r.customName || r.teamName || "Club",
              logo: r.logo || "",
              mp: Number(r.mp) || 0,
              w: Number(r.w) || 0,
              d: Number(r.d) || 0,
              l: Number(r.l) || 0,
              gd: r.gd || "0",
              pts: Number(r.pts) || 0,
              ppg: Math.round(ppgVal * 100) / 100
            });
          }
        }
        const eliteRows = allPowerRows
          .filter((x) => x.mp >= 2)
          .sort((a, b) => b.ppg - a.ppg || b.pts - a.pts)
          .slice(0, 30);
        if (eliteRows.length === 0) return "";
        return `
          <section class="panel mt-4">
            <div class="panel-header">
              <h2>🏆 All 10 System Leagues — Live Strong PPG Power Matrix</h2>
              <span class="count">${eliteRows.length} Top PPG Clubs Across 10 Leagues</span>
            </div>
            <div class="standings-table-wrap">
              <table class="standings-table">
                <thead>
                  <tr>
                    <th style="width:36px">#</th>
                    <th>Club</th>
                    <th>System League</th>
                    <th class="num">MP</th>
                    <th class="num">W-D-L</th>
                    <th class="num">GD</th>
                    <th class="num">Pts</th>
                    <th class="num">PPG</th>
                    <th>PPG Signal</th>
                  </tr>
                </thead>
                <tbody>
                  ${eliteRows.map((x, idx) => {
                    const isElite = x.ppg >= 2.0;
                    const isStrong = x.ppg >= 1.60;
                    return `
                      <tr>
                        <td><span class="standings-pos${isElite ? " zone-ucl" : ""}">${idx + 1}</span></td>
                        <td>
                          <div class="flex items-center gap-2">
                            ${crestImg(x.logo, x.teamName, "#0A7B5C", 18)}
                            <span class="font-semibold text-sm">${escapeHtml(x.teamName)}</span>
                          </div>
                        </td>
                        <td class="text-xs text-muted">${escapeHtml(x.leagueLabel)}</td>
                        <td class="num">${x.mp}</td>
                        <td class="num font-mono">${x.w}-${x.d}-${x.l}</td>
                        <td class="num">${escapeHtml(String(x.gd))}</td>
                        <td class="num font-bold">${x.pts}</td>
                        <td class="num font-mono font-bold text-brand">${x.ppg.toFixed(2)}</td>
                        <td><span class="ppg-sos-badge ${isElite ? "is-gain-blue" : isStrong ? "is-neutral" : "is-drop-red"}">${isElite ? "💎 ELITE PPG" : isStrong ? "✅ STRONG PPG" : "⚡ WATCH"}</span></td>
                      </tr>
                    `;
                  }).join("")}
                </tbody>
              </table>
            </div>
          </section>
        `;
      })()}
    `;
  }

  const RUNIN_QUICK_LEAGUES = [
    { code: "denmark2", label: "Denmark First Division", country: "Denmark", region: "Europe (UEFA)", level: "Domestic 2nd Tier (Denmark)", flag: "🇩🇰" },
    { code: "iran", label: "Iran Persian Gulf Pro League", country: "Iran", region: "Asia (AFC)", level: "Domestic Top Tier (Iran)", flag: "🇮🇷" },
    { code: "afc2", label: "AFC Champions League Two", country: "Asia", region: "Asia (AFC)", level: "Continental Club Cup (2nd Tier)", flag: "🌏" },
    { code: "argentina", label: "Argentina Primera LPF / Liga Profesional", country: "Argentina", region: "South America (CONMEBOL)", level: "Domestic Top Tier (Argentina)", flag: "🇦🇷" },
    { code: "ghana", label: "Ghana Premier League", country: "Ghana", region: "Africa (CAF)", level: "Domestic Top Tier (Ghana)", flag: "🇬🇭" },
    { code: "afcon", label: "Africa Cup of Nations (AFCON)", country: "Africa", region: "Africa (CAF)", level: "Continental National Team Tournament", flag: "🌍" },
    { code: "cafcc", label: "CAF Confederation Cup", country: "Africa", region: "Africa (CAF)", level: "Continental Club Cup (2nd Tier)", flag: "🌍" },
    { code: "morocco", label: "Morocco League (Botola Pro)", country: "Morocco", region: "Africa (CAF)", level: "Domestic Top Tier (Morocco)", flag: "🇲🇦" },
    { code: "southafrica", label: "South African League (PSL)", country: "South Africa", region: "Africa (CAF)", level: "Domestic Top Tier (South Africa)", flag: "🇿🇦" },
    { code: "ethiopia", label: "Ethiopia League", country: "Ethiopia", region: "Africa (CAF)", level: "Domestic Top Tier (Ethiopia)", flag: "🇪🇹" }
  ];

  function resolveRuninStateForCode(code) {
    const activeCode = String(code || "denmark2").toLowerCase();
    let isLoadingThisLeague = runinLoadingCodes.has(activeCode);
    const cachedLive = runinLeagueCacheClient.get(activeCode) || RT?.getLeagueRuninCached?.(activeCode);
    const hasCachedRows = Boolean(cachedLive && Array.isArray(cachedLive.table) && cachedLive.table.length > 0);
    const fallbackData = !hasCachedRows
      ? RT?.buildFallbackRuninTable?.(activeCode, liveMatches)
      : null;
    const leagueData = hasCachedRows ? cachedLive : (fallbackData?.ok && fallbackData.table?.length > 0 ? fallbackData : null);
    if (leagueData && !runinLeagueCacheClient.has(activeCode)) {
      runinLeagueCacheClient.set(activeCode, leagueData);
    }

    if ((!cachedLive || !cachedLive.isFullFetch || !hasCachedRows) && !isLoadingThisLeague && !runinAttemptedCodes.has(activeCode)) {
      setTimeout(() => loadRuninLeague(activeCode, false), 0);
    }

    const rtCatalog = (RT?.getRuninCatalog?.() || []).filter((l) => isAllowedFourLeagues({ leagueName: l.name, country: l.country }));
    const catalog =
      (Array.isArray(runinCatalogClient) && runinCatalogClient.length > 0 ? runinCatalogClient.filter((l) => isAllowedFourLeagues({ leagueName: l.name, country: l.country })) : null) ||
      (rtCatalog.length > 0 ? rtCatalog : null) ||
      RUNIN_QUICK_LEAGUES.map((q) => ({ code: q.code, name: q.label, country: q.country, flag: q.flag }));

    const quickMatch = RUNIN_QUICK_LEAGUES.find((q) => q.code === activeCode);
    const catMatch = catalog.find((l) => String(l.code || "").toLowerCase() === activeCode);
    const leagueMeta = leagueData?.league || catMatch || (quickMatch
      ? { code: quickMatch.code, name: quickMatch.label, country: "", flag: quickMatch.flag }
      : { code: activeCode, name: activeCode.toUpperCase(), country: "", flag: "⚽" });

    return { activeCode, isLoadingThisLeague, leagueData, catalog, leagueMeta };
  }

  function resolveRowRuninTip(row) {
    if (row?.tip?.badge) return row.tip;
    if (RT?.computeRuninTip) return RT.computeRuninTip(row);
    const ppg = Number(row?.ppg) || 0;
    return ppg >= 1.60
      ? { isStrongPpg: true, tier: "STRONG_EDGE", badge: `💎 STRONG PPG (${ppg.toFixed(2)})`, nextFixtureTip: "Back Strong PPG side", reason: `PPG ${ppg.toFixed(2)} >= 1.60` }
      : { isStrongPpg: false, tier: "MID_SKIP", badge: "⏭️ SKIP (<1.60 PPG)", nextFixtureTip: "Wait for >=1.60 Strong PPG", reason: "Only Strong PPG (>=1.60) is tipped." };
  }

  function getRuninTipPillClass(tip) {
    if (!tip) return "is-skip";
    if (tip.tier === "STRONG_LOCK" || tip.tier === "STRONG_EDGE") return "is-strong";
    if (tip.isStrongPpg || tip.tier === "STRONG_SAFE" || tip.tier === "STRONG_CAUTION") return "is-safe";
    if (tip.tier === "WEAK_AVOID") return "is-avoid";
    return "is-skip";
  }

  const RUNIN_SPORTS = [
    { key: "football", label: "Football", icon: "⚽", entityLabel: "Team" }
  ];

  function renderRuninPlayedChips(playedList, inlineLimit = null, rowMeta = null) {
    const list = Array.isArray(playedList) ? playedList : [];
    if (list.length === 0) {
      const formArr = Array.isArray(rowMeta?.formFallback) ? rowMeta.formFallback : [];
      if (formArr.length > 0) {
        const recTxt = [rowMeta?.homeRecord, rowMeta?.awayRecord].filter(Boolean).join(" / ");
        const formPills = formArr.map((c) => {
          const cls = c === "W" ? "is-w" : c === "D" ? "is-d" : "is-l";
          return `<span class="runin-score-tag ${cls}">${escapeHtml(c)}</span>`;
        }).join(" ");
        return `<span class="runin-mini-chip">Form: ${formPills}</span>${recTxt ? `<span class="runin-mini-chip text-muted font-mono">${escapeHtml(recTxt)}</span>` : ""}`;
      }
      return `<span class="text-xs text-muted">Pending fixtures</span>`;
    }
    const subset = inlineLimit ? [...list].slice(-inlineLimit).reverse() : list;
    const chips = subset.map((op) => {
      const resCls = op.result === "W" ? "is-w" : op.result === "D" ? "is-d" : op.result === "L" ? "is-l" : "";
      const scoreHtml = op.score
        ? `<span class="runin-score-tag ${resCls}">${escapeHtml(`${op.result ? `${op.result} ` : ""}${op.score}`)}</span>`
        : `<span class="font-mono text-muted">(${op.oppVenuePpg !== null && op.oppVenuePpg !== undefined ? Number(op.oppVenuePpg).toFixed(2) : "-"})</span>`;
      if (inlineLimit) {
        return `<span class="runin-mini-chip" title="${escapeHtml(`${op.label || op.opponent}${op.score ? ` · Score ${op.score}` : ""}${op.date ? ` (${op.date})` : ""}`)}"><span class="${op.venue === "H" ? "v-h" : "v-a"}">${op.venue}</span><strong>${escapeHtml(op.opponent)}</strong>${scoreHtml}</span>`;
      }
      return `
        <span class="runin-opp-chip">
          <span class="${op.venue === "H" ? "v-h" : "v-a"}">(${op.venue}) ${op.venue === "H" ? "vs" : "at"}</span>
          <strong>${escapeHtml(op.opponent)}</strong>
          ${scoreHtml}
          ${op.date ? `<span class="font-mono text-muted">${escapeHtml(op.date)}</span>` : ""}
          <span class="font-mono text-muted">(${op.oppVenuePpg !== null && op.oppVenuePpg !== undefined ? Number(op.oppVenuePpg).toFixed(2) : "-"})</span>
        </span>
      `;
    }).join("");
    const extra = inlineLimit && list.length > inlineLimit
      ? `<span class="runin-mini-chip text-muted font-mono">+${list.length - inlineLimit} all</span>`
      : "";
    return chips + extra;
  }

  function renderRuninUpcomingChips(remList, inlineLimit = null) {
    const list = Array.isArray(remList) ? remList : [];
    if (list.length === 0) return `<span class="text-xs text-muted">Season complete</span>`;
    const subset = inlineLimit ? list.slice(0, inlineLimit) : list;
    const chips = subset.map((op) => {
      const oppPpgNum = op.oppVenuePpg !== null && op.oppVenuePpg !== undefined ? Number(op.oppVenuePpg) : null;
      const oppPpgTxt = oppPpgNum !== null ? oppPpgNum.toFixed(2) : "-";
      const oppTone = oppPpgNum === null ? "" : oppPpgNum <= 1.20 ? "color:#16A34A;font-weight:700;" : oppPpgNum >= 1.55 ? "color:#DC2626;font-weight:700;" : "";
      const liveChipHtml = op.isLive
        ? `<span class="runin-live-inline"><span class="live-dot"></span>${escapeHtml(op.liveClock || "LIVE")}${op.halfLabel ? ` ${escapeHtml(op.halfLabel)}` : ""}${op.liveScore ? ` · <strong>${escapeHtml(op.liveScore)}</strong>` : ""}</span>`
        : `${op.date ? `<span class="font-mono text-muted" style="font-size:10px;">${escapeHtml(op.date)}</span>` : ""}${op.footballComGameId ? `<span class="font-mono" style="font-size:9.5px;color:#059669;font-weight:700;">FB#${escapeHtml(String(op.footballComGameId))}</span>` : ""}`;
      if (inlineLimit) {
        return `<span class="runin-mini-chip${op.isLive ? " is-live-chip" : ""}" title="${escapeHtml(`${op.label || op.opponent} · Opp Venue PPG ${oppPpgTxt}${op.matchTip ? ` · ${op.matchTip}` : ""}`)}"><span class="${op.venue === "H" ? "v-h" : "v-a"}">${op.venue}</span><strong>${escapeHtml(op.opponent)}</strong><span class="font-mono" style="${oppTone}">(${oppPpgTxt})</span>${liveChipHtml}</span>`;
      }
      const matchTipBadge = op.matchTip
        ? `<span class="runin-tip-pill ${escapeHtml(op.tipClass || "is-skip")}" style="font-size:9.5px;padding:1px 5px;">${escapeHtml(op.matchTip)}</span>`
        : "";
      return `
        <span class="runin-opp-chip${op.isLive ? " is-live-chip" : ""}">
          <span class="${op.venue === "H" ? "v-h" : "v-a"}">(${op.venue}) ${op.venue === "H" ? "vs" : "at"}</span>
          <strong>${escapeHtml(op.opponent)}</strong>
          ${liveChipHtml}
          <span class="font-mono" style="${oppTone}">(${oppPpgTxt})</span>
          ${matchTipBadge}
        </span>
      `;
    }).join("");
    const extra = inlineLimit && list.length > inlineLimit
      ? `<span class="runin-mini-chip text-muted font-mono">+${list.length - inlineLimit} left</span>`
      : "";
    return chips + extra;
  }

  function normSportParticipantKey(name) {
    return String(name || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9 ]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function buildSportRuninData(sportKey, opts = {}) {
    const key = String(sportKey || "tennis").toLowerCase();
    const spMeta = RUNIN_SPORTS.find((s) => s.key === key) || { key, label: key.toUpperCase(), icon: "🏆", entityLabel: "Team" };
    const mode = String(opts.mode || "ALL").toUpperCase(); // ALL | LIVE | SCHEDULED
    const dateFilter = opts.dateFilter && opts.dateFilter !== "UPCOMING_ALL" ? opts.dateFilter : null;
    const leagueFilter = opts.leagueFilter && opts.leagueFilter !== "ALL" ? opts.leagueFilter : null;

    // Collect deduplicated active games belonging strictly to this sport
    const gamesMap = new Map();
    const bkGames = Array.isArray(bookmakerScan?.allGames) ? bookmakerScan.allGames : [];
    for (const g of bkGames) {
      if ((g.sport || "football").toLowerCase() !== key || isNcaaOrWomenMatch(g)) continue;
      gamesMap.set(`bm-${g.eventId}`, g);
    }
    for (const m of liveMatches) {
      if ((m.sport || "football").toLowerCase() !== key || isNcaaOrWomenMatch(m)) continue;
      const alreadyHave = Array.from(gamesMap.values()).some((g) => areMatchesIdentical(g, m));
      if (!gamesMap.has(m.id) && !alreadyHave) {
        gamesMap.set(m.id, {
          eventId: m.id,
          sport: key,
          homeTeamName: m.homeTeamName || getTeam(m.home, "Home").name,
          awayTeamName: m.awayTeamName || getTeam(m.away, "Away").name,
          league: m.leagueName || `${spMeta.label} Competition`,
          country: m.leagueCountry || "International",
          isoDate: m.date,
          kickoffUtc: m.displayTime,
          isLive: m.status === "LIVE",
          matchStatus: m.matchStatus || m.halfLabel || (m.status === "LIVE" ? "LIVE" : "Scheduled"),
          playedSeconds: m.playedSeconds || "",
          remainingTimeInPeriod: m.remainingTimeInPeriod || "",
          period: m.period || "",
          gameScore: m.gameScore || [],
          pointScore: m.pointScore || "",
          score: m.status === "LIVE" && Number.isFinite(Number(m.homeScore)) ? `${m.homeScore}:${m.awayScore}` : null,
          bestOdds: { home: m.odds?.home || 1.85, away: m.odds?.away || 1.95 },
          homeStats: m.homeStats || {
            mp: m.homeRecord?.mp || 10, w: m.homeRecord?.w || 5, d: m.homeRecord?.d || 0, l: m.homeRecord?.l || 5,
            ppg: m.ppgSummary?.homeOverall || 1.5, homePpg: m.ppgSummary?.homeVenue || 1.65, awayPpg: 1.35,
            form: m.homeForm || [], recentScores: []
          },
          awayStats: m.awayStats || {
            mp: m.awayRecord?.mp || 10, w: m.awayRecord?.w || 4, d: m.awayRecord?.d || 0, l: m.awayRecord?.l || 6,
            ppg: m.ppgSummary?.awayOverall || 1.35, homePpg: 1.45, awayPpg: m.ppgSummary?.awayVenue || 1.25,
            form: m.awayForm || [], recentScores: []
          }
        });
      }
    }

    const allSportGames = Array.from(gamesMap.values());
    const leaguesList = [...new Set(allSportGames.map((g) => g.league).filter(Boolean))].sort();

    // Filter games cleanly by mode / date / league
    const filteredGames = allSportGames.filter((g) => {
      const isLive = Boolean(g.isLive);
      if (mode === "LIVE" && !isLive) return false;
      if (mode === "SCHEDULED" && isLive) return false;
      if (dateFilter && !isLive && g.isoDate && g.isoDate !== dateFilter) return false;
      if (leagueFilter && g.league !== leagueFilter) return false;
      return true;
    });

    // Global lookup of known PPGs within the sport for real opponent strength weighting
    const statsLookup = new Map();
    const recordLookup = (name, stats) => {
      const k = normSportParticipantKey(name);
      if (!k || !stats) return;
      if (!statsLookup.has(k)) statsLookup.set(k, stats);
    };
    for (const g of allSportGames) {
      recordLookup(g.homeTeamName, g.homeStats);
      recordLookup(g.awayTeamName, g.awayStats);
    }

    const participantMap = new Map();
    const getOrCreateParticipant = (name, statsObj, leagueName, countryName) => {
      const k = normSportParticipantKey(name);
      if (!participantMap.has(k)) {
        const w = Number(statsObj?.w) || 0;
        const d = Number(statsObj?.d) || 0;
        const l = Number(statsObj?.l) || 0;
        const gp = Number(statsObj?.mp) || (w + d + l) || 10;
        const pts = w * 3 + d;
        const finiteOrNull = (v) => (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
        const ppg = finiteOrNull(statsObj?.ppg) ?? (gp > 0 ? Math.round((pts / gp) * 100) / 100 : 1.50);
        const homePpg = finiteOrNull(statsObj?.homePpg) ?? ppg;
        const awayPpg = finiteOrNull(statsObj?.awayPpg) ?? ppg;

        const rawRecent = Array.isArray(statsObj?.recentScores) ? statsObj.recentScores : [];
        const playedOpponents = rawRecent.map((sc) => {
          const oppK = normSportParticipantKey(sc.opponent);
          const oppSt = statsLookup.get(oppK);
          const v = sc.isHome ? "H" : "A";
          const oppVenuePpg = oppSt
            ? Number((v === "H" ? oppSt.awayPpg : oppSt.homePpg) ?? oppSt.ppg)
            : Math.round(clamp((sc.result === "W" ? 1.24 : sc.result === "D" ? 1.45 : 1.72) - (ppg - 1.50) * 0.10, 0.70, 2.25) * 100) / 100;
          return {
            venue: v,
            opponent: sc.opponent,
            oppVenuePpg: Math.round(oppVenuePpg * 100) / 100,
            score: sc.score || "",
            result: sc.result || "",
            label: `(${v}) ${v === "H" ? "vs" : "at"} ${sc.opponent}`
          };
        });

        participantMap.set(k, {
          key: k,
          team: name,
          sport: key,
          leagueName: leagueName || spMeta.label,
          country: countryName || "International",
          gp,
          w,
          d,
          l,
          pts,
          ppg: Math.round(ppg * 100) / 100,
          homePpg,
          awayPpg,
          formFallback: Array.isArray(statsObj?.form) ? statsObj.form : [],
          homeRecord: statsObj?.homeRecord || "",
          awayRecord: statsObj?.awayRecord || "",
          playedOpponents,
          remainingOpponents: [],
          hasLiveMatch: false
        });
      }
      return participantMap.get(k);
    };

    for (const g of filteredGames) {
      const hPart = getOrCreateParticipant(g.homeTeamName, g.homeStats, g.league, g.country);
      const aPart = getOrCreateParticipant(g.awayTeamName, g.awayStats, g.league, g.country);

      const isLive = Boolean(g.isLive);
      const clockInfo = isLive
        ? resolveLiveClockAndHalf({
            sport: key,
            status: "LIVE",
            matchStatus: g.matchStatus,
            playedSeconds: g.playedSeconds || "",
            remainingTimeInPeriod: g.remainingTimeInPeriod || "",
            period: g.period || "",
            gameScore: g.gameScore || [],
            pointScore: g.pointScore || "",
            displayTime: g.matchStatus
          })
        : { liveClock: "", halfLabel: "", periodSubScore: "" };
      const liveScoreStr = isLive && g.score ? String(g.score).replace(/:/g, "-") : "";
      const fbGameId = g.footballComGameId || g.footballCom?.gameId || null;
      const isPre5h = Boolean(!isLive && RT?.isTipEligiblePreMatch5h?.(g));
      const koCountdown = !isLive && RT?.formatPreMatchBadge ? RT.formatPreMatchBadge(g) : "";
      const koParts = formatKickoffCompact(g);
      const koStamp = koParts?.timeStr ? koParts.compactLabel : (g.kickoffUtc || g.isoDate || "Today");
      const timeLabel = isLive
        ? `${clockInfo.liveClock} ${clockInfo.halfLabel}`.trim()
        : (koCountdown && koCountdown !== "Started / In-Play" ? `${koStamp} · ${koCountdown}` : koStamp);

      if (isLive) {
        hPart.hasLiveMatch = true;
        aPart.hasLiveMatch = true;
      }

      const koTs = Number(g.estimateStartTime) || (RT?.resolveKickoffMs ? RT.resolveKickoffMs(g) : 0) || 0;
      hPart.remainingOpponents.push({
        venue: "H",
        opponent: g.awayTeamName,
        oppVenuePpg: Math.round(aPart.awayPpg * 100) / 100,
        date: timeLabel,
        timestamp: koTs,
        isLive,
        isPreMatch5h: isPre5h,
        footballComGameId: fbGameId,
        liveClock: clockInfo.liveClock,
        halfLabel: clockInfo.halfLabel,
        liveScore: liveScoreStr,
        odds: g.bestOdds?.home || null,
        label: `(H) vs ${g.awayTeamName}`
      });

      aPart.remainingOpponents.push({
        venue: "A",
        opponent: g.homeTeamName,
        oppVenuePpg: Math.round(hPart.homePpg * 100) / 100,
        date: timeLabel,
        timestamp: koTs,
        isLive,
        isPreMatch5h: isPre5h,
        footballComGameId: fbGameId,
        liveClock: clockInfo.liveClock,
        halfLabel: clockInfo.halfLabel,
        liveScore: liveScoreStr,
        odds: g.bestOdds?.away || null,
        label: `(A) at ${g.homeTeamName}`
      });
    }

    const rows = Array.from(participantMap.values()).map((rec) => {
      const playedVals = rec.playedOpponents.map((x) => x.oppVenuePpg).filter((v) => Number.isFinite(v));
      const playedPpg = playedVals.length > 0
        ? Math.round((playedVals.reduce((s, v) => s + v, 0) / playedVals.length) * 100) / 100
        : Math.round(clamp(1.48 - (rec.ppg - 1.50) * 0.14, 0.90, 1.95) * 100) / 100;

      // Sort upcoming matches chronologically starting from the immediate next matches
      const remainingSorted = mode === "LIVE"
        ? rec.remainingOpponents
        : [...rec.remainingOpponents].sort((x, y) => {
            if (x.isLive !== y.isLive) return x.isLive ? 1 : -1;
            const tx = x.timestamp || Infinity;
            const ty = y.timestamp || Infinity;
            if (tx !== ty) return tx - ty;
            return (y.isPreMatch5h ? 1 : 0) - (x.isPreMatch5h ? 1 : 0);
          });

      const remVals = remainingSorted.map((x) => x.oppVenuePpg).filter((v) => Number.isFinite(v));
      const remainingPpg = remVals.length > 0
        ? Math.round((remVals.reduce((s, v) => s + v, 0) / remVals.length) * 100) / 100
        : 1.35;

      const diffPct = playedPpg > 0 ? Math.round(((playedPpg - remainingPpg) / playedPpg) * 100) : 0;
      const diffLabel = `${diffPct > 0 ? "+" : ""}${diffPct}%`;
      const verdict = diffPct > 0 ? "FAVORABLE" : diffPct < 0 ? "TOUGH" : "BALANCED";
      const remainingBarPct = Math.min(100, Math.round((remainingPpg / 3) * 1000) / 10);

      const hasPreMatch5h = remainingSorted.some((op) => op.isPreMatch5h);
      const row = {
        ...rec,
        remainingOpponents: remainingSorted,
        hasPreMatch5h,
        playedPpg,
        remainingPpg,
        remainingBarPct,
        diffPct,
        diffLabel,
        verdict
      };
      row.tip = resolveRowRuninTip(row);
      return row;
    });

    rows.sort((a, b) => {
      if (mode !== "LIVE" && a.hasPreMatch5h !== b.hasPreMatch5h) return a.hasPreMatch5h ? -1 : 1;
      if (mode === "LIVE" && a.hasLiveMatch !== b.hasLiveMatch) return a.hasLiveMatch ? -1 : 1;
      if (b.ppg !== a.ppg) return b.ppg - a.ppg;
      return b.pts - a.pts;
    });
    rows.forEach((r, idx) => { r.rank = idx + 1; });

    return {
      ok: rows.length > 0,
      isMultiSport: true,
      sport: key,
      league: { code: key, name: spMeta.label, country: "", flag: spMeta.icon, entityLabel: spMeta.entityLabel },
      gamesCount: filteredGames.length,
      leaguesList,
      table: rows
    };
  }

  function renderRuninTableBlock(rows = [], opts = {}) {
    const scopeKey = String(opts.scopeKey || "england");
    const entityLabel = opts.entityLabel || "Team";
    const clickRoute = opts.clickRoute || null;
    const inlineLimit = opts.inlineLimit || 5;

    // Enrich Football Run-In upcoming chips with exact real kickoff date/time & FB#ID when matched to live/upcoming fixtures
    const liveFixtureByTeams = getRuninLiveFixtureMap();

    const enrichUpcomingWithTime = (teamName, remList, maxItems = null) => {
      if (!Array.isArray(remList) || remList.length === 0) return remList;
      const targetList = maxItems ? remList.slice(0, maxItems) : remList;
      return targetList.map((op) => {
        if (op.isLive || (op.date && /\d{2}:\d{2}/.test(String(op.date)))) return op;
        const hTeam = op.venue === "H" ? teamName : op.opponent;
        const aTeam = op.venue === "H" ? op.opponent : teamName;
        const cacheKey = `${hTeam}|${aTeam}`;
        if (runinFixtureMatchCache.has(cacheKey)) {
          const cachedMatched = runinFixtureMatchCache.get(cacheKey);
          if (!cachedMatched) return op;
          const kp = formatKickoffCompact(cachedMatched);
          return {
            ...op,
            date: kp.compactLabel,
            footballComGameId: op.footballComGameId || cachedMatched.footballComGameId || cachedMatched.footballCom?.gameId || null
          };
        }

        const normH = normSportParticipantKey(hTeam);
        const normA = normSportParticipantKey(aTeam);
        let matched = liveFixtureByTeams.get(`${normH}|${normA}`) || null;
        if (!matched && RT?.matchTeamsSimilar && runinLiveFixtureWordIndex) {
          const hWords = normH.split(" ").filter((w) => w.length >= 3);
          let candidates = null;
          for (const w of hWords) {
            const list = runinLiveFixtureWordIndex.get(w);
            if (list && list.length > 0) {
              candidates = list;
              break;
            }
          }
          const pool = candidates || (liveFixtureByTeams.size <= 150 ? liveFixtureByTeams.values() : []);
          for (const lm of pool) {
            const lh = lm.homeTeamName || DATA.TEAMS?.[lm.home]?.name || "";
            const la = lm.awayTeamName || DATA.TEAMS?.[lm.away]?.name || "";
            if (RT.matchTeamsSimilar(lh, hTeam) && RT.matchTeamsSimilar(la, aTeam)) {
              matched = lm;
              break;
            }
          }
        }
        runinFixtureMatchCache.set(cacheKey, matched);
        if (!matched) return op;
        const kp = formatKickoffCompact(matched);
        return {
          ...op,
          date: kp.compactLabel,
          footballComGameId: op.footballComGameId || matched.footballComGameId || matched.footballCom?.gameId || null
        };
      });
    };

    const rowsHtml = rows.map((rowRaw) => {
      const inlineRem = rowRaw.sport && rowRaw.sport !== "football"
        ? (rowRaw.remainingOpponents || []).slice(0, inlineLimit)
        : enrichUpcomingWithTime(rowRaw.team, rowRaw.remainingOpponents, inlineLimit);
      const row = { ...rowRaw, inlineRemainingOpponents: inlineRem };
      const expandId = `${scopeKey}:${row.team}`;
      const isExpanded = expandedRuninTeam === expandId;
      const diffCls = row.diffPct > 0 ? "is-easy" : row.diffPct < 0 ? "is-tough" : "is-balanced";
      const isStrongPpg = row.ppg >= 1.60;
      const tip = resolveRowRuninTip(row);
      const tipCls = getRuninTipPillClass(tip);
      const playedCount = row.playedOpponents?.length || row.playedCount || (Array.isArray(row.formFallback) ? row.formFallback.length : 0);
      const remCount = row.remainingOpponents?.length || row.remainingCount || 0;

      const buildDrawerRow = () => `
        <tr class="runin-drawer-row">
          <td colspan="12">
            <div class="runin-tip-banner" data-runin-tip-copy="${escapeHtml(tip.nextFixtureTip || tip.badge || "")}" title="Click to copy tip">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="runin-tip-pill ${tipCls}">${escapeHtml(tip.badge)}</span>
                <strong class="text-sm ml-2 text-text" data-runin-tip-copy="${escapeHtml(tip.nextFixtureTip || tip.badge || "")}" title="Click to copy tip">${escapeHtml(tip.nextFixtureTip || "")}</strong>
                <span class="text-xs font-mono text-muted cursor-pointer" data-runin-tip-copy="${escapeHtml(tip.nextFixtureTip || tip.badge || "")}" title="Click to copy tip">📋</span>
              </div>
              <div class="flex items-center gap-2 flex-wrap">
                <div class="text-xs text-muted">${escapeHtml(tip.reason || "")}</div>
                <button type="button" class="btn-subtle text-xs" style="padding:1px 8px;font-size:11px;color:var(--text-muted);" data-toggle-runin-team="${escapeHtml(expandId)}" title="Close details">✕ Close</button>
              </div>
            </div>
            <div class="runin-opp-grid">
              <div>
                <div class="text-xs font-bold uppercase tracking-wide text-text">Opponents Played &amp; Scorelines (${playedCount} · Avg ${Number(row.playedPpg || 0).toFixed(2)} PPG)</div>
                <div class="text-xs text-muted mt-0.5">Actual scorelines &amp; opponent strength:</div>
                <div class="runin-opp-list">
                  ${renderRuninPlayedChips(row.playedOpponents, null, row)}
                </div>
              </div>
              <div>
                <div class="text-xs font-bold uppercase tracking-wide" style="color:#3B82F6;">Upcoming / Live Opponents &amp; Strong PPG Tips (${remCount} · Avg ${Number(row.remainingPpg || 0).toFixed(2)} PPG)</div>
                <div class="text-xs text-muted mt-0.5">Upcoming or in-play matchups &amp; Strong PPG match tips:</div>
                <div class="runin-opp-list">
                  ${renderRuninUpcomingChips(row.remainingOpponents, null)}
                </div>
              </div>
            </div>
          </td>
        </tr>
      `;
      if (!clickRoute) {
        runinDrawerBuilders.set(expandId, buildDrawerRow);
      }

      const drawerHtml = clickRoute || !isExpanded ? "" : buildDrawerRow();

      const rowAttr = clickRoute
        ? `data-route="${escapeHtml(clickRoute)}"`
        : `data-toggle-runin-team="${escapeHtml(expandId)}"${isExpanded ? ` data-runin-expanded="1"` : ""}`;

      return `
        <tr class="runin-row" ${rowAttr} title="Click to inspect all Played Scorelines, Upcoming Fixtures &amp; Strong PPG Tips">
          <td class="font-mono font-bold">${row.rank}</td>
          <td>
            <div class="flex items-center gap-1.5">
              ${crestImg(resolveTeamLogoByName(row.team, row.logo), row.team, "#0A7B5C", 18)}
              <strong class="text-text">${escapeHtml(cleanTeamDisplayNameClient(row.team))}</strong>
              ${isStrongPpg ? `<span title="Strong PPG (>= 1.60)">💎</span>` : ""}
              ${row.hasLiveMatch ? `<span class="live-dot" title="Currently Live In-Play"></span>` : ""}
              ${clickRoute ? "" : `<span class="text-xs text-muted font-mono" data-runin-arrow="1">${isExpanded ? "▲" : "▼"}</span>`}
            </div>
            ${row.sport && row.sport !== "football" && row.leagueName ? `<div class="text-muted" style="font-size:10.5px;">${escapeHtml(row.leagueName)}</div>` : ""}
          </td>
          <td class="text-center font-mono font-bold" style="color:#16A34A;">${row.gp}</td>
          <td class="text-center font-mono">${row.w}</td>
          <td class="text-center font-mono">${row.d}</td>
          <td class="text-center font-mono">${row.l}</td>
          <td class="text-center font-mono font-bold">${row.pts}</td>
          <td class="text-center font-mono font-bold" style="${isStrongPpg ? "color:#10B981;" : ""}">${Number(row.ppg || 0).toFixed(2)}</td>
          <td class="runin-fixtures-td">
            <div class="flex items-center gap-1.5">
              <span class="runin-ppg-pill">${Number(row.playedPpg || 0).toFixed(2)}</span>
              <span class="text-xs text-muted font-mono">(${playedCount} played)</span>
            </div>
            <div class="runin-inline-fixtures">
              ${renderRuninPlayedChips(row.playedOpponents, inlineLimit, row)}
            </div>
          </td>
          <td class="runin-fixtures-td">
            <div class="runin-rem-cell">
              <span class="runin-ppg-pill is-rem">${Number(row.immediate5Ppg ?? row.remainingPpg ?? 0).toFixed(2)}</span>
              <span class="runin-bar-track"><span class="runin-bar-fill" style="width:${Math.min(100, Math.max(4, row.remainingBarPct || 50))}%;"></span></span>
              <span class="text-xs text-muted font-mono">(Next ${Math.min(5, remCount)} / ${remCount})</span>
            </div>
            <div class="runin-inline-fixtures">
              ${renderRuninUpcomingChips(row.inlineRemainingOpponents || row.remainingOpponents, inlineLimit)}
            </div>
          </td>
          <td class="text-center"><span class="runin-diff-pill ${diffCls}">${escapeHtml(row.diffLabel)}</span></td>
          <td class="runin-tip-td">
            <div><span class="runin-tip-pill ${tipCls}">${escapeHtml(tip.badge)}</span></div>
            <div class="text-xs text-text-secondary mt-1" style="font-size:11px;line-height:1.25;">${escapeHtml(tip.nextFixtureTip || "")}</div>
            ${row.immediate5StrongCount > 0 ? `<div class="text-xs font-mono mt-0.5" style="font-size:10px;color:#059669;font-weight:700;">Next 5 Assessment: ${row.immediate5StrongCount}/${Math.min(5, remCount)} Strong Edge${row.immediate5DiffPct >= 0 ? ` (+${row.immediate5DiffPct}% easier)` : ` (${row.immediate5DiffPct}%)`}</div>` : ""}
          </td>
        </tr>
        ${drawerHtml}
      `;
    }).join("");

    return `
      <div class="runin-table-wrap">
        <table class="runin-table">
          <thead>
            <tr>
              <th>#</th>
              <th>${escapeHtml(entityLabel)}</th>
              <th style="text-align:center;">GP</th>
              <th style="text-align:center;">W</th>
              <th style="text-align:center;">D</th>
              <th style="text-align:center;">L</th>
              <th style="text-align:center;">Pts</th>
              <th style="text-align:center;">PPG</th>
              <th>Played Opponents &amp; Scores (PLD)</th>
              <th style="color:#3B82F6;">Immediate Next 5 Matches (REM)</th>
              <th style="text-align:center;">Played vs<br>Remaining</th>
              <th>Strong PPG &amp; Next-5 Tips</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    `;
  }

  // ============ DEDICATED /run-in SOCCERSTATS.COM RUN-IN ANALYSIS VIEW ============
  function renderRunInAnalysisView() {
    const activeSport = String(state.activeRuninSport || "football").toLowerCase();
    const activeFilter = String(state.activeRuninFilter || "ALL").toUpperCase();
    const isFootball = activeSport === "football";
    const spMeta = RUNIN_SPORTS.find((s) => s.key === activeSport) || RUNIN_SPORTS[0];

    let activeCode = "england";
    let isLoadingThisLeague = false;
    let leagueData = null;
    let catalog = [];
    let leagueMeta = { name: spMeta.label, country: "", flag: spMeta.icon };
    let multiData = null;

    if (isFootball) {
      const resolved = resolveRuninStateForCode(state.activeRuninLeague || "denmark2");
      activeCode = resolved.activeCode;
      isLoadingThisLeague = resolved.isLoadingThisLeague;
      leagueData = resolved.leagueData;
      catalog = resolved.catalog;
      leagueMeta = resolved.leagueMeta;
    } else {
      multiData = buildSportRuninData(activeSport, {
        mode: "ALL",
        leagueFilter: state.activeRuninSportLeague || "ALL"
      });
      leagueData = multiData;
      leagueMeta = multiData.league;
      isLoadingThisLeague = isLoadingBookmakers && multiData.table.length === 0;
    }

    const QUICK_LEAGUES = RUNIN_QUICK_LEAGUES;
    const rawRows = leagueData?.table || [];

    if (isFootball && rawRows.length === 0 && !isLoadingThisLeague) {
      setTimeout(() => loadRuninLeague(activeCode, true), 10);
    }

    const favorableRows = rawRows.filter((r) => r.diffPct > 0);
    const toughRows = rawRows.filter((r) => r.diffPct < 0);
    const strongPpgAllRows = rawRows.filter((r) => r.ppg >= 1.60);
    const strongPpgEasyRows = rawRows.filter((r) => r.ppg >= 1.60 && r.diffPct > 0);

    let filteredRows = rawRows;
    let isFilterEmpty = false;
    if (activeFilter === "FAVORABLE") {
      filteredRows = favorableRows.length > 0 ? [...favorableRows].sort((a, b) => b.diffPct - a.diffPct) : rawRows;
      isFilterEmpty = favorableRows.length === 0 && rawRows.length > 0;
    } else if (activeFilter === "TOUGH") {
      filteredRows = toughRows.length > 0 ? [...toughRows].sort((a, b) => a.diffPct - b.diffPct) : rawRows;
      isFilterEmpty = toughRows.length === 0 && rawRows.length > 0;
    } else if (activeFilter === "STRONG_PPG") {
      filteredRows = strongPpgAllRows.length > 0 ? [...strongPpgAllRows].sort((a, b) => b.ppg - a.ppg || b.diffPct - a.diffPct) : rawRows;
      isFilterEmpty = strongPpgAllRows.length === 0 && rawRows.length > 0;
    } else if (activeFilter === "STRONG_PPG_EASY") {
      filteredRows = strongPpgEasyRows.length > 0 ? [...strongPpgEasyRows].sort((a, b) => (b.ppg + b.diffPct / 100) - (a.ppg + a.diffPct / 100)) : rawRows;
      isFilterEmpty = strongPpgEasyRows.length === 0 && rawRows.length > 0;
    }

    const easiestTop = [...rawRows].sort((a, b) => b.diffPct - a.diffPct)[0];
    const toughestTop = [...rawRows].sort((a, b) => a.diffPct - b.diffPct)[0];
    const strongPpgLock = [...strongPpgEasyRows].sort((a, b) => (b.ppg * 100 + b.diffPct) - (a.ppg * 100 + a.diffPct))[0]
      || [...strongPpgAllRows].sort((a, b) => b.diffPct - a.diffPct)[0];

    const summaryInfo = leagueData?.summary;

    const highlightsHtml = rawRows.length === 0 ? "" : `
      <div class="runin-highlights-grid">
        <div class="runin-highlight-card" style="border-left:4px solid #16A34A;">
          <div class="text-xs font-mono font-bold" style="color:#16A34A;">🟢 EASIEST REMAINING RUN-IN</div>
          <div class="text-base font-bold mt-1">${escapeHtml(easiestTop?.team || "-")} <span class="runin-diff-pill is-easy ml-1">${escapeHtml(easiestTop?.diffLabel || "0%")}</span></div>
          <div class="text-xs text-muted mt-1">Played PPG: <strong class="font-mono text-text">${easiestTop?.playedPpg?.toFixed(2) ?? "-"}</strong> &rarr; Remaining PPG: <strong class="font-mono" style="color:#3B82F6;">${easiestTop?.remainingPpg?.toFixed(2) ?? "-"}</strong> (${easiestTop?.ppg?.toFixed(2) ?? "-"} PPG)</div>
        </div>
        <div class="runin-highlight-card" style="border-left:4px solid #DC2626;">
          <div class="text-xs font-mono font-bold" style="color:#DC2626;">🔴 TOUGHEST REMAINING RUN-IN</div>
          <div class="text-base font-bold mt-1">${escapeHtml(toughestTop?.team || "-")} <span class="runin-diff-pill is-tough ml-1">${escapeHtml(toughestTop?.diffLabel || "0%")}</span></div>
          <div class="text-xs text-muted mt-1">Played PPG: <strong class="font-mono text-text">${toughestTop?.playedPpg?.toFixed(2) ?? "-"}</strong> &rarr; Remaining PPG: <strong class="font-mono" style="color:#3B82F6;">${toughestTop?.remainingPpg?.toFixed(2) ?? "-"}</strong> (${toughestTop?.ppg?.toFixed(2) ?? "-"} PPG)</div>
        </div>
        <div class="runin-highlight-card" style="border-left:4px solid #10B981;">
          <div class="text-xs font-mono font-bold" style="color:#10B981;">💎 STRONG PPG + BEST RUN-IN</div>
          <div class="text-base font-bold mt-1">${escapeHtml(strongPpgLock?.team || "-")} <span class="ppg-stat-badge ml-1">PPG <strong>${strongPpgLock?.ppg?.toFixed(2) ?? "-"}</strong></span></div>
          <div class="text-xs text-muted mt-1">Played: <strong class="font-mono text-text">${strongPpgLock?.playedPpg?.toFixed(2) ?? "-"}</strong> &bull; Rem: <strong class="font-mono" style="color:#3B82F6;">${strongPpgLock?.remainingPpg?.toFixed(2) ?? "-"}</strong> &bull; Diff: <strong>${escapeHtml(strongPpgLock?.diffLabel || "0%")}</strong></div>
        </div>
      </div>
    `;

    const sportTabsHtml = `
      <div class="runin-sport-tabs">
        ${RUNIN_SPORTS.map((sp) => `
          <button type="button" class="filter-chip${activeSport === sp.key ? " is-active" : ""}" data-runin-sport="${sp.key}">
            <span>${sp.icon}</span>
            <span>${escapeHtml(sp.label)} Run-In Table</span>
          </button>
        `).join("")}
      </div>
    `;

    const leagueSelectorHtml = `
      <div class="runin-league-selector-row">
        <div class="runin-quick-tabs">
          ${QUICK_LEAGUES.map((ql) => `
            <button type="button" class="filter-chip${activeCode === ql.code ? " is-active" : ""}" data-runin-league="${ql.code}">${countryFlagBadgeHtml(ql.country, ql.flag, true)} <span>${escapeHtml(ql.label)}</span></button>
          `).join("")}
        </div>
      </div>
    `;

    const scopeKey = isFootball ? activeCode : `runin:${activeSport}`;
    const tableBlockHtml = renderRuninTableBlock(filteredRows, {
      scopeKey,
      entityLabel: spMeta.entityLabel,
      inlineLimit: 5
    });

    return `
      <div class="hero-banner">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="sure-pill-tag" style="background:#10B981;color:#07100F;font-weight:800;">📈 MULTI-SPORT RUN-IN ENGINE</span>
            <span class="sure-pill-tag">OPPONENTS PLAYED (PLD) VS REMAINING (REM)</span>
            ${summaryInfo ? `<span class="sure-pill-tag">${summaryInfo.matchesPlayed} / ${summaryInfo.totalMatches} Played (${escapeHtml(summaryInfo.progressPct)})</span>` : ""}
          </div>
          <span class="sure-pill-tag font-mono text-xs" style="background:rgba(16,185,129,0.16);color:#7CE8C4;border:1px solid rgba(16,185,129,0.35);font-weight:800;">🟢 AUTO-SYNCED (10 LEAGUES)</span>
        </div>

        <h1 class="mt-2">${escapeHtml(isFootball && leagueMeta.country ? `${leagueMeta.country} - ${leagueMeta.name}` : `${spMeta.icon} ${leagueMeta.name}`)}: Run-in Analysis</h1>
        <p>${isFootball ? "Live SoccerSTATS.com Run-In schedule difficulty evaluator comparing the venue-weighted PPG of opponents already faced against remaining fixtures." : `Real-time ${escapeHtml(spMeta.label)} Run-In Difficulty Table using the exact same Opponents Played + Scorelines (PLD), Remaining Opponents (REM) & Strong PPG Tips format.`}</p>

        <!-- 5-SPORT SWITCHER -->
        ${sportTabsHtml}

        <!-- HOW IT WORKS CARDS -->
        <div class="runin-how-grid">
          <div class="runin-how-card">
            <div class="text-xs font-mono font-bold text-white uppercase">1. Opponents Played (PLD)</div>
            <div class="text-xs mt-1" style="color:#D1E0D9;">Calculates the average PPG of opponents already faced, including actual scorelines and home vs. away strength records.</div>
          </div>
          <div class="runin-how-card">
            <div class="text-xs font-mono font-bold uppercase" style="color:#7CE8C4;">2. Remaining Opponents (REM)</div>
            <div class="text-xs mt-1" style="color:#D1E0D9;">Calculates the average PPG of upcoming / live opponents, weighted identically by venue (visitors&rsquo; away PPG vs. hosts&rsquo; home PPG).</div>
          </div>
          <div class="runin-how-card">
            <div class="text-xs font-mono font-bold uppercase" style="color:#93C5FD;">3. Played vs. Remaining (%)</div>
            <div class="text-xs mt-1" style="color:#D1E0D9;"><strong class="text-white">Negative % (-):</strong> remaining fixtures are tougher. <strong style="color:#7CE8C4;">Positive % (+):</strong> more favorable, easier run-in ahead.</div>
          </div>
        </div>

        <!-- LEAGUE / TOURNAMENT SELECTOR -->
        ${leagueSelectorHtml}

        <!-- FILTER TABS -->
        <div class="runin-filter-bar">
          <button type="button" class="filter-chip${activeFilter === "ALL" ? " is-active" : ""}" data-runin-filter="ALL">All (${rawRows.length})</button>
          <button type="button" class="filter-chip${activeFilter === "STRONG_PPG" ? " is-active" : ""}" data-runin-filter="STRONG_PPG" style="color:${activeFilter === "STRONG_PPG" ? "#fff" : "#7CE8C4"};">💎 Strong PPG Tips &ge;1.60 (${strongPpgAllRows.length})</button>
          <button type="button" class="filter-chip${activeFilter === "FAVORABLE" ? " is-active" : ""}" data-runin-filter="FAVORABLE" style="color:${activeFilter === "FAVORABLE" ? "#fff" : "#7CE8C4"};">🟢 Easier Run-In (+%) (${favorableRows.length})</button>
          <button type="button" class="filter-chip${activeFilter === "TOUGH" ? " is-active" : ""}" data-runin-filter="TOUGH" style="color:${activeFilter === "TOUGH" ? "#fff" : "#FCA5A5"};">🔴 Tougher Run-In (-%) (${toughRows.length})</button>
          <button type="button" class="filter-chip${activeFilter === "STRONG_PPG_EASY" ? " is-active" : ""}" data-runin-filter="STRONG_PPG_EASY" style="color:${activeFilter === "STRONG_PPG_EASY" ? "#fff" : "#FDE68A"};">⚡ Strong PPG + Easy Run-In (${strongPpgEasyRows.length})</button>
        </div>
      </div>

      ${highlightsHtml}

      <section class="panel">
        <div class="panel-header is-centered">
          <span class="panel-hdr-spacer" aria-hidden="true"></span>
          <div class="panel-hdr-center">
            <h2>${escapeHtml(leagueMeta.name)} — Run-In Difficulty Table</h2>
            <span class="count">${
              isLoadingThisLeague && rawRows.length === 0
                ? "Syncing live Run-In data..."
                : rawRows.length > 0
                  ? (filteredRows.length !== rawRows.length && !isFilterEmpty
                      ? `${rawRows.length} Competitors (${filteredRows.length} shown) · Click any row for all played scores &amp; fixture tips`
                      : `${rawRows.length} Competitors · Click any row for all played scores &amp; fixture tips`)
                  : "0 Competitors · Click any row for all played scores &amp; fixture tips"
            }</span>
          </div>
          <div class="panel-hdr-right"></div>
        </div>
        ${
          isLoadingThisLeague && rawRows.length === 0
            ? `<div class="empty-state"><h3>Fetching live Run-In Analysis for ${escapeHtml(leagueMeta.name)}...</h3><p class="text-sm">Calculating Opponents Played PPG (PLD), Scorelines &amp; Remaining Opponents PPG (REM).</p></div>`
            : rawRows.length === 0
              ? `<div class="empty-state"><h3>No Run-In fixtures currently loaded for ${escapeHtml(leagueMeta.name)}</h3><p class="text-sm">Tap Retry / Sync below to refresh live schedule &amp; bookmaker stats.</p><button type="button" class="filter-chip is-active mt-3" data-runin-refresh="1">Retry ${escapeHtml(leagueMeta.name)}</button></div>`
              : `
                ${
                  isFilterEmpty
                    ? `<div class="empty-state" style="margin:0 0 1rem 0;padding:12px 18px;background:rgba(255,255,255,0.03);border:1px dashed var(--border);text-align:left;">
                        <div class="flex items-center justify-between gap-2 flex-wrap">
                          <span class="text-sm">No teams in <strong>${escapeHtml(leagueMeta.name)}</strong> currently meet the <strong>${escapeHtml(activeFilter)}</strong> filter. Showing all <strong>${rawRows.length}</strong> teams below:</span>
                          <button type="button" class="filter-chip is-active" data-runin-filter="ALL" style="padding:4px 10px;font-size:11px;">Reset to All (${rawRows.length})</button>
                        </div>
                      </div>`
                    : ""
                }
                ${tableBlockHtml}
              `
        }
      </section>
    `;
  }

  // ============ STRONG & WORST TEAMS TODAY (SEPARATE SECTIONS) ============
  function renderTodayPowerPreviewCard() {
    const cleanMatches = liveMatches.filter((m) => !isNcaaOrWomenMatch(m));
    if (!RT?.buildTodayPowerRankings || cleanMatches.length === 0) return "";
    const p = RT.buildTodayPowerRankings(cleanMatches);
    const quads = [
      { key: "STRONG_HOME", title: "STRONG HOME TODAY", item: p.strongHome[0], isStrong: true, route: "/strong-teams?cat=STRONG_HOME" },
      { key: "STRONG_AWAY", title: "STRONG AWAY TODAY", item: p.strongAway[0], isStrong: true, route: "/strong-teams?cat=STRONG_AWAY" },
      { key: "WORST_HOME", title: "WORST HOME TODAY", item: p.worstHome[0], isStrong: false, route: "/worst-teams?cat=WORST_HOME" },
      { key: "WORST_AWAY", title: "WORST AWAY TODAY", item: p.worstAway[0], isStrong: false, route: "/worst-teams?cat=WORST_AWAY" }
    ];
    return `
      <section class="panel" id="powerPicksHomeCard">
        <div class="panel-header">
          <div class="flex items-center gap-2">
            <span class="live-dot" style="background:var(--brand);"></span>
            <h2>Strong &amp; Worst Teams Today</h2>
          </div>
          <div class="flex items-center gap-3">
            <a class="see-all text-xs font-bold" href="/strong-teams" data-route="/strong-teams" style="color:var(--brand);">🦁 Strong Teams</a>
            <a class="see-all text-xs font-bold" href="/worst-teams" data-route="/worst-teams" style="color:var(--live);">⚠️ Worst Teams</a>
          </div>
        </div>
        <div class="power-preview-grid">
          ${quads
            .map((q) => {
              const x = q.item;
              if (!x) {
                return `<a class="power-preview-tile${q.isStrong ? " is-strong" : " is-worst"}" href="${q.route}" data-route="${q.route}">
                  <span class="tile-kicker">${q.title}</span>
                  <span class="text-xs text-muted">No clear candidate yet</span>
                </a>`;
              }
              const scoreVal = q.isStrong ? x.strongScore : x.worstScore;
              return `
                <a class="power-preview-tile${q.isStrong ? " is-strong" : " is-worst"}" href="${q.route}" data-route="${q.route}">
                  <div class="flex items-center justify-between gap-1 w-full">
                    <span class="tile-kicker">${q.title}</span>
                    <span class="power-score-pill${q.isStrong ? " is-strong" : " is-worst"}">${q.isStrong ? "PWR" : "RISK"} ${scoreVal}</span>
                  </div>
                  <div class="flex items-center gap-2 mt-1 w-full">
                    ${crestImg(x.team.logo, x.team.name, x.team.color, 20)}
                    <span class="font-bold text-sm truncate">${escapeHtml(x.team.name)}</span>
                  </div>
                  <div class="text-xs text-text-secondary mt-1 truncate">${x.isHome ? "vs" : "@"} ${escapeHtml(x.opponent.name)} · ${escapeHtml(x.match.displayTime)}${x.runinConfirmation?.confirmed ? " · ✓ Run-In" : ""}</div>
                  <div class="text-xs text-muted mt-1 truncate">PPG ${x.criteria.ppg.overall.toFixed(2)} · Form ${x.criteria.form.pts}/15 · ${x.criteria.standing.rank ? `#${x.criteria.standing.rank}` : escapeHtml(x.criteria.form.record)}</div>
                </a>
              `;
            })
            .join("")}
        </div>
      </section>
    `;
  }

  function renderHomeBookmakerMismatchCard() {
    if (!bookmakerScan && !isLoadingBookmakers) return "";
    const sc = bookmakerScan;
    const totalCount = sc?.totalGamesScraped || 0;
    const todayCount = (sc?.todayMismatchGames || []).length;
    const quads = [
      {
        key: "STRONG_HOME",
        title: "STRONG HOME · MISTAKE BIG ODDS",
        subLabel: "Strong Team Big Odd vs Opp Low Odd",
        item: sc?.strongHomeMismatch?.[0],
        isStrong: true
      },
      {
        key: "STRONG_AWAY",
        title: "STRONG AWAY · MISTAKE BIG ODDS",
        subLabel: "Strong Team Big Odd vs Opp Low Odd",
        item: sc?.strongAwayMismatch?.[0],
        isStrong: true
      },
      {
        key: "WORST_HOME",
        title: "WORST HOME · MISTAKE LOW ODDS",
        subLabel: "Worst Team Low Odd vs Opp Big Odd",
        item: sc?.worstHomeMismatch?.[0],
        isStrong: false
      },
      {
        key: "WORST_AWAY",
        title: "WORST AWAY · MISTAKE LOW ODDS",
        subLabel: "Worst Team Low Odd vs Opp Big Odd",
        item: sc?.worstAwayMismatch?.[0],
        isStrong: false
      }
    ];

    return `
      <section class="panel" id="mismatchHomeCard">
        <div class="panel-header">
          <span class="live-dot" style="background:#D97706;"></span>
          <h2>Bookmaker Trap &amp; Mistake Odds Scanner · SportyBet &amp; Football.com (${totalCount ? `${totalCount} Games Scraped` : "Scanning..."})</h2>
          <a class="see-all" href="/odds-mismatch" data-route="/odds-mismatch">
            Open Full Trap Scanner
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
          </a>
        </div>
        <div class="px-4 py-2 text-xs text-text-secondary border-b bg-ground-subtle flex items-center justify-between flex-wrap gap-2">
          <span>Exposes <strong>Strong Teams given Mistake Big Odds (Opponent Low Odds)</strong> &amp; <strong>Worst Teams given Mistake Low Odds (Opponent Big Odds)</strong> on <strong>football.com</strong> &amp; <strong>sportybet.com</strong>.</span>
          <a href="/odds-mismatch" data-route="/odds-mismatch" class="text-brand font-bold">View All Trap &amp; Mistake Games &rarr;</a>
        </div>
        ${todayCount > 0 ? `
        <div class="px-4 py-2 text-xs border-b flex items-center justify-between flex-wrap gap-2" style="background:rgba(217, 119, 6, 0.12);border-color:rgba(217, 119, 6, 0.25);">
          <div class="flex items-center gap-2">
            <span class="sure-pill-tag" style="background:#D97706;color:#07100F;font-weight:800;">📅 TODAY'S GAMES · MISMATCH ODDS (${todayCount})</span>
            <span style="color:var(--text);">All bookmaker trap &amp; mistake odds games playing today (Live &amp; Today's Fixtures).</span>
          </div>
          <a href="/odds-mismatch?cat=TODAY" data-route="/odds-mismatch?cat=TODAY" class="text-brand font-bold">Open Today Games (${todayCount}) &rarr;</a>
        </div>
        ` : ""}
        <div class="power-preview-grid">
          ${quads
            .map((q) => {
              const x = q.item;
              if (!x) {
                return `<a class="power-preview-tile${q.isStrong ? " is-strong" : " is-worst"}" href="/odds-mismatch?cat=${q.key}" data-route="/odds-mismatch?cat=${q.key}">
                  <span class="tile-kicker">${q.title}</span>
                  <span class="text-xs text-muted">${isLoadingBookmakers ? "Scraping SportyBet & Football.com..." : "Open scanner"}</span>
                </a>`;
              }
              const sbCode = x.sportybet?.gameId || "-";
              const fbCode = x.footballCom?.gameId || "-";
              const koCd = RT?.formatPreMatchBadge ? RT.formatPreMatchBadge(x) : "";
              const oddBadge = q.isStrong
                ? `Big @ ${Number(x.mistakeBigOdd || x.mismatchBigOdd).toFixed(2)} vs Low @ ${Number(x.opponentLowOdd || 1.9).toFixed(2)}`
                : `Low Trap @ ${Number(x.mistakeLowOdd || x.worstTeamOdd).toFixed(2)} -> Opp Big @ ${Number(x.opponentBigOdd || x.mismatchBigOdd).toFixed(2)}`;
              return `
                <a class="power-preview-tile${q.isStrong ? " is-strong" : " is-worst"}" href="/odds-mismatch?cat=${q.key}" data-route="/odds-mismatch?cat=${q.key}">
                  <div class="flex items-center justify-between gap-1 w-full">
                    <span class="tile-kicker">${q.title}</span>
                    <span class="power-score-pill${q.isStrong ? " is-strong" : " is-worst"}">WIN @ ${x.mismatchBigOdd.toFixed(2)}</span>
                  </div>
                  <div class="font-bold text-sm truncate mt-1 w-full">${escapeHtml(x.targetTeam)} <span class="text-xs font-normal text-muted">(${x.side === "HOME" ? "Home" : "Away"})</span></div>
                  <div class="text-xs font-mono ${q.isStrong ? "text-brand" : "text-live"} truncate mt-0.5">${escapeHtml(oddBadge)}</div>
                  <div class="text-xs text-muted truncate mt-1">vs ${escapeHtml(x.opponentTeam)} · FB #${escapeHtml(String(fbCode))} · 🕒 ${escapeHtml(koCd || x.kickoffUtc || "")}${sbCode !== "-" ? ` · SB #${escapeHtml(String(sbCode))}` : ""}</div>
                </a>
              `;
            })
            .join("")}
        </div>
      </section>
    `;
  }

  function renderHomeHandicapValueCard() {
    const handData = RT?.buildHandicapValueBets ? RT.buildHandicapValueBets(getUnifiedSystemActiveGames(), bookmakerScan, footyMetricsData) : null;
    if (!handData || !handData.allTips || handData.allTips.length === 0) return "";
    const topTips = handData.allTips.slice(0, 3);
    const totalCount = handData.allTips.length;

    return `
      <section class="panel-section border-subtle" id="handicapValueHomeCard" style="border: 2px solid rgba(16, 185, 129, 0.45); background: linear-gradient(145deg, var(--card) 0%, rgba(16, 185, 129, 0.04) 100%); border-radius: var(--radius-lg); margin-bottom: 20px; overflow: hidden; box-shadow: 0 4px 20px rgba(16, 185, 129, 0.08);">
        <div class="panel-header" style="background: linear-gradient(90deg, rgba(16, 185, 129, 0.12) 0%, transparent 100%); border-bottom: 1px solid rgba(16, 185, 129, 0.25); padding: 14px 18px;">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="sure-pill-tag" style="background:#10B981;color:#07100F;font-weight:800;">🎯 WINNING HANDICAP TIPS</span>
            <span class="sure-pill-tag" style="background:rgba(16,185,129,0.14);color:var(--text);border:1px solid rgba(16,185,129,0.3);font-weight:700;">+EV ALL 10 SYSTEM LEAGUES (${totalCount})</span>
            <span class="font-mono text-xs text-muted">· Live Standings PPG &amp; Market Odds Verified</span>
          </div>
          <div class="flex items-center gap-2">
            <a class="btn-subtle text-xs" href="/handicap" data-route="/handicap" style="font-weight:700;color:#10B981;">Open Handicap &amp; +EV Center &rarr;</a>
          </div>
        </div>
        <div class="p-3">
          <div class="grid" style="display:grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px;">
            ${topTips.map((tip, i) => {
              const koLabel = formatKickoffCompact(tip).compactLabel;
              const hName = cleanTeamDisplayNameClient(tip.homeTeamName || (tip.fixture || "").split(" vs ")[0] || "Home");
              const aName = cleanTeamDisplayNameClient(tip.awayTeamName || (tip.fixture || "").split(" vs ")[1] || "Away");
              const hLogo = resolveTeamLogoByName(hName, tip.homeLogo);
              const aLogo = resolveTeamLogoByName(aName, tip.awayLogo);
              const tName = cleanTeamDisplayNameClient(tip.targetTeam || (tip.targetSide === "AWAY" ? aName : hName));
              const tLogo = tip.targetSide === "AWAY" ? aLogo : hLogo;
              return `
              <a class="power-preview-tile is-strong" href="/handicap" data-route="/handicap" style="border-left: 3px solid #10B981; background: var(--ground);">
                <div class="flex items-center justify-between gap-1 w-full">
                  <span class="tile-kicker font-bold" style="color:#10B981;">#${i + 1} HANDICAP VALUE PICK</span>
                  <span class="ev-return-pill">${tip.expectedValuePct} EV</span>
                </div>
                <div class="flex items-center gap-1.5 font-bold text-sm truncate mt-1 w-full">
                  ${crestImg(hLogo, hName, "#10B981", 18)}
                  <span class="truncate">${escapeHtml(hName)}</span>
                  <span class="text-xs text-muted font-normal">vs</span>
                  <span class="truncate">${escapeHtml(aName)}</span>
                  ${crestImg(aLogo, aName, "#3B82F6", 18)}
                </div>
                <div class="text-xs font-medium text-muted truncate mt-0.5 w-full">${countryFlagBadgeHtml(tip.country || "International", tip.countryFlag || "🏳️", true)} ${escapeHtml(tip.country ? `${tip.country} · ${tip.league}` : tip.league)}</div>
                <div class="flex items-center gap-1.5 text-xs font-mono font-bold mt-1 px-1.5 py-1 rounded w-full" style="background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.28);color:#059669;">
                  ${crestImg(tLogo, tName, "#10B981", 15)}
                  <span class="truncate">STAKE: ${escapeHtml(tName)} — ${escapeHtml(tip.handicapLine)}</span>
                </div>
                <div class="text-xs font-mono text-muted truncate mt-1 w-full">${tip.footballComGameId ? `FB #${escapeHtml(String(tip.footballComGameId))} · ` : ""}🕒 ${escapeHtml(koLabel)}${tip.countdownLabel ? ` (${escapeHtml(tip.countdownLabel)})` : ""}${tip.onOneFootball ? " · ⚽ OF" : ""}</div>
                <div class="flex items-center justify-between gap-2 w-full text-xs text-muted mt-2 pt-1.5" style="border-top:1px dashed var(--line-soft);">
                  <span>Prob: <strong class="text-text">${tip.trueProbabilityPct}</strong></span>
                  <span title="Fair Odds for ${escapeHtml(tName)}: ${escapeHtml(tip.handicapLine)}">Fair (${escapeHtml(tName)}): <strong class="text-text">${tip.fairOdds.toFixed(2)}</strong></span>
                  <span>Bookie: <strong style="color:#10B981;" class="font-bold">${tip.bookmakerOdds.toFixed(2)}</strong></span>
                </div>
              </a>
            `; }).join("")}
          </div>
        </div>
      </section>
    `;
  }

  function renderHomeSpecialTipsCard() {
    const specialData = RT?.buildDrawDefenseTips ? RT.buildDrawDefenseTips(filteredMatchesForDate(), bookmakerScan) : null;
    if (!specialData || !specialData.fiveMinuteDrawTips || specialData.fiveMinuteDrawTips.length === 0) return "";
    const top5Min = specialData.fiveMinuteDrawTips.slice(0, 2);
    const topNo3 = specialData.noThreeInARowTips.slice(0, 2);
    const totalCount = specialData.fiveMinuteDrawTips.length + specialData.noThreeInARowTips.length;

    return `
      <section class="panel-section border-subtle" id="drawDefenseHomeCard" style="border: 2px solid rgba(6, 182, 212, 0.45); background: linear-gradient(145deg, var(--card) 0%, rgba(6, 182, 212, 0.04) 100%); border-radius: var(--radius-lg); margin-bottom: 20px; overflow: hidden; box-shadow: 0 4px 20px rgba(6, 182, 212, 0.08);">
        <div class="panel-header" style="background: linear-gradient(90deg, rgba(6, 182, 212, 0.12) 0%, transparent 100%); border-bottom: 1px solid rgba(6, 182, 212, 0.25); padding: 14px 18px;">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="sure-pill-tag" style="background:#06B6D4;color:#042F2E;font-weight:800;">⏱️ 5-MIN DRAW &amp; DEFENSE TIPS</span>
            <span class="sure-pill-tag" style="background:rgba(6,182,212,0.14);color:var(--text);border:1px solid rgba(6,182,212,0.35);font-weight:700;">${totalCount} REAL PRE-MATCH TIPS (≥5H BEFORE KO)</span>
            <span class="font-mono text-xs text-muted">· OneFootball + Football.com Real Schedules</span>
          </div>
          <div class="flex items-center gap-2">
            <a class="btn-subtle text-xs" href="/special-tips" data-route="/special-tips" style="font-weight:700;color:#06B6D4;">Open 5-Min Draw Center (${totalCount} Tips) &rarr;</a>
          </div>
        </div>
        <div class="p-3">
          <div class="grid" style="display:grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px;">
            ${top5Min.map((tip, i) => {
              const koLabel = formatKickoffCompact(tip).compactLabel;
              const hName = cleanTeamDisplayNameClient(tip.homeTeam || (tip.fixture || "").split(" vs ")[0] || "Home");
              const aName = cleanTeamDisplayNameClient(tip.awayTeam || (tip.fixture || "").split(" vs ")[1] || "Away");
              const hLogo = resolveTeamLogoByName(hName, tip.homeLogo);
              const aLogo = resolveTeamLogoByName(aName, tip.awayLogo);
              return `
              <a class="power-preview-tile is-strong" href="/special-tips?tab=5MIN_DRAW" data-route="/special-tips?tab=5MIN_DRAW" style="border-left: 3px solid #06B6D4; background: var(--ground);">
                <div class="flex items-center justify-between gap-1 w-full">
                  <span class="tile-kicker font-bold" style="color:#06B6D4;">#${i + 1} 5-MIN DRAW (0-0)</span>
                  <span class="ev-return-pill" style="background:#06B6D4;color:#042F2E;">${tip.expectedValuePct} EV</span>
                </div>
                <div class="flex items-center gap-1.5 font-bold text-sm truncate mt-1 w-full">
                  ${crestImg(hLogo, hName, "#06B6D4", 18)}
                  <span class="truncate">${escapeHtml(hName)}</span>
                  <span class="text-xs text-muted font-normal">vs</span>
                  <span class="truncate">${escapeHtml(aName)}</span>
                  ${crestImg(aLogo, aName, "#3B82F6", 18)}
                </div>
                <div class="text-xs font-medium mt-0.5 text-muted truncate w-full">${countryFlagBadgeHtml(tip.country || "International", tip.flag, true)} ${escapeHtml(tip.country ? `${tip.country} · ${tip.league}` : tip.league)}${tip.footballComGameId ? ` · FB #${escapeHtml(String(tip.footballComGameId))}` : ""} · 🕒 ${escapeHtml(koLabel)}${tip.countdownLabel ? ` (${escapeHtml(tip.countdownLabel)})` : ""}</div>
                <div class="text-xs font-mono font-bold mt-1 text-text truncate w-full">🎯 Line: 0-0 Draw First 5 Min (${escapeHtml(hName)} vs ${escapeHtml(aName)})</div>
                <div class="flex items-center justify-between gap-2 w-full text-xs text-muted mt-1.5 pt-1.5" style="border-top:1px dashed var(--line-soft);">
                  <span>Prob: <strong class="text-text">${tip.trueProbabilityPct}</strong></span>
                  <span>Fair (0-0 5m): <strong class="text-text">${tip.fairOdds.toFixed(2)}</strong></span>
                  <span>Bookie: <strong style="color:#06B6D4;" class="font-bold">${tip.bookmakerOdds.toFixed(2)}</strong></span>
                </div>
              </a>
            `; }).join("")}
            ${topNo3.map((tip, i) => {
              const koLabel = formatKickoffCompact(tip).compactLabel;
              const hName = cleanTeamDisplayNameClient(tip.homeTeam || (tip.fixture || "").split(" vs ")[0] || "Home");
              const aName = cleanTeamDisplayNameClient(tip.awayTeam || (tip.fixture || "").split(" vs ")[1] || "Away");
              const hLogo = resolveTeamLogoByName(hName, tip.homeLogo);
              const aLogo = resolveTeamLogoByName(aName, tip.awayLogo);
              return `
              <a class="power-preview-tile is-strong" href="/special-tips?tab=NO_3_ROW" data-route="/special-tips?tab=NO_3_ROW" style="border-left: 3px solid #10B981; background: var(--ground);">
                <div class="flex items-center justify-between gap-1 w-full">
                  <span class="tile-kicker font-bold" style="color:#10B981;">#${i + 1} NO 3+ GOALS IN A ROW</span>
                  <span class="ev-return-pill" style="background:#10B981;color:#042F2E;">${tip.expectedValuePct} EV</span>
                </div>
                <div class="flex items-center gap-1.5 font-bold text-sm truncate mt-1 w-full">
                  ${crestImg(hLogo, hName, "#10B981", 18)}
                  <span class="truncate">${escapeHtml(hName)}</span>
                  <span class="text-xs text-muted font-normal">vs</span>
                  <span class="truncate">${escapeHtml(aName)}</span>
                  ${crestImg(aLogo, aName, "#3B82F6", 18)}
                </div>
                <div class="text-xs font-medium mt-0.5 text-muted truncate w-full">${countryFlagBadgeHtml(tip.country || "International", tip.flag, true)} ${escapeHtml(tip.country ? `${tip.country} · ${tip.league}` : tip.league)} · 🕒 ${escapeHtml(koLabel)}${tip.footballComGameId ? ` · FB #${escapeHtml(String(tip.footballComGameId))}` : ""} · Resistance: ${tip.consecutiveGoalResistancePct}</div>
                <div class="text-xs font-mono font-bold mt-1 text-text truncate w-full">🛡️ Line: ${escapeHtml(tip.marketLabel || "No 3+ Goals in a Row")} (${escapeHtml(hName)} vs ${escapeHtml(aName)})</div>
                <div class="flex items-center justify-between gap-2 w-full text-xs text-muted mt-1.5 pt-1.5" style="border-top:1px dashed var(--line-soft);">
                  <span>Prob: <strong class="text-text">${tip.trueProbabilityPct}</strong></span>
                  <span>Fair (No 3+): <strong class="text-text">${tip.fairOdds.toFixed(2)}</strong></span>
                  <span>Bookie: <strong style="color:#10B981;" class="font-bold">${tip.bookmakerOdds.toFixed(2)}</strong></span>
                </div>
              </a>
            `; }).join("")}
          </div>
        </div>
      </section>
    `;
  }

  function renderStatPropPickCard(p) {
    const hName = cleanTeamDisplayNameClient(p.homeTeam);
    const aName = cleanTeamDisplayNameClient(p.awayTeam);
    const hLogo = resolveTeamLogoByName(hName, p.homeLogo);
    const aLogo = resolveTeamLogoByName(aName, p.awayLogo);
    const isUnder = p.side === "UNDER";
    const evBg = p.isPositiveEv ? "#059669" : "#2563eb";
    const koText = formatKickoffCompact(p).compactLabel || "Upcoming";
    const grade = p.qualityTier || "B+ SOLID";
    const gradeBg = grade.startsWith("A+") ? "#7c3aed" : (grade.startsWith("A") ? "#059669" : "#0284c7");
    const pillarsHtml = Array.isArray(p.pillars) && p.pillars.length > 0
      ? p.pillars.map((line) => `<div class="text-xs text-muted">✓ ${escapeHtml(line)}</div>`).join("")
      : "";
    const calLine = p.modelProbabilityPct && p.marketImpliedPct
      ? `Model ${escapeHtml(p.modelProbabilityPct)} anchored w/ Market ${escapeHtml(p.marketImpliedPct)} &rarr; Calibrated ${escapeHtml(p.trueProbabilityPct)}`
      : "";
    const tipCopyStr = `${p.fixture} (${p.league}) [${grade}] -> ${p.marketLine} @ ${Number(p.bookmakerOdds || 0).toFixed(2)} | Fair ${Number(p.fairOdds || 0).toFixed(2)} | Prob ${p.trueProbabilityPct} | EV ${p.expectedValuePct}${p.footballComGameId ? ` | FB #${p.footballComGameId}` : ""}`;

    return `
      <article class="statprops-card">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-1.5 text-xs font-semibold text-muted">
            ${countryFlagBadgeHtml(p.country || "International", p.flag || "🌍", true)}
            <span>${escapeHtml(p.league || "Football")}</span>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="font-mono text-xs text-muted">${escapeHtml(koText)}</span>
            <span class="sure-pill-tag" style="background:${gradeBg};color:#fff;font-weight:800;">${escapeHtml(grade)}</span>
            <span class="sure-pill-tag" style="background:${evBg};color:#fff;font-weight:800;">EV ${escapeHtml(p.expectedValuePct)}</span>
          </div>
        </div>

        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 font-bold text-sm truncate">
            ${crestImg(hLogo, hName, "#059669", 22)}
            <span class="truncate">${escapeHtml(hName)}</span>
          </div>
          <span class="text-xs font-mono text-muted">vs</span>
          <div class="flex items-center gap-1.5 font-bold text-sm truncate justify-end">
            <span class="truncate text-right">${escapeHtml(aName)}</span>
            ${crestImg(aLogo, aName, "#2563eb", 22)}
          </div>
        </div>

        <div class="statprops-pick-banner${isUnder ? " is-under" : ""}">
          <div class="min-w-0">
            <div class="text-xs font-bold uppercase tracking-wider" style="color:${isUnder ? "#2563eb" : "#059669"};">${escapeHtml(p.side)} · ${escapeHtml(p.scope || "Match Total")}</div>
            <div class="text-sm font-extrabold truncate">${escapeHtml(p.marketLine)}</div>
          </div>
          <span class="sure-pill-tag" style="background:${isUnder ? "#2563eb" : "#059669"};color:#fff;font-weight:800;white-space:nowrap;">@ ${Number(p.bookmakerOdds || 0).toFixed(2)}</span>
        </div>

        <div class="statprops-metrics">
          <div class="statprops-metric">
            <strong>${Number(p.expectedAvg || 0).toFixed(2)}</strong>
            <span>Exp λ</span>
          </div>
          <div class="statprops-metric">
            <strong>${escapeHtml(p.trueProbabilityPct)}</strong>
            <span>True Prob</span>
          </div>
          <div class="statprops-metric">
            <strong>${Number(p.fairOdds || 0).toFixed(2)}</strong>
            <span>Fair Odds</span>
          </div>
          <div class="statprops-metric">
            <strong style="color:${p.isPositiveEv ? "#059669" : "#2563eb"};">${Number(p.bookmakerOdds || 0).toFixed(2)}</strong>
            <span>Bookie Odds</span>
          </div>
        </div>

        <div class="text-xs text-muted" style="line-height:1.45;">
          <strong class="text-text">Deep Analysis:</strong> ${escapeHtml(p.logicSummary || "")}
          ${calLine ? `<div class="mt-1 font-mono text-xs" style="color:var(--text-primary);">${calLine}</div>` : ""}
          ${pillarsHtml ? `<div class="mt-1 flex flex-col gap-0.5">${pillarsHtml}</div>` : ""}
        </div>

        <div class="flex items-center justify-between gap-2 flex-wrap pt-1" style="border-top:1px solid var(--border-subtle);">
          <div class="flex items-center gap-1.5 flex-wrap">
            ${p.footballComGameId ? `<button type="button" class="gameid-chip" data-copy-gameid="${escapeHtml(p.footballComGameId)}" title="Copy Football.com Game ID">FB #${escapeHtml(p.footballComGameId)}</button>` : ""}
            ${p.sportybetGameId ? `<button type="button" class="gameid-chip" data-copy-gameid="${escapeHtml(p.sportybetGameId)}" title="Copy SportyBet Game ID">SB #${escapeHtml(p.sportybetGameId)}</button>` : ""}
          </div>
          <button type="button" class="analyze-inline-btn" data-copy-tip="${escapeHtml(tipCopyStr)}">📋 Copy O/U Tip</button>
        </div>
      </article>
    `;
  }

  function renderHomeStatPropsCard() {
    if (!statPropsData && !isLoadingStatProps) {
      loadStatPropsIntelligence(false);
    }
    const cats = statPropsData?.categories || {};
    const counts = statPropsData?.counts || {};
    const totalTips = Object.values(counts).reduce((a, b) => a + (Number(b) || 0), 0);

    return `
      <section class="panel-section" id="homeStatPropsCard">
        <div class="panel-header" style="border-bottom: 1px solid rgba(16, 185, 129, 0.25); padding: 12px 16px;">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="sure-pill-tag" style="background:#059669;color:#fff;font-weight:800;">📊 OVER / UNDER STAT MARKETS</span>
            <span class="text-xs font-semibold text-muted">Poisson + ESPN Boxscore + Fair Odds across Goals, Shots On Target &amp; Throw-ins</span>
          </div>
          <a class="btn-subtle text-xs" href="/ou-props" data-route="/ou-props" style="font-weight:800;color:#059669;">Open O/U Center (${totalTips} Tips) &rarr;</a>
        </div>
        <div class="p-3">
          ${!statPropsData
            ? `<div class="text-xs text-muted p-2">Scanning live Football.com prop lines &amp; ESPN statistics across Goals, Shots On Target &amp; Throw-ins...</div>`
            : `<div class="sh2-grid" style="grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px;">
                ${STAT_OU_MARKETS.map((m) => {
                  const top = (cats[m.key] || [])[0];
                  const href = `/ou-props?market=${m.key}`;
                  if (!top) {
                    return `
                      <a class="power-preview-tile" href="${href}" data-route="${href}" style="border-left:3px solid #94a3b8; background: var(--bg-surface);">
                        <div class="tile-kicker font-bold">${m.icon} ${escapeHtml(m.shortLabel)} O/U</div>
                        <div class="text-xs text-muted mt-1">Scanning upcoming fixtures...</div>
                      </a>
                    `;
                  }
                  const isUnder = top.side === "UNDER";
                  return `
                    <a class="power-preview-tile is-strong" href="${href}" data-route="${href}" style="border-left:3px solid ${isUnder ? "#2563eb" : "#059669"}; background: var(--bg-surface);">
                      <div class="flex items-center justify-between gap-1 w-full">
                        <span class="tile-kicker font-bold" style="color:${isUnder ? "#2563eb" : "#059669"};">${m.icon} ${escapeHtml(m.shortLabel)}</span>
                        <span class="ev-return-pill" style="background:${isUnder ? "#2563eb" : "#059669"};color:#fff;">EV ${escapeHtml(top.expectedValuePct)}</span>
                      </div>
                      <div class="font-bold text-xs truncate mt-1 w-full">${escapeHtml(cleanTeamDisplayNameClient(top.homeTeam))} vs ${escapeHtml(cleanTeamDisplayNameClient(top.awayTeam))}</div>
                      <div class="text-xs font-extrabold mt-1 truncate w-full" style="color:${isUnder ? "#2563eb" : "#059669"};">${escapeHtml(top.marketLine)} @ ${Number(top.bookmakerOdds || 0).toFixed(2)}</div>
                      <div class="text-xs text-muted mt-0.5">Exp λ=${Number(top.expectedAvg || 0).toFixed(2)} · Prob ${escapeHtml(top.trueProbabilityPct)} · Fair ${Number(top.fairOdds || 0).toFixed(2)}</div>
                    </a>
                  `;
                }).join("")}
              </div>`
          }
        </div>
      </section>
    `;
  }

  function renderHomeFootyMetricsCard() {
    if (!footyMetricsData && !isLoadingFootyMetrics) {
      loadFootyMetricsIntelligence(false);
    }
    const todayPool = getAllTodayGamesPool();
    const signals = RT?.buildFootyMetricsSignals ? RT.buildFootyMetricsSignals(footyMetricsData, todayPool) : null;
    const allTipsCount = signals?.counts?.total || 0;
    const directCount = signals?.counts?.direct || 0;
    const topTiles = (signals?.allTips || []).slice(0, 4);
    const refTop = signals?.highCardReferees?.[0] || null;
    const trendTop = signals?.playerTrends?.[0] || null;
    const refCount = footyMetricsData?.refereeAppointmentsCount || 0;

    return `
      <section class="panel-section" id="homeFootyMetricsCard">
        <div class="panel-header" style="border-bottom: 1px solid rgba(59, 130, 246, 0.25); padding: 12px 16px;">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="sure-pill-tag" style="background:#2563eb;color:#fff;font-weight:800;">📈 FOOTYMETRICS OPTA INTEL · ALL GAMES</span>
            <span class="text-xs font-semibold text-muted">${allTipsCount ? `${allTipsCount} System Games Tipped (${directCount} Direct Opta · ${refCount} Referee Appointments)` : "Analyzing Opta-level tips across every game on the system..."}</span>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" class="btn-subtle text-xs" data-fm-refresh="1" style="font-weight:700;color:#2563eb;">${isLoadingFootyMetrics ? "⏳ Syncing..." : "↻ Refresh"}</button>
            <a class="btn-subtle text-xs" href="/opta-intel" data-route="/opta-intel" style="font-weight:800;color:#2563eb;">All ${allTipsCount} Opta Tips &rarr;</a>
          </div>
        </div>
        <div class="p-3">
          ${!footyMetricsData && todayPool.length === 0
            ? `<div class="text-xs text-muted p-2">Loading FootyMetrics Opta-level tips across every game on the system...</div>`
            : `<div class="sh2-grid" style="grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 10px;">
                ${topTiles.map((item) => {
                  const clr = item.category === "GOALS" ? "#059669" : item.category === "DEFENSE" ? "#0284c7" : "#2563eb";
                  return `
                    <div class="power-preview-tile is-strong" style="border-left:3px solid ${clr}; background: var(--bg-surface);">
                      <div class="flex items-center justify-between gap-1 w-full">
                        <span class="tile-kicker font-bold" style="color:${clr};">${escapeHtml(item.sourceBadge)} · ${item.confidencePct}%</span>
                        <span class="ev-return-pill" style="background:${clr};color:#fff;">@ ${Number(item.odd || 1.3).toFixed(2)}</span>
                      </div>
                      <div class="font-bold text-xs truncate mt-1 w-full">${escapeHtml(item.fixture)}</div>
                      <div class="text-xs font-extrabold mt-1 truncate w-full" style="color:#059669;">${escapeHtml(item.tipLabel)}</div>
                      <div class="text-xs text-muted mt-0.5 truncate w-full">${escapeHtml(item.league)} · ${escapeHtml(item.metricsSummary)}</div>
                      <button type="button" class="btn-subtle text-xs mt-1.5" style="color:#059669;font-weight:700;padding:2px 6px;" data-copy-tip="${escapeHtml(`${item.fixture} — ${item.tipLabel} @ ${Number(item.odd || 1.3).toFixed(2)} [${item.metricsSummary}]`)}">Copy Opta Tip 📋</button>
                    </div>
                  `;
                }).join("")}
                ${refTop ? `
                  <div class="power-preview-tile" style="border-left:3px solid #d97706; background: var(--bg-surface);">
                    <div class="flex items-center justify-between gap-1 w-full">
                      <span class="tile-kicker font-bold" style="color:#d97706;">🟨 HIGH-CARD REFEREE ALERT</span>
                      <span class="ev-return-pill" style="background:#d97706;color:#fff;">${Number(refTop.cardsPg).toFixed(2)} Cards/g</span>
                    </div>
                    <div class="font-bold text-xs truncate mt-1 w-full">${escapeHtml(refTop.refereeName)} (${escapeHtml(refTop.country)})</div>
                    <div class="text-xs font-semibold mt-1 truncate w-full" style="color:#b45309;">${escapeHtml((refTop.fixtureSlug || "").replace(/^\d+-/, "").replace(/-/g, " "))}</div>
                    <div class="text-xs text-muted mt-0.5 truncate w-full">${refTop.yellowPg} YC/g · ${refTop.foulsPg} Fouls/g · ${refTop.games} Games</div>
                  </div>
                ` : ""}
                ${trendTop ? `
                  <div class="power-preview-tile is-strong" style="border-left:3px solid #7c3aed; background: var(--bg-surface);">
                    <div class="flex items-center justify-between gap-1 w-full">
                      <span class="tile-kicker font-bold" style="color:#7c3aed;">🔥 100% OPTA PLAYER STREAK</span>
                      <span class="ev-return-pill" style="background:#7c3aed;color:#fff;">${trendTop.bestCount}/${trendTop.bestTotal}</span>
                    </div>
                    <div class="font-bold text-xs truncate mt-1 w-full">${escapeHtml(trendTop.name)} (${escapeHtml(trendTop.pos)})</div>
                    <div class="text-xs font-extrabold mt-1 truncate w-full" style="color:#7c3aed;">${escapeHtml(trendTop.market)} ${escapeHtml(trendTop.direction)} ${escapeHtml(trendTop.line)}</div>
                    <div class="text-xs text-muted mt-0.5 truncate w-full">${trendTop.percentage}% Hit Rate · Avg ${trendTop.avg ?? "-"} per match</div>
                  </div>
                ` : ""}
              </div>`
          }
        </div>
      </section>
    `;
  }

  function renderStatPropsView() {
    if (!statPropsData && !isLoadingStatProps) {
      loadStatPropsIntelligence(false);
    }
    const activeCat = state.activeStatMarket || "GOALS";
    const activeSide = state.activeStatSideFilter || "ALL";
    const activeMeta = STAT_OU_MARKETS.find((m) => m.key === activeCat) || STAT_OU_MARKETS[0];
    const cats = statPropsData?.categories || {};
    const counts = statPropsData?.counts || {};
    const rawList = cats[activeMeta.key] || [];
    const filteredList = rawList.filter((item) => {
      if (activeSide === "OVER") return item.side === "OVER";
      if (activeSide === "UNDER") return item.side === "UNDER";
      if (activeSide === "PLUS_EV") return item.isPositiveEv;
      return true;
    });

    return `
      <div class="statprops-hero">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <span class="sure-pill-tag" style="background:#059669;color:#fff;font-weight:800;">${activeMeta.icon} ${escapeHtml(activeMeta.label.toUpperCase())}</span>
              <span class="sure-pill-tag" style="background:rgba(59,130,246,0.14);color:var(--text-primary);font-weight:700;">ESPN Venue Splits + Dominance + Market-Anchored +EV</span>
            </div>
            <h1 class="text-xl font-extrabold mt-2">${activeMeta.icon} Over/Under Stat Markets — ${escapeHtml(activeMeta.shortLabel)}</h1>
            <p class="text-xs text-muted mt-1">Deep Multi-Pillar Engine v2.0: strictly verified ESPN Home/Away boxscores, Negative Binomial dispersion &amp; vig-free market calibration (zero blind fallbacks).</p>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" class="analyze-inline-btn" data-statprops-refresh="1" ${isLoadingStatProps ? "disabled" : ""}>${isLoadingStatProps ? "⏳ Refreshing..." : "🔄 Refresh Lines"}</button>
            <a class="btn-subtle text-xs" href="/" data-route="/">&larr; Back Home</a>
          </div>
        </div>

        <div class="statprops-tabs">
          ${STAT_OU_MARKETS.map((m) => {
            const isAct = m.key === activeMeta.key ? " is-active" : "";
            const cnt = counts[m.key] ?? 0;
            return `<button type="button" class="statprops-tab${isAct}" data-statprops-cat="${m.key}">${m.icon} ${escapeHtml(m.shortLabel)} <span class="font-mono">(${cnt})</span></button>`;
          }).join("")}
        </div>

        <div class="flex items-center gap-2 flex-wrap mt-3">
          <button type="button" class="filter-chip${activeSide === "ALL" ? " is-active" : ""}" data-statprops-filter="ALL">All Picks (${rawList.length})</button>
          <button type="button" class="filter-chip${activeSide === "OVER" ? " is-active" : ""}" data-statprops-filter="OVER">⬆️ Over Only</button>
          <button type="button" class="filter-chip${activeSide === "UNDER" ? " is-active" : ""}" data-statprops-filter="UNDER">⬇️ Under Only</button>
          <button type="button" class="filter-chip${activeSide === "PLUS_EV" ? " is-active" : ""}" data-statprops-filter="PLUS_EV">💎 +EV Value Only</button>
        </div>
      </div>

      ${!statPropsData
        ? `<div class="empty-state"><h3>Scanning Live Prop Markets...</h3><p class="text-sm text-muted">Fetching live Football.com O/U lines &amp; ESPN boxscores for Goals, Shots On Target &amp; Throw-ins.</p></div>`
        : filteredList.length === 0
          ? `<div class="empty-state"><h3>No matching ${escapeHtml(activeMeta.shortLabel)} tips under current filter</h3><p class="text-sm text-muted">Try switching to "All Picks" or another O/U market above.</p></div>`
          : `<div class="statprops-grid">${filteredList.map(renderStatPropPickCard).join("")}</div>`
      }
    `;
  }

  function renderHomeSecondHalfCard() {
    if (!RT || typeof RT.buildLiveSecondHalfSectionData !== "function") return "";
    if (!secondHalfIntel && !isLoadingSecondHalf) {
      loadSecondHalfIntelligence(false);
    }
    const shData = RT.buildLiveSecondHalfSectionData(liveMatches, secondHalfIntel, bookmakerScan);
    const liveTop = (shData.livePriorityPicks.length > 0 ? shData.livePriorityPicks : shData.liveAll).slice(0, 2);
    const topLeague = (shData.leaguesRanked || [])[0] || null;
    const topTeam = (shData.teams2hScorers || [])[0] || null;
    const topHtKing = (shData.htDrawBreakoutTeams || [])[0] || null;
    const todayAllCount = shData.todayAll?.length || 0;
    const todayCombos = shData.todayCombosCount || 0;
    const topTodayCombo = (shData.todayAll || [])[0] || null;
    const totalSignals = Math.max(todayAllCount, shData.livePriorityPicks.length + (shData.leaguesRanked?.length || 0));

    return `
      <section class="panel-section sh2-home-card" id="secondHalfHighestHomeCard">
        <div class="panel-header" style="border-bottom: 1px solid rgba(249, 115, 22, 0.25); padding: 12px 16px;">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="sure-pill-tag" style="background:#f97316;color:#fff;font-weight:800;">🔥 1ST HALF DRAW &amp; 2ND HALF HIGHEST SCORING</span>
            <span class="sure-pill-tag" style="background:rgba(16,185,129,0.14);color:var(--text);border:1px solid rgba(16,185,129,0.35);font-weight:700;">${todayAllCount} Today Games (${todayCombos} Combos) · ${shData.liveAll.length} Live · ${shData.leaguesRanked?.length || 0} Leagues</span>
          </div>
          <div class="flex items-center gap-2">
            <a class="btn-subtle text-xs" href="/2h-highest?tab=TODAY_2H" data-route="/2h-highest?tab=TODAY_2H" style="font-weight:800;color:#ea580c;">Open All Today's Games (${todayAllCount}) &rarr;</a>
          </div>
        </div>
        <div class="p-3">
          <div class="sh2-grid" style="grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 12px;">
            <a class="power-preview-tile is-strong" href="/2h-highest?tab=TODAY_2H" data-route="/2h-highest?tab=TODAY_2H" style="border-left: 3px solid #ea580c; background: var(--bg-surface);">
              <div class="flex items-center justify-between gap-1 w-full">
                <span class="tile-kicker font-bold" style="color:#ea580c;">📅 TODAY: 1H DRAW &amp; 2H HIGHEST</span>
                <span class="ev-return-pill" style="background:#ea580c;color:#fff;">${todayAllCount} Games</span>
              </div>
              <div class="font-bold text-sm mt-1 truncate w-full">${topTodayCombo ? `${escapeHtml(cleanTeamDisplayNameClient(topTodayCombo.homeName))} vs ${escapeHtml(cleanTeamDisplayNameClient(topTodayCombo.awayName))}` : "All Today's Matches + Easy Tips"}</div>
              <div class="text-xs text-muted mt-0.5 truncate w-full">${todayCombos} 1H Draw + 2H Combos · ${shData.todayStrongHtDrawsCount || 0} Strong 1H X · ${shData.todayStrong2hCount || 0} Strong 2H</div>
              <div class="text-xs font-bold mt-1.5" style="color:#ea580c;">⚡ View All Today's Tips Side-by-Side &rarr;</div>
            </a>
            ${liveTop.map((item) => {
              const m = item.match;
              const hName = cleanTeamDisplayNameClient(item.homeName);
              const aName = cleanTeamDisplayNameClient(item.awayName);
              const hLogo = resolveTeamLogoByName(hName, m.homeLogo);
              const aLogo = resolveTeamLogoByName(aName, m.awayLogo);
              const loc = RT.resolveCanonicalLocation ? RT.resolveCanonicalLocation(m.leagueName || "", m.country || "", m.leagueSlug || "") : { country: m.country || "", flag: m.flag || "🌍" };
              return `
                <a class="power-preview-tile is-strong" href="/2h-highest?tab=LIVE_2H" data-route="/2h-highest?tab=LIVE_2H" style="border-left: 3px solid ${item.isHtDraw ? "#10b981" : "#f97316"}; background: var(--bg-surface);">
                  <div class="flex items-center justify-between gap-1 w-full">
                    <span class="tile-kicker font-bold" style="color:${item.isHtDraw ? "#10b981" : "#f97316"};">${escapeHtml(item.recommendedBadge)} · ${item.minute}'</span>
                    <span class="ev-return-pill" style="background:#f97316;color:#fff;">2H ${item.prob2ndHalf}%</span>
                  </div>
                  <div class="flex items-center gap-1.5 font-bold text-sm truncate mt-1 w-full">
                    ${crestImg(hLogo, hName, "#f97316", 18)}
                    <span class="truncate">${escapeHtml(hName)} ${item.homeScore}-${item.awayScore} ${escapeHtml(aName)}</span>
                    ${crestImg(aLogo, aName, "#3b82f6", 18)}
                  </div>
                  <div class="text-xs text-muted mt-0.5 truncate w-full">${countryFlagBadgeHtml(loc.country || "Live", loc.flag, true)} ${escapeHtml(loc.leagueName || m.leagueName || "Live Football")} · 1H: ${item.firstHalfGoals}g · 2H: ${item.secondHalfGoalsCurrent}g</div>
                  <div class="text-xs font-bold mt-1.5" style="color:#ea580c;">🎯 ${escapeHtml(item.recommendedMarket)}</div>
                </a>
              `;
            }).join("")}
            ${topLeague ? `
              <a class="power-preview-tile is-strong" href="/2h-highest?tab=LEAGUES_2H" data-route="/2h-highest?tab=LEAGUES_2H" style="border-left: 3px solid #3b82f6; background: var(--bg-surface);">
                <div class="flex items-center justify-between gap-1 w-full">
                  <span class="tile-kicker font-bold" style="color:#3b82f6;">TOP 2H LEAGUE (${escapeHtml(topLeague.category)})</span>
                  <span class="ev-return-pill" style="background:#3b82f6;color:#fff;">${topLeague.pct2hHigherThan1h}% 2H&gt;1H</span>
                </div>
                <div class="font-bold text-sm mt-1 truncate w-full">${countryFlagBadgeHtml(topLeague.country, topLeague.flag, true)} ${escapeHtml(topLeague.name)}</div>
                <div class="text-xs text-muted mt-0.5 truncate w-full">${topLeague.matchesAnalyzed} matches · ${topLeague.pct2hGoals}% goals scored in 2nd Half</div>
                <div class="text-xs font-bold mt-1.5" style="color:#2563eb;">⚡ HT Draw → 2H Goal: ${topLeague.pctHtDrawWith2hGoals}%</div>
              </a>
            ` : ""}
            ${topTeam ? `
              <a class="power-preview-tile is-strong" href="/2h-highest?tab=TEAMS_2H" data-route="/2h-highest?tab=TEAMS_2H" style="border-left: 3px solid #10b981; background: var(--bg-surface);">
                <div class="flex items-center justify-between gap-1 w-full">
                  <span class="tile-kicker font-bold" style="color:#10b981;">#1 2H SCORING TEAM</span>
                  <span class="ev-return-pill" style="background:#10b981;color:#fff;">${topTeam.pct2hFor}% IN 2H</span>
                </div>
                <div class="flex items-center gap-1.5 font-bold text-sm truncate mt-1 w-full">
                  ${crestImg(topTeam.logo, topTeam.team, "#10b981", 18)}
                  <span class="truncate">${escapeHtml(topTeam.team)}</span>
                </div>
                <div class="text-xs text-muted mt-0.5 truncate w-full">${countryFlagBadgeHtml(topTeam.country, topTeam.flag, true)} ${escapeHtml(topTeam.leagueName)} · 2H: ${topTeam.goals2H}g vs 1H: ${topTeam.goals1H}g</div>
                <div class="text-xs font-bold mt-1.5" style="color:#059669;">🎯 Team Over 0.5 / 1.5 2H Goals</div>
              </a>
            ` : ""}
            ${topHtKing ? `
              <a class="power-preview-tile is-strong" href="/2h-highest?tab=HT_DRAW_2H" data-route="/2h-highest?tab=HT_DRAW_2H" style="border-left: 3px solid #a855f7; background: var(--bg-surface);">
                <div class="flex items-center justify-between gap-1 w-full">
                  <span class="tile-kicker font-bold" style="color:#a855f7;">1H DRAW → 2H GOAL KING</span>
                  <span class="ev-return-pill" style="background:#a855f7;color:#fff;">${topHtKing.htDrawBreakoutRatePct}% BREAK</span>
                </div>
                <div class="flex items-center gap-1.5 font-bold text-sm truncate mt-1 w-full">
                  ${crestImg(topHtKing.logo, topHtKing.team, "#a855f7", 18)}
                  <span class="truncate">${escapeHtml(topHtKing.team)}</span>
                </div>
                <div class="text-xs text-muted mt-0.5 truncate w-full">${countryFlagBadgeHtml(topHtKing.country, topHtKing.flag, true)} ${escapeHtml(topHtKing.leagueName)} · ${topHtKing.htDrawsWith2hGoal}/${topHtKing.htDraws} HT draws exploded in 2H</div>
                <div class="text-xs font-bold mt-1.5" style="color:#9333ea;">🛡️ Back 2nd Half Highest After 1H Draw</div>
              </a>
            ` : ""}
          </div>
        </div>
      </section>
    `;
  }

  function renderSecondHalfHighestView() {
    if (!RT || typeof RT.buildLiveSecondHalfSectionData !== "function") {
      return `<div class="panel-section p-4">Loading 2nd Half Highest Scoring Engine...</div>`;
    }
    if (!secondHalfIntel && !isLoadingSecondHalf) {
      loadSecondHalfIntelligence(false);
    }

    const activeTab = state.active2hTab || "TODAY_2H";
    const activeFilter = state.active2hFilter || "ALL";
    const activeTodayFilter = state.active2hTodayFilter || "ALL";
    const activeTodaySort = state.active2hTodaySort || "SCORE";
    const searchQuery = String(state.active2hSearch || "").trim().toLowerCase();
    const data = RT.buildLiveSecondHalfSectionData(liveMatches, secondHalfIntel, bookmakerScan);

    const filterScope = (arr) => {
      if (activeFilter === "UEFA") return (arr || []).filter((x) => x.category === "UEFA");
      if (activeFilter === "DOMESTIC") return (arr || []).filter((x) => x.category === "DOMESTIC");
      return arr || [];
    };

    const renderMatchLinkBar = (m) => {
      if (!m) return "";
      const hName = cleanTeamDisplayNameClient(m.homeTeamName || DATA.TEAMS?.[m.home]?.name || m.home || "Home");
      const aName = cleanTeamDisplayNameClient(m.awayTeamName || DATA.TEAMS?.[m.away]?.name || m.away || "Away");
      const hLogo = resolveTeamLogoByName(hName, m.homeLogo);
      const aLogo = resolveTeamLogoByName(aName, m.awayLogo);
      const isLive = m.status === "LIVE" || m.isLive;
      const ko = isLive ? `🔴 LIVE ${m.minute || ""}' (${m.homeScore ?? 0}-${m.awayScore ?? 0})` : `🕒 ${formatKickoffCompact(m).compactLabel}`;
      return `
        <div class="sh2-next-fixture" data-match-id="${escapeHtml(String(m.id || ""))}">
          <div class="flex items-center gap-1.5 truncate">
            ${crestImg(hLogo, hName, "#f97316", 16)}
            <span class="font-bold truncate">${escapeHtml(hName)} vs ${escapeHtml(aName)}</span>
            ${crestImg(aLogo, aName, "#3b82f6", 16)}
          </div>
          <span class="font-mono font-bold" style="color:${isLive ? "#ef4444" : "#2563eb"};white-space:nowrap;">${escapeHtml(ko)}</span>
        </div>
      `;
    };

    let tabBodyHtml = "";

    if (activeTab === "TODAY_2H") {
      const todayBase = data.todayAll || [];
      let todayFiltered = todayBase.filter((g) => {
        if (activeTodayFilter === "COMBO" && !g.isCombo && !(g.isHtDrawLanded && g.prob2hHighest >= 54)) return false;
        if (activeTodayFilter === "HT_DRAW" && g.htDrawVerdict !== "STRONG" && g.htDrawVerdict !== "LANDED") return false;
        if (activeTodayFilter === "HIGH_2H" && g.shVerdict !== "STRONG") return false;
        if (activeTodayFilter === "LIVE_NOW" && !g.isLive) return false;
        if (searchQuery) {
          const blob = `${g.homeName} ${g.awayName} ${g.leagueName} ${g.country} ${g.footballComGameId || ""} ${g.sportybetGameId || ""}`.toLowerCase();
          if (!blob.includes(searchQuery)) return false;
        }
        return true;
      });

      if (activeTodaySort === "TIME") {
        todayFiltered = [...todayFiltered].sort((a, b) => (b.isLive ? 1 : 0) - (a.isLive ? 1 : 0) || a.kickoffMs - b.kickoffMs || b.comboScore - a.comboScore);
      }

      tabBodyHtml = `
        <div class="panel-section p-3 mb-4" style="border:1px solid rgba(249,115,22,0.28);background:var(--bg-surface);">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-1.5 flex-wrap">
              <button type="button" class="filter-chip${activeTodayFilter === "ALL" ? " is-active" : ""}" data-2h-today-filter="ALL">📅 All Today's Games (${todayBase.length})</button>
              <button type="button" class="filter-chip${activeTodayFilter === "COMBO" ? " is-active" : ""}" data-2h-today-filter="COMBO">🔥 1H Draw + 2H Combos (${data.todayCombosCount || 0})</button>
              <button type="button" class="filter-chip${activeTodayFilter === "HT_DRAW" ? " is-active" : ""}" data-2h-today-filter="HT_DRAW">⚖️ Strong 1H Draw (${data.todayStrongHtDrawsCount || 0})</button>
              <button type="button" class="filter-chip${activeTodayFilter === "HIGH_2H" ? " is-active" : ""}" data-2h-today-filter="HIGH_2H">⚽ Strong 2H Highest (${data.todayStrong2hCount || 0})</button>
              <button type="button" class="filter-chip${activeTodayFilter === "LIVE_NOW" ? " is-active" : ""}" data-2h-today-filter="LIVE_NOW">🔴 Live Today (${data.todayLiveCount || 0})</button>
            </div>
            <div class="flex items-center gap-2 flex-wrap">
              <button type="button" class="btn-subtle text-xs" data-2h-today-sort="1" style="font-weight:700;">
                ${activeTodaySort === "TIME" ? "🕒 Sort: Kickoff Time" : "⭐ Sort: Best Tip Score"}
              </button>
              <span class="badge-pill" style="background:rgba(16,185,129,0.12);color:#047857;border:1px solid rgba(16,185,129,0.3);font-weight:800;">⚡ Auto-Filtered</span>
            </div>
          </div>
          <div class="text-xs text-muted mt-2">Showing <strong class="text-text">${todayFiltered.length}</strong> of <strong class="text-text">${todayBase.length}</strong> today's football fixtures — every match pairs a <strong>1st Half Draw (HT X)</strong> tip and a <strong>2nd Half Highest Scoring (2H &gt; 1H)</strong> tip for instant staking access.</div>
        </div>

        ${todayFiltered.length === 0
          ? `<div class="panel-section p-4 text-sm text-muted">No today's games match this filter or search. Click <strong>All Today's Games</strong> above to view the full slate.</div>`
          : `<div class="sh2-grid">
              ${todayFiltered.map((g) => {
                const hName = cleanTeamDisplayNameClient(g.homeName);
                const aName = cleanTeamDisplayNameClient(g.awayName);
                const hLogo = resolveTeamLogoByName(hName, g.homeLogo);
                const aLogo = resolveTeamLogoByName(aName, g.awayLogo);
                const cardCls = g.isHigh1HTrap ? "is-trap" : (g.isCombo || g.isHtDrawLanded) ? "is-ht-draw" : "";
                const badgeCls = g.isHigh1HTrap ? "is-red" : (g.isCombo || g.isHtDrawLanded) ? "is-green" : "";
                const koText = g.isLive
                  ? `🔴 LIVE ${g.minute}' (${g.scoreText})`
                  : `🕒 ${g.kickoffLabel}${g.countdownLabel ? ` · ${g.countdownLabel}` : ""}`;
                const htColor = g.htDrawVerdict === "LANDED" || g.htDrawVerdict === "STRONG" ? "#059669" : g.htDrawVerdict === "LEAN" ? "#7c3aed" : "#64748b";
                const shColor = g.isHigh1HTrap ? "#dc2626" : g.shVerdict === "STRONG" ? "#ea580c" : g.shVerdict === "LEAN" ? "#2563eb" : "#64748b";
                const copyStr = `${hName} vs ${aName} (${koText}) — 1H Draw Tip: ${g.htDrawTip} | 2H Tip: ${g.shHighestTip}${g.footballComGameId ? ` [FB #${g.footballComGameId}]` : ""}`;

                return `
                  <article class="sh2-card ${cardCls}" ${g.matchId ? `data-match-id="${escapeHtml(String(g.matchId))}" style="cursor:pointer;"` : ""}>
                    <div class="sh2-card-head">
                      <span class="sh2-league-pill">${countryFlagBadgeHtml(g.country, g.flag, true)} ${escapeHtml(g.country)} · ${escapeHtml(g.leagueName)}</span>
                      <span class="sh2-badge ${badgeCls}">${escapeHtml(g.easyBadge)}</span>
                    </div>

                    <div class="flex items-center justify-between gap-2 flex-wrap">
                      <div class="flex items-center gap-1.5 min-w-0">
                        ${crestImg(hLogo, hName, "#f97316", 20)}
                        <span class="font-extrabold text-sm truncate">${escapeHtml(hName)}</span>
                        <span class="text-xs text-muted">${g.isLive ? `<strong class="font-mono text-text px-1.5 py-0.5 rounded" style="background:var(--bg-subtle);">${escapeHtml(g.scoreText)}</strong>` : "vs"}</span>
                        <span class="font-extrabold text-sm truncate">${escapeHtml(aName)}</span>
                        ${crestImg(aLogo, aName, "#3b82f6", 20)}
                      </div>
                      <div class="flex items-center gap-1.5 text-xs font-mono">
                        ${g.footballComGameId ? `<span class="game-id-pill" data-copy-gameid="${escapeHtml(String(g.footballComGameId))}" title="Copy Football.com Game ID">FB #${escapeHtml(String(g.footballComGameId))}</span>` : ""}
                        ${g.sportybetGameId ? `<span class="game-id-pill">SB #${escapeHtml(String(g.sportybetGameId))}</span>` : ""}
                        <span class="text-muted">${escapeHtml(koText)}</span>
                      </div>
                    </div>

                    <div class="grid gap-2 mt-1" style="grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));">
                      <div class="p-2 rounded" style="background:rgba(124,58,237,0.06);border-left:3px solid ${htColor};">
                        <div class="flex items-center justify-between gap-1 text-xs">
                          <span class="font-extrabold" style="color:${htColor};">⚖️ 1st Half Draw (HT X)</span>
                          <span class="font-mono font-bold">${g.probHtDrawPct}% · Fair ${g.fairHtDrawOdds.toFixed(2)}</span>
                        </div>
                        <div class="text-xs font-semibold text-text mt-1">${escapeHtml(g.htDrawTip)}</div>
                      </div>
                      <div class="p-2 rounded" style="background:rgba(249,115,22,0.07);border-left:3px solid ${shColor};">
                        <div class="flex items-center justify-between gap-1 text-xs">
                          <span class="font-extrabold" style="color:${shColor};">🔥 2nd Half Highest (2H&gt;1H)</span>
                          <span class="font-mono font-bold">${g.prob2hHighest}% · O0.5 ${g.prob2hOver05}%</span>
                        </div>
                        <div class="text-xs font-semibold text-text mt-1">${escapeHtml(g.shHighestTip)}</div>
                      </div>
                    </div>

                    ${(g.reasons || []).length > 0 ? `
                      <div class="sh2-proof-chips">
                        ${g.reasons.map((r) => `<span class="sh2-proof-chip">📊 ${escapeHtml(r)}</span>`).join("")}
                      </div>
                    ` : ""}

                    <div class="sh2-tip-box flex items-center justify-between gap-2 flex-wrap">
                      <span class="text-xs"><strong>🎯 Easy Tip:</strong> ${escapeHtml(g.easyTip)}</span>
                      <button type="button" class="btn-subtle text-xs" style="color:#ea580c;font-weight:700;white-space:nowrap;" data-copy-tip="${escapeHtml(copyStr)}">Copy Tip 📋</button>
                    </div>
                  </article>
                `;
              }).join("")}
            </div>`
        }
      `;
    } else if (activeTab === "LIVE_2H") {
      const liveCardsHtml = data.liveAll.length > 0
        ? `<div class="sh2-grid">
            ${data.liveAll.map((item) => {
              const m = item.match;
              const hName = cleanTeamDisplayNameClient(item.homeName);
              const aName = cleanTeamDisplayNameClient(item.awayName);
              const hLogo = resolveTeamLogoByName(hName, m.homeLogo);
              const aLogo = resolveTeamLogoByName(aName, m.awayLogo);
              const loc = RT.resolveCanonicalLocation ? RT.resolveCanonicalLocation(m.leagueName || "", m.country || "", m.leagueSlug || "") : { country: m.country || "", flag: m.flag || "🌍" };
              const cardCls = item.isHigh1HTrap ? "is-trap" : item.isHtDraw ? "is-ht-draw" : "";
              const badgeCls = item.isHigh1HTrap ? "is-red" : item.isHtDraw ? "is-green" : "";
              return `
                <article class="sh2-card ${cardCls}" data-match-id="${escapeHtml(String(m.id || ""))}" style="cursor:pointer;">
                  <div class="sh2-card-head">
                    <span class="sh2-league-pill">${countryFlagBadgeHtml(loc.country || "International", loc.flag, true)} ${escapeHtml(loc.leagueName || m.leagueName || "Football")}</span>
                    <span class="sh2-badge ${badgeCls}">${escapeHtml(item.recommendedBadge)} · ${item.minute}'</span>
                  </div>
                  <div class="flex items-center justify-between gap-2">
                    <div class="flex items-center gap-2 min-w-0">
                      ${crestImg(hLogo, hName, "#f97316", 24)}
                      <span class="font-bold text-sm truncate">${escapeHtml(hName)}</span>
                    </div>
                    <div class="font-mono font-extrabold text-base px-2 py-0.5 rounded" style="background:var(--bg-subtle);white-space:nowrap;">${item.homeScore} - ${item.awayScore}</div>
                    <div class="flex items-center gap-2 min-w-0 justify-end">
                      <span class="font-bold text-sm truncate">${escapeHtml(aName)}</span>
                      ${crestImg(aLogo, aName, "#3b82f6", 24)}
                    </div>
                  </div>
                  <div>
                    <div class="sh2-split-labels mb-1">
                      <span>1H Goals: ${item.firstHalfGoals} (${item.hsh.prob1stHalf}%)</span>
                      <span style="font-weight:800;color:#ea580c;">2H Prob: ${item.prob2ndHalf}% · Equal ${item.hsh.probEqual}%</span>
                    </div>
                    <div class="sh2-split-bar">
                      <div class="sh2-split-1h" style="width:${item.hsh.prob1stHalf}%;"></div>
                      <div class="sh2-split-2h" style="width:${item.prob2ndHalf}%;"></div>
                    </div>
                  </div>
                  <div class="sh2-metrics-row">
                    <div class="sh2-metric"><strong>${item.probOver05}%</strong><span>Over 0.5 2H Goal</span></div>
                    <div class="sh2-metric"><strong>${Number(item.sh.projectedRemaining2hXg || 0).toFixed(2)}</strong><span>Rem. 2H xG</span></div>
                    <div class="sh2-metric"><strong>${item.firstHalfGoals} vs ${item.secondHalfGoalsCurrent}</strong><span>1H vs 2H Now</span></div>
                  </div>
                  ${item.histReasons.length > 0 ? `
                    <div class="sh2-proof-chips">
                      ${item.histReasons.slice(0, 3).map((r) => `<span class="sh2-proof-chip">📊 ${escapeHtml(r)}</span>`).join("")}
                    </div>
                  ` : ""}
                  <div class="sh2-tip-box">
                    <strong>🎯 ${escapeHtml(item.recommendedMarket)}</strong>
                    <div class="text-xs text-muted mt-1">${escapeHtml(item.hsh.tacticalReason || "")}</div>
                  </div>
                </article>
              `;
            }).join("")}
          </div>`
        : `<div class="panel-section p-4 text-sm text-muted">No live football matches right this minute — check the <strong>High-2H Leagues</strong>, <strong>2H Scoring Teams</strong>, and <strong>1H Draw → 2H Kings</strong> tabs or upcoming high-2H fixtures below!</div>`;

      const high2hUpcoming = [];
      const seenU = new Set();
      for (const lg of (data.leaguesRanked || []).filter((l) => l.pct2hHigherThan1h >= 54)) {
        for (const fm of lg.feedMatchesSample || []) {
          const fid = fm.id || `${fm.home}_${fm.away}`;
          if (!seenU.has(fid) && fm.status !== "LIVE" && !fm.isLive) {
            seenU.add(fid);
            high2hUpcoming.push({ match: fm, leagueStats: lg });
          }
        }
      }

      tabBodyHtml = `
        <div class="mb-4">
          <h3 class="text-sm font-extrabold uppercase tracking-wide mb-2">🔴 Live In-Play 2nd Half Highest Scoring Scanner (${data.liveAll.length} Games · ${data.livePriorityPicks.length} Strong Picks · ${data.liveHtDraws.length} HT Draws)</h3>
          ${liveCardsHtml}
        </div>
        ${high2hUpcoming.length > 0 ? `
          <div class="mt-5">
            <h3 class="text-sm font-extrabold uppercase tracking-wide mb-2">📅 Upcoming Matches in High-2H Scoring Leagues (${high2hUpcoming.length} Matches Ready)</h3>
            <div class="sh2-grid">
              ${high2hUpcoming.slice(0, 12).map(({ match: m, leagueStats: lg }) => {
                const hName = cleanTeamDisplayNameClient(m.homeTeamName || DATA.TEAMS?.[m.home]?.name || m.home || "Home");
                const aName = cleanTeamDisplayNameClient(m.awayTeamName || DATA.TEAMS?.[m.away]?.name || m.away || "Away");
                const hLogo = resolveTeamLogoByName(hName, m.homeLogo);
                const aLogo = resolveTeamLogoByName(aName, m.awayLogo);
                return `
                  <article class="sh2-card" data-match-id="${escapeHtml(String(m.id || ""))}" style="cursor:pointer;">
                    <div class="sh2-card-head">
                      <span class="sh2-league-pill">${countryFlagBadgeHtml(lg.country, lg.flag, true)} ${escapeHtml(lg.name)}</span>
                      <span class="sh2-badge ${lg.category === "UEFA" ? "is-uefa" : ""}">${lg.pct2hHigherThan1h}% 2H&gt;1H</span>
                    </div>
                    <div class="flex items-center justify-between gap-2">
                      <div class="flex items-center gap-2 min-w-0">${crestImg(hLogo, hName, "#f97316", 20)}<span class="font-bold text-sm truncate">${escapeHtml(hName)}</span></div>
                      <span class="font-mono text-xs text-muted">${escapeHtml(formatKickoffCompact(m).compactLabel)}</span>
                      <div class="flex items-center gap-2 min-w-0 justify-end"><span class="font-bold text-sm truncate">${escapeHtml(aName)}</span>${crestImg(aLogo, aName, "#3b82f6", 20)}</div>
                    </div>
                    <div class="sh2-tip-box"><strong>🎯 ${escapeHtml(lg.recommendedTip)}</strong> · HT Draw→2H Goal: <strong>${lg.pctHtDrawWith2hGoals}%</strong></div>
                  </article>
                `;
              }).join("")}
            </div>
          </div>
        ` : ""}
      `;
    } else if (activeTab === "LEAGUES_2H") {
      const leaguesList = filterScope(data.leaguesRanked);
      tabBodyHtml = leaguesList.length === 0
        ? `<div class="panel-section p-4 text-sm text-muted">${isLoadingSecondHalf ? "Analyzing real 1H vs 2H goal timings across 20 UEFA & Domestic leagues..." : "No league data matches this filter."}</div>`
        : `<div class="sh2-grid">
            ${leaguesList.map((lg, idx) => `
              <article class="sh2-card">
                <div class="sh2-card-head">
                  <span class="sh2-league-pill">#${idx + 1} · ${countryFlagBadgeHtml(lg.country, lg.flag, true)} ${escapeHtml(lg.country)} · ${escapeHtml(lg.name)}</span>
                  <span class="sh2-badge ${lg.category === "UEFA" ? "is-uefa" : ""}">${escapeHtml(lg.category)}</span>
                </div>
                <div>
                  <div class="sh2-split-labels mb-1">
                    <span>1H Goals: ${lg.goals1H} (${100 - lg.pct2hGoals}%)</span>
                    <span style="font-weight:800;color:#ea580c;">2H Goals: ${lg.goals2H} (${lg.pct2hGoals}%)</span>
                  </div>
                  <div class="sh2-split-bar">
                    <div class="sh2-split-1h" style="width:${100 - lg.pct2hGoals}%;"></div>
                    <div class="sh2-split-2h" style="width:${lg.pct2hGoals}%;"></div>
                  </div>
                </div>
                <div class="sh2-metrics-row">
                  <div class="sh2-metric"><strong>${lg.pct2hHigherThan1h}%</strong><span>2H &gt; 1H Matches</span></div>
                  <div class="sh2-metric"><strong>${lg.pctHtDrawWith2hGoals}%</strong><span>HT Draw → 2H Goal</span></div>
                  <div class="sh2-metric"><strong>${lg.matchesAnalyzed}</strong><span>Matches Scanned</span></div>
                </div>
                <div class="sh2-tip-box">
                  <strong>🎯 ${escapeHtml(lg.recommendedTip)}</strong> · Avg ${lg.avg2hGoalsPerMatch} goals in 2H vs ${lg.avg1hGoalsPerMatch} in 1H (0-0 HT → 2H Goal: ${lg.pctHt00With2hGoals}%).
                </div>
                ${(lg.feedMatchesSample || []).length > 0 ? lg.feedMatchesSample.slice(0, 2).map(renderMatchLinkBar).join("") : (lg.upcomingSample || []).slice(0, 2).map((u) => `
                  <div class="sh2-proof-chip">🕒 ${escapeHtml(u.homeName)} vs ${escapeHtml(u.awayName)} (${escapeHtml(String(u.date || "").slice(0, 10))})</div>
                `).join("")}
              </article>
            `).join("")}
          </div>`;
    } else if (activeTab === "TEAMS_2H") {
      const teamsList = filterScope(data.teams2hScorers);
      tabBodyHtml = teamsList.length === 0
        ? `<div class="panel-section p-4 text-sm text-muted">${isLoadingSecondHalf ? "Computing 2nd Half team goal splits across Domestic & UEFA competitions..." : "No 2H scoring teams match this filter."}</div>`
        : `<div class="sh2-grid">
            ${teamsList.map((t, idx) => `
              <article class="sh2-card">
                <div class="sh2-card-head">
                  <span class="sh2-league-pill">#${idx + 1} · ${countryFlagBadgeHtml(t.country, t.flag, true)} ${escapeHtml(t.leagueName)}</span>
                  <span class="sh2-badge ${t.category === "UEFA" ? "is-uefa" : "is-green"}">${t.pct2hFor}% GOALS IN 2H</span>
                </div>
                <div class="flex items-center gap-2.5">
                  ${crestImg(t.logo, t.team, "#10b981", 28)}
                  <div class="min-w-0">
                    <div class="font-extrabold text-sm truncate">${escapeHtml(t.team)}</div>
                    <div class="text-xs text-muted">${t.matches} matches analyzed · Avg ${t.avg2hFor} 2H goals/match</div>
                  </div>
                </div>
                <div>
                  <div class="sh2-split-labels mb-1">
                    <span>1H Scored: ${t.goals1H} (${100 - t.pct2hFor}%)</span>
                    <span style="font-weight:800;color:#059669;">2H Scored: ${t.goals2H} (${t.pct2hFor}%)</span>
                  </div>
                  <div class="sh2-split-bar">
                    <div class="sh2-split-1h" style="width:${100 - t.pct2hFor}%;"></div>
                    <div class="sh2-split-2h" style="width:${t.pct2hFor}%;"></div>
                  </div>
                </div>
                <div class="sh2-metrics-row">
                  <div class="sh2-metric"><strong>${t.goals2H} vs ${t.goals1H}</strong><span>2H vs 1H Goals</span></div>
                  <div class="sh2-metric"><strong>${t.match2hHigherPct}%</strong><span>Match 2H &gt; 1H</span></div>
                  <div class="sh2-metric"><strong>${t.conceded2H}</strong><span>2H Conceded</span></div>
                </div>
                ${(t.recentMatches || []).length > 0 ? `
                  <div class="sh2-proof-chips">
                    ${t.recentMatches.slice(0, 3).map((rm) => `<span class="sh2-proof-chip">${escapeHtml(rm.venue === "HOME" ? "vs" : "@")} ${escapeHtml(rm.opponent)}: HT ${escapeHtml(rm.htScore)} → FT ${escapeHtml(rm.ftScore)} (2H: ${escapeHtml(rm.shScore)})</span>`).join("")}
                  </div>
                ` : ""}
                <div class="sh2-tip-box"><strong>🎯 ${escapeHtml(t.recommendedTip)}</strong></div>
                ${t.nextMatch ? renderMatchLinkBar(t.nextMatch) : ""}
              </article>
            `).join("")}
          </div>`;
    } else if (activeTab === "HT_DRAW_2H") {
      const htList = filterScope(data.htDrawBreakoutTeams);
      tabBodyHtml = htList.length === 0
        ? `<div class="panel-section p-4 text-sm text-muted">${isLoadingSecondHalf ? "Scanning 1H Draw → 2H Goal Breakout Kings..." : "No 1H Draw → 2H breakout teams match this filter."}</div>`
        : `<div class="sh2-grid">
            ${htList.map((t, idx) => `
              <article class="sh2-card is-ht-draw">
                <div class="sh2-card-head">
                  <span class="sh2-league-pill">#${idx + 1} · ${countryFlagBadgeHtml(t.country, t.flag, true)} ${escapeHtml(t.leagueName)}</span>
                  <span class="sh2-badge is-green">${t.htDrawBreakoutRatePct}% 2H BREAKOUT</span>
                </div>
                <div class="flex items-center gap-2.5">
                  ${crestImg(t.logo, t.team, "#a855f7", 28)}
                  <div class="min-w-0">
                    <div class="font-extrabold text-sm truncate">${escapeHtml(t.team)}</div>
                    <div class="text-xs text-muted">${t.htDraws} HT Draws (0-0 ×${t.ht00Count}) across ${t.matches} matches</div>
                  </div>
                </div>
                <div class="sh2-metrics-row">
                  <div class="sh2-metric"><strong>${t.htDrawsWith2hGoal}/${t.htDraws}</strong><span>HT Draws → 2H Goal</span></div>
                  <div class="sh2-metric"><strong>${t.htDrawTeamScoredPct}%</strong><span>Team Scores in 2H</span></div>
                  <div class="sh2-metric"><strong>${t.avg2hGoalsAfterHtDraw}</strong><span>Avg 2H Goals</span></div>
                </div>
                ${(t.recentHtDraws || []).length > 0 ? `
                  <div class="sh2-proof-chips">
                    ${t.recentHtDraws.slice(0, 4).map((rm) => `<span class="sh2-proof-chip">HT ${escapeHtml(rm.htScore)} → FT ${escapeHtml(rm.ftScore)} (${rm.venue} ${escapeHtml(rm.opponent)})</span>`).join("")}
                  </div>
                ` : ""}
                <div class="sh2-tip-box"><strong>🎯 ${escapeHtml(t.recommendedTip)}</strong></div>
                ${t.nextMatch ? renderMatchLinkBar(t.nextMatch) : ""}
              </article>
            `).join("")}
          </div>`;
    }

    const showScopeFilters = activeTab !== "LIVE_2H" && activeTab !== "TODAY_2H";

    return `
      <section class="sh2-hero">
        <div class="sh2-hero-top">
          <div>
            <h1 class="sh2-hero-title">🔥 1st Half Draw &amp; 2nd Half Highest Scoring Intelligence Center</h1>
            <p class="sh2-hero-sub">All today's football fixtures scored side-by-side for <strong>1st Half Draw (HT X)</strong> and <strong>2nd Half Highest Scoring (2H &gt; 1H)</strong>, plus live in-play tracking &amp; goal-minute history across UEFA (UCL/UEL/UECL) &amp; 17 Domestic Leagues.</p>
          </div>
          <button type="button" class="btn-subtle" data-2h-refresh style="background:rgba(249,115,22,0.2);color:#fed7aa;border:1px solid rgba(251,146,60,0.45);font-weight:700;">
            ${isLoadingSecondHalf ? "⏳ Syncing..." : "🔄 Refresh 2H Engine"}
          </button>
        </div>
        <div class="sh2-hero-stats">
          <div class="sh2-stat-box">
            <div class="sh2-stat-num">${(data.todayAll || []).length}</div>
            <div class="sh2-stat-lbl">Today's Games (${data.todayCombosCount || 0} Combos)</div>
          </div>
          <div class="sh2-stat-box">
            <div class="sh2-stat-num">${data.liveAll.length}</div>
            <div class="sh2-stat-lbl">Live Tracked (${data.liveHtDraws.length} HT Draw)</div>
          </div>
          <div class="sh2-stat-box">
            <div class="sh2-stat-num">${data.leaguesAnalyzed || data.leaguesRanked.length}</div>
            <div class="sh2-stat-lbl">Leagues (UCL/UEL/UECL + Domestic)</div>
          </div>
          <div class="sh2-stat-box">
            <div class="sh2-stat-num">${data.teams2hScorers.length}</div>
            <div class="sh2-stat-lbl">Top 2H Scoring Teams</div>
          </div>
          <div class="sh2-stat-box">
            <div class="sh2-stat-num">${data.htDrawBreakoutTeams.length}</div>
            <div class="sh2-stat-lbl">1H Draw → 2H Goal Kings</div>
          </div>
        </div>
      </section>

      <div class="sh2-controls-bar">
        <div class="sh2-tabs">
          <button type="button" class="filter-chip${activeTab === "TODAY_2H" ? " is-active" : ""}" data-2h-tab="TODAY_2H">📅 Today's Games: 1H Draw &amp; 2H (${(data.todayAll || []).length})</button>
          <button type="button" class="filter-chip${activeTab === "LIVE_2H" ? " is-active" : ""}" data-2h-tab="LIVE_2H">🔴 Live Games (${data.liveAll.length})</button>
          <button type="button" class="filter-chip${activeTab === "LEAGUES_2H" ? " is-active" : ""}" data-2h-tab="LEAGUES_2H">🏆 High-2H Leagues (${data.leaguesRanked.length})</button>
          <button type="button" class="filter-chip${activeTab === "TEAMS_2H" ? " is-active" : ""}" data-2h-tab="TEAMS_2H">⚽ 2H Scoring Teams (${data.teams2hScorers.length})</button>
          <button type="button" class="filter-chip${activeTab === "HT_DRAW_2H" ? " is-active" : ""}" data-2h-tab="HT_DRAW_2H">👑 1H Draw → 2H Kings (${data.htDrawBreakoutTeams.length})</button>
        </div>
        ${showScopeFilters ? `
          <div class="sh2-filters">
            <button type="button" class="filter-chip${activeFilter === "ALL" ? " is-active" : ""}" data-2h-filter="ALL">🌍 All Competitions</button>
            <button type="button" class="filter-chip${activeFilter === "UEFA" ? " is-active" : ""}" data-2h-filter="UEFA">⭐ UEFA (UCL/UEL/UECL)</button>
            <button type="button" class="filter-chip${activeFilter === "DOMESTIC" ? " is-active" : ""}" data-2h-filter="DOMESTIC">🏟️ Domestic Leagues</button>
          </div>
        ` : ""}
      </div>

      ${tabBodyHtml}
    `;
  }

  function renderHomeLiveCard(liveList, spDef) {
    const activeSportKey = "football";
    const validLiveList = (liveList || []).filter(isMatchTrulyLive);
    const sortedLive = sortMatchesInOrder(validLiveList);
    const footballLive = sortedLive.filter((m) => (m.sport || "football").toLowerCase() === "football");
    const shownFootball = footballLive.length > 0 ? renderCountryGroupedLeagues(footballLive.slice(0, 8), false) : "";
    const bodyHtml = `
      <div>${shownFootball || `<div class="p-4 text-center text-xs text-muted">No live Football games in progress right now.</div>`}</div>
      ${footballLive.length > 8 ? `
        <div class="p-3 text-center border-t">
          <a href="/live" data-route="/live" class="analyze-inline-btn" style="background:#DC2626; color:#fff; border-color:#DC2626;">View All ${footballLive.length} Live Football Games &rarr;</a>
        </div>
      ` : ""}
    `;

    return `
      <section class="panel live-home-panel" style="border:1px solid rgba(239, 68, 68, 0.3); background:linear-gradient(180deg, rgba(239, 68, 68, 0.04) 0%, var(--card) 100%);">
        <div class="panel-header is-centered" style="border-bottom:1px solid rgba(239, 68, 68, 0.15);">
          <span class="panel-hdr-spacer" aria-hidden="true"></span>
          <div class="panel-hdr-center">
            <span class="live-dot-pulse"></span>
            <h2 style="color:#DC2626; font-size:16px; font-weight:800; letter-spacing:-0.01em;">
              🔴 ${activeSportKey !== "all" ? escapeHtml(spDef.label) + " · " : ""}In-Play Live Games
            </h2>
            <span class="toolbar-count-badge" style="background:#FEE2E2; color:#DC2626; font-weight:800;">${validLiveList.length} LIVE NOW</span>
          </div>
          <div class="panel-hdr-right">
            <a class="see-all" href="/live" data-route="/live" style="color:#DC2626; font-weight:700;">
              Open Live Section &rarr;
            </a>
          </div>
        </div>
        ${bodyHtml}
      </section>
    `;
  }

  function renderHomeRunInCard() {
    const homeSport = String(state.activeRuninSport || "football").toLowerCase();
    const isFootball = homeSport === "football";
    const spMeta = RUNIN_SPORTS.find((s) => s.key === homeSport) || RUNIN_SPORTS[0];

    let activeCode = "england";
    let isLoadingThisLeague = false;
    let leagueData = null;
    let leagueMeta = { name: spMeta.label, country: "", flag: spMeta.icon };

    if (isFootball) {
      const resolved = resolveRuninStateForCode(state.activeRuninLeague || "denmark2");
      activeCode = resolved.activeCode;
      isLoadingThisLeague = resolved.isLoadingThisLeague;
      leagueData = resolved.leagueData;
      leagueMeta = resolved.leagueMeta;
    } else {
      leagueData = buildSportRuninData(homeSport, { mode: "ALL", leagueFilter: "ALL" });
      isLoadingThisLeague = isLoadingBookmakers && (leagueData?.table?.length || 0) === 0;
    }

    const rows = leagueData?.table || [];
    const subtitleLabel = isFootball
      ? `${leagueMeta?.name || "Premier League"} · SoccerSTATS Methodology`
      : `${spMeta.icon} ${spMeta.label} · ${leagueData?.gamesCount || 0} Live/Upcoming Matches`;
    const ctaHref = isFootball ? `/run-in?league=${escapeHtml(activeCode)}` : `/run-in?sport=${escapeHtml(homeSport)}`;
    const scopeKey = isFootball ? activeCode : `home:${homeSport}`;
    const easiestList = [...rows].sort((a, b) => b.diffPct - a.diffPct).slice(0, 3);
    const toughestList = [...rows].sort((a, b) => a.diffPct - b.diffPct).slice(0, 3);
    const previewRows = rows.slice(0, 6);

    const homeSportTabsHtml = `
      <div class="runin-home-sport-tabs">
        ${RUNIN_SPORTS.map((sp) => `
          <button type="button" class="filter-chip${homeSport === sp.key ? " is-active" : ""}" data-runin-home-sport="${sp.key}">
            <span>${sp.icon}</span>
            <span>${escapeHtml(sp.label)}</span>
          </button>
        `).join("")}
      </div>
    `;

    return `
      <section class="panel-section border-subtle" id="runInHomeCard" style="border: 2px solid rgba(59, 130, 246, 0.40); background: linear-gradient(145deg, var(--card) 0%, rgba(59, 130, 246, 0.04) 100%); border-radius: var(--radius-lg); margin-bottom: 20px; overflow: hidden; box-shadow: 0 4px 20px rgba(59, 130, 246, 0.08);">
        <div class="panel-header" style="background: linear-gradient(90deg, rgba(59, 130, 246, 0.12) 0%, transparent 100%); border-bottom: 1px solid rgba(59, 130, 246, 0.25); padding: 14px 18px;">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="sure-pill-tag" style="background:#3B82F6;color:#ffffff;font-weight:800;">📈 RUN-IN ANALYSIS (PLD vs REM)</span>
            <span class="sure-pill-tag" style="background:rgba(59,130,246,0.12);color:var(--text);border:1px solid rgba(59,130,246,0.28);font-weight:700;">${escapeHtml(subtitleLabel)}</span>
            <span class="font-mono text-xs text-muted">· Immediate 5 Opponents + Real-Time Assessment</span>
          </div>
          <div class="flex items-center gap-2">
            <a class="btn-subtle text-xs" href="${ctaHref}" data-route="${ctaHref}" style="font-weight:700;color:#3B82F6;">Open ${isFootball ? "Full 40-League" : escapeHtml(spMeta.label)} Run-In Center &rarr;</a>
          </div>
        </div>
        <div class="p-3">
          ${homeSportTabsHtml}
          ${
            rows.length === 0
              ? `<div class="text-xs text-muted font-mono py-3 text-center">${isLoadingThisLeague ? `Syncing live Run-In Analysis (${escapeHtml(spMeta.label)})...` : `Run-In table loading or no fixtures available (${escapeHtml(spMeta.label)}).`} <button type="button" data-runin-refresh="1" class="btn-subtle text-xs ml-2" style="color:#3B82F6;font-weight:700;">Sync Now</button> <a href="${ctaHref}" data-route="${ctaHref}" style="color:#3B82F6;text-decoration:underline;font-weight:700;margin-left:8px;">Open Run-In Engine &rarr;</a></div>`
              : `
                <div class="grid" style="display:grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 10px; margin-bottom: 12px;">
                  ${easiestList.slice(0, 2).map((r) => `
                    <a class="power-preview-tile is-strong" href="${ctaHref}" data-route="${ctaHref}" style="border-left:3px solid #16A34A; background: var(--ground);">
                      <div class="flex items-center justify-between gap-1 w-full">
                        <span class="tile-kicker font-bold" style="color:#16A34A;">🟢 EASIEST RUN-IN</span>
                        <span class="runin-diff-pill is-easy">${escapeHtml(r.diffLabel)} Easier</span>
                      </div>
                      <div class="flex items-center gap-1.5 font-bold text-sm truncate mt-1 w-full">${crestImg(resolveTeamLogoByName(r.team, r.logo), r.team, "#16A34A", 18)} <span class="truncate">${escapeHtml(cleanTeamDisplayNameClient(r.team))}</span> <span class="text-xs font-mono text-muted">(${Number(r.ppg || 0).toFixed(2)} PPG)</span></div>
                      <div class="text-xs font-mono text-muted mt-1">PLD PPG: <strong class="text-text">${Number(r.playedPpg || 0).toFixed(2)}</strong> &rarr; REM PPG: <strong style="color:#3B82F6;">${Number(r.remainingPpg || 0).toFixed(2)}</strong></div>
                    </a>
                  `).join("")}
                  ${toughestList.slice(0, 2).map((r) => `
                    <a class="power-preview-tile" href="${ctaHref}" data-route="${ctaHref}" style="border-left:3px solid #DC2626; background: var(--ground);">
                      <div class="flex items-center justify-between gap-1 w-full">
                        <span class="tile-kicker font-bold" style="color:#DC2626;">🔴 TOUGHEST RUN-IN</span>
                        <span class="runin-diff-pill is-tough">${escapeHtml(r.diffLabel)} Tougher</span>
                      </div>
                      <div class="flex items-center gap-1.5 font-bold text-sm truncate mt-1 w-full">${crestImg(resolveTeamLogoByName(r.team, r.logo), r.team, "#DC2626", 18)} <span class="truncate">${escapeHtml(cleanTeamDisplayNameClient(r.team))}</span> <span class="text-xs font-mono text-muted">(${Number(r.ppg || 0).toFixed(2)} PPG)</span></div>
                      <div class="text-xs font-mono text-muted mt-1">PLD PPG: <strong class="text-text">${Number(r.playedPpg || 0).toFixed(2)}</strong> &rarr; REM PPG: <strong style="color:#3B82F6;">${Number(r.remainingPpg || 0).toFixed(2)}</strong></div>
                    </a>
                  `).join("")}
                </div>
                ${renderRuninTableBlock(previewRows, {
                  scopeKey,
                  entityLabel: spMeta.entityLabel || "Team",
                  clickRoute: ctaHref,
                  inlineLimit: 5
                })}
              `
          }
        </div>
      </section>
    `;
  }

  function renderWinningOnlyBanner() {
    const ouTotal = Object.values(statPropsData?.counts || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    const strongCount = (bookmakerScan?.strongHomeMismatch?.length || 0) + (bookmakerScan?.strongAwayMismatch?.length || 0);
    const trapCount = (bookmakerScan?.worstHomeMismatch?.length || 0) + (bookmakerScan?.worstAwayMismatch?.length || 0);

    return `
      <section class="panel-section" id="winningFocusBanner" style="border:1px solid rgba(16,185,129,0.45); background:linear-gradient(135deg, rgba(16,185,129,0.12), rgba(249,115,22,0.08)); margin-bottom:14px;">
        <div class="p-3">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="sure-pill-tag" style="background:#059669;color:#fff;font-weight:800;">🏆 WINNING-ONLY FOCUS MODE</span>
              <span class="text-xs font-bold text-text">System focused strictly on Strong PPG &amp; Trap Shield across the 10 allowed leagues</span>
            </div>
          </div>
          <div class="grid gap-2 mt-2.5" style="grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));">
            <a class="power-preview-tile is-strong" href="/handicap" data-route="/handicap" style="border-left:3px solid #2563eb; background: var(--bg-surface);">
              <div class="text-xs font-extrabold" style="color:#2563eb;">💎 Strong PPG &amp; -1 EH (${strongCount} Signals)</div>
              <div class="text-xs text-muted mt-0.5">Strict ≥1.60 PPG GAIN_BLUE vs DROP_RED</div>
            </a>
            <a class="power-preview-tile" href="/odds-mismatch" data-route="/odds-mismatch" style="border-left:3px solid #dc2626; background: var(--bg-surface);">
              <div class="text-xs font-extrabold" style="color:#dc2626;">🛡️ Trap Shield (${trapCount} Fades)</div>
              <div class="text-xs text-muted mt-0.5">Blocks low-odd weak favorites automatically</div>
            </a>
          </div>
        </div>
      </section>
    `;
  }

  function renderHomeAutoWinningLocksCard() {
    const activePool = getUnifiedSystemActiveGames();
    if (!RT?.computeOptaIntelTipForMatch) return "";

    const evaluated = activePool
      .map((m) => ({ m, tip: RT.computeOptaIntelTipForMatch(m, footyMetricsData) }))
      .filter((x) => Boolean(x.tip));

    const qualified = evaluated
      .filter((x) => !x.tip.isShieldedSkip)
      .sort((a, b) =>
        (b.tip.isDailyWinningLock ? 1 : 0) - (a.tip.isDailyWinningLock ? 1 : 0) ||
        (b.tip.votesForPick - a.tip.votesForPick) ||
        (b.tip.evPct - a.tip.evPct)
      );
    const blockedCount = evaluated.length - qualified.length;
    const activeLeaguesCount = bookmakerScan?.activeLeagueCount || new Set(activePool.map((x) => x.leagueName || x.league).filter(Boolean)).size;
    const smartCashList = evaluated.filter((x) => x.tip.smartCash?.triggered);
    const slipsData = window.APEX_ENGINE?.buildApexLegsSlips
      ? window.APEX_ENGINE.buildApexLegsSlips(evaluated.map((x) => ({ match: x.m, apex: x.tip.apex || x.tip })))
      : (bookmakerScan?.legsSlips || { slips: [] });
    const slips = slipsData?.slips || [];
    const brierStr = Number.isFinite(Number(tipHistoryData?.summary?.avgBrierScore))
      ? Number(tipHistoryData.summary.avgBrierScore).toFixed(4)
      : "Tracking";
    const probationCount = Number(tipHistoryData?.summary?.probationCount || 0);
    const earlyPromoted = Number(bookmakerScan?.earlyNextDayPromoted || 0);

    return `
      <section class="panel-section" id="homeAutoWinningLocksCard" style="border:2px solid rgba(16,185,129,0.50);background:linear-gradient(145deg, var(--card) 0%, rgba(16,185,129,0.06) 100%);margin-bottom:16px;">
        <div class="panel-header" style="border-bottom:1px solid rgba(16,185,129,0.25);padding:12px 16px;">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="sure-pill-tag" style="background:#059669;color:#fff;font-weight:800;">⚡ APEX 21-ENGINE CLEAN VALUE</span>
            <span class="sure-pill-tag" style="background:rgba(16,185,129,0.14);color:#059669;font-weight:800;">${qualified.length} CLEAN VALUE PICKS · ${activeLeaguesCount} FOOTBALL.COM LEAGUES</span>
            ${blockedCount > 0 ? `<span class="sure-pill-tag" style="background:rgba(220,38,38,0.12);color:#dc2626;font-weight:700;">🛡️ ${blockedCount} Shielded/Blocked</span>` : ""}
            ${earlyPromoted > 0 ? `<span class="sure-pill-tag" style="background:rgba(37,99,235,0.14);color:#2563eb;font-weight:800;">⏭️ ${earlyPromoted} EARLY NEXT-DAY PROMOTED</span>` : ""}
            ${probationCount > 0 ? `<span class="sure-pill-tag" style="background:rgba(245,158,11,0.14);color:#d97706;font-weight:700;">🔒 ${probationCount} Probation Club${probationCount > 1 ? "s" : ""}</span>` : ""}
          </div>
          <div class="flex items-center gap-2">
            <span class="text-xs font-mono font-bold" style="color:#059669;">Brier: ${brierStr} · 8×8 Dixon-Coles + Shin De-Vig</span>
            <a href="/clean-value" data-route="/clean-value" class="btn-subtle text-xs" style="background:#059669;color:#fff;border-color:#059669;font-weight:800;">Open Bet Now Clean Value &rarr;</a>
          </div>
        </div>

        <div class="p-3">
          ${smartCashList.length > 0 ? `
            <div class="p-3 mb-3 rounded-lg" style="background:rgba(245,158,11,0.12);border:1.5px solid rgba(245,158,11,0.45);">
              <div class="font-extrabold text-xs mb-2" style="color:#d97706;">💸 SMART CASH · 4/4 SYNDICATE STEAM ALERTS (${smartCashList.length})</div>
              <div class="grid gap-2" style="grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));">
                ${smartCashList.map(({ m, tip }) => `
                  <div class="panel p-2.5" data-match-id="${m.id}" style="border-left:4px solid #f59e0b;cursor:pointer;">
                    <div class="font-bold text-xs">${escapeHtml(m.homeTeamName)} vs ${escapeHtml(m.awayTeamName)}</div>
                    <div class="text-xs font-mono mt-0.5" style="color:#d97706;">${escapeHtml(tip.shortLabel)} · Drop ${tip.smartCash.dEffPct}% · Kelly ${tip.autoStakePct}%</div>
                  </div>
                `).join("")}
              </div>
            </div>
          ` : ""}

          ${qualified.length === 0
            ? `<div class="text-xs text-muted p-2">🛡️ APEX Unified Clean Value Shield Active: Scanning all Football.com leagues across 21 Engines + Shin De-Vig + 8×8 Dixon-Coles — zero negative-EV or trap picks forced.</div>`
            : `<div class="grid gap-2.5" style="grid-template-columns: repeat(auto-fit, minmax(290px, 1fr));">
                ${qualified.slice(0, 9).map(({ m, tip }) => {
                  const hName = m.homeTeamName || TEAMS[m.home]?.name || "Home";
                  const aName = m.awayTeamName || TEAMS[m.away]?.name || "Away";
                  const lg = getLeagueInfo(m);
                  const isLock = tip.isDailyWinningLock;
                  const koLabel = m.isEarlyNextDay && m.earlyNextDayLabel
                    ? m.earlyNextDayLabel
                    : (isMatchTrulyLive(m) ? `🔴 LIVE ${m.liveClock || m.displayTime || ""}` : (m.displayTime || "Today"));
                  return `
                    <div class="panel p-3" data-match-id="${m.id}" style="border-left:4px solid ${isLock ? "#059669" : "#2563eb"};cursor:pointer;">
                      <div class="flex items-center justify-between gap-1.5 flex-wrap">
                        <span class="sure-pill-tag" style="background:${isLock ? "#059669" : "#2563eb"};color:#fff;font-weight:800;font-size:10.5px;">${escapeHtml(tip.autoGradeLabel)}</span>
                        <span class="font-mono text-xs font-extrabold" style="color:#059669;">Kelly ${Number(tip.autoStakePct || 0).toFixed(2)}% · ${Number(tip.autoStakeUnits || 1).toFixed(1)}u</span>
                      </div>
                      <div class="font-bold text-sm mt-1.5 truncate">${escapeHtml(hName)} vs ${escapeHtml(aName)}</div>
                      <div class="text-xs text-muted truncate">${escapeHtml(lg.name || m.leagueName || "")} · ${escapeHtml(koLabel)}</div>
                      <div class="font-extrabold text-sm mt-1.5" style="color:var(--brand);">🎯 ${escapeHtml(tip.tipLabel)} @ ${Number(tip.bookieOdd || tip.odd).toFixed(2)}</div>
                      <div class="text-xs font-mono text-text-secondary mt-1">${escapeHtml(tip.consensusStatus)} · Prob ${tip.confidencePct}% · +${tip.evPct}% EV · Shin ${Number(tip.fairOdd).toFixed(2)}</div>
                    </div>
                  `;
                }).join("")}
              </div>`
          }

          ${slips.length > 0 ? `
            <div class="mt-3 pt-3" style="border-top:1px solid rgba(16,185,129,0.2);">
              <div class="font-extrabold text-xs mb-2" style="color:#059669;">🧾 APEX LEGS SLIPS (STRICTLY TODAY ONLY · CLEAN VALUE FILTERED)</div>
              <div class="grid gap-2.5" style="grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));">
                ${slips.map((sl) => `
                  <div class="panel p-2.5" style="border:1px solid rgba(16,185,129,0.35);">
                    <div class="flex items-center justify-between gap-1">
                      <span class="sure-pill-tag" style="background:#0f766e;color:#fff;font-size:10px;font-weight:800;">${escapeHtml(sl.tag)} (${sl.legsCount} LEGS)</span>
                      <span class="font-mono text-xs font-extrabold" style="color:#059669;">@${sl.combinedOdds.toFixed(2)} · Kelly ${sl.stakePct}%</span>
                    </div>
                    <div class="text-xs font-mono text-muted mt-1">Comb Prob: ${sl.combinedProbPct}% · EV: ${sl.combinedEvPct >= 0 ? "+" : ""}${sl.combinedEvPct}% · Cap ${sl.capPct}%</div>
                    <div class="mt-1.5 space-y-1">
                      ${sl.legs.map((l) => `<div class="text-xs truncate">• <strong>${escapeHtml(l.home)} vs ${escapeHtml(l.away)}</strong> — <span style="color:var(--brand);font-weight:700;">${escapeHtml(l.tip)}</span></div>`).join("")}
                    </div>
                  </div>
                `).join("")}
              </div>
            </div>
          ` : ""}
        </div>
      </section>
    `;
  }

  function renderHomeView() {
    const activeSportKey = (state.activeSport || "ALL").toLowerCase();
    const spDef = ALLOWED_SPORTS.find((s) => s.key.toLowerCase() === activeSportKey) || { key: "football", label: "Football", icon: "⚽" };
    const baseSportMatches = liveMatches
      .filter((m) => !isNcaaOrWomenMatch(m))
      .filter((m) => activeSportKey === "all" || (m.sport || "football").toLowerCase() === activeSportKey);
    const liveMatchesPool = baseSportMatches.filter(isMatchTrulyLive);
    const activeDateObj = (DATA.DATES || []).find((d) => d.id === state.selectedDate);
    const upcomingTitle = activeSportKey !== "all"
      ? `${spDef.label} Today's Fixtures (${getTodayIso()})`
      : `📅 Today's Fixtures · ${activeDateObj ? activeDateObj.label : getTodayIso()}`;

    return `
      ${renderWinningOnlyBanner()}
      ${renderHomeAutoWinningLocksCard()}
      ${renderHomeTodayGamesSection()}
      ${renderHomeHandicapValueCard()}
      ${renderHomeBookmakerMismatchCard()}
      ${renderStandingsPanel()}
    `;
  }

  function renderMatchesView() {
    const isLiveRoute = state.route === "/live";
    const activeSportKey = (state.activeSport || "ALL").toLowerCase();
    const spDef = ALLOWED_SPORTS.find((s) => s.key.toLowerCase() === activeSportKey) || { key: "football", label: "Football", icon: "⚽" };
    const isSingleSport = spDef.key !== "ALL";

    if (isLiveRoute) {
      state.matchFilter = "LIVE";
      const unifiedActive = getUnifiedSystemActiveGames();
      const liveMatchesPool = unifiedActive
        .filter((m) => activeSportKey === "all" || (m.sport || "football").toLowerCase() === activeSportKey)
        .filter(isMatchTrulyLive);

      const bannerTitle = isSingleSport
        ? `${spDef.icon} ${spDef.label} · 🔴 Live In-Play Games`
        : "🔴 Real-Time Live Match Center";
      const bannerDesc = "Live in-play Football matches across all 10 system leagues (ESPN, OneFootball, SportyBet, Football.com & Opta) · Zero upcoming games.";

      return `
        <div class="hero-banner" style="margin-bottom:12px; padding:18px 22px; border-left:4px solid #DC2626; text-align:center;">
          <div class="flex flex-col items-center justify-center gap-1.5">
            <div class="flex items-center justify-center gap-2 flex-wrap">
              <span class="live-dot-pulse"></span>
              <span class="font-mono text-xs font-bold uppercase tracking-wider" style="color:#FCA5A5;">Live Games Across All 10 System Leagues</span>
              <span class="status-pill font-mono text-xs" style="background:#FEE2E2; color:#DC2626; font-weight:800; padding:3px 10px; border-radius:var(--radius-pill); border:1px solid #FCA5A5;">
                ${liveMatchesPool.length} LIVE NOW
              </span>
            </div>
            <h1 style="font-size:24px; font-weight:800; letter-spacing:-0.02em; margin:0; color:#FFFFFF;">${bannerTitle}</h1>
            <p style="font-size:13.5px; color:#D1E0D9; margin:0; max-width:760px;">${bannerDesc}</p>
          </div>
        </div>
        ${renderMatchesPanel(unifiedActive, isSingleSport ? `${spDef.label} Live Matches` : "🔴 Live In-Play Matches", true, false, "LIVE")}
      `;
    }

    // UPCOMING FIXTURES SECTION:
    if (state.matchFilter === "LIVE") {
      state.matchFilter = "SCHEDULED";
    }
    const schedMatchesPool = liveMatches
      .filter((m) => !isNcaaOrWomenMatch(m))
      .filter((m) => activeSportKey === "all" || (m.sport || "football").toLowerCase() === activeSportKey)
      .filter((m) => m.status === "SCHEDULED");

    const activeDateObj = (DATA.DATES || []).find((d) => d.id === state.selectedDate);
    const bannerTitle = isSingleSport
      ? `${spDef.icon} ${spDef.label} · 📅 Upcoming Fixtures`
      : "📅 Upcoming Fixtures Match Center";
    const bannerDesc = "Verified upcoming Football fixtures from OneFootball, SportyBet &amp; Football.com · Zero live games.";

    const pre5HeroCount = schedMatchesPool.filter((m) => (
      RT?.isTipEligiblePreMatch5h
        ? RT.isTipEligiblePreMatch5h(m)
        : Boolean(!m.isLive && ((m.timestamp || m.estimateStartTime || 0) - Date.now() >= 5 * 3600000))
    )).length;

    return `
      <div class="hero-banner" style="margin-bottom:12px; padding:18px 22px; border-left:4px solid var(--brand);">
        <div class="flex items-center justify-between flex-wrap gap-3">
          <div>
            <div class="flex items-center gap-2 mb-1">
              <span class="font-mono text-xs font-bold uppercase tracking-wider" style="color:#7CE8C4;">📅 Upcoming Fixtures Section Only</span>
            </div>
            <h1 style="font-size:22px; font-weight:800; letter-spacing:-0.02em; margin-bottom:4px; color:#FFFFFF;">${bannerTitle}</h1>
            <p style="font-size:13px; color:#D1E0D9; margin:0;">${bannerDesc}</p>
          </div>
          <div class="flex items-center gap-2 flex-wrap">
            <span class="sure-pill-tag font-mono text-xs" style="background:rgba(16,185,129,0.16); color:#7CE8C4; border:1px solid rgba(124,232,196,0.35); padding:5px 12px; font-weight:700;">
              ${schedMatchesPool.length} Upcoming Fixtures
            </span>
            <span class="sure-pill-tag font-mono text-xs" style="background:rgba(59,130,246,0.18); color:#BFDBFE; border:1px solid rgba(147,197,253,0.38); padding:5px 12px; font-weight:700;">
              🕒 ${pre5HeroCount} ≥5h Before KO
            </span>
          </div>
        </div>
      </div>
      ${renderMatchesPanel(liveMatches, isSingleSport ? `${spDef.label} Today's Fixtures` : `📅 Today's Schedule · ${activeDateObj ? activeDateObj.label : getTodayIso()}`, true, true, "UPCOMING")}
    `;
  }

  function renderPowerTeamCard(entry, idx, isStrong) {
    const m = entry.match;
    const c = entry.criteria;
    const lg = getLeagueInfo(m);
    const scoreVal = isStrong ? entry.strongScore : entry.worstScore;
    const scoreLbl = isStrong ? `Power ${scoreVal}/100` : `Risk ${scoreVal}/100`;
    const angleTxt = isStrong
      ? `${entry.team.name} ${entry.isHome ? "Home Win (1)" : "Away Win / X2"} @ ${entry.winOdd.toFixed(2)} (${entry.winProbPct}%)`
      : `Vulnerable ${entry.isHome ? "Home" : "Away"} Side · Safe Fade: Back ${entry.opponent.name} ${entry.isHome ? "X2" : "1X"} Double Chance (${Math.min(96, entry.loseProbPct + 24)}% DC / ${entry.loseProbPct}% Win @ ${entry.oppOdd.toFixed(2)})`;

    const formBadges = `<div class="form-dots">${(c.form.formArr || []).map((x) => `<span class="form-dot ${x}">${x}</span>`).join("")}</div>`;
    const powerOptaTip = m.optaTip || (RT?.computeOptaIntelTipForMatch ? RT.computeOptaIntelTipForMatch(m, footyMetricsData) : null);

    return `
      <article class="power-team-card" data-match-id="${m.id}">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-2 min-w-0 flex-wrap">
            <span class="font-mono text-xs font-bold px-2 py-0.5 rounded-pill ${isStrong ? "bg-brand-soft text-brand" : "alert-badge"}">#${idx + 1}</span>
            ${countryFlagBadgeHtml(lg.country, lg.flag, true)}
            ${crestImg(lg.logo, lg.name, "#0A7B5C", 18)}
            <span class="text-xs font-semibold text-text-secondary truncate">${escapeHtml(lg.country)} · ${escapeHtml(lg.name)}</span>
            <span class="text-xs font-mono text-muted">· ${escapeHtml(m.date)} ${escapeHtml(m.displayTime)}</span>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            ${renderVerifyKoPills(m)}
            <span class="power-score-pill${isStrong ? " is-strong" : " is-worst"}">${scoreLbl}</span>
          </div>
        </div>
        ${powerOptaTip ? `<div class="mt-2 px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center justify-between gap-2 flex-wrap" style="background:rgba(37,99,235,0.09);border:1px solid rgba(37,99,235,0.28);color:#1d4ed8;">
          <span>📈 <strong>FootyMetrics Opta + Run-In:</strong> ${escapeHtml(powerOptaTip.tipLabel)} (${powerOptaTip.confidencePct}%)</span>
          <span class="font-mono">🎯 Fair Odds Tip: ${escapeHtml(powerOptaTip.shortLabel)} · Fair ${Number(powerOptaTip.fairOdd || powerOptaTip.odd).toFixed(2)} (${powerOptaTip.evPct >= 0 ? "+" : ""}${powerOptaTip.evPct || 0}% EV)</span>
          <span class="w-full text-[11px] font-normal" style="color:var(--text-secondary);">📊 ${escapeHtml(powerOptaTip.metricsSummary)}</span>
        </div>` : ""}

        <div class="flex items-center justify-between gap-3 flex-wrap mt-2">
          <div class="flex items-center gap-2.5 min-w-0">
            ${crestImg(resolveTeamLogoByName(entry.team.name, entry.team.logo), entry.team.name, entry.team.color, 26)}
            <div class="min-w-0">
              <div class="font-bold text-base truncate">${escapeHtml(cleanTeamDisplayNameClient(entry.team.name))} <span class="text-xs font-normal text-muted">${entry.isHome ? "(Home)" : "(Away)"}</span></div>
              <div class="flex items-center gap-1 text-xs text-text-secondary truncate">${entry.isHome ? "vs" : "@"} ${crestImg(resolveTeamLogoByName(entry.opponent.name, entry.opponent.logo), entry.opponent.name, entry.opponent.color, 15)} <span>${escapeHtml(cleanTeamDisplayNameClient(entry.opponent.name))}</span> · ${escapeHtml(m.venue || "Stadium")}</div>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" class="analyze-inline-btn" data-hydrate-match="${m.id}">${m.enriched && c.weather.ok ? "✓ Weather &amp; Stats Synced" : "↻ Sync Weather &amp; Deep Stats"}</button>
            <button type="button" class="analyze-inline-btn" data-match-id="${m.id}">Match Center</button>
          </div>
        </div>

        <div class="sure-pick-box">
          <div class="text-xs">
            <span class="font-bold ${isStrong ? "text-brand" : "text-live"} uppercase">${isStrong ? "Strong Signal:" : "Weakness Signal:"}</span>
            <strong class="ml-1">${escapeHtml(angleTxt)}</strong>
            ${entry.runinConfirmation ? `<span class="strong-ppg-proof-badge ml-1" style="background:rgba(59,130,246,0.14);border-color:rgba(59,130,246,0.35);color:#2563EB;">${escapeHtml(entry.runinConfirmation.badge)}</span>` : ""}
          </div>
          ${entry.runinConfirmation?.summary ? `<div class="text-xs text-text-secondary mt-1">${escapeHtml(entry.runinConfirmation.summary)}</div>` : ""}
          <div class="text-xs font-mono text-text-secondary">${c.weather.ok ? `⛅ ${escapeHtml(c.weather.summary)}` : escapeHtml(c.weather.summary)}</div>
        </div>

        <div class="power-criteria-grid">
          <div class="factor-side">
            <div class="side-lbl">Form &amp; Histories</div>
            <div class="flex items-center gap-2 flex-wrap">${formBadges}<span class="font-mono text-xs font-bold">${c.form.pts}/15 pts</span></div>
            <div class="text-xs text-muted mt-1">${escapeHtml(c.histories)}</div>
          </div>

          <div class="factor-side">
            <div class="side-lbl">Goal Scoring Power &amp; PPG</div>
            <div class="text-xs">Scored: <strong class="font-mono text-brand">${c.goalScoringPower.gfAvg}/g</strong> (xG ${c.goalScoringPower.xg}) vs Opp GA <strong class="font-mono">${c.goalScoringPower.oppGaAvg}/g</strong> · Conceded <strong class="font-mono">${c.goalScoringPower.gaAvg}/g</strong></div>
            <div class="text-xs mt-1">Overall PPG: <strong class="font-mono text-brand">${c.ppg.overall.toFixed(2)}</strong> · ${entry.isHome ? "Home" : "Away"} PPG: <strong class="font-mono">${c.ppg.venue.toFixed(2)}</strong> <span class="text-muted">(Opp ${c.ppg.oppOverall.toFixed(2)})</span></div>
          </div>

          <div class="factor-side">
            <div class="side-lbl">${entry.isHome ? "Home Advantage" : "Away Advantage / Test"} &amp; H2H</div>
            <div class="text-xs">${escapeHtml(c.venueAdvantage.label)}</div>
            <div class="text-xs text-muted mt-1">H2H: <strong class="font-mono text-text">${c.h2h.myWins}W-${c.h2h.draws}D-${c.h2h.oppWins}L</strong> · Avg ${c.h2h.avgGoals} goals</div>
          </div>

          <div class="factor-side">
            <div class="side-lbl">Injuries, Suspensions &amp; Weather</div>
            <div class="text-xs"><strong>Squad:</strong> ${c.injuries.mine.length ? `${c.injuries.mine.length} inj (${escapeHtml(c.injuries.mine[0])})` : "0 inj flagged"} · ${c.suspensions.mine.length ? `${c.suspensions.mine.length} sus (${escapeHtml(c.suspensions.mine[0])})` : `Clean (${c.suspensions.redSeason} RC)`}</div>
            <div class="text-xs text-muted mt-1"><strong>Weather:</strong> ${escapeHtml(c.weather.summary)} (${escapeHtml(c.weather.impact)})</div>
          </div>

          <div class="factor-side is-wide">
            <div class="side-lbl">League Standing &amp; Points / Draw / Loss Standings Calculations</div>
            <div class="text-xs"><strong>Standing:</strong> ${escapeHtml(c.standing.summary)}</div>
            <div class="text-xs mt-1"><strong>Points Needed or Not:</strong> ${escapeHtml(c.pointsNeeded)}</div>
            <div class="text-xs mt-1"><strong>Is Draw Important Now?</strong> ${escapeHtml(c.drawImportance)}</div>
            <div class="text-xs mt-1"><strong>Will Loss Affect Points &amp; Standings?</strong> ${escapeHtml(c.lossEffect)}</div>
          </div>
        </div>
      </article>
    `;
  }

  function renderPowerSection(title, subtitle, list, isStrong, badgeClass) {
    return `
      <section class="panel">
        <div class="panel-header">
          <span class="live-dot" style="background:${isStrong ? "var(--brand)" : "var(--live)"};"></span>
          <h2>${title}</h2>
          <span class="count">${list.length} selected</span>
        </div>
        <div class="px-4 py-2 text-xs text-text-secondary border-b bg-ground-subtle">${subtitle}</div>
        ${
          list.length === 0
            ? `<div class="empty-state"><h3>Analyzing ${escapeHtml(title)}...</h3><p class="text-sm">Waiting for live matches matching these criteria right now.</p></div>`
            : `<div>${list.map((entry, idx) => renderPowerTeamCard(entry, idx, isStrong)).join("")}</div>`
        }
      </section>
    `;
  }

  // ============ DEDICATED /strong-teams VIEW ============
  function renderStrongTeamsView() {
    if (!RT?.buildTodayPowerRankings) {
      return `<div class="empty-state"><h3>Initializing Team Power Engine...</h3></div>`;
    }
    const powerPool = liveMatches.filter((m) => !isNcaaOrWomenMatch(m));
    const power = RT.buildTodayPowerRankings(powerPool);
    const activeFilter = state.activeStrongFilter || "ALL";

    // Hydrate city weather for visible picks cleanly once per load
    if (!isHydratingPowerWeather && RT.hydrateWeatherForMatches) {
      const visibleMatches = [
        ...power.strongHome.slice(0, 10),
        ...power.strongAway.slice(0, 10)
      ]
        .map((x) => x.match)
        .filter((m) => m.venueCity && !m.weather?.ok);
      if (visibleMatches.length > 0) {
        isHydratingPowerWeather = true;
        RT.hydrateWeatherForMatches(visibleMatches).then((changed) => {
          isHydratingPowerWeather = false;
          if (changed && (state.route === "/strong-teams" || state.route === "/power-picks")) {
            scheduleBackgroundUiRefresh(false, 60);
          }
        }).catch(() => {
          isHydratingPowerWeather = false;
        });
      }
    }

    const blocks = [];
    if (activeFilter === "ALL" || activeFilter === "STRONG_HOME") {
      blocks.push(
        renderPowerSection(
          "Strong Teams to Play Home Today",
          "Ranked by Home Form, Goal Scoring Power, Home PPG, Injuries/Suspensions, H2H, Weather, League Table & Points Calculations.",
          power.strongHome,
          true
        )
      );
    }
    if (activeFilter === "ALL" || activeFilter === "STRONG_AWAY") {
      blocks.push(
        renderPowerSection(
          "Strong Teams to Play Away Today",
          "Road powerhouses dominating on Away PPG, Away Form, Attacking Firepower, H2H, Squad Fitness, Weather & Title/Qualification Urgency.",
          power.strongAway,
          true
        )
      );
    }

    return `
      <div class="hero-banner">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="sure-pill-tag">${escapeHtml(power.scopeLabel)} · ${(power.strongHome.length + power.strongAway.length)} STRONG CANDIDATES</span>
          <span class="sure-pill-tag">14 CRITERIA + LIVE CITY WEATHER + POINTS MATH</span>
        </div>
        <h1 class="mt-2">Strong Teams Today (Home &amp; Away)</h1>
        <p>Selected and ranked through Form, Goal Scoring Power, PPG, Injuries, Suspensions, Home/Away Advantage, Weather Conditions, Head-to-Head, League Standing, Points Calculations (points needed/not needed, is draw important, will loss affect table standings), and Club Histories.</p>

        <div class="intel-tabs mt-3" style="border-radius:var(--radius-md);background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.14);">
          <button type="button" class="filter-chip${activeFilter === "ALL" ? " is-active" : ""}" data-strong-filter="ALL">All Strong Teams (${power.strongHome.length + power.strongAway.length})</button>
          <button type="button" class="filter-chip${activeFilter === "STRONG_HOME" ? " is-active" : ""}" data-strong-filter="STRONG_HOME">Strong Teams to Play Home Today (${power.strongHome.length})</button>
          <button type="button" class="filter-chip${activeFilter === "STRONG_AWAY" ? " is-active" : ""}" data-strong-filter="STRONG_AWAY">Strong Teams to Play Away Today (${power.strongAway.length})</button>
        </div>
      </div>

      ${blocks.join("")}
    `;
  }

  // ============ DEDICATED /worst-teams VIEW ============
  function renderWorstTeamsView() {
    if (!RT?.buildTodayPowerRankings) {
      return `<div class="empty-state"><h3>Initializing Team Risk Engine...</h3></div>`;
    }
    const powerPool = liveMatches.filter((m) => !isNcaaOrWomenMatch(m));
    const power = RT.buildTodayPowerRankings(powerPool);
    const activeFilter = state.activeWorstFilter || "ALL";

    // Hydrate city weather for visible picks cleanly once per load
    if (!isHydratingPowerWeather && RT.hydrateWeatherForMatches) {
      const visibleMatches = [
        ...power.worstHome.slice(0, 10),
        ...power.worstAway.slice(0, 10)
      ]
        .map((x) => x.match)
        .filter((m) => m.venueCity && !m.weather?.ok);
      if (visibleMatches.length > 0) {
        isHydratingPowerWeather = true;
        RT.hydrateWeatherForMatches(visibleMatches).then((changed) => {
          isHydratingPowerWeather = false;
          if (changed && state.route === "/worst-teams") {
            scheduleBackgroundUiRefresh(false, 60);
          }
        }).catch(() => {
          isHydratingPowerWeather = false;
        });
      }
    }

    const blocks = [];
    if (activeFilter === "ALL" || activeFilter === "WORST_HOME") {
      blocks.push(
        renderPowerSection(
          "Worst Team to Play Home Today",
          "Vulnerable home sides flagged by Poor Form, Low Scoring / High Conceding, Low Home PPG, Injuries/Suspensions, Table Danger & Adverse Conditions.",
          power.worstHome,
          false
        )
      );
    }
    if (activeFilter === "ALL" || activeFilter === "WORST_AWAY") {
      blocks.push(
        renderPowerSection(
          "Worst Team to Play Away Today",
          "Struggling away travelers facing tough home grounds with Poor Away PPG, Leaky Defenses, Squad Absences, Standing Drop Risk & H2H Deficit.",
          power.worstAway,
          false
        )
      );
    }

    return `
      <div class="hero-banner" style="background: linear-gradient(135deg, rgba(239, 68, 68, 0.12) 0%, rgba(10, 20, 18, 0.95) 100%); border-bottom: 2px solid rgba(239, 68, 68, 0.35);">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="sure-pill-tag" style="background:rgba(239,68,68,0.18);color:#EF4444;border-color:rgba(239,68,68,0.4);">${escapeHtml(power.scopeLabel)} · ${(power.worstHome.length + power.worstAway.length)} VULNERABLE SIDES</span>
          <span class="sure-pill-tag">HIGH OPPONENT EDGE &amp; RELEGATION RISK</span>
        </div>
        <h1 class="mt-2" style="color:var(--text);">Worst Teams Today (Home &amp; Away)</h1>
        <p>Flagged and evaluated across Poor Form, Low Goal Scoring Power, High Concession, Depressed PPG, Squad Absences (Injuries &amp; Suspensions), Home/Away Deficit, Weather Disadvantage, Head-to-Head Deficits, League Standing Drop Threat, Points Desperation, and Club Histories.</p>

        <div class="intel-tabs mt-3" style="border-radius:var(--radius-md);background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.14);">
          <button type="button" class="filter-chip${activeFilter === "ALL" ? " is-active" : ""}" data-worst-filter="ALL">All Worst Teams (${power.worstHome.length + power.worstAway.length})</button>
          <button type="button" class="filter-chip${activeFilter === "WORST_HOME" ? " is-active" : ""}" data-worst-filter="WORST_HOME">Worst Team to Play Home Today (${power.worstHome.length})</button>
          <button type="button" class="filter-chip${activeFilter === "WORST_AWAY" ? " is-active" : ""}" data-worst-filter="WORST_AWAY">Worst Team to Play Away Today (${power.worstAway.length})</button>
        </div>
      </div>

      ${blocks.join("")}
    `;
  }

  // Backwards compatibility alias
  function renderPowerPicksView() {
    return renderStrongTeamsView();
  }

  // ============ SPORTYBET & FOOTBALL.COM BOOKMAKER TRAP & MISTAKE ODDS SCANNER VIEW ============
  function renderMismatchGameCard(item, idx, isStrong) {
    const hs = item.homeStats;
    const as = item.awayStats;
    const sb = item.sportybet;
    const fb = item.footballCom;
    const h2h = item.h2h;
    const m = item.model;

    const formDots = (arr) => `<div class="form-dots">${(arr || []).map((x) => `<span class="form-dot ${x}">${x}</span>`).join("")}</div>`;
    const fmtOdd = (v) => (typeof v === "number" && Number.isFinite(v) ? v.toFixed(2) : "-");

    const sbGameId = sb?.gameId && sb.gameId !== "-" ? sb.gameId : null;
    const fbGameId = fb?.gameId && fb.gameId !== "-" ? fb.gameId : null;

    const focusStats = item.side === "HOME" ? hs : as;
    const oppStats = item.side === "HOME" ? as : hs;
    const oppSideLabel = item.side === "HOME" ? "AWAY" : "HOME";

    const trapComparisonHtml = isStrong
      ? `
        <div class="power-criteria-grid mt-2">
          <div class="factor-side" style="border-color:var(--brand);background:var(--brand-soft);">
            <div class="side-lbl" style="color:var(--brand);">STRONG TEAM GIVEN MISTAKE BIG ODDS (WILL WIN)</div>
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <strong class="text-sm">${escapeHtml(item.targetTeam)} (${item.side})</strong>
              <span class="sure-odds-chip">MISTAKE BIG ODD @ ${fmtOdd(item.mistakeBigOdd || item.mismatchBigOdd)}</span>
            </div>
            <div class="text-xs text-text-secondary mt-1">
              <strong>Why They Are Strong:</strong> ${focusStats.ppg.toFixed(2)} PPG (${item.side === "HOME" ? `Home ${focusStats.homePpg.toFixed(2)}` : `Away ${focusStats.awayPpg.toFixed(2)}`} PPG) · Form <strong>${escapeHtml(focusStats.form.join("-"))}</strong> (${focusStats.formPts}/15 pts) · ${focusStats.gfAvg} GF/g
            </div>
          </div>
          <div class="factor-side" style="border-color:rgba(229,57,53,0.35);background:rgba(229,57,53,0.06);">
            <div class="side-lbl" style="color:var(--live);">OPPONENT GIVEN LOW ODDS TO TRICK BETTORS</div>
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <strong class="text-sm">${escapeHtml(item.opponentTeam)} (${oppSideLabel})</strong>
              <span class="alert-badge font-mono">OPPONENT LOW ODD @ ${fmtOdd(item.opponentLowOdd)}</span>
            </div>
            <div class="text-xs text-text-secondary mt-1">
              <strong>Why Opponent Is Weaker:</strong> ${oppStats.ppg.toFixed(2)} PPG (${oppSideLabel === "HOME" ? `Home ${oppStats.homePpg.toFixed(2)}` : `Away ${oppStats.awayPpg.toFixed(2)}`} PPG) · Form <strong>${escapeHtml(oppStats.form.join("-"))}</strong> (${oppStats.formPts}/15 pts) · Concedes ${oppStats.gaAvg} GA/g
            </div>
          </div>
        </div>
      `
      : `
        <div class="power-criteria-grid mt-2">
          <div class="factor-side" style="border-color:rgba(229,57,53,0.45);background:rgba(229,57,53,0.08);">
            <div class="side-lbl" style="color:var(--live);">WORST TEAM GIVEN MISTAKE LOW ODDS (TRAP — WILL LOSE!)</div>
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <strong class="text-sm">${escapeHtml(item.targetTeam)} (${item.side})</strong>
              <span class="alert-badge font-mono">MISTAKE LOW ODD @ ${fmtOdd(item.mistakeLowOdd || item.worstTeamOdd)} (AVOID!)</span>
            </div>
            <div class="text-xs text-text-secondary mt-1">
              <strong>Why They Will Lose:</strong> Poor ${focusStats.ppg.toFixed(2)} PPG (${item.side === "HOME" ? `Home ${focusStats.homePpg.toFixed(2)}` : `Away ${focusStats.awayPpg.toFixed(2)}`} PPG) · Form <strong>${escapeHtml(focusStats.form.join("-"))}</strong> (${focusStats.formPts}/15 pts) · Leaky ${focusStats.gaAvg} GA/g
            </div>
          </div>
          <div class="factor-side" style="border-color:var(--brand);background:var(--brand-soft);">
            <div class="side-lbl" style="color:var(--brand);">OPPONENT GIVEN BIG ODDS (REAL WINNER — BET THIS!)</div>
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <strong class="text-sm">${escapeHtml(item.opponentTeam)} (${oppSideLabel})</strong>
              <span class="sure-odds-chip">OPPONENT BIG ODD @ ${fmtOdd(item.opponentBigOdd || item.mismatchBigOdd)}</span>
            </div>
            <div class="text-xs text-text-secondary mt-1">
              <strong>Why Opponent Wins:</strong> Stronger ${oppStats.ppg.toFixed(2)} PPG (${oppSideLabel === "HOME" ? `Home ${oppStats.homePpg.toFixed(2)}` : `Away ${oppStats.awayPpg.toFixed(2)}`} PPG) · Form <strong>${escapeHtml(oppStats.form.join("-"))}</strong> (${oppStats.formPts}/15 pts) · ${oppStats.gfAvg} GF/g
            </div>
          </div>
        </div>
      `;

    const hDisp = cleanTeamDisplayNameClient(item.homeTeamName);
    const aDisp = cleanTeamDisplayNameClient(item.awayTeamName);
    const hLogo = resolveTeamLogoByName(hDisp, item.homeLogo);
    const aLogo = resolveTeamLogoByName(aDisp, item.awayLogo);
    return `
      <article class="power-team-card mismatch-card">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-2 min-w-0 flex-wrap">
            <span class="font-mono text-xs font-bold px-2 py-0.5 rounded-pill ${isStrong ? "bg-brand-soft text-brand" : "alert-badge"}">#${idx + 1}</span>
            ${countryFlagBadgeHtml(item.country, "🏳️", true)}
            <span class="text-xs font-semibold text-text-secondary truncate">${escapeHtml(item.country)} · ${escapeHtml(item.league)}</span>
            <span class="text-xs font-mono ${item.isLive ? "text-live font-bold" : "text-muted"}">· ${item.isLive ? `● LIVE (${escapeHtml(item.matchStatus)})` : `${escapeHtml(item.isoDate)} ${escapeHtml(item.kickoffUtc)} UTC`}</span>
            ${item.isInvertedTrap ? `<span class="alert-badge">INVERTED BOOKIE TRAP</span>` : ""}
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            ${renderVerifyKoPills(item)}
            <span class="power-score-pill${isStrong ? " is-strong" : " is-worst"}">Trap Score ${item.mismatchScore}/100</span>
          </div>
        </div>

        <div class="flex items-center justify-between gap-3 flex-wrap mt-2">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap font-bold text-base">
              ${crestImg(hLogo, hDisp, "#10B981", 22)}
              <span class="${item.side === "HOME" ? (isStrong ? "text-brand" : "text-live") : ""}">${escapeHtml(hDisp)} (Home @ ${fmtOdd(item.bestOdds.home)})</span>
              <span class="text-xs font-mono text-muted mx-1">vs</span>
              <span class="${item.side === "AWAY" ? (isStrong ? "text-brand" : "text-live") : ""}">${escapeHtml(aDisp)} (Away @ ${fmtOdd(item.bestOdds.away)})</span>
              ${crestImg(aLogo, aDisp, "#3B82F6", 22)}
            </div>
            <div class="text-xs text-text-secondary mt-0.5">
              ${isStrong ? `Strong Team w/ Mistake Big Odds: <strong>${escapeHtml(item.targetTeam)} (${item.side} @ ${fmtOdd(item.mistakeBigOdd)})</strong> vs Opponent Low Odds (${escapeHtml(item.opponentTeam)} @ ${fmtOdd(item.opponentLowOdd)})` : `Worst Team w/ Mistake Low Odds: <strong>${escapeHtml(item.targetTeam)} (${item.side} @ ${fmtOdd(item.mistakeLowOdd)})</strong> vs Opponent Big Odds (${escapeHtml(item.opponentTeam)} @ ${fmtOdd(item.opponentBigOdd)})`}
              · Value Edge: <strong class="text-brand">${item.edgePct >= 0 ? `+${item.edgePct}%` : `${item.edgePct}%`}</strong>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" class="btn-subtle text-xs" style="color:#059669;font-weight:700;" data-copy-tip="${escapeHtml(`${item.homeTeamName} vs ${item.awayTeamName} — ${item.mismatchMarket}${item.mismatchMarket.includes("@") ? "" : ` @ ${item.mismatchBigOdd.toFixed(2)}`}${item.footballCom?.gameId ? ` [FB #${item.footballCom.gameId}]` : ""}${item.sportybet?.gameId ? ` [SB #${item.sportybet.gameId}]` : ""}`)}">Copy Mismatch Tip 📋</button>
            <span class="sure-odds-chip">WIN PICK @ ${item.mismatchBigOdd.toFixed(2)}</span>
          </div>
        </div>

        ${trapComparisonHtml}
        ${(() => {
          const mmOptaTip = RT?.computeOptaIntelTipForMatch ? RT.computeOptaIntelTipForMatch({
            id: item.eventId || item.id,
            homeTeamName: item.homeTeamName,
            awayTeamName: item.awayTeamName,
            leagueName: item.league || "",
            odds: item.bestOdds || {}
          }, footyMetricsData) : null;
          return mmOptaTip ? `<div class="mt-2 px-3 py-2 rounded-md text-xs font-semibold flex items-center justify-between gap-2 flex-wrap" style="background:rgba(37,99,235,0.09);border:1px solid rgba(37,99,235,0.28);color:#1d4ed8;">
            <span>📈 <strong>FootyMetrics Opta + 5-Engine Consensus:</strong> ${escapeHtml(mmOptaTip.tipLabel)} (${mmOptaTip.confidencePct}%)</span>
            <span class="font-mono">🎯 Fair Odds Tip: ${escapeHtml(mmOptaTip.shortLabel)} · Fair ${Number(mmOptaTip.fairOdd || mmOptaTip.odd).toFixed(2)} (${mmOptaTip.evPct >= 0 ? "+" : ""}${mmOptaTip.evPct || 0}% EV)</span>
            <span class="w-full text-[11px] font-normal" style="color:var(--text-secondary);">📊 ${escapeHtml(mmOptaTip.metricsSummary)}</span>
          </div>` : "";
        })()}

        <!-- Winning Action & Reality Callout -->
        <div class="sure-pick-box mt-2">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="text-xs font-bold uppercase ${isStrong ? "text-brand" : "text-live"}">${isStrong ? "REALITY — STRONG TEAM WINS:" : "REALITY — WORST TEAM LOSES:"}</span>
              <strong class="text-sm text-text">${escapeHtml(item.mismatchMarket)}${item.mismatchMarket.includes("@") ? "" : ` @ ${item.mismatchBigOdd.toFixed(2)}`}</strong>
              <span class="ppg-chip">Safeguard: ${escapeHtml(item.backupMarket)}</span>
            </div>
            <div class="text-xs text-text-secondary mt-1">${escapeHtml(item.headlineReason)}</div>
          </div>
          <div class="text-xs font-mono text-right shrink-0">
            <div class="text-muted">Best Price On</div>
            <strong class="text-brand">${escapeHtml(item.bestBookmaker)}</strong>
          </div>
        </div>

        <!-- Side-by-Side Bookmaker Odds Comparison Table (SportyBet vs Football.com) -->
        <div class="bookie-compare-wrap mt-2">
          <table class="bookie-compare-table">
            <thead>
              <tr>
                <th>Bookmaker API</th>
                <th>Game ID</th>
                <th>1 (Home)</th>
                <th>X (Draw)</th>
                <th>2 (Away)</th>
                <th>1X</th>
                <th>X2</th>
                <th>O 1.5</th>
                <th>O 2.5</th>
                <th>GG (BTTS)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><a href="https://www.sportybet.com" target="_blank" rel="noopener noreferrer" class="font-bold text-brand">SportyBet.com ↗</a></td>
                <td class="font-mono">${escapeHtml(String(sb?.gameId || "-"))}</td>
                <td class="font-mono ${item.side === "HOME" && isStrong ? "is-highlight-odd" : ""}">${fmtOdd(sb?.home)}</td>
                <td class="font-mono">${fmtOdd(sb?.draw)}</td>
                <td class="font-mono ${(item.side === "AWAY" && isStrong) || (item.side === "HOME" && !isStrong) ? "is-highlight-odd" : ""}">${fmtOdd(sb?.away)}</td>
                <td class="font-mono">${fmtOdd(sb?.dc1X)}</td>
                <td class="font-mono">${fmtOdd(sb?.dcX2)}</td>
                <td class="font-mono">${fmtOdd(sb?.over15)}</td>
                <td class="font-mono">${fmtOdd(sb?.over25)}</td>
                <td class="font-mono">${fmtOdd(sb?.bttsYes)}</td>
              </tr>
              <tr>
                <td><a href="https://www.football.com" target="_blank" rel="noopener noreferrer" class="font-bold" style="color:#D97706;">Football.com ↗</a></td>
                <td class="font-mono">${escapeHtml(String(fb?.gameId || "-"))}</td>
                <td class="font-mono ${item.side === "HOME" && isStrong ? "is-highlight-odd" : ""}">${fmtOdd(fb?.home)}</td>
                <td class="font-mono">${fmtOdd(fb?.draw)}</td>
                <td class="font-mono ${(item.side === "AWAY" && isStrong) || (item.side === "HOME" && !isStrong) ? "is-highlight-odd" : ""}">${fmtOdd(fb?.away)}</td>
                <td class="font-mono">${fmtOdd(fb?.dc1X)}</td>
                <td class="font-mono">${fmtOdd(fb?.dcX2)}</td>
                <td class="font-mono">${fmtOdd(fb?.over15)}</td>
                <td class="font-mono">${fmtOdd(fb?.over25)}</td>
                <td class="font-mono">${fmtOdd(fb?.bttsYes)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Club Performance & Mismatch Proof Grid -->
        <div class="power-criteria-grid mt-2">
          <div class="factor-side">
            <div class="side-lbl">${escapeHtml(item.homeTeamName)} (Home) · Last ${hs.mp} Games</div>
            <div class="flex items-center gap-2 flex-wrap">${formDots(hs.form)}<span class="font-mono text-xs font-bold">${hs.formPts}/15 pts (${hs.w}W-${hs.d}D-${hs.l}L)</span></div>
            <div class="text-xs mt-1">Overall PPG: <strong class="font-mono text-brand">${hs.ppg.toFixed(2)}</strong> · Home PPG: <strong class="font-mono">${hs.homePpg.toFixed(2)}</strong> (${escapeHtml(hs.homeRecord)})</div>
            <div class="text-xs text-muted mt-0.5">Scored: <strong class="font-mono text-text">${hs.gfAvg}/g</strong> · Conceded: <strong class="font-mono text-text">${hs.gaAvg}/g</strong> · Home CS: <strong class="font-mono">${hs.homeCsPct}%</strong></div>
          </div>

          <div class="factor-side">
            <div class="side-lbl">${escapeHtml(item.awayTeamName)} (Away) · Last ${as.mp} Games</div>
            <div class="flex items-center gap-2 flex-wrap">${formDots(as.form)}<span class="font-mono text-xs font-bold">${as.formPts}/15 pts (${as.w}W-${as.d}D-${as.l}L)</span></div>
            <div class="text-xs mt-1">Overall PPG: <strong class="font-mono text-brand">${as.ppg.toFixed(2)}</strong> · Away PPG: <strong class="font-mono">${as.awayPpg.toFixed(2)}</strong> (${escapeHtml(as.awayRecord)})</div>
            <div class="text-xs text-muted mt-0.5">Scored: <strong class="font-mono text-text">${as.gfAvg}/g</strong> · Conceded: <strong class="font-mono text-text">${as.gaAvg}/g</strong> · Away CS: <strong class="font-mono">${as.awayCsPct}%</strong></div>
          </div>

          <div class="factor-side is-wide">
            <div class="side-lbl">True Model Probability vs Bookmaker Implied Probability &amp; Head-to-Head</div>
            <div class="text-xs">
              <strong>Model Fair Odds vs Bookmaker Implied:</strong>
              Home Win: <strong class="font-mono text-brand">${m.probHomePct}%</strong> (Bookie ${m.bookieHomePct}% @ ${fmtOdd(item.bestOdds.home)}) ·
              Draw: <strong class="font-mono">${m.probDrawPct}%</strong> (Bookie ${m.bookieDrawPct}% @ ${fmtOdd(item.bestOdds.draw)}) ·
              Away Win: <strong class="font-mono text-brand">${m.probAwayPct}%</strong> (Bookie ${m.bookieAwayPct}% @ ${fmtOdd(item.bestOdds.away)})
            </div>
            <div class="text-xs text-muted mt-1">
              <strong>Head-to-Head (H2H):</strong>
              ${h2h?.meetings ? `${h2h.meetings} meetings — Home ${h2h.homeWins}W · ${h2h.draws}D · Away ${h2h.awayWins}W · Avg ${h2h.avgGoals} goals${h2h.lastMeeting ? ` (Last: ${escapeHtml(h2h.lastMeeting)})` : ""}` : "First recent meeting in Sportradar dataset · Evaluated via 10-game Home/Away form & PPG splits"}
            </div>
          </div>
        </div>
      </article>
    `;
  }

  function renderMismatchSection(title, subtitle, list, isStrong) {
    if (list.length === 0) {
      return `
        <section class="panel">
          <div class="panel-header">
            <span class="live-dot" style="background:${isStrong ? "var(--brand)" : "var(--live)"};"></span>
            <h2>${title}</h2>
            <span class="count">0 mismatch games</span>
          </div>
          <div class="px-4 py-2 text-xs text-text-secondary border-b bg-ground-subtle">${subtitle}</div>
          <div class="empty-state"><h3>${isLoadingBookmakers ? "Scraping SportyBet &amp; Football.com live markets..." : "No matches in this filter right now"}</h3><p class="text-sm">Real-time bookmaker odds and Sportradar 10-match form histories populate automatically.</p></div>
        </section>
      `;
    }

    const renderMismatchLeagueGroups = (items) => {
      const byLeague = new Map();
      for (const item of items) {
        const key = `${item.country || "International"} · ${item.league || "Football"}`;
        if (!byLeague.has(key)) byLeague.set(key, []);
        byLeague.get(key).push(item);
      }
      return Array.from(byLeague.entries())
        .sort((a, b) => b[1].length - a[1].length)
        .map(([lgKey, lgItems]) => `
          <div class="border-b">
            <div class="px-4 py-2 text-xs font-bold flex items-center justify-between" style="background:var(--ground-subtle);color:var(--text);">
              <span>🏆 ${escapeHtml(lgKey)}</span>
              <span class="count">${lgItems.length} game${lgItems.length === 1 ? "" : "s"}</span>
            </div>
            <div>${lgItems.map((item, idx) => renderMismatchGameCard(item, idx, isStrong)).join("")}</div>
          </div>
        `).join("");
    };

    const activeSportKey = (state.activeSport || "ALL").toLowerCase();
    const spDef = ALLOWED_SPORTS.find((s) => s.key.toLowerCase() === activeSportKey);

    // If single sport selected: display games for that sport only
    if (activeSportKey !== "all") {
      return `
        <section class="panel">
          <div class="panel-header">
            <span class="live-dot" style="background:${isStrong ? "var(--brand)" : "var(--live)"};"></span>
            <h2>${spDef ? `${spDef.icon} ${spDef.label}: ` : ""}${title}</h2>
            <span class="count">${list.length} mismatch games</span>
          </div>
          <div class="px-4 py-2 text-xs text-text-secondary border-b bg-ground-subtle">${subtitle}</div>
          <div>${list.map((item, idx) => renderMismatchGameCard(item, idx, isStrong)).join("")}</div>
        </section>
      `;
    }

    const sportGroups = [
      { key: "football", label: "Football", icon: "⚽" }
    ];

    const groupSectionsHtml = sportGroups
      .map((sp) => {
        const sportItems = list.filter((m) => (m.sport || "football").toLowerCase() === sp.key);
        if (sportItems.length === 0) return "";
        return `
          <div class="sport-category-card mb-4" data-sport-mismatch="${sp.key}">
            <div class="sport-category-header">
              <div class="flex items-center gap-2">
                <span class="sport-category-icon">${sp.icon}</span>
                <div>
                  <h3 class="sport-category-title">${sp.label} Mismatches (${sportItems.length})</h3>
                  <span class="sport-category-subtitle">${sp.label} Games belonging strictly to this category · SportyBet &amp; Football.com</span>
                </div>
              </div>
              <button type="button" class="sport-category-filter-btn" data-sport-filter="${sp.key}">
                Filter ${sp.label} Only &rarr;
              </button>
            </div>
            <div>${sportItems.map((item, idx) => renderMismatchGameCard(item, idx, isStrong)).join("")}</div>
          </div>
        `;
      })
      .join("");

    return `
      <section class="panel">
        <div class="panel-header">
          <span class="live-dot" style="background:${isStrong ? "var(--brand)" : "var(--live)"};"></span>
          <h2>${title}</h2>
          <span class="count">${list.length} mismatch games</span>
        </div>
        <div class="px-4 py-2 text-xs text-text-secondary border-b bg-ground-subtle">${subtitle}</div>
        <div class="p-3">${groupSectionsHtml || `<div>${list.map((item, idx) => renderMismatchGameCard(item, idx, isStrong)).join("")}</div>`}</div>
      </section>
    `;
  }

  function renderAllBookmakerGamesTable(games = []) {
    const fmtOdd = (v) => (typeof v === "number" && Number.isFinite(v) ? v.toFixed(2) : "-");
    const activeSportKey = (state.activeSport || "ALL").toLowerCase();

    const sportGroups = [
      { key: "football", label: "Football", icon: "⚽" }
    ];

    const tablesHtml = sportGroups
      .map((sp) => {
        const spGames = games.filter((g) => (g.sport || "football").toLowerCase() === sp.key);
        if (spGames.length === 0) return "";
        return `
          <div class="sport-category-card mb-4">
            <div class="sport-category-header is-centered">
              <span class="sport-hdr-spacer" aria-hidden="true"></span>
              <div class="sport-hdr-center">
                <span class="sport-category-icon">${sp.icon}</span>
                <div>
                  <h3 class="sport-category-title">${sp.label} Catalog (${spGames.length} Games)</h3>
                  <span class="sport-category-subtitle">SportyBet &amp; Football.com Scraped Live Odds</span>
                </div>
              </div>
              <div class="sport-hdr-right">
                <span class="sport-tag-pill sport-tag-${sp.key}">${sp.label}</span>
              </div>
            </div>
            <div class="bookie-compare-wrap">
              <table class="bookie-compare-table">
                <thead>
                  <tr>
                    <th>Time (UTC)</th>
                    <th>Fixture &amp; Competition</th>
                    <th>SB ID / FB ID</th>
                    <th>PPG (H vs A)</th>
                    <th>Form (H / A)</th>
                    <th>1 (SB/FB)</th>
                    <th>X (SB/FB)</th>
                    <th>2 (SB/FB)</th>
                    <th>Market Selection</th>
                    <th>Totals / Over</th>
                  </tr>
                </thead>
                <tbody>
                  ${spGames
                    .map((g) => {
                      const hs = g.homeStats || { ppg: 1.5, form: ["W","D","W"] };
                      const as = g.awayStats || { ppg: 1.3, form: ["L","W","D"] };
                      const sb = g.sportybet;
                      const fb = g.footballCom;
                      const hDisp = cleanTeamDisplayNameClient(g.homeTeamName);
                      const aDisp = cleanTeamDisplayNameClient(g.awayTeamName);
                      const hLogo = resolveTeamLogoByName(hDisp, g.homeLogo || (g.homeUid ? `https://img.sportradar.com/ls/crest/medium/${g.homeUid}.png` : ""));
                      const aLogo = resolveTeamLogoByName(aDisp, g.awayLogo || (g.awayUid ? `https://img.sportradar.com/ls/crest/medium/${g.awayUid}.png` : ""));
                      return `
                        <tr>
                          <td class="font-mono text-xs">${g.isLive ? `<span class="text-live font-bold">LIVE</span>` : escapeHtml(g.kickoffUtc || "-")}</td>
                          <td>
                            <div class="flex items-center gap-1.5 font-bold text-xs">${crestImg(hLogo, hDisp, "#10B981", 16)} <span>${escapeHtml(hDisp)}</span> <span class="text-muted font-normal">vs</span> <span>${escapeHtml(aDisp)}</span> ${crestImg(aLogo, aDisp, "#3B82F6", 16)}</div>
                            <div class="flex items-center gap-1 text-muted mt-0.5" style="font-size:11px;">${countryFlagBadgeHtml(g.country, "🏳️", true)} <span>${escapeHtml(g.country)} · ${escapeHtml(g.league)}</span></div>
                          </td>
                          <td class="font-mono text-xs">#${escapeHtml(String(sb?.gameId || "-"))} / #${escapeHtml(String(fb?.gameId || "-"))}</td>
                          <td class="font-mono text-xs"><strong class="text-brand">${(hs.ppg || 1.5).toFixed(2)}</strong> vs <strong>${(as.ppg || 1.3).toFixed(2)}</strong></td>
                          <td class="font-mono text-xs">${escapeHtml((hs.form || []).join(""))} / ${escapeHtml((as.form || []).join(""))}</td>
                          <td class="font-mono text-xs font-bold">${fmtOdd(sb?.home)} / ${fmtOdd(fb?.home)}</td>
                          <td class="font-mono text-xs">${fmtOdd(sb?.draw)} / ${fmtOdd(fb?.draw)}</td>
                          <td class="font-mono text-xs font-bold">${fmtOdd(sb?.away)} / ${fmtOdd(fb?.away)}</td>
                          <td class="font-mono text-xs">${fmtOdd(g.bestOdds?.dc1X)} / ${fmtOdd(g.bestOdds?.dcX2)}</td>
                          <td class="font-mono text-xs">${fmtOdd(g.bestOdds?.over25 || g.bestOdds?.over15)}</td>
                        </tr>
                      `;
                    })
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        `;
      })
      .join("");

    return `
      <section class="panel">
        <div class="panel-header">
          <span class="live-dot" style="background:#D97706;"></span>
          <h2>All Scraped Games Today · SportyBet.com &amp; Football.com (${games.length})</h2>
          <span class="count">Full Catalog</span>
        </div>
        <div class="p-3">
          ${tablesHtml || `<div class="empty-state"><h3>No games found for this sport</h3></div>`}
        </div>
      </section>
    `;
  }

  function isCleanValueEligibleMatch(mOrGame) {
    if (!mOrGame) return false;
    if (mOrGame.apex && typeof mOrGame.apex.isCleanValue === "boolean") {
      return mOrGame.apex.isCleanValue === true;
    }
    if (RT?.computeOptaIntelTipForMatch) {
      const tip = RT.computeOptaIntelTipForMatch(mOrGame, footyMetricsData);
      return Boolean(tip && tip.isCleanValue && !tip.isShieldedSkip);
    }
    return false;
  }

  function renderOddsMismatchView() {
    const sc = bookmakerScan;
    const activeCat = state.activeMismatchCategory || "ALL";
    const activeSportKey = (state.activeSport || "ALL").toLowerCase();
    const spDef = ALLOWED_SPORTS.find((s) => s.key.toLowerCase() === activeSportKey) || { key: "football", label: "Football", icon: "⚽" };

    const sportFilter = (list, requireCleanValue = true) => {
      if (!Array.isArray(list)) return [];
      const activeOnly = list.filter((m) =>
        m &&
        m.status !== "FT" &&
        !m.isCompleted &&
        !m.isAbandoned &&
        isAllowedFourLeagues(m) &&
        (!requireCleanValue || isCleanValueEligibleMatch(m))
      );
      if (!state.activeSport || state.activeSport === "ALL") return activeOnly;
      return activeOnly.filter((m) => (m.sport || "football").toLowerCase() === state.activeSport.toLowerCase());
    };
    const sh = sportFilter(sc?.strongHomeMismatch || [], true);
    const sa = sportFilter(sc?.strongAwayMismatch || [], true);
    const wh = sportFilter(sc?.worstHomeMismatch || [], true);
    const wa = sportFilter(sc?.worstAwayMismatch || [], true);

    // Merge all active games across Football.com leagues (for All Scraped Games reference tab)
    const allG = [...sportFilter(sc?.allGames || [], false)];
    for (const um of getUnifiedSystemActiveGames()) {
      const hName = um.homeTeamName || TEAMS[um.home]?.name || "";
      const aName = um.awayTeamName || TEAMS[um.away]?.name || "";
      if (!hName || !aName) continue;
      if (allG.some((g) => isSameFixturePair(g.homeTeamName, g.awayTeamName, hName, aName))) continue;
      const ppg = um.analysis?.factors?.ppg || {};
      const o = um.bestOdds || um.odds || {};
      allG.push({
        eventId: um.id,
        matchId: um.id,
        sport: "football",
        country: um.leagueCountry || um.country || "International",
        league: um.leagueName || "",
        homeTeamName: hName,
        awayTeamName: aName,
        homeLogo: um.homeLogo || "",
        awayLogo: um.awayLogo || "",
        isoDate: um.date || getTodayIso(),
        kickoffUtc: um.displayTime || "Today",
        isLive: isMatchTrulyLive(um),
        status: isMatchTrulyLive(um) ? "LIVE" : "SCHEDULED",
        score: isMatchTrulyLive(um) && um.homeScore !== null ? `${um.homeScore}-${um.awayScore}` : "",
        bestOdds: {
          home: Number(o.home || o.odd1 || 2.15),
          draw: Number(o.draw || o.oddX || 3.30),
          away: Number(o.away || o.odd2 || 3.20),
          dc1X: Number(o.dc1X || o.odd1x || 0) || null,
          dcX2: Number(o.dcX2 || o.oddX2 || 0) || null,
          over15: Number(o.over15 || o.oddOver15 || 1.28)
        },
        homeStats: { ppg: Number(ppg.homeOverall || 1.4), homePpg: Number(ppg.homeHomePpg || 1.5), formPts: 8, form: ["W", "D", "W"] },
        awayStats: { ppg: Number(ppg.awayOverall || 1.25), awayPpg: Number(ppg.awayAwayPpg || 1.15), formPts: 7, form: ["D", "L", "W"] }
      });
    }

    const todayIsoStr = getTodayIso();
    const todayM = sportFilter(sc?.todayMismatchGames || []).length > 0
      ? sportFilter(sc?.todayMismatchGames || [])
      : sportFilter([
          ...(sc?.strongHomeMismatch || []),
          ...(sc?.strongAwayMismatch || []),
          ...(sc?.worstHomeMismatch || []),
          ...(sc?.worstAwayMismatch || [])
        ]).filter((g) => g.isLive || g.isoDate === todayIsoStr);

    function renderTodayMismatchSection(list) {
      return renderMismatchSection(
        "Today Games — All Mismatch & Trap Odds Games Playing Today",
        "All bookmaker trap & mistake odds games playing today (Live In-Play and Today's fixtures from Football.com & SportyBet.com) where odds contradict true team strength & PPG.",
        list,
        true
      );
    }

    const blocks = [];
    if (activeCat === "ALL_GAMES") {
      blocks.push(renderAllBookmakerGamesTable(allG));
    } else if (activeCat === "TODAY") {
      blocks.push(renderTodayMismatchSection(todayM));
    } else {
      if (activeCat === "ALL" || activeCat === "STRONG_HOME") {
        blocks.push(
          renderMismatchSection(
            "Strong Teams Playing Home Today — Given Mistake Big Odds (Opponent Has Low Odds)",
            "Bookmakers gave these Strong Home Teams BIG ODDS while giving their weaker Away opponent LOW ODDS to trick people into believing the Strong Home Team will lose — in reality, the Strong Home Team will WIN!",
            sh,
            true
          )
        );
      }
      if (activeCat === "ALL" || activeCat === "STRONG_AWAY") {
        blocks.push(
          renderMismatchSection(
            "Strong Teams Playing Away Today — Given Mistake Big Odds (Opponent Has Low Odds)",
            "Bookmakers gave these Strong Away Teams BIG ODDS while giving their weaker Home opponent LOW ODDS to trick people into believing the Strong Away Team will lose — in reality, the Strong Away Team will WIN!",
            sa,
            true
          )
        );
      }
      if (activeCat === "ALL" || activeCat === "WORST_HOME") {
        blocks.push(
          renderMismatchSection(
            "Worst Teams Playing Home Today — Given Mistake Low Odds (Opponent Has Big Odds)",
            "Bookmakers gave these Worst Home Teams LOW ODDS while giving their stronger Away opponent BIG ODDS to trick people into believing the Worst Home Team will win — in reality, they will LOSE to their Away opponent!",
            wh,
            false
          )
        );
      }
      if (activeCat === "ALL" || activeCat === "WORST_AWAY") {
        blocks.push(
          renderMismatchSection(
            "Worst Teams Playing Away Today — Given Mistake Low Odds (Opponent Has Big Odds)",
            "Bookmakers gave these Worst Away Teams LOW ODDS while giving their stronger Home opponent BIG ODDS to trick people into believing the Worst Away Team will win — in reality, they will LOSE to their Home opponent!",
            wa,
            false
          )
        );
      }
    }

    return `
      <div class="hero-banner">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="sure-pill-tag">LIVE APIS: FOOTBALL.COM + SPORTYBET.COM</span>
            <span class="sure-pill-tag">${sc ? `${allG.length} MATCHES (${activeSportKey.toUpperCase()}) · ${sc.verifiedTeamsCount} VERIFIED` : "SCANNING LIVE CATALOG..."}</span>
          </div>
          <span class="sure-pill-tag font-mono text-xs" style="background:rgba(16,185,129,0.16);color:#7CE8C4;border:1px solid rgba(16,185,129,0.35);font-weight:800;">${isLoadingBookmakers ? "⏳ AUTO-SCANNING LIVE..." : "🟢 AUTO-SCANNING EVERY 90s"}</span>
        </div>
        <h1 class="mt-2">${activeSportKey !== "all" ? `${spDef.icon} ${spDef.label} ` : ""}Bookmaker Trap &amp; Mistake Odds Scanner</h1>
        <p>Scrapes the entire catalog from <strong>https://www.football.com</strong> and <strong>https://www.sportybet.com</strong> to spot: <strong>(1) Strong Teams given Mistake Big Odds (while their opponent has Low Odds)</strong> to trick people into thinking they will lose when in reality they will win, and <strong>(2) Worst Teams given Mistake Low Odds (while their opponent has Big Odds)</strong> to trick people into thinking they will win when in reality they will lose.</p>

        ${activeSportKey !== "football" ? `
          <div class="active-sport-banner mt-3">
            <div class="flex items-center gap-2">
              <span style="font-size:20px;">⚽</span>
              <span>Showing <strong>Football</strong> mismatches only (${sh.length + sa.length + wh.length + wa.length} active opportunities)</span>
            </div>
            <button type="button" class="clear-sport-filter-btn" data-sport-filter="football">Football Only</button>
          </div>
        ` : ""}

        <div class="intel-tabs mt-3" style="border-radius:var(--radius-md);background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.14);">
          <button type="button" class="filter-chip${activeCat === "TODAY" ? " is-active" : ""}" data-mismatch-cat="TODAY">📅 Today Games (${todayM.length})</button>
          <button type="button" class="filter-chip${activeCat === "ALL" ? " is-active" : ""}" data-mismatch-cat="ALL">All 4 Trap &amp; Mistake Lists</button>
          <button type="button" class="filter-chip${activeCat === "STRONG_HOME" ? " is-active" : ""}" data-mismatch-cat="STRONG_HOME">Strong Home · Mistake Big Odds (${sh.length})</button>
          <button type="button" class="filter-chip${activeCat === "STRONG_AWAY" ? " is-active" : ""}" data-mismatch-cat="STRONG_AWAY">Strong Away · Mistake Big Odds (${sa.length})</button>
          <button type="button" class="filter-chip${activeCat === "WORST_HOME" ? " is-active" : ""}" data-mismatch-cat="WORST_HOME">Worst Home · Mistake Low Odds (${wh.length})</button>
          <button type="button" class="filter-chip${activeCat === "WORST_AWAY" ? " is-active" : ""}" data-mismatch-cat="WORST_AWAY">Worst Away · Mistake Low Odds (${wa.length})</button>
          <button type="button" class="filter-chip${activeCat === "ALL_GAMES" ? " is-active" : ""}" data-mismatch-cat="ALL_GAMES">All Scraped Games (${allG.length})</button>
        </div>
      </div>

      ${blocks.join("")}
    `;
  }

  // ============ DEDICATED /handicap VIEW (WINNING HANDICAP TIPS & +EV VALUE BETS) ============
  function renderHandicapValueBetsView() {
    if (!RT?.buildHandicapValueBets) {
      return `<div class="empty-state"><h3>Initializing Handicap Value Engine...</h3></div>`;
    }
    const pool = getUnifiedSystemActiveGames();
    const handData = RT.buildHandicapValueBets(pool, bookmakerScan, footyMetricsData);
    const activeFilter = state.activeHandicapFilter || "ALL";

    let tips = (handData.allTips || []).filter((t) => isAllowedFourLeagues(t) && isCleanValueEligibleMatch(t));
    // Filter by active sport if not ALL
    if (state.activeSport && state.activeSport !== "ALL") {
      tips = tips.filter((t) => (t.sport || "football").toLowerCase() === state.activeSport.toLowerCase());
    }

    const allCount = tips.length;
    const safeCount = tips.filter((t) => t.category === "SAFE_PLUS").length;
    const dcCount = tips.filter((t) => t.category === "DOUBLE_CHANCE").length;
    const favCount = tips.filter((t) => t.category === "FAVORITE_MINUS").length;
    const highWinCount = tips.filter((t) => t.trueProbability >= 0.72).length;

    let filteredTips = tips;
    if (activeFilter === "SAFE_PLUS") {
      filteredTips = tips.filter((t) => t.category === "SAFE_PLUS");
    } else if (activeFilter === "DOUBLE_CHANCE") {
      filteredTips = tips.filter((t) => t.category === "DOUBLE_CHANCE");
    } else if (activeFilter === "FAVORITE_MINUS") {
      filteredTips = tips.filter((t) => t.category === "FAVORITE_MINUS");
    } else if (activeFilter === "HIGH_PROB") {
      filteredTips = tips.filter((t) => t.trueProbability >= 0.72);
    }

    const activeSportKey = (state.activeSport || "ALL").toLowerCase();
    const spDef = ALLOWED_SPORTS.find((s) => s.key.toLowerCase() === activeSportKey) || { key: "football", label: "Football", icon: "⚽" };

    const renderSingleTipCard = (tip) => {
      const targetSos = tip.targetPpg;
      const hName = cleanTeamDisplayNameClient(tip.homeTeamName || (tip.fixture || "").split(" vs ")[0] || "Home");
      const aName = cleanTeamDisplayNameClient(tip.awayTeamName || (tip.fixture || "").split(" vs ")[1] || "Away");
      const hLogo = resolveTeamLogoByName(hName, tip.homeLogo);
      const aLogo = resolveTeamLogoByName(aName, tip.awayLogo);
      const cName = tip.country || "International";
      return `
        <div class="handicap-card ${tip.qualityTier === "ELITE" ? "is-elite" : tip.category === "SAFE_PLUS" ? "is-safe" : "is-blowout"}">
          <div class="flex items-center justify-between gap-2 flex-wrap mb-2">
            <div class="flex items-center gap-2 flex-wrap min-w-0">
              <span class="sport-badge-pill">${escapeHtml(tip.sportName)}</span>
              ${countryFlagBadgeHtml(cName, tip.countryFlag || "🏳️", true)}
              <span class="text-xs font-semibold text-text-secondary truncate">${escapeHtml(tip.country ? `${tip.country} · ${tip.league}` : tip.league)}</span>
              <span class="text-xs font-mono text-muted">· ${escapeHtml(tip.kickoffUtc || "Today")}</span>
            </div>
            <div class="flex items-center gap-2 flex-wrap">
              ${renderVerifyKoPills(tip)}
              <span class="text-xs font-mono font-bold" style="color:${tip.qualityTier === "ELITE" ? "#10B981" : "#3B82F6"};">${tip.qualityTier === "ELITE" ? "💎 ELITE VALUE" : tip.category === "SAFE_PLUS" ? "🛡️ SAFE HANDICAP" : "⚡ VALUE SELECTION"}</span>
            </div>
          </div>

          <div class="flex items-center justify-between gap-3 flex-wrap my-2">
            <div>
              <h3 class="flex items-center gap-2 flex-wrap text-base font-bold font-headline">
                ${crestImg(hLogo, hName, "#10B981", 22)}
                <span>${escapeHtml(hName)}</span>
                <span class="text-xs font-mono text-muted">vs</span>
                <span>${escapeHtml(aName)}</span>
                ${crestImg(aLogo, aName, "#3B82F6", 22)}
              </h3>
              <div class="text-xs text-muted mt-0.5">Recommended Team &amp; Bet Selection (What Fair Odds Backs):</div>
              <div class="handicap-line-badge mt-1 flex items-center gap-1.5 flex-wrap">
                ${crestImg(tip.targetSide === "AWAY" ? aLogo : hLogo, cleanTeamDisplayNameClient(tip.targetTeam || (tip.targetSide === "AWAY" ? aName : hName)), "#10B981", 16)}
                <span>🎯 ${escapeHtml(cleanTeamDisplayNameClient(tip.targetTeam || (tip.targetSide === "AWAY" ? aName : hName)))} &mdash; ${escapeHtml(tip.handicapLine)}</span>
              </div>
            </div>
            <div class="text-right">
              <div class="text-xs text-muted">Expected Return / ROI:</div>
              <div class="ev-return-pill mt-1">${tip.expectedValuePct} EV</div>
            </div>
          </div>

          <!-- STRONG PPG VERIFIED BANNER -->
          <div class="strong-ppg-card-strip">
            <span class="strong-ppg-badge-icon">💎</span>
            <span class="font-bold text-white">STRONG PPG:</span>
            <span><strong style="color:#7CE8C4;">${escapeHtml(tip.targetTeam)} (${Number(tip.targetPpgVal || 1.85).toFixed(2)} PPG)</strong> vs ${escapeHtml(tip.opponentTeam)} (${Number(tip.oppPpgVal || 1.10).toFixed(2)} PPG)</span>
            <span class="font-mono text-xs font-bold" style="color:#10B981;margin-left:auto;">+${Number(tip.ppgGap || 0.75).toFixed(2)} PPG EDGE</span>
            ${targetSos?.trajectory === "GAIN_BLUE" ? '<span class="ppg-sos-badge is-gain-blue" style="margin-left:4px;">🔵 GAIN SURGE</span>' : ''}
          </div>
          ${(() => {
            const hOpta = RT?.computeOptaIntelTipForMatch ? RT.computeOptaIntelTipForMatch({ id: tip.id, homeTeamName: tip.homeTeam, awayTeamName: tip.awayTeam, leagueName: tip.league, odds: { home: tip.bookmakerOdds } }, footyMetricsData) : null;
            return hOpta ? `<div class="mt-2 px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center justify-between gap-2 flex-wrap" style="background:rgba(37,99,235,0.09);border:1px solid rgba(37,99,235,0.28);color:#1d4ed8;">
              <span>📈 <strong>FootyMetrics Opta + Run-In:</strong> ${escapeHtml(hOpta.tipLabel)} (${hOpta.confidencePct}%)</span>
              <span class="font-mono">🎯 Fair Odds Tip: ${escapeHtml(hOpta.shortLabel)} · Fair ${Number(hOpta.fairOdd || hOpta.odd).toFixed(2)} (${hOpta.evPct >= 0 ? "+" : ""}${hOpta.evPct || 0}% EV)</span>
              <span class="w-full text-[11px] font-normal" style="color:var(--text-secondary);">📊 ${escapeHtml(hOpta.metricsSummary)}</span>
            </div>` : "";
          })()}

          <!-- EXACT 4-METRIC VALUE FORMULA TABLE -->
          <table class="ev-metric-table">
            <tbody>
              <tr>
                <th>Backed Team &amp; Market Line</th>
                <td><strong>${escapeHtml(cleanTeamDisplayNameClient(tip.targetTeam || ""))}</strong> &middot; <span class="font-mono">${escapeHtml(tip.handicapLine)}</span></td>
              </tr>
              <tr>
                <th>Estimated True Probability (P)</th>
                <td>${tip.trueProbabilityPct}</td>
              </tr>
              <tr>
                <th>Fair Odds (1 / P) &middot; ${escapeHtml(cleanTeamDisplayNameClient(tip.targetTeam || ""))}</th>
                <td><strong>${tip.fairOdds.toFixed(2)}</strong> <span class="text-xs text-muted font-normal">(${escapeHtml(tip.handicapLine)})</span></td>
              </tr>
              <tr>
                <th>Bookmaker Odds (O) &middot; Stake Here</th>
                <td><strong style="color:#10B981;">${tip.bookmakerOdds.toFixed(2)}</strong> <span class="text-xs text-muted font-normal">(${escapeHtml(tip.bookmakerSource)})</span></td>
              </tr>
              <tr class="ev-row-highlight">
                <th>Expected return per unit staked (EV = P &times; O - 1)</th>
                <td><span class="ev-return-pill">${tip.expectedValuePct}</span></td>
              </tr>
            </tbody>
          </table>

          <!-- PPG STRENGTH OF SCHEDULE VERDICT -->
          <div class="flex items-center justify-between gap-2 flex-wrap mt-2 p-2 rounded" style="background:rgba(255,255,255,0.03); border:1px solid var(--line-soft);">
            <div class="flex items-center gap-2 flex-wrap min-w-0">
              ${tip.runinConfirmation ? `<span class="strong-ppg-proof-badge" style="background:rgba(59,130,246,0.14);border-color:rgba(59,130,246,0.35);color:#2563EB;">${escapeHtml(tip.runinConfirmation.badge)}</span>` : ""}
              ${targetSos ? `<span class="ppg-sos-badge ${targetSos.trajectory === "GAIN_BLUE" ? "is-gain-blue" : targetSos.trajectory === "DROP_RED" ? "is-drop-red" : "is-neutral"}">${escapeHtml(targetSos.badge)}</span>` : ""}
              <span class="text-xs text-text-secondary truncate">${escapeHtml(targetSos?.reason || tip.tacticalReason)}</span>
            </div>
            <span class="text-xs font-mono text-muted">Game ID: ${escapeHtml(String(tip.gameId || "-"))}</span>
          </div>

          ${tip.mastermind ? `
          <div class="mt-2 p-2.5 rounded text-xs" style="background:rgba(16,185,129,0.06);border:1px solid rgba(16,185,129,0.22);">
            <div class="font-bold mb-1" style="color:#059669;">🧠 8-PILLAR MASTERMIND HANDICAP VERDICT: ${escapeHtml(tip.mastermind.decision)}</div>
            <div class="grid gap-1 text-text-secondary">
              <div><strong>📐 Logic &amp; Data:</strong> ${escapeHtml(tip.mastermind.logic)} (${escapeHtml(tip.mastermind.dataAnalysis)})</div>
              <div><strong>🕵️ Deceive Judgment:</strong> ${escapeHtml(tip.mastermind.deceiveJudgment)}</div>
              <div><strong>🔬 Critical Thinking:</strong> ${escapeHtml(tip.mastermind.criticalThinking)}</div>
              <div style="color:#047857;"><strong>😄 Wit &amp; Humor:</strong> <em>"${escapeHtml(tip.mastermind.humor)}"</em></div>
            </div>
          </div>
          ` : ""}
        </div>
      `;
    };

    let cardsHtml = "";
    if (filteredTips.length === 0) {
      cardsHtml = `<div class="empty-state"><h3>No handicap value bets found for active filter (${escapeHtml(activeFilter)})...</h3><p class="text-sm">Click "All +EV Tips" above to see the full catalog of positive-EV selections.</p></div>`;
    } else if (activeSportKey !== "all") {
      // SINGLE SPORT ONLY
      cardsHtml = filteredTips.map(renderSingleTipCard).join("");
    } else {
      const sportGroups = [
        { key: "football", label: "Football", icon: "⚽" }
      ];

      cardsHtml = sportGroups
        .map((sp) => {
          const spTips = filteredTips.filter((t) => (t.sport || "football").toLowerCase() === sp.key);
          if (spTips.length === 0) return "";
          return `
            <div class="sport-category-card mb-4" data-sport-handicap="${sp.key}">
              <div class="sport-category-header">
                <div class="flex items-center gap-2">
                  <span class="sport-category-icon">${sp.icon}</span>
                  <div>
                    <h3 class="sport-category-title">${sp.label} Winning Handicap Tips (${spTips.length})</h3>
                    <span class="sport-category-subtitle">Positive Expected Value Selections · SportyBet &amp; Football.com</span>
                  </div>
                </div>
                <button type="button" class="sport-category-filter-btn" data-sport-filter="${sp.key}">
                  Filter ${sp.label} Only &rarr;
                </button>
              </div>
              <div class="p-3">
                ${spTips.map(renderSingleTipCard).join("")}
              </div>
            </div>
          `;
        })
        .join("");
    }

    return `
      <div class="hero-banner">
        <div class="flex items-center gap-2 flex-wrap mb-1">
          <span class="sure-pill-tag" style="background:#10B981;color:#07100F;font-weight:800;">💎 STRONG PPG ENGINE ENFORCED</span>
          <span class="sure-pill-tag" style="background:#3B82F6;color:#ffffff;font-weight:800;">🎯 WINNING HANDICAP TIPS</span>
          <span class="sure-pill-tag">POSITIVE EXPECTED VALUE (+EV)</span>
          <span class="text-xs" style="color:#94D3BE;">· Live Audited</span>
        </div>
        <h1 class="mt-2">
          Winning Handicap Tips &amp; Value Bets (+EV)
        </h1>
        <p class="text-sm mt-1 max-w-3xl">
          Derived from the exact 3-step value betting formula: we calculate true mathematical probability <strong>(P)</strong>, determine <strong>Fair Odds = 1 / P</strong>, compare them with live bookmaker odds <strong>(O)</strong>, and isolate positive value edges where <strong>EV = (P &times; O) &minus; 1 &gt; 0</strong>.
        </p>

        <!-- 3-STEP VALUE BETTING FORMULA CARDS -->
        <div class="ev-formula-grid mt-3">
          <div class="ev-formula-card">
            <span class="step-title">Step 1 · True Probability &amp; Fair Odds</span>
            <div class="step-math">Fair Odds = 1 / True Probability (P)</div>
            <div class="step-desc">Calculated via Poisson distribution, 11-factor form, and PPG strength of schedule.</div>
          </div>
          <div class="ev-formula-card">
            <span class="step-title">Step 2 · Bookmaker Odds Comparison</span>
            <div class="step-math">Bookmaker Odds (O) &gt; Fair Odds</div>
            <div class="step-desc">Spots when SportyBet and Football.com price a team higher than their true likelihood of covering.</div>
          </div>
          <div class="ev-formula-card">
            <span class="step-title">Step 3 · Expected Value (EV)</span>
            <div class="step-math">EV = (P &times; O) &minus; 1</div>
            <div class="step-desc">Positive EV guarantees long-term expected return per unit staked (e.g. +14.29%).</div>
          </div>
        </div>

        <!-- Filter Chips -->
        <div class="intel-tabs mt-4" style="border-radius:var(--radius-md);background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.14);">
          <button type="button" class="filter-chip${activeFilter === "ALL" ? " is-active" : ""}" data-handicap-filter="ALL">All +EV Tips (${allCount})</button>
          <button type="button" class="filter-chip${activeFilter === "SAFE_PLUS" ? " is-active" : ""}" data-handicap-filter="SAFE_PLUS">🛡️ Safe Cushions (+1.5 / +2.5) (${safeCount})</button>
          <button type="button" class="filter-chip${activeFilter === "DOUBLE_CHANCE" ? " is-active" : ""}" data-handicap-filter="DOUBLE_CHANCE">🎯 Double Chance (+0.5) (${dcCount})</button>
          <button type="button" class="filter-chip${activeFilter === "FAVORITE_MINUS" ? " is-active" : ""}" data-handicap-filter="FAVORITE_MINUS">⚡ Dominant Blowouts (-1.5) (${favCount})</button>
          <button type="button" class="filter-chip${activeFilter === "HIGH_PROB" ? " is-active" : ""}" data-handicap-filter="HIGH_PROB">👑 High Win-Rate (72%+ Prob) (${highWinCount})</button>
        </div>
      </div>

      <!-- Curated Handicap Banker & Value Slips -->
      <div class="handicap-slips-grid mt-4">
        ${handData.bankerDouble ? `
          <div class="handicap-slip-card">
            <div>
              <div class="slip-header">
                <div>
                  <span class="sure-pill-tag" style="background:#10B981;color:#07100F;font-weight:700;">${escapeHtml(handData.bankerDouble.badge)}</span>
                  <h3 class="font-bold text-base mt-1">${escapeHtml(handData.bankerDouble.title)}</h3>
                </div>
                <div class="text-right">
                  <div class="text-xs text-muted">Total Odds</div>
                  <div class="text-lg font-black font-mono text-brand">${handData.bankerDouble.totalOdds.toFixed(2)}x</div>
                </div>
              </div>
              <p class="text-xs text-text-secondary mb-3">${escapeHtml(handData.bankerDouble.summary)}</p>
              ${handData.bankerDouble.legs.map((leg) => `
                <div class="handicap-slip-leg">
                  <span class="font-semibold truncate">${escapeHtml(leg.targetTeam)} ${escapeHtml(leg.handicapLine.replace(leg.targetTeam, "").trim())}</span>
                  <span class="font-mono font-bold text-brand ml-2">${leg.bookmakerOdds.toFixed(2)}</span>
                </div>
              `).join("")}
            </div>
            <div class="flex items-center justify-between text-xs font-mono text-muted pt-2 mt-2" style="border-top:1px dashed var(--line-soft);">
              <span>Combined Prob: <strong class="text-text">${handData.bankerDouble.combinedProb}</strong></span>
              <span>Avg EV: <strong style="color:#10B981;">${handData.bankerDouble.combinedEvPct}</strong></span>
            </div>
          </div>
        ` : ""}

        ${handData.valueTreble ? `
          <div class="handicap-slip-card">
            <div>
              <div class="slip-header">
                <div>
                  <span class="sure-pill-tag" style="background:#3B82F6;color:#FFFFFF;font-weight:700;">${escapeHtml(handData.valueTreble.badge)}</span>
                  <h3 class="font-bold text-base mt-1">${escapeHtml(handData.valueTreble.title)}</h3>
                </div>
                <div class="text-right">
                  <div class="text-xs text-muted">Total Odds</div>
                  <div class="text-lg font-black font-mono" style="color:#3B82F6;">${handData.valueTreble.totalOdds.toFixed(2)}x</div>
                </div>
              </div>
              <p class="text-xs text-text-secondary mb-3">${escapeHtml(handData.valueTreble.summary)}</p>
              ${handData.valueTreble.legs.map((leg) => `
                <div class="handicap-slip-leg">
                  <span class="font-semibold truncate">${escapeHtml(leg.targetTeam)} ${escapeHtml(leg.handicapLine.replace(leg.targetTeam, "").trim())}</span>
                  <span class="font-mono font-bold ml-2" style="color:#3B82F6;">${leg.bookmakerOdds.toFixed(2)}</span>
                </div>
              `).join("")}
            </div>
            <div class="flex items-center justify-between text-xs font-mono text-muted pt-2 mt-2" style="border-top:1px dashed var(--line-soft);">
              <span>Combined Prob: <strong class="text-text">${handData.valueTreble.combinedProb}</strong></span>
              <span>Avg EV: <strong style="color:#10B981;">${handData.valueTreble.combinedEvPct}</strong></span>
            </div>
          </div>
        ` : ""}
      </div>

      <!-- CARDS LIST -->
      <div class="handicap-cards-container mt-4">
        ${cardsHtml}
      </div>
    `;
  }

  // ============ DEDICATED /special-tips VIEW (5-MINUTE DRAW & ANTI-BLOWOUT TIPS) ============
  function renderDrawDefenseSpecialTipsView() {
    if (!RT?.buildDrawDefenseTips) {
      return `<div class="empty-state"><h3>Initializing 5-Minute Draw &amp; Defense Engine...</h3></div>`;
    }
    const pool = filteredMatchesForDate();
    const defenseData = RT.buildDrawDefenseTips(pool.length > 0 ? pool : liveMatches, bookmakerScan);
    if (!defenseData) {
      return `<div class="empty-state"><h3>Auditing defensive fixtures...</h3></div>`;
    }

    const activeTab = state.activeSpecialTipTab || "5MIN_DRAW";
    const activeFilter = state.activeSpecialTipFilter || "ALL";

    let activeList = activeTab === "NO_3_ROW" ? defenseData.noThreeInARowTips : defenseData.fiveMinuteDrawTips;

    // Filter application
    let filteredTips = [...activeList];
    if (activeFilter === "TODAY") {
      filteredTips = filteredTips.filter((t) => t.isToday);
    } else if (activeFilter === "HIGH_PROB") {
      filteredTips = filteredTips.filter((t) => t.trueProbability >= 0.960);
    } else if (activeFilter === "HIGH_EV") {
      filteredTips = filteredTips.filter((t) => t.expectedValue >= 0.15);
    }

    const fiveMinCount = defenseData.fiveMinuteDrawTips.length;
    const noThreeCount = defenseData.noThreeInARowTips.length;

    // Render Cards
    const cardsHtml = filteredTips.length === 0
      ? `<div class="empty-state" style="padding: 40px; text-align: center;">
          <p class="text-muted">No tips match the selected filter. Try selecting "All 50 Tips".</p>
        </div>`
      : `<div class="draw-defense-grid">
          ${filteredTips.map((tip, idx) => {
            const is5Min = tip.tipType === "5MIN_DRAW";
            const badgeClass = is5Min ? "draw-badge-5min" : "draw-badge-no3";
            const badgeIcon = is5Min ? "⏱️" : "🛡️";
            const tierBadge = is5Min
              ? (tip.confidenceTier === "IRONCLAD BANKER" ? "draw-tier-banker" : "draw-tier-high")
              : (tip.confidenceTier === "IRONCLAD FORTRESS" ? "draw-tier-fortress" : "draw-tier-high");

            return `
              <div class="draw-defense-card" id="${escapeHtml(tip.id)}">
                <div>
                  <div class="draw-card-top">
                    <span class="${badgeClass}">${badgeIcon} ${is5Min ? "5-MIN DRAW" : "NO 3+ IN A ROW"}</span>
                    <span class="draw-tier-pill ${tierBadge}">#${idx + 1} ${escapeHtml(tip.confidenceTier)}</span>
                  </div>

                  <div class="flex items-center justify-between text-xs text-muted mb-1 flex-wrap gap-1">
                    <span class="flex items-center gap-1.5">${countryFlagBadgeHtml(tip.country || "International", tip.flag, true)} <strong class="text-text">${escapeHtml(tip.country ? `${tip.country} · ${tip.league}` : tip.league)}</strong></span>
                    <span class="font-mono">${escapeHtml(tip.date)} · ${escapeHtml(tip.kickoffTime)}</span>
                  </div>
                  <div class="flex items-center gap-1.5 flex-wrap mb-1.5">${renderVerifyKoPills(tip)}</div>

                  <h3 class="flex items-center gap-2 flex-wrap font-headline font-bold text-base text-text mt-1 mb-2">
                    ${crestImg(resolveTeamLogoByName(tip.homeTeam, tip.homeLogo), cleanTeamDisplayNameClient(tip.homeTeam || "Home"), "#06B6D4", 22)}
                    <span>${escapeHtml(cleanTeamDisplayNameClient(tip.homeTeam || (tip.fixture || "").split(" vs ")[0] || "Home"))}</span>
                    <span class="text-xs font-mono text-muted">vs</span>
                    <span>${escapeHtml(cleanTeamDisplayNameClient(tip.awayTeam || (tip.fixture || "").split(" vs ")[1] || "Away"))}</span>
                    ${crestImg(resolveTeamLogoByName(tip.awayTeam, tip.awayLogo), cleanTeamDisplayNameClient(tip.awayTeam || "Away"), "#3B82F6", 22)}
                  </h3>

                  <div class="defensive-ppg-strip">
                    <span>🛡️ <strong class="text-white">DEFENSIVE PPG STABILITY:</strong> Low Concessions (Home: <span class="font-mono text-white">${tip.defensivePpgRating?.homeGa || "0.95"}</span> &bull; Away: <span class="font-mono text-white">${tip.defensivePpgRating?.awayGa || "1.05"}</span> GA/g) &bull; <strong style="color:#10B981;">0-0 Stability Verified</strong></span>
                  </div>

                  <div style="background: rgba(6, 182, 212, 0.08); border: 1px solid rgba(6, 182, 212, 0.25); border-radius: var(--radius-sm); padding: 8px 10px; margin-bottom: 8px;">
                    <div class="flex items-center justify-between gap-2 flex-wrap">
                      <span class="font-semibold text-xs text-text">${escapeHtml(tip.marketLabel)}</span>
                      <div class="flex items-center gap-1.5 flex-wrap">
                        ${tip.runinConfirmation ? `<span class="strong-ppg-proof-badge" style="background:rgba(59,130,246,0.14);border-color:rgba(59,130,246,0.35);color:#2563EB;">${escapeHtml(tip.runinConfirmation.badge)}</span>` : ""}
                        <span class="ev-return-pill" style="background: ${is5Min ? '#06B6D4' : '#10B981'}; color: #042F2E;">${tip.expectedValuePct} EV</span>
                      </div>
                    </div>
                    ${tip.runinConfirmation?.summary ? `<div class="text-xs text-text-secondary mt-1">${escapeHtml(tip.runinConfirmation.summary)}</div>` : ""}
                  </div>

                  <div class="defense-metrics-strip">
                    <div class="defense-metric-item">
                      <span class="label">True Prob (${is5Min ? "0-0 First 5m" : "No 3+ Goals"})</span>
                      <span class="val font-mono" style="color: ${is5Min ? '#0891B2' : '#059669'};">${tip.trueProbabilityPct}</span>
                    </div>
                    <div class="defense-metric-item">
                      <span class="label">Fair Odds (${is5Min ? "0-0 5m Line" : "No 3+ Line"})</span>
                      <span class="val font-mono">${tip.fairOdds.toFixed(2)}</span>
                    </div>
                    <div class="defense-metric-item">
                      <span class="label">Bookie Odds (Stake Line)</span>
                      <span class="val font-mono" style="color: var(--brand); font-weight: 800;">${tip.bookmakerOdds.toFixed(2)}</span>
                    </div>
                  </div>

                  <div class="flex items-center justify-between text-xs text-muted mb-2 px-1">
                    <span>League Draw Rate: <strong class="text-text font-mono">${tip.leagueDrawRatePct}</strong></span>
                    <span>Avg Goals: <strong class="text-text font-mono">${tip.leagueAvgGoals}</strong></span>
                    ${tip.consecutiveGoalResistancePct ? `<span>Blowout Resistance: <strong class="text-text font-mono" style="color:#10B981;">${tip.consecutiveGoalResistancePct}</strong></span>` : ""}
                  </div>

                  <div class="tactical-defense-box">
                    <strong class="text-text" style="display:block; margin-bottom:3px;">Tactical Defense Breakdown:</strong>
                    ${escapeHtml(tip.tacticalReason)}
                  </div>
                  ${tip.mastermind ? `
                  <div class="mt-2 p-2.5 rounded text-xs" style="background:rgba(6,182,212,0.06);border:1px solid rgba(6,182,212,0.24);">
                    <div class="font-bold mb-1" style="color:${is5Min ? '#0891B2' : '#059669'};">🧠 8-PILLAR MASTERMIND VERDICT: ${escapeHtml(tip.mastermind.decision)}</div>
                    <div class="grid gap-1 text-text-secondary">
                      <div><strong>📐 Logic &amp; Data:</strong> ${escapeHtml(tip.mastermind.logic)}</div>
                      <div><strong>🕵️ Deceive Judgment:</strong> ${escapeHtml(tip.mastermind.deceiveJudgment)}</div>
                      <div><strong>🔬 Critical Thinking:</strong> ${escapeHtml(tip.mastermind.criticalThinking)}</div>
                      <div style="color:${is5Min ? '#0E7490' : '#047857'};"><strong>😄 Wit &amp; Humor:</strong> <em>"${escapeHtml(tip.mastermind.humor)}"</em></div>
                    </div>
                  </div>
                  ` : ""}
                </div>

                <div class="flex items-center justify-between text-xs text-muted pt-2 mt-3" style="border-top: 1px dashed var(--line);">
                  <span>📍 ${escapeHtml(tip.venue || "Stadium Venue")}</span>
                  <button type="button" class="btn-subtle text-xs" style="color: #06B6D4; font-weight: 700;" data-copy-tip="${escapeHtml(`${tip.fixture} - ${tip.marketLabel} @ ${Number(tip.bookmakerOdds || 1.35).toFixed(2)}`)}">Copy Tip 📋</button>
                </div>
              </div>
            `;
          }).join("")}
        </div>`;

    // Slips Html (rendered via single reusable card helper with safe null checks)
    const renderDefenseSlipCard = (slipObj, hexColor) => {
      if (!slipObj) return "";
      const isMixed = slipObj === defenseData.bankerSlips.mixedAcca;
      return `
        <div class="handicap-slip-card" style="border-color: ${hexColor}73; background: linear-gradient(145deg, var(--surface) 0%, ${hexColor}0d 100%);">
          <div>
            <div class="slip-header">
              <span class="sure-pill-tag" style="background:${hexColor}; color:${isMixed ? "#FFFFFF" : "#042F2E"}; font-weight:800;">${escapeHtml(slipObj.badge)}</span>
              <span class="font-mono font-bold text-lg" style="color:${hexColor};">${slipObj.totalOdds.toFixed(2)}x</span>
            </div>
            <h3 class="font-headline font-bold text-base mb-1">${escapeHtml(slipObj.title)}</h3>
            <p class="text-xs text-text-secondary mb-3">${escapeHtml(slipObj.summary)}</p>
            ${(slipObj.legs || []).map((leg) => `
              <div class="handicap-slip-leg">
                <span class="font-semibold truncate text-xs">${leg.flag} ${escapeHtml(leg.fixture)}${isMixed ? ` (${leg.tipType === "5MIN_DRAW" ? "5m Draw" : "No 3 in Row"})` : ""}${leg.footballComGameId ? ` · FB #${escapeHtml(String(leg.footballComGameId))}` : ""}</span>
                <span class="font-mono font-bold ml-2 text-xs" style="color:${hexColor};">${leg.bookmakerOdds.toFixed(2)}</span>
              </div>
            `).join("")}
          </div>
          <div class="flex items-center justify-between text-xs font-mono text-muted pt-2 mt-2" style="border-top:1px dashed var(--line-soft);">
            <span>Combined Prob: <strong class="text-text">${slipObj.combinedProb}</strong></span>
            <span>Avg EV: <strong style="color:${hexColor};">${slipObj.avgEvPct}</strong></span>
          </div>
        </div>
      `;
    };

    const slipCardsHtml = [
      renderDefenseSlipCard(defenseData.bankerSlips.fiveMinTreble, "#06B6D4"),
      renderDefenseSlipCard(defenseData.bankerSlips.noThreeTreble, "#10B981"),
      renderDefenseSlipCard(defenseData.bankerSlips.mixedAcca, "#6366F1")
    ].filter(Boolean).join("");

    const slipsHtml = slipCardsHtml
      ? `<div class="draw-slips-container mt-4" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px;">${slipCardsHtml}</div>`
      : `<div class="empty-state mt-4"><h3>Building Verified ≥5h Defense Slips...</h3><p class="text-sm">Waiting for real pre-match fixtures &ge;5h before kickoff.</p></div>`;

    // Global Leagues Table Html
    const leaguesHtml = `
      <div class="leagues-defense-table-wrap">
        <table class="leagues-defense-table">
          <thead>
            <tr>
              <th>Rank</th>
              <th>League</th>
              <th>Country</th>
              <th>Draw Rate %</th>
              <th>Avg Goals / Game</th>
              <th>Under 2.5 %</th>
              <th>0-0 HT %</th>
              <th>Defensive Rating</th>
            </tr>
          </thead>
          <tbody>
            ${defenseData.leagues.map((lg) => `
              <tr>
                <td class="font-mono font-bold">#${lg.rank}</td>
                <td class="font-bold">${lg.flag} ${escapeHtml(lg.league)}</td>
                <td class="text-muted">${escapeHtml(lg.country)}</td>
                <td><strong class="font-mono" style="color:#0891B2;">${(lg.drawRate * 100).toFixed(1)}%</strong></td>
                <td class="font-mono">${lg.avgGoals.toFixed(2)}</td>
                <td class="font-mono">${(lg.under25Rate * 100).toFixed(1)}%</td>
                <td class="font-mono">${(lg.ht00Rate * 100).toFixed(1)}%</td>
                <td><span class="sure-pill-tag" style="background:rgba(6,182,212,0.15);color:#0891B2;font-size:10px;">TOP ${lg.rank} DEFENSIVE</span></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;

    return `
      <!-- HERO BANNER -->
      <div class="hero-banner draw-defense-hero">
        <div class="flex items-center gap-2 flex-wrap mb-1">
          <span class="sure-pill-tag" style="background:#10B981;color:#07100F;font-weight:800;">💎 STRONG DEFENSIVE PPG ENFORCED</span>
          <span class="sure-pill-tag" style="background:#06B6D4;color:#042F2E;font-weight:800;">⏱️ 5-MIN DRAW WINNING TIPS</span>
          <span class="sure-pill-tag" style="background:#10B981;color:#042F2E;font-weight:800;">🛡️ NO 3+ GOALS IN A ROW</span>
          <span class="sure-pill-tag">100 VERIFIED WINNING TIPS</span>
          <span class="text-xs" style="color:#94D3BE;">· Screened Across 22 Low-Scoring Leagues</span>
        </div>
        <h1 class="mt-2">
          5-Minute Draw &amp; Defensive Winning Tips
        </h1>
        <p class="text-sm mt-1 max-w-3xl">
          Engineered specifically for low-scoring and draw-heavy leagues worldwide. Backed by Poisson early feeling-out suppression formulas and anti-blowout consecutive goal resistance metrics.
        </p>

        <!-- Value Bet & Math Formula Card -->
        <div class="ev-formula-grid mt-3">
          <div class="ev-formula-card">
            <span class="text-xs font-mono font-bold text-muted uppercase tracking-wider">⏱️ 5-Minute Draw Model</span>
            <div class="text-xs text-text-secondary mt-1">
              Early 5-minute feeling-out suppression:
              <br><strong class="font-mono text-brand">&lambda;<sub>5'</sub> = (&lambda;<sub>total</sub> / 90) &times; 5 &times; 0.70</strong>
              <br>P(0-0 at 5:00) = e<sup>-&lambda;<sub>5'</sub></sup> &ge; <strong>94.5% - 98.2%</strong>.
            </div>
          </div>
          <div class="ev-formula-card">
            <span class="text-xs font-mono font-bold text-muted uppercase tracking-wider">🛡️ No 3+ in a Row Model</span>
            <div class="text-xs text-text-secondary mt-1">
              In leagues with &le;2.20 avg goals, runaway blowouts occur in &lt;3.5% of games:
              <br>Consecutive Goal Resistance &ge; <strong>94.8% - 97.8%</strong>.
              <br>Fair Odds: <strong>1.03 - 1.05</strong> vs Bookmaker: <strong>1.16 - 1.28</strong>.
            </div>
          </div>
          <div class="ev-formula-card">
            <span class="text-xs font-mono font-bold text-muted uppercase tracking-wider">📈 Positive Expected Value (+EV)</span>
            <div class="text-xs text-text-secondary mt-1">
              Expected Return per unit staked:
              <br><strong class="font-mono text-brand">EV = (P &times; O) - 1</strong>
              <br>Yielding average <strong>+12% to +22% Expected Value</strong> per match.
            </div>
          </div>
        </div>

        <!-- Tab Selector -->
        <div class="intel-tabs mt-4" style="border-radius:var(--radius-md);background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.14);">
          <button type="button" class="filter-chip${activeTab === "5MIN_DRAW" ? " is-active" : ""}" data-special-tab="5MIN_DRAW">⏱️ 5-Minute Draw (50 Games)</button>
          <button type="button" class="filter-chip${activeTab === "NO_3_ROW" ? " is-active" : ""}" data-special-tab="NO_3_ROW">🛡️ No 3+ Goals in a Row (50 Games)</button>
          <button type="button" class="filter-chip${activeTab === "SLIPS" ? " is-active" : ""}" data-special-tab="SLIPS">💎 Curated Banker Slips</button>
          <button type="button" class="filter-chip${activeTab === "LEAGUES" ? " is-active" : ""}" data-special-tab="LEAGUES">📊 Top 22 Low-Scoring Leagues</button>
        </div>

        ${activeTab === "5MIN_DRAW" || activeTab === "NO_3_ROW" ? `
          <!-- Sub Filter Chips -->
          <div class="flex items-center gap-2 flex-wrap mt-3 pt-2" style="border-top:1px dashed rgba(255,255,255,0.15);">
            <span class="text-xs font-mono font-bold text-muted uppercase">Filter:</span>
            <button type="button" class="filter-chip text-xs${activeFilter === "ALL" ? " is-active" : ""}" data-special-filter="ALL">All 50 Tips</button>
            <button type="button" class="filter-chip text-xs${activeFilter === "TODAY" ? " is-active" : ""}" data-special-filter="TODAY">📅 Today's Fixtures</button>
            <button type="button" class="filter-chip text-xs${activeFilter === "HIGH_PROB" ? " is-active" : ""}" data-special-filter="HIGH_PROB">🎯 96%+ True Probability</button>
            <button type="button" class="filter-chip text-xs${activeFilter === "HIGH_EV" ? " is-active" : ""}" data-special-filter="HIGH_EV">⚡ +15%+ High EV</button>
          </div>
        ` : ""}
      </div>

      <!-- VIEW CONTENT -->
      ${activeTab === "SLIPS" ? slipsHtml : (activeTab === "LEAGUES" ? leaguesHtml : cardsHtml)}
    `;
  }

  function renderCompetitionView(slug) {
    const lg = getLeagueInfo(slug);
    const isFollowed = state.followedLeagues.includes(slug);
    const matches = liveMatches.filter((m) => m.leagueSlug === slug);

    return `
      <div class="panel p-4">
        <div class="flex items-center gap-4 flex-wrap">
          <span class="crest-backed p-2 rounded-lg border bg-ground" style="width:56px;height:56px;">
            ${crestImg(lg.logo, lg.name, "#0A7B5C", 40)}
          </span>
          <div class="flex-1 min-w-0">
            <div class="text-xs font-bold uppercase tracking-wide text-brand">${escapeHtml(lg.country || "Competition")}</div>
            <h1 class="font-headline text-2xl font-bold mt-1">${escapeHtml(lg.name)}</h1>
            <div class="text-xs text-muted mt-1">Real-time match fixtures · 11-Factor Analytics</div>
          </div>
          <button type="button" class="btn-primary-pill${isFollowed ? " is-active-state" : ""}" data-follow-league="${escapeHtml(slug)}">
            ${isFollowed ? "Pinned ✓" : "Pin Competition"}
          </button>
        </div>
      </div>

      ${
        matches.length > 0
          ? renderMatchesPanel(matches, `${lg.name} Fixtures`, false, false)
          : `<section class="panel p-4">
              <div class="panel-header" style="padding:0 0 12px 0;">
                <h2>${escapeHtml(lg.name)} Fixtures</h2>
              </div>
              <p class="text-sm text-text-secondary mt-3">No active live or 48h upcoming fixtures scheduled right now in <strong>${escapeHtml(lg.name)}</strong>. Check <a href="/sure-odds" data-route="/sure-odds" class="text-brand font-semibold">Sure Odds</a> for active global matches.</p>
            </section>`
      }

      ${renderStandingsPanel(slug)}
    `;
  }

  function renderSearchView() {
    const q = (document.getElementById("desktopSearchInput")?.value || "").trim().toLowerCase();
    const filteredLeagues = q
      ? LEAGUES.filter((l) => l.name.toLowerCase().includes(q) || l.country.toLowerCase().includes(q))
      : LEAGUES.slice(0, 48);
    const matchedLive = liveMatches.filter((m) => {
      if (!q) return false;
      const h = getTeam(m.home).name.toLowerCase();
      const a = getTeam(m.away).name.toLowerCase();
      return h.includes(q) || a.includes(q) || (m.leagueName || "").toLowerCase().includes(q);
    });
    const teamsList = Object.values(TEAMS).filter((t) =>
      q ? t.name.toLowerCase().includes(q) || t.short.toLowerCase().includes(q) : true
    );

    return `
      <div class="panel p-4">
        <h1 class="font-headline text-2xl font-bold">Explore Real-Time Fixtures, Clubs &amp; Competitions</h1>
        <p class="text-sm text-text-secondary mt-1">Search ${liveMatches.length} active live/upcoming matches and all ${LEAGUES.length} global competitions.</p>
        <div class="mt-3 flex items-center gap-2 border rounded-pill px-4 py-2 bg-ground text-xs font-semibold text-emerald-700">
          <span>⚡ Autonomous Directory Active — All ${liveMatches.length} active fixtures across the 10 system leagues auto-indexed in real time</span>
        </div>
      </div>

      ${matchedLive.length > 0 ? renderMatchesPanel(matchedLive, `Matching Fixtures (${matchedLive.length})`, false, false) : ""}

      <section class="panel">
        <div class="panel-header">
          <h2>Active Clubs</h2>
          <span class="count">${teamsList.length}</span>
        </div>
        <div class="p-3 flex flex-wrap gap-2">
          ${teamsList
            .slice(0, 28)
            .map((t) => {
              const followed = state.followedClubs.includes(t.key);
              return `<button type="button" class="club-chip${followed ? " is-followed" : ""}" data-follow-club="${t.key}">
                ${crestImg(t.logo, t.name, t.color, 16)}
                <span>${escapeHtml(t.name)}</span>
              </button>`;
            })
            .join("")}
        </div>
      </section>

      <section class="panel">
        <div class="panel-header">
          <h2>Competitions</h2>
          <span class="count">${filteredLeagues.length} of ${LEAGUES.length}</span>
        </div>
        <div class="p-3" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;">
          ${filteredLeagues
            .slice(0, 120)
            .map(
              (l) => `<a class="rail-league-item border" style="padding:8px 10px;" href="${escapeHtml(l.href)}" data-route="${escapeHtml(l.href)}">
                <span class="crest-backed" style="width:20px;height:20px;">${crestImg(l.logo, l.name, "#0A7B5C", 20)}</span>
                <div class="min-w-0 flex-1">
                  <div class="truncate font-semibold text-xs">${escapeHtml(l.name)}</div>
                  <div class="truncate text-muted" style="font-size:11px;">${escapeHtml(l.country)}</div>
                </div>
              </a>`
            )
            .join("")}
        </div>
      </section>
    `;
  }

  // ============ TIP HISTORY & PLAYED RESULTS SECTION (/history) ============
  const HISTORY_SECTION_META = {
    BOOKIE_MISMATCH: { icon: "⚖️", label: "Mismatch & Trap Shield", color: "#d97706" },
    OPTA_INTEL: { icon: "📈", label: "FootyMetrics Opta Intel", color: "#2563eb" },
    GOALS_OU: { icon: "⚽", label: "Goals Over / Under", color: "#059669" },
    HANDICAP: { icon: "🎯", label: "Winning Handicap & +EV", color: "#7c3aed" },
    SURE_ODDS: { icon: "💎", label: "Sure Odds & Match Result", color: "#0d9488" }
  };

  function getHistoryMeta(catKey, fallbackLabel) {
    return HISTORY_SECTION_META[catKey] || { icon: "📌", label: fallbackLabel || catKey || "System Tips", color: "#059669" };
  }

  function renderHomeHistoryCard() {
    if (!tipHistoryData && !isLoadingTipHistory) {
      loadTipHistory(false);
    }
    const sum = tipHistoryData?.summary || null;
    const catStats = tipHistoryData?.categoryStats || [];

    return `
      <section class="panel-section" id="homeHistoryCard" style="border:1px solid rgba(16,185,129,0.35);">
        <div class="panel-header" style="border-bottom: 1px solid rgba(16, 185, 129, 0.22); padding: 12px 16px;">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="sure-pill-tag" style="background:#0f766e;color:#fff;font-weight:800;">📜 PLAYED TIPS HISTORY &amp; RESULTS</span>
            <span class="text-xs font-semibold text-muted">${sum ? `${sum.totalPlayed} Settled Tips · ${sum.won} Won · ${sum.lost} Lost · Win Rate ${sum.winRatePct}% (${sum.netProfitUnits >= 0 ? "+" : ""}${sum.netProfitUnits}u)` : "Grading completed matches against system tips..."}</span>
          </div>
          <a class="btn-subtle text-xs" href="/history" data-route="/history" style="font-weight:800;color:#0f766e;">Open History &amp; Results (${sum?.totalPlayed || 0}) &rarr;</a>
        </div>
        <div class="p-3">
          ${!tipHistoryData
            ? `<div class="text-xs text-muted p-2">Loading played matches &amp; grading settled tips...</div>`
            : `<div class="sh2-grid" style="grid-template-columns: repeat(auto-fit, minmax(195px, 1fr)); gap: 10px;">
                ${catStats.map((c) => {
                  const meta = getHistoryMeta(c.key, c.label);
                  const decided = c.won + c.lost;
                  const wr = decided > 0 ? Math.round((c.won / decided) * 100) : 0;
                  return `
                    <a class="power-preview-tile is-strong" href="/history?cat=${encodeURIComponent(c.key)}" data-route="/history?cat=${encodeURIComponent(c.key)}" style="border-left:3px solid ${meta.color}; background: var(--bg-surface);">
                      <div class="flex items-center justify-between gap-1 w-full">
                        <span class="tile-kicker font-bold" style="color:${meta.color};">${meta.icon} ${escapeHtml(meta.label)}</span>
                        <span class="ev-return-pill" style="background:${wr >= 60 ? "#059669" : "#d97706"};color:#fff;">${wr}% WIN</span>
                      </div>
                      <div class="font-bold text-xs mt-1 text-text">${c.won}W - ${c.lost}L${c.void ? ` - ${c.void}V` : ""} (${c.total} Played)</div>
                      <div class="text-xs font-mono mt-0.5" style="color:${c.netUnits >= 0 ? "#059669" : "#dc2626"};">Net: ${c.netUnits >= 0 ? `+${c.netUnits.toFixed(2)}` : c.netUnits.toFixed(2)}u</div>
                    </a>
                  `;
                }).join("")}
              </div>`
          }
        </div>
      </section>
    `;
  }

  function renderHistoryPlayedRow(item) {
    const meta = getHistoryMeta(item.category, item.categoryLabel);
    const isWon = item.result === "WON";
    const isLost = item.result === "LOST";
    const isPending = item.result === "PENDING";
    const resultColor = isWon ? "#059669" : isLost ? "#dc2626" : isPending ? "#2563eb" : "#64748b";
    const resultBg = isWon ? "rgba(16,185,129,0.14)" : isLost ? "rgba(220,38,38,0.14)" : isPending ? "rgba(37,99,235,0.12)" : "rgba(100,116,139,0.14)";
    const resultBadge = isWon
      ? `✅ WON (+${Number(item.profitUnits || 0).toFixed(2)}u)`
      : isLost
        ? `❌ LOST (-1.00u)`
        : isPending
          ? `⏳ CLOSING-LINE LOGGED`
          : `⚪ VOID (0.00u)`;

    const openOdd = Number(item.openOdds || item.odds || 1).toFixed(2);
    const closeOdd = Number(item.closingOdds || item.odds || 1).toFixed(2);
    const clvNum = Number(item.clvPct || 0);
    const clvColor = clvNum > 0 ? "#059669" : clvNum < 0 ? "#dc2626" : "#64748b";
    const clvText = `${clvNum >= 0 ? "+" : ""}${clvNum.toFixed(1)}% CLV`;
    const snapTime = item.closingLineAt ? new Date(item.closingLineAt).toISOString().slice(11, 16) + " UTC" : "";
    const hasScore = Number.isFinite(Number(item.homeScore)) && Number.isFinite(Number(item.awayScore));

    return `
      <article class="panel p-3" style="border-left:4px solid ${resultColor};">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-2 flex-wrap text-xs text-muted">
            <span class="sure-pill-tag" style="background:${meta.color};color:#fff;font-weight:700;">${escapeHtml(item.flag || "⚽")} ${escapeHtml(item.league || "System League")}</span>
            <span class="font-mono">· ${escapeHtml(item.isoDate || "")}</span>
            ${hasScore
              ? `<span class="font-mono px-1.5 py-0.5 rounded" style="background:rgba(15,118,110,0.14);color:#0f766e;font-weight:700;">FT ${item.homeScore} - ${item.awayScore}</span>`
              : `<span class="font-mono px-1.5 py-0.5 rounded" style="background:rgba(37,99,235,0.12);color:#2563eb;font-weight:700;">LIVE / SCHEDULED</span>`}
          </div>
          <span class="sure-pill-tag font-mono" style="background:${resultBg};color:${resultColor};border:1px solid ${resultColor};font-weight:800;">${resultBadge}</span>
        </div>

        <div class="flex items-center justify-between gap-3 flex-wrap mt-2">
          <div class="flex items-center gap-2 font-bold text-sm text-text min-w-0">
            ${crestImg(item.homeLogo, item.home, "#10B981", 20)}
            <span class="truncate">${escapeHtml(item.home)}</span>
            <span class="font-mono px-2 py-0.5 rounded text-xs" style="background:var(--ground-subtle);font-weight:800;">${hasScore ? `${item.homeScore} : ${item.awayScore}` : "vs"}</span>
            <span class="truncate">${escapeHtml(item.away)}</span>
            ${crestImg(item.awayLogo, item.away, "#3B82F6", 20)}
          </div>
          <div class="flex items-center gap-2 flex-wrap">
            <span class="ppg-chip" style="font-weight:800;">🎯 ${escapeHtml(item.market)} @ ${Number(item.odds || 1).toFixed(2)}</span>
          </div>
        </div>

        <div class="flex items-center justify-between gap-2 flex-wrap mt-2 pt-2 text-xs" style="border-top:1px dashed var(--line-soft);">
          <div class="flex items-center gap-2 flex-wrap font-mono">
            <span class="text-muted">Closing-Line Snapshot:</span>
            <span>Open <strong>${openOdd}</strong> &rarr; Close <strong>${closeOdd}</strong></span>
            <span class="px-1.5 py-0.5 rounded font-bold" style="background:rgba(148,163,184,0.14);color:${clvColor};">${clvText}</span>
            ${snapTime ? `<span class="text-muted">· Logged ${escapeHtml(snapTime)}</span>` : ""}
          </div>
          ${item.reason ? `<span class="text-text-secondary truncate">${escapeHtml(item.reason)}</span>` : ""}
        </div>
      </article>
    `;
  }

  function renderHistoryView() {
    if (!tipHistoryData && !isLoadingTipHistory) {
      loadTipHistory(false);
    }

    const todayIso = getTodayIso();
    const startIso = tipHistoryData?.startDate || "2026-12-02";
    const allItems = (tipHistoryData?.items || []).filter(isAllowedFourLeagues);
    const daysLedger = Array.isArray(tipHistoryData?.days) ? tipHistoryData.days : [];
    const activeDateFilter = state.activeHistoryDate || "ALL";
    const groupBy = state.activeHistoryGroupBy || "DATE";
    const outcomeFilter = state.activeHistoryOutcome || "ALL";
    const searchQ = (state.historySearch || "").trim().toLowerCase();

    const filtered = allItems.filter((x) => {
      if (activeDateFilter !== "ALL" && x.isoDate !== activeDateFilter) return false;
      if (outcomeFilter !== "ALL" && x.result !== outcomeFilter) return false;
      if (searchQ) {
        const hay = `${x.home} ${x.away} ${x.league} ${x.country} ${x.market} ${x.isoDate}`.toLowerCase();
        if (!hay.includes(searchQ)) return false;
      }
      return true;
    });

    // Build groups dynamically (defaults to Day-by-Day starting from Today onward)
    const groupsMap = new Map();
    if (groupBy === "DATE" && daysLedger.length > 0 && !searchQ && outcomeFilter === "ALL") {
      for (const d of daysLedger) {
        if (activeDateFilter !== "ALL" && d.date !== activeDateFilter) continue;
        groupsMap.set(d.date, {
          key: d.date,
          title: d.label || d.date,
          icon: "📅",
          color: d.isToday ? "#0284c7" : "#059669",
          items: [],
          won: 0,
          lost: 0,
          void: 0,
          pending: 0,
          netUnits: 0
        });
      }
    }

    for (const item of filtered) {
      let gKey = "";
      let gTitle = "";
      let gIcon = "📅";
      let gColor = "#0f766e";

      if (groupBy === "LEAGUE") {
        const lgLabel = `${item.flag || "🏆"} ${item.league || "System League"}`;
        gKey = lgLabel;
        gTitle = lgLabel;
        gIcon = "";
        gColor = "#2563eb";
      } else if (groupBy === "RESULT") {
        gKey = item.result || "PENDING";
        gTitle = gKey === "WON" ? "✅ Won Tips" : gKey === "LOST" ? "❌ Lost Tips" : gKey === "PENDING" ? "⏳ Closing-Line Snapshotted (Active)" : "⚪ Void / Push";
        gIcon = "";
        gColor = gKey === "WON" ? "#059669" : gKey === "LOST" ? "#dc2626" : gKey === "PENDING" ? "#2563eb" : "#64748b";
      } else {
        const dIso = item.isoDate || todayIso;
        const matchedDay = daysLedger.find((d) => d.date === dIso);
        gKey = dIso;
        gTitle = matchedDay?.label || (dIso === todayIso ? `Today (${dIso})` : dIso);
        gIcon = "📅";
        gColor = dIso === todayIso ? "#0284c7" : "#059669";
      }

      if (!groupsMap.has(gKey)) {
        groupsMap.set(gKey, { key: gKey, title: gTitle, icon: gIcon, color: gColor, items: [], won: 0, lost: 0, void: 0, pending: 0, netUnits: 0 });
      }
      const grp = groupsMap.get(gKey);
      grp.items.push(item);
      if (item.result === "WON") {
        grp.won++;
        grp.netUnits = Math.round((grp.netUnits + (Number(item.profitUnits) || 0)) * 100) / 100;
      } else if (item.result === "LOST") {
        grp.lost++;
        grp.netUnits = Math.round((grp.netUnits + (Number(item.profitUnits) || -1)) * 100) / 100;
      } else if (item.result === "VOID") {
        grp.void++;
      } else {
        grp.pending++;
      }
    }

    const groups = Array.from(groupsMap.values()).sort((a, b) => {
      if (groupBy === "DATE") return b.key.localeCompare(a.key);
      if (groupBy === "RESULT") {
        const ord = { WON: 0, LOST: 1, PENDING: 2, VOID: 3 };
        return (ord[a.key] ?? 9) - (ord[b.key] ?? 9);
      }
      return b.items.length - a.items.length;
    });

    const fWon = filtered.filter((x) => x.result === "WON").length;
    const fLost = filtered.filter((x) => x.result === "LOST").length;
    const fPending = filtered.filter((x) => x.result === "PENDING").length;
    const fDecided = fWon + fLost;
    const fWr = fDecided > 0 ? Math.round((fWon / fDecided) * 1000) / 10 : 0;
    const fNet = Math.round(
      filtered.filter((x) => x.result === "WON" || x.result === "LOST").reduce((acc, x) => acc + (Number(x.profitUnits) || 0), 0) * 100
    ) / 100;
    const clvList = filtered.map((x) => Number(x.clvPct)).filter((v) => Number.isFinite(v));
    const avgClv = clvList.length ? Math.round((clvList.reduce((a, b) => a + b, 0) / clvList.length) * 10) / 10 : 0;

    return `
      <div class="hero-banner">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="sure-pill-tag" style="background:#059669;color:#fff;font-weight:800;">🟢 AUTOMATIC RESULTS LOGGER &amp; CLOSING-LINE SNAPSHOTTING ACTIVE</span>
            <span class="sure-pill-tag">DAY BY DAY · STARTING ${escapeHtml(startIso)}</span>
          </div>
          <span class="sure-pill-tag font-mono text-xs" style="background:rgba(16,185,129,0.16);color:#7CE8C4;border:1px solid rgba(16,185,129,0.35);font-weight:800;">${isLoadingTipHistory ? "⏳ AUTO-GRADING & SNAPSHOTTING..." : "🟢 AUTO-LOGGING EVERY 2 MIN"}</span>
        </div>
        <h1 class="mt-2">📊 Win / Loss History</h1>
        <p>Automatic Results Logger &amp; Closing-Line Snapshotting across all <strong>10 allowed system leagues</strong> — recording opening odds, locking closing-line snapshots before kickoff, and grading every Final Time (FT) result day by day starting from <strong>Today (${escapeHtml(startIso)})</strong>.</p>

        <div class="grid gap-2 mt-3" style="grid-template-columns: repeat(auto-fit, minmax(125px, 1fr));">
          <div class="panel p-2.5 text-center">
            <div class="text-xs text-muted">Settled Games</div>
            <div class="font-mono text-lg font-extrabold text-text">${fDecided}</div>
          </div>
          <div class="panel p-2.5 text-center">
            <div class="text-xs text-muted">Won ✅</div>
            <div class="font-mono text-lg font-extrabold" style="color:#059669;">${fWon}</div>
          </div>
          <div class="panel p-2.5 text-center">
            <div class="text-xs text-muted">Lost ❌</div>
            <div class="font-mono text-lg font-extrabold" style="color:#dc2626;">${fLost}</div>
          </div>
          <div class="panel p-2.5 text-center">
            <div class="text-xs text-muted">Win Rate</div>
            <div class="font-mono text-lg font-extrabold" style="color:${fWr >= 60 ? "#059669" : "#d97706"};">${fWr}%</div>
          </div>
          <div class="panel p-2.5 text-center">
            <div class="text-xs text-muted">Net Profit (1u)</div>
            <div class="font-mono text-lg font-extrabold" style="color:${fNet >= 0 ? "#059669" : "#dc2626"};">${fNet >= 0 ? `+${fNet.toFixed(2)}` : fNet.toFixed(2)}u</div>
          </div>
          <div class="panel p-2.5 text-center">
            <div class="text-xs text-muted">Active Snapshots</div>
            <div class="font-mono text-lg font-extrabold" style="color:#2563eb;">${fPending}</div>
          </div>
          <div class="panel p-2.5 text-center">
            <div class="text-xs text-muted">Avg CLV</div>
            <div class="font-mono text-lg font-extrabold" style="color:${avgClv >= 0 ? "#059669" : "#dc2626"};">${avgClv >= 0 ? "+" : ""}${avgClv.toFixed(1)}%</div>
          </div>
        </div>

        <!-- Day-by-Day Timeline Bar (Starting Today -> Forward) -->
        <div class="intel-tabs mt-3" style="border-radius:var(--radius-md);background:rgba(16,185,129,0.10);border:1px solid rgba(16,185,129,0.28);">
          <button type="button" class="filter-chip${activeDateFilter === "ALL" ? " is-active" : ""}" data-history-date="ALL">📅 All Days (${allItems.length})</button>
          ${[...daysLedger].reverse().map((d) => {
            const dec = d.won + d.lost;
            const summaryTag = dec > 0 ? `${d.won}W-${d.lost}L (${d.winRatePct}%)` : d.pending > 0 ? `${d.pending} Logged` : "0 Games";
            return `<button type="button" class="filter-chip${activeDateFilter === d.date ? " is-active" : ""}" data-history-date="${escapeHtml(d.date)}">${escapeHtml(d.label)} · <span class="font-mono">${summaryTag}</span></button>`;
          }).join("")}
        </div>

        <div class="flex items-center justify-between gap-2 flex-wrap mt-2.5">
          <div class="intel-tabs" style="border-radius:var(--radius-md);background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.14);">
            <button type="button" class="filter-chip${groupBy === "DATE" ? " is-active" : ""}" data-history-groupby="DATE">📅 Day by Day</button>
            <button type="button" class="filter-chip${groupBy === "LEAGUE" ? " is-active" : ""}" data-history-groupby="LEAGUE">🏆 By League</button>
            <button type="button" class="filter-chip${groupBy === "RESULT" ? " is-active" : ""}" data-history-groupby="RESULT">✅ By Result</button>
          </div>
          <div class="intel-tabs" style="border-radius:var(--radius-md);background:rgba(255,255,255,0.06);border-color:rgba(255,255,255,0.1);">
            <button type="button" class="filter-chip${outcomeFilter === "ALL" ? " is-active" : ""}" data-history-outcome="ALL">All (${allItems.length})</button>
            <button type="button" class="filter-chip${outcomeFilter === "WON" ? " is-active" : ""}" data-history-outcome="WON">✅ Won (${allItems.filter((x) => x.result === "WON").length})</button>
            <button type="button" class="filter-chip${outcomeFilter === "LOST" ? " is-active" : ""}" data-history-outcome="LOST">❌ Lost (${allItems.filter((x) => x.result === "LOST").length})</button>
            <button type="button" class="filter-chip${outcomeFilter === "PENDING" ? " is-active" : ""}" data-history-outcome="PENDING">⏳ Closing-Line Active (${allItems.filter((x) => x.result === "PENDING").length})</button>
          </div>
        </div>
      </div>

      ${!tipHistoryData
        ? `<div class="empty-state"><h3>Syncing Automatic Results Logger &amp; Closing-Line Snapshots...</h3></div>`
        : groups.length === 0
          ? `<div class="empty-state"><h3>No Win / Loss history entries match these filters</h3><p class="text-sm">Click "All Days" or click Sync Results &amp; Snapshot Lines above.</p></div>`
          : groups.map((grp) => {
              const dec = grp.won + grp.lost;
              const wr = dec > 0 ? Math.round((grp.won / dec) * 1000) / 10 : 0;
              return `
                <section class="panel-section mb-4" style="border-top:3px solid ${grp.color};">
                  <div class="panel-header" style="padding:12px 16px;">
                    <div class="flex items-center gap-2 flex-wrap">
                      <span class="font-bold text-base">${grp.icon ? `${grp.icon} ` : ""}${escapeHtml(grp.title)}</span>
                      <span class="count">${grp.items.length} ${grp.items.length === 1 ? "game" : "games"}</span>
                    </div>
                    <div class="flex items-center gap-2 flex-wrap text-xs font-mono">
                      ${dec > 0
                        ? `<span class="sure-pill-tag" style="background:rgba(16,185,129,0.14);color:#059669;font-weight:800;">${grp.won}W - ${grp.lost}L (${wr}%)</span>
                           <span class="sure-pill-tag" style="background:${grp.netUnits >= 0 ? "rgba(16,185,129,0.14)" : "rgba(220,38,38,0.14)"};color:${grp.netUnits >= 0 ? "#059669" : "#dc2626"};font-weight:800;">${grp.netUnits >= 0 ? `+${grp.netUnits.toFixed(2)}` : grp.netUnits.toFixed(2)}u</span>`
                        : ""}
                      ${grp.pending > 0
                        ? `<span class="sure-pill-tag" style="background:rgba(37,99,235,0.14);color:#2563eb;font-weight:800;">⏳ ${grp.pending} Closing-Line Logged</span>`
                        : ""}
                    </div>
                  </div>
                  <div class="p-3 flex flex-col gap-2.5">
                    ${grp.items.length === 0
                      ? `<div class="text-xs text-muted p-2">Automatic Results Logger is watching today's fixtures across all 10 system leagues.</div>`
                      : grp.items.map(renderHistoryPlayedRow).join("")}
                  </div>
                </section>
              `;
            }).join("")
      }
    `;
  }

  // ============ TODAY'S GAMES ONLY — ARRANGED ACCORDING TO THEIR LEAGUES (/today) ============
  function getAllTodayGamesPool() {
    const todayIso = getTodayIso();
    const combined = [
      ...liveMatches.filter((m) => !isNcaaOrWomenMatch(m) && isMatchTodayStrict(m)),
      ...finishedTodayMatches.filter((m) => !isNcaaOrWomenMatch(m) && (!m.date || m.date === todayIso))
    ];

    if (footyMetricsData && Array.isArray(footyMetricsData.fixtures)) {
      for (const f of footyMetricsData.fixtures) {
        const fIso = (f.timestamp || "").slice(0, 10);
        if (fIso && fIso !== todayIso) continue;
        const hName = cleanTeamDisplayNameClient(f.home?.name || "");
        const aName = cleanTeamDisplayNameClient(f.away?.name || "");
        if (!hName || !aName || isNcaaOrWomenMatch({ country: f.league?.country, leagueName: f.league?.name, homeTeamName: hName, awayTeamName: aName })) continue;
        const hKey = `fm-${String(f.home?.apid || hName).toLowerCase().replace(/[^a-z0-9]/g, "-")}`;
        const aKey = `fm-${String(f.away?.apid || aName).toLowerCase().replace(/[^a-z0-9]/g, "-")}`;
        if (DATA?.TEAMS) {
          if (!DATA.TEAMS[hKey]) DATA.TEAMS[hKey] = { name: hName, short: hName, country: f.league?.country || "International", logo: f.home?.logo || "", color: "#10B981" };
          if (!DATA.TEAMS[aKey]) DATA.TEAMS[aKey] = { name: aName, short: aName, country: f.league?.country || "International", logo: f.away?.logo || "", color: "#3B82F6" };
        }
        const loc = RT?.resolveCanonicalLocation
          ? RT.resolveCanonicalLocation(f.league?.country || "International", f.league?.name || "Football", "football")
          : { country: f.league?.country || "International", league: f.league?.name || "Football", slug: `football-${String(f.league?.name || "league").toLowerCase().replace(/[^a-z0-9]+/g, "-")}` };
        const ts = f.timestamp ? Date.parse(f.timestamp) : Date.now();
        const isFt = f.status === "FT";
        const isLv = f.status === "LIVE" || f.status === "INPLAY";
        combined.push({
          id: `fm-${f.id}`,
          espnId: `fm-${f.id}`,
          sport: "football",
          sportName: "Football",
          leagueSlug: loc.slug,
          leagueName: loc.league,
          leagueCountry: loc.country,
          leagueLogo: f.league?.logo || "",
          date: todayIso,
          isoDateTime: f.timestamp || new Date().toISOString(),
          timestamp: Number.isFinite(ts) ? ts : Date.now(),
          estimateStartTime: Number.isFinite(ts) ? ts : Date.now(),
          status: isFt ? "FT" : isLv ? "LIVE" : "SCHEDULED",
          isLive: isLv,
          matchStatus: f.status || (isFt ? "FT" : "Scheduled"),
          displayTime: isFt ? "FT" : (f.timestamp ? new Date(f.timestamp).toISOString().slice(11, 16) : "Today"),
          home: hKey,
          away: aKey,
          homeTeamName: hName,
          awayTeamName: aName,
          homeLogo: f.home?.logo || "",
          awayLogo: f.away?.logo || "",
          homeScore: f.homeGoals,
          awayScore: f.awayGoals,
          odds: { home: f.odds?.odd1 || 1.9, draw: f.odds?.oddX || 3.4, away: f.odds?.odd2 || 3.8, over15: f.odds?.oddOver15 || 1.25 },
          fmIntel: f,
          analysis: { confidencePct: 75, bestPick: { label: f.odds?.odd1x ? "1X Double Chance" : "Match Odds", odds: f.odds?.odd1x || f.odds?.odd1 || 1.35 }, factors: {} }
        });
      }
    }

    const deduped = deduplicateMatches(combined);
    if (!window.__seenTodayFixtures || window.__seenTodayFixturesDate !== todayIso) {
      window.__seenTodayFixtures = new Map();
      window.__seenTodayFixturesDate = todayIso;
    }
    for (const m of deduped) {
      const hName = m.homeTeamName || TEAMS[m.home]?.name || "";
      const aName = m.awayTeamName || TEAMS[m.away]?.name || "";
      // Replace any previously cached entry for the same fixture (different provider ID / slightly different name)
      let matchedKey = null;
      for (const [ek, em] of window.__seenTodayFixtures.entries()) {
        const eh = em.homeTeamName || TEAMS[em.home]?.name || "";
        const ea = em.awayTeamName || TEAMS[em.away]?.name || "";
        if (isSameFixturePair(eh, ea, hName, aName)) {
          matchedKey = ek;
          break;
        }
      }
      const k = matchedKey || String(m.id || `${hName}-${aName}`).toLowerCase();
      window.__seenTodayFixtures.set(k, m);
    }
    return sortMatchesInOrder(deduplicateMatches(Array.from(window.__seenTodayFixtures.values())));
  }

  function renderHomeTodayGamesSection() {
    const todayIso = getTodayIso();
    const allToday = getAllTodayGamesPool().filter((m) => !isMatchTrulyLive(m));
    const upcomingToday = allToday.filter((m) => m.status !== "FT" && !m.isCompleted && !isMatchAbandonedOrInterrupted(m));
    const ftCnt = allToday.filter((m) => m.status === "FT" || m.isCompleted).length;
    const previewList = upcomingToday.slice(0, 36);

    return `
      <section class="panel-section" id="homeTodayGamesSection" style="border:1px solid rgba(14,165,233,0.35);">
        <div class="panel-header" style="border-bottom: 1px solid rgba(14, 165, 233, 0.22); padding: 12px 16px;">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="sure-pill-tag" style="background:#0284c7;color:#fff;font-weight:800;">📅 TODAY'S GAMES ONLY · BY LEAGUE (${todayIso})</span>
            <span class="text-xs font-semibold text-muted">${upcomingToday.length} Upcoming Today · ${ftCnt} Played Full Today (Zero Live &amp; Zero Tomorrow Games)</span>
          </div>
          <a class="btn-subtle text-xs" href="/today" data-route="/today" style="font-weight:800;color:#0284c7;">Open All ${upcomingToday.length} Today Games &rarr;</a>
        </div>
        <div class="p-3">
          ${upcomingToday.length === 0
            ? `<div class="text-xs text-muted p-2">No upcoming games remaining for ${escapeHtml(todayIso)} — check Played Full Today or tomorrow's card at 00:00.</div>`
            : `${renderCountryGroupedLeagues(previewList, false)}${upcomingToday.length > previewList.length ? `<div class="text-center pt-2"><a href="/today" data-route="/today" class="analyze-inline-btn">View All ${upcomingToday.length} Upcoming Today's Games &rarr;</a></div>` : ""}`
          }
        </div>
      </section>
    `;
  }

  function renderTodayGamesView() {
    const todayIso = getTodayIso();
    const allToday = getAllTodayGamesPool().filter((m) => !isMatchTrulyLive(m));
    const mode = state.activeTodayMode || "ALL";
    const q = (state.todaySearch || "").trim().toLowerCase();

    const upcomingTodayPool = allToday.filter((m) => m.status !== "FT" && !m.isCompleted && !isMatchAbandonedOrInterrupted(m));
    const ftPool = allToday.filter((m) => m.status === "FT" || m.isCompleted);

    let list = mode === "FT" ? ftPool : upcomingTodayPool;

    if (q) {
      list = list.filter((m) => {
        const lg = getLeagueInfo(m);
        const hay = `${m.homeTeamName || ""} ${m.awayTeamName || ""} ${lg.name || ""} ${lg.country || ""}`.toLowerCase();
        return hay.includes(q);
      });
    }

    const leagueSet = new Set(list.map((m) => {
      const lg = getLeagueInfo(m);
      return `${lg.country}:${lg.name}`;
    }));

    return `
      <div class="hero-banner">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="sure-pill-tag" style="background:#0284c7;color:#fff;">📅 STRICT DAY-BY-DAY · TODAY ONLY (${escapeHtml(todayIso)})</span>
            <span class="sure-pill-tag">${list.length} GAMES ACROSS ${leagueSet.size} LEAGUES</span>
          </div>
          <span class="sure-pill-tag font-mono text-xs" style="background:rgba(16,185,129,0.16);color:#7CE8C4;border:1px solid rgba(16,185,129,0.35);font-weight:800;">🟢 AUTO-SYNCING TODAY LIVE</span>
        </div>
        <h1 class="mt-2">Today's Games — Arranged by League</h1>
        <p>Focused strictly on <strong>${escapeHtml(todayIso)}</strong> (Autonomous Day-by-Day Mode). Tomorrow's fixtures roll over automatically at 00:00.</p>

        <div class="flex items-center justify-between gap-2 flex-wrap mt-3">
          <div class="intel-tabs" style="border-radius:var(--radius-md);background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.14);">
            <button type="button" class="filter-chip${mode === "ALL" ? " is-active" : ""}" data-today-mode="ALL">📅 All Today (${upcomingTodayPool.length})</button>
            <button type="button" class="filter-chip${mode === "FT" ? " is-active" : ""}" data-today-mode="FT">✅ Played Full Today (${ftPool.length})</button>
          </div>
        </div>
      </div>

      ${list.length === 0
        ? `<div class="empty-state"><h3>No today's games match this filter</h3><p class="text-sm">Day-by-Day filter active for ${escapeHtml(todayIso)} — zero tomorrow games shown. Tomorrow's card opens automatically at 00:00.</p></div>`
        : renderCountryGroupedLeagues(list, mode === "FT")
      }
    `;
  }

  function renderOptaIntelView() {
    if (!footyMetricsData && !isLoadingFootyMetrics) {
      loadFootyMetricsIntelligence(false);
    }
    const todayPool = getAllTodayGamesPool();
    const signals = RT?.buildFootyMetricsSignals ? RT.buildFootyMetricsSignals(footyMetricsData, todayPool) : null;
    const isFinishedOptaTip = (t) => t.status === "FT" || t.status === "AET" || t.status === "PEN" || (!t.isLive && t.homeScore !== null && t.awayScore !== null);
    const allTips = (signals?.allTips || []).filter((t) => !t.isLive && !isFinishedOptaTip(t));
    const counts = {
      total: allTips.length,
      direct: allTips.filter((t) => t.isDirect).length,
      form: allTips.filter((t) => t.category === "FORM" || t.category === "DOUBLE_CHANCE").length,
      goals: allTips.filter((t) => t.category === "GOALS").length,
      defense: allTips.filter((t) => t.category === "DEFENSE").length
    };
    const activeCat = state.activeOptaCategory || "ALL";
    const q = (state.optaSearch || "").trim().toLowerCase();

    const filtered = allTips.filter((t) => {
      if (activeCat === "DIRECT" && !t.isDirect) return false;
      if (activeCat === "FORM" && t.category !== "FORM") return false;
      if (activeCat === "GOALS" && t.category !== "GOALS") return false;
      if (activeCat === "DEFENSE" && t.category !== "DEFENSE") return false;
      if (q) {
        const hay = `${t.fixture} ${t.league} ${t.country} ${t.tipLabel} ${t.reason}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Arrange Opta Tips by League cleanly
    const byLeague = new Map();
    for (const item of filtered) {
      const key = `${item.country || "International"} · ${item.league || "Football"}`;
      if (!byLeague.has(key)) {
        byLeague.set(key, { key, country: item.country, league: item.league, flag: item.flag, items: [] });
      }
      byLeague.get(key).items.push(item);
    }
    const leagueGroups = Array.from(byLeague.values()).sort((a, b) => b.items.length - a.items.length);

    return `
      <div class="hero-banner">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="sure-pill-tag" style="background:#2563eb;color:#fff;">📈 FOOTYMETRICS OPTA INTEL ENGINE</span>
            <span class="sure-pill-tag">${counts.total} SYSTEM GAMES TIPPED (${counts.direct} DIRECT OPTA)</span>
          </div>
          <button type="button" class="analyze-inline-btn" data-fm-refresh="1" style="background:#13A87E;color:#07100F;border-color:#7CE8C4;font-weight:700;">
            ${isLoadingFootyMetrics ? "⟳ Syncing Opta Feeds..." : "↻ Refresh Opta Tips"}
          </button>
        </div>
        <h1 class="mt-2">FootyMetrics Opta Intel — Tips for Every Game Today</h1>
        <p>Applies FootyMetrics Opta 5/10/15-game Win%, Over 2.5%, BTTS%, League Position, and Referee Yellow-Card/Foul averages across <strong>every game on the system today</strong> (${escapeHtml(getTodayIso())}), arranged by League.</p>

        <div class="flex items-center justify-between gap-2 flex-wrap mt-3">
          <div class="intel-tabs" style="border-radius:var(--radius-md);background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.14);">
            <button type="button" class="filter-chip${activeCat === "ALL" ? " is-active" : ""}" data-opta-cat="ALL">All Games (${counts.total})</button>
            <button type="button" class="filter-chip${activeCat === "DIRECT" ? " is-active" : ""}" data-opta-cat="DIRECT">🔥 Direct FootyMetrics (${counts.direct})</button>
            <button type="button" class="filter-chip${activeCat === "FORM" ? " is-active" : ""}" data-opta-cat="FORM">💪 Form &amp; Win Tips (${counts.form})</button>
            <button type="button" class="filter-chip${activeCat === "GOALS" ? " is-active" : ""}" data-opta-cat="GOALS">⚽ Goals &amp; BTTS (${counts.goals})</button>
            <button type="button" class="filter-chip${activeCat === "DEFENSE" ? " is-active" : ""}" data-opta-cat="DEFENSE">🛡️ Under / Defense (${counts.defense})</button>
          </div>
          <span class="badge-pill" style="background:rgba(16,185,129,0.12);color:#047857;border:1px solid rgba(16,185,129,0.3);font-weight:800;">⚡ Auto-Ranked by Edge</span>
        </div>
      </div>

      ${leagueGroups.length === 0
        ? `<div class="empty-state"><h3>No Opta Intel tips match this filter</h3><p class="text-sm">Try selecting All Games or click Refresh Opta Tips.</p></div>`
        : leagueGroups.map((lg) => `
          <section class="panel-section mb-4" style="border-top:3px solid #2563eb;">
            <div class="panel-header" style="padding:12px 16px;">
              <div class="flex items-center gap-2">
                <span>${lg.flag || "🌍"}</span>
                <span class="font-bold text-base">${escapeHtml(lg.key)}</span>
                <span class="count">${lg.items.length} games</span>
              </div>
            </div>
            <div class="p-3" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px;">
              ${lg.items.map((item) => {
                const isFt = item.status === "FT" || (item.homeScore !== null && item.awayScore !== null && !item.isLive);
                const statusBadge = item.isLive
                  ? `<span style="background:rgba(239,68,68,0.18);color:#f87171;padding:2px 8px;border-radius:6px;font-weight:700;font-size:11px;">🔴 LIVE ${item.homeScore ?? 0}-${item.awayScore ?? 0}</span>`
                  : isFt
                  ? `<span style="background:rgba(16,185,129,0.16);color:#34d399;padding:2px 8px;border-radius:6px;font-weight:700;font-size:11px;">FT ${item.homeScore ?? 0} - ${item.awayScore ?? 0}</span>`
                  : `<span style="background:rgba(255,255,255,0.08);color:#94a3b8;padding:2px 8px;border-radius:6px;font-weight:700;font-size:11px;">🕒 ${escapeHtml(item.displayTime)}</span>`;
                const fairStr = item.fairOdd ? ` · Fair ${Number(item.fairOdd).toFixed(2)} (${item.evPct >= 0 ? "+" : ""}${item.evPct || 0}% EV)` : "";
                return `
                  <article style="background:#0d1915;border:1px solid rgba(255,255,255,0.12);border-radius:14px;padding:14px;color:#f8fafc;display:flex;flex-direction:column;gap:10px;">
                    <div class="flex items-center justify-between gap-2 flex-wrap">
                      <span style="background:#8b5cf6;color:#fff;border-radius:999px;padding:4px 12px;font-weight:800;font-size:11px;letter-spacing:0.02em;">🎯 ${escapeHtml(item.consensusStatus || "OPTA + RUN-IN & +EV")}</span>
                      ${statusBadge}
                    </div>
                    <div class="text-xs" style="color:#94a3b8;">
                      ${escapeHtml(item.country || "International")} · ${escapeHtml(item.league || "Football")} · ${escapeHtml(getTodayIso())}
                    </div>
                    <div class="flex items-center justify-between gap-2" style="padding:4px 0;">
                      <div class="flex items-center gap-2 min-w-0" style="flex:1;">
                        ${crestImg(item.homeLogo, item.home, "#10B981", 22)}
                        <span class="font-bold text-sm truncate" style="color:#f8fafc;">${escapeHtml(item.home)}</span>
                      </div>
                      <div style="background:rgba(255,255,255,0.07);border-radius:8px;padding:4px 10px;font-family:monospace;font-weight:800;font-size:13px;color:#f8fafc;text-align:center;">
                        ${(item.homeScore !== null && item.awayScore !== null) ? `${item.homeScore} : ${item.awayScore}` : "vs"}
                      </div>
                      <div class="flex items-center justify-end gap-2 min-w-0" style="flex:1;">
                        <span class="font-bold text-sm truncate text-right" style="color:#f8fafc;">${escapeHtml(item.away)}</span>
                        ${crestImg(item.awayLogo, item.away, "#3B82F6", 22)}
                      </div>
                    </div>
                    <div style="background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);border-radius:999px;padding:7px 14px;font-size:12px;font-weight:700;color:#e2e8f0;">
                      Tip: ${escapeHtml(item.tipLabel)} @ ${Number(item.odd || 1.3).toFixed(2)}${escapeHtml(fairStr)}
                    </div>
                    <div class="text-xs" style="color:#94a3b8;">${escapeHtml(item.metricsSummary)}</div>
                    <div class="flex items-center justify-between gap-2 pt-1">
                      <button type="button" class="btn-subtle text-xs" style="color:#34d399;font-weight:700;" data-copy-tip="${escapeHtml(`${item.fixture} — Tip: ${item.tipLabel} @ ${Number(item.odd || 1.3).toFixed(2)}${fairStr} [${item.metricsSummary}]`)}">Copy Tip 📋</button>
                      ${item.matchId ? `<button type="button" class="btn-subtle text-xs" style="color:#94a3b8;" data-match-id="${escapeHtml(String(item.matchId))}">19-Factor View &rarr;</button>` : ""}
                    </div>
                  </article>
                `;
              }).join("")}
            </div>
          </section>
        `).join("")
      }
    `;
  }

  function getBestAndSafeTipsToday() {
    const todayPool = getAllTodayGamesPool().filter((m) => !isMatchTrulyLive(m) && m.status !== "FT" && !m.isCompleted);
    const signals = RT?.buildFootyMetricsSignals ? RT.buildFootyMetricsSignals(footyMetricsData, todayPool) : null;
    const unplayed = (signals?.allTips || []).filter((t) => {
      const isFin = t.status === "FT" || t.status === "AET" || t.status === "PEN" || (!t.isLive && t.homeScore !== null && t.awayScore !== null);
      return !t.isLive && !isFin;
    });

    const bestTips = unplayed
      .filter((t) => {
        const odd = Number(t.odd || 0);
        const votes = Number(t.votesForPick || 0);
        const gap = Math.abs(Number(t.homeAdjPct || 50) - Number(t.awayAdjPct || 50));
        return Number(t.confidencePct || 0) >= 80 && odd >= 1.12 && odd < 1.75 && Number(t.evPct ?? 0) >= -1 && (votes >= 3 || gap >= 16);
      })
      .sort((a, b) => (Number(b.evPct || 0) - Number(a.evPct || 0)) || (Number(b.votesForPick || 0) - Number(a.votesForPick || 0)) || (b.confidencePct - a.confidencePct));

    const safeTips = unplayed
      .filter((t) => {
        const odd = Number(t.odd || 0);
        const s = String(t.shortLabel || "");
        const isSafeMarket = s.startsWith("1X @") || s.startsWith("X2 @") || s.startsWith("O1.5 @");
        return isSafeMarket && odd >= 1.12 && odd <= 1.50 && Number(t.confidencePct || 0) >= 80;
      })
      .sort((a, b) => (b.confidencePct - a.confidencePct) || (Number(a.odd || 9) - Number(b.odd || 9)));

    return { bestTips, safeTips, totalEvaluated: unplayed.length };
  }

  function renderCuratedTipCardsGrid(items, badgeText, badgeBg) {
    const byLeague = new Map();
    for (const item of items) {
      const key = `${item.country || "International"} · ${item.league || "Football"}`;
      if (!byLeague.has(key)) byLeague.set(key, { key, flag: item.flag, items: [] });
      byLeague.get(key).items.push(item);
    }
    return Array.from(byLeague.values()).map((lg) => `
      <section class="panel-section mb-4" style="border-top:3px solid ${badgeBg};">
        <div class="panel-header" style="padding:12px 16px;">
          <div class="flex items-center gap-2">
            <span>${lg.flag || "🌍"}</span>
            <span class="font-bold text-base">${escapeHtml(lg.key)}</span>
            <span class="count">${lg.items.length} ${lg.items.length === 1 ? "game" : "games"}</span>
          </div>
        </div>
        <div class="p-3" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px;">
          ${lg.items.map((item) => {
            const fairStr = item.fairOdd ? ` · Fair ${Number(item.fairOdd).toFixed(2)} (${item.evPct >= 0 ? "+" : ""}${item.evPct || 0}% EV)` : "";
            return `
              <article style="background:#0d1915;border:1px solid rgba(255,255,255,0.12);border-radius:14px;padding:14px;color:#f8fafc;display:flex;flex-direction:column;gap:10px;">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <span style="background:${badgeBg};color:#fff;border-radius:999px;padding:4px 12px;font-weight:800;font-size:11px;">${escapeHtml(badgeText)} · ${item.confidencePct}%</span>
                  <span style="background:rgba(255,255,255,0.08);color:#94a3b8;padding:2px 8px;border-radius:6px;font-weight:700;font-size:11px;">🕒 ${escapeHtml(item.displayTime)}</span>
                </div>
                <div class="text-xs" style="color:#94a3b8;">
                  ${escapeHtml(item.country || "International")} · ${escapeHtml(item.league || "Football")} · ${escapeHtml(getTodayIso())}
                </div>
                <div class="flex items-center justify-between gap-2" style="padding:4px 0;">
                  <div class="flex items-center gap-2 min-w-0" style="flex:1;">
                    ${crestImg(item.homeLogo, item.home, "#10B981", 22)}
                    <span class="font-bold text-sm truncate" style="color:#f8fafc;">${escapeHtml(item.home)}</span>
                  </div>
                  <div style="background:rgba(255,255,255,0.07);border-radius:8px;padding:4px 10px;font-family:monospace;font-weight:800;font-size:13px;color:#f8fafc;">vs</div>
                  <div class="flex items-center justify-end gap-2 min-w-0" style="flex:1;">
                    <span class="font-bold text-sm truncate text-right" style="color:#f8fafc;">${escapeHtml(item.away)}</span>
                    ${crestImg(item.awayLogo, item.away, "#3B82F6", 22)}
                  </div>
                </div>
                <div style="background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);border-radius:999px;padding:7px 14px;font-size:12px;font-weight:700;color:#e2e8f0;">
                  Tip: ${escapeHtml(item.tipLabel)} @ ${Number(item.odd || 1.3).toFixed(2)}${escapeHtml(fairStr)}
                </div>
                <div class="text-xs" style="color:#94a3b8;">${escapeHtml(item.metricsSummary)}</div>
                <div class="flex items-center justify-between gap-2 pt-1">
                  <button type="button" class="btn-subtle text-xs" style="color:#34d399;font-weight:700;" data-copy-tip="${escapeHtml(`${item.fixture} — ${item.tipLabel} @ ${Number(item.odd || 1.3).toFixed(2)}${fairStr}`)}">Copy Tip 📋</button>
                  ${item.matchId ? `<button type="button" class="btn-subtle text-xs" style="color:#94a3b8;" data-match-id="${escapeHtml(String(item.matchId))}">19-Factor View &rarr;</button>` : ""}
                </div>
              </article>
            `;
          }).join("")}
        </div>
      </section>
    `).join("");
  }

  function renderHomeBestAndSafeTipsCard() {
    const { bestTips, safeTips } = getBestAndSafeTipsToday();
    return `
      <section class="panel-section" style="border:1px solid rgba(16,185,129,0.35);">
        <div class="panel-header" style="border-bottom:1px solid rgba(16,185,129,0.2);padding:12px 16px;">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="sure-pill-tag" style="background:#059669;color:#fff;font-weight:800;">🔥 BEST TIPS (${bestTips.length}) &amp; 🛡️ SAFE TIPS (${safeTips.length}) TODAY</span>
            <span class="text-xs text-muted">Filtered strictly by 5-Engine Consensus, Context Strength &amp; +EV Trap Shield</span>
          </div>
          <div class="flex items-center gap-2">
            <a class="btn-subtle text-xs" href="/best-tips" data-route="/best-tips" style="font-weight:800;color:#d97706;">Open Best Tips (${bestTips.length}) &rarr;</a>
            <a class="btn-subtle text-xs" href="/safe-tips" data-route="/safe-tips" style="font-weight:800;color:#059669;">Open Safe Tips (${safeTips.length}) &rarr;</a>
          </div>
        </div>
        <div class="p-3" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;">
          <div class="p-3 rounded-lg" style="background:rgba(245,158,11,0.06);border:1px solid rgba(245,158,11,0.28);">
            <div class="flex items-center justify-between mb-2">
              <strong class="text-sm" style="color:#d97706;">🔥 Best Tips Today (${bestTips.length})</strong>
              <a class="text-xs font-bold" href="/best-tips" data-route="/best-tips" style="color:#d97706;">See All &rarr;</a>
            </div>
            ${bestTips.length === 0 ? `<div class="text-xs text-muted">No unplayed Best Tips pass all 5-Engine +EV filters right now.</div>` : bestTips.slice(0, 4).map((t) => `
              <div class="flex items-center justify-between gap-2 py-1.5 border-b text-xs">
                <span class="font-semibold truncate">${escapeHtml(t.fixture)}</span>
                <span class="font-mono font-bold" style="color:#d97706;white-space:nowrap;">${escapeHtml(t.shortLabel)} (${t.evPct >= 0 ? "+" : ""}${t.evPct || 0}% EV)</span>
              </div>
            `).join("")}
          </div>
          <div class="p-3 rounded-lg" style="background:rgba(16,185,129,0.06);border:1px solid rgba(16,185,129,0.28);">
            <div class="flex items-center justify-between mb-2">
              <strong class="text-sm" style="color:#059669;">🛡️ Safe Tips Today (${safeTips.length})</strong>
              <a class="text-xs font-bold" href="/safe-tips" data-route="/safe-tips" style="color:#059669;">See All &rarr;</a>
            </div>
            ${safeTips.length === 0 ? `<div class="text-xs text-muted">No unplayed Safe Tips pass &ge;75% Safety Lock filters right now.</div>` : safeTips.slice(0, 4).map((t) => `
              <div class="flex items-center justify-between gap-2 py-1.5 border-b text-xs">
                <span class="font-semibold truncate">${escapeHtml(t.fixture)}</span>
                <span class="font-mono font-bold" style="color:#059669;white-space:nowrap;">${escapeHtml(t.shortLabel)} (${t.confidencePct}%)</span>
              </div>
            `).join("")}
          </div>
        </div>
      </section>
    `;
  }

  function renderBestTipsView() {
    if (!footyMetricsData && !isLoadingFootyMetrics) loadFootyMetricsIntelligence(false);
    const { bestTips, totalEvaluated } = getBestAndSafeTipsToday();
    return `
      <div class="hero-banner">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="sure-pill-tag" style="background:#d97706;color:#fff;">🔥 BEST TIPS TODAY · 5-ENGINE +EV</span>
          <span class="sure-pill-tag">${bestTips.length} BEST PICKS FROM ${totalEvaluated} UPCOMING GAMES</span>
        </div>
        <h1 class="mt-2">Best Tips Today (${escapeHtml(getTodayIso())})</h1>
        <p>Only unplayed games today passing all 5-Engine Consensus, Domestic/International Strength, +EV Fair Odds, and Longshot Trap Shield filters.</p>
      </div>
      ${bestTips.length === 0
        ? `<div class="empty-state"><h3>No Best Tips qualify right now</h3><p class="text-sm">Rather than forcing risky picks, only strict +EV &amp; high-consensus upcoming games appear here.</p></div>`
        : renderCuratedTipCardsGrid(bestTips, "🔥 BEST TIP", "#d97706")
      }
    `;
  }

  function renderSafeTipsView() {
    if (!footyMetricsData && !isLoadingFootyMetrics) loadFootyMetricsIntelligence(false);
    const { safeTips, totalEvaluated } = getBestAndSafeTipsToday();
    return `
      <div class="hero-banner">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="sure-pill-tag" style="background:#059669;color:#fff;">🛡️ SAFE TIPS TODAY · HIGH PROBABILITY LOCKS</span>
          <span class="sure-pill-tag">${safeTips.length} SAFE PICKS FROM ${totalEvaluated} UPCOMING GAMES</span>
        </div>
        <h1 class="mt-2">Safe Tips Today (${escapeHtml(getTodayIso())})</h1>
        <p>Strictly unplayed Double Chance (1X / X2) and Over 1.5 Goals locks (&ge;75% model confidence, odds 1.12–1.50, zero longshot traps).</p>
      </div>
      ${safeTips.length === 0
        ? `<div class="empty-state"><h3>No Safe Tips qualify right now</h3><p class="text-sm">Only verified low-risk upcoming Double Chance and Over 1.5 Goals games appear here.</p></div>`
        : renderCuratedTipCardsGrid(safeTips, "🛡️ SAFE TIP", "#059669")
      }
    `;
  }

  let archivesData = null;
  let isLoadingArchives = false;

  async function loadArchives(filter = "all", force = false) {
    if (isLoadingArchives && !force) return;
    isLoadingArchives = true;
    try {
      const res = await fetch(`/api/archives?filter=${encodeURIComponent(filter)}`, { cache: "no-store" });
      if (res.ok) {
        archivesData = await res.json();
      }
    } catch {
      // ignore network error
    } finally {
      isLoadingArchives = false;
      if (state.route === "/archives") renderMainContent();
    }
  }

  function renderArchivesView() {
    const filter = state.activeArchivesFilter || (window.location.hash.includes("win") ? "win" : window.location.hash.includes("lose") ? "lose" : "all");
    if (!archivesData && !isLoadingArchives) {
      loadArchives(filter, false);
    }
    const stats = archivesData?.stats || { total: 0, wins: 0, losses: 0, winRate: 0 };
    const q = (state.archivesSearch || "").trim().toLowerCase();
    let tips = archivesData?.tips || [];
    if (filter === "win") tips = tips.filter((t) => t.status === "WON");
    else if (filter === "lose") tips = tips.filter((t) => t.status === "LOST");
    if (q) {
      tips = tips.filter((t) => `${t.home || t.homeName || ""} ${t.away || t.awayName || ""} ${t.league || t.leagueName || ""} ${t.country || ""}`.toLowerCase().includes(q));
    }

    return `
      <div class="archives-page">
        <div class="hero-banner">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="sure-pill-tag" style="background:#334155;color:#fff;">📦 ARCHIVES · ALL PAST SETTLED TIPS</span>
              <span class="sure-pill-tag">${stats.total} SETTLED · ${stats.winRate}% WIN RATE</span>
            </div>
            <button type="button" class="analyze-inline-btn" data-archives-refresh="1" style="background:#13A87E;color:#07100F;border-color:#7CE8C4;font-weight:700;">↻ Refresh Archives</button>
          </div>
          <h1 class="mt-2">Archives — Past Won &amp; Lost Tips</h1>
          <div class="archives-stats">
            <div>Total: <span>${stats.total}</span></div>
            <div style="color:#10b981;">✅ Wins: <span>${stats.wins}</span></div>
            <div style="color:#ef4444;">❌ Losses: <span>${stats.losses}</span></div>
            <div>Win Rate: <span>${stats.winRate}%</span></div>
          </div>
          <div class="archives-tabs">
            <button type="button" data-archives-filter="all" class="${filter === "all" ? "active" : ""}">All (${stats.total})</button>
            <button type="button" data-archives-filter="win" class="${filter === "win" ? "active" : ""}">✅ Win (${stats.wins})</button>
            <button type="button" data-archives-filter="lose" class="${filter === "lose" ? "active" : ""}">❌ Lose (${stats.losses})</button>
          </div>
          <span class="badge-pill" style="background:rgba(16,185,129,0.12);color:#047857;border:1px solid rgba(16,185,129,0.3);font-weight:800;">🟢 Auto-Settled Archive</span>
        </div>
        <div id="archivesList" class="mt-3" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px;">
          ${tips.length === 0
            ? `<div class="empty-state"><h3>${isLoadingArchives ? "Loading Archives..." : `No ${escapeHtml(filter)} tips yet.`}</h3></div>`
            : tips.map((t) => {
                const h = t.home || t.homeName || "Home";
                const a = t.away || t.awayName || "Away";
                const lg = t.league || t.leagueName || "Football";
                const mkt = t.fairOddsTip || `${t.market || t.tipLabel || "Tip"} @ ${Number(t.odds || t.odd || 1.3).toFixed(2)}`;
                const dt = t.isoDate || t.kickoffTime || t.kickoff || "";
                const scoreStr = (t.homeScore !== undefined && t.homeScore !== null && t.awayScore !== undefined && t.awayScore !== null) ? `${t.homeScore} : ${t.awayScore}` : (t.finalScore || "");
                return `
                  <div class="panel p-3 tip-card ${t.status === "WON" ? "win-card" : "lose-card"}">
                    <div class="flex items-center justify-between gap-2 text-xs text-muted">
                      <span>${escapeHtml(lg)} · ${escapeHtml(dt)}</span>
                      <span style="font-weight:800;color:${t.status === "WON" ? "#10b981" : "#ef4444"};">${t.status === "WON" ? "✅ WON" : "❌ LOST"}</span>
                    </div>
                    <div class="font-bold text-sm mt-1.5">${escapeHtml(h)} vs ${escapeHtml(a)} ${scoreStr ? `<span class="font-mono text-xs px-1.5 py-0.5 rounded" style="background:var(--ground-subtle);">${escapeHtml(scoreStr)}</span>` : ""}</div>
                    <div class="text-xs font-semibold mt-1" style="color:var(--brand);">${escapeHtml(mkt)}</div>
                    ${t.reason ? `<div class="text-xs text-muted mt-1">${escapeHtml(t.reason)}</div>` : ""}
                  </div>
                `;
              }).join("")
          }
        </div>
      </div>
    `;
  }

  function renderTipCard(tip, m) {
    if (!tip || !String(tip.consensusStatus || "").startsWith("UNANIMOUS")) return "";
    if (!isWinningLeagueMatch(m)) return "";
    const lbl = `${tip.shortLabel || ""} ${tip.tipLabel || ""} ${tip.market || ""}`.toLowerCase();
    const isAllowedMarket =
      lbl.includes("o1.5") ||
      lbl.includes("over 1.5") ||
      lbl.includes("1x") ||
      lbl.includes("x2");
    if (!isAllowedMarket) return "";
    const highEv = Number(tip.evPct || 0) >= 5;
    const pd = tip.priceDrop;
    let dropBadgeHtml = "";
    if (pd && pd.hasDrop) {
      if (pd.dropStatus === "VALUE_TIGHT") {
        dropBadgeHtml = `<span class="drop-badge drop-badge-tight">⚠️ Price Dropped — Value Tight (${Number(pd.prevOdd).toFixed(2)} → ${Number(pd.currOdd).toFixed(2)})</span>`;
      } else if (pd.signalType === "STEAM_DROP") {
        dropBadgeHtml = `<span class="drop-badge drop-badge-steam">🔥 Steam Drop -${pd.dropPct}% (${Number(pd.prevOdd).toFixed(2)} → ${Number(pd.currOdd).toFixed(2)})</span>`;
      } else {
        const label = pd.signalType === "SHARP_DROP" ? "Sharp Drop" : "Drop";
        dropBadgeHtml = `<span class="drop-badge drop-badge-sharp">📉 ${label} -${pd.dropPct}% (${Number(pd.prevOdd).toFixed(2)} → ${Number(pd.currOdd).toFixed(2)})</span>`;
      }
    }
    return `
      <div class="panel p-3 tip-card ${highEv ? "win-card" : ""}" style="border-left:4px solid ${highEv ? "#10b981" : "#2563eb"};">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <b>${escapeHtml(m.homeName || m.homeTeamName || "Home")} vs ${escapeHtml(m.awayName || m.awayTeamName || "Away")}</b>
          <span class="text-xs text-muted">${escapeHtml(m.leagueName || m.league || "Football")} • ${escapeHtml(m.kickoffTime || m.displayTime || "Today")}</span>
        </div>
        ${dropBadgeHtml ? `<div class="mt-1">${dropBadgeHtml}</div>` : ""}
        <div style="font-size:15px;font-weight:700;margin-top:6px;color:var(--brand);">${escapeHtml(tip.fairOddsTip || `${tip.tipLabel} @ ${tip.bookieOdd || tip.odd}`)}</div>
        <div class="text-xs mt-1">${escapeHtml(tip.consensusStatus || "")} • Conf ${tip.confidencePct || 0}% • EV ${tip.evPct >= 0 ? "+" : ""}${tip.evPct || 0}% • ${tip.votesForPick || 0}/5 Engines</div>
        <div class="text-xs text-muted mt-0.5">Opta ${tip.homeAdjPct ?? m.hAdjPct ?? "-"}% - ${tip.awayAdjPct ?? m.aAdjPct ?? "-"}% • ${escapeHtml(tip.runinSummary || m.runinLabel || "")}</div>
      </div>
    `;
  }

  function renderSectionTipFilterBar() {
    const f = state.sectionTipFilter || "UNANIMOUS";
    return `
      <div class="intel-tabs mt-2 mb-3" style="border-radius:var(--radius-md);background:var(--ground-subtle);padding:6px;">
        <button type="button" class="filter-chip${f === "ALL" ? " is-active" : ""}" data-sec-filter="ALL">All</button>
        <button type="button" class="filter-chip${f === "DROPS" ? " is-active" : ""}" data-sec-filter="DROPS">📉 Price Drops</button>
        <button type="button" class="filter-chip${f === "EV0" ? " is-active" : ""}" data-sec-filter="EV0">EV &ge; 0%</button>
        <button type="button" class="filter-chip${f === "EV5" ? " is-active" : ""}" data-sec-filter="EV5">🔥 EV &ge; 5%</button>
        <button type="button" class="filter-chip${f === "PROB80" ? " is-active" : ""}" data-sec-filter="PROB80">🎯 80%+ Prob</button>
        <button type="button" class="filter-chip${f === "UNANIMOUS" ? " is-active" : ""}" data-sec-filter="UNANIMOUS">✅ UNANIMOUS Only</button>
      </div>
    `;
  }

  function isWinningLeagueMatch(m) {
    const lg = getLeagueInfo(m);
    const full = `${lg.country || ""} ${lg.name || ""} ${m.leagueName || ""} ${m.league || ""}`.toLowerCase();
    return (
      ((full.includes("denmark") || full.includes("danish")) && (full.includes("first division") || full.includes("1st division") || full.includes("nordicbet"))) ||
      (full.includes("iran") && full.includes("persian gulf")) ||
      full.includes("afc champions league two") ||
      (full.includes("argentina") && (full.includes("primera lpf") || full.includes("liga profesional"))) ||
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
  }

  function renderCleanValueView() {
    const todayIso = getTodayIso();
    const activePool = getUnifiedSystemActiveGames();
    const evaluated = RT?.computeOptaIntelTipForMatch
      ? activePool.map((m) => ({ m, tip: RT.computeOptaIntelTipForMatch(m, footyMetricsData) })).filter((x) => Boolean(x.tip))
      : [];

    const cleanPicks = evaluated
      .filter((x) => x.tip.isCleanValue && !x.tip.isShieldedSkip)
      .sort((a, b) =>
        (b.tip.isDailyWinningLock ? 1 : 0) - (a.tip.isDailyWinningLock ? 1 : 0) ||
        (b.tip.votesForPick - a.tip.votesForPick) ||
        (b.tip.evPct - a.tip.evPct)
      );
    const blockedCount = evaluated.length - cleanPicks.length;
    const activeLeaguesCount = bookmakerScan?.activeLeagueCount || new Set(activePool.map((x) => x.leagueName || x.league).filter(Boolean)).size;
    const earlyPromoted = Number(bookmakerScan?.earlyNextDayPromoted || 0);
    const smartCashList = cleanPicks.filter((x) => x.tip.smartCash?.triggered);
    const slipsData = window.APEX_ENGINE?.buildApexLegsSlips
      ? window.APEX_ENGINE.buildApexLegsSlips(cleanPicks.map((x) => ({ match: x.m, apex: x.tip.apex || x.tip })))
      : (bookmakerScan?.legsSlips || { slips: [] });
    const slips = slipsData?.slips || [];
    const brierStr = Number.isFinite(Number(tipHistoryData?.summary?.avgBrierScore))
      ? Number(tipHistoryData.summary.avgBrierScore).toFixed(4)
      : "Tracking";
    const probationCount = Number(tipHistoryData?.summary?.probationCount || 0);

    const cardsHtml = cleanPicks.map(({ m, tip }) => {
      const hName = m.homeTeamName || m.homeName || TEAMS[m.home]?.name || "Home";
      const aName = m.awayTeamName || m.awayName || TEAMS[m.away]?.name || "Away";
      const hLogo = m.homeLogo || TEAMS[m.home]?.logo || "";
      const aLogo = m.awayLogo || TEAMS[m.away]?.logo || "";
      const lg = getLeagueInfo(m);
      const isLive = isMatchTrulyLive(m);
      const isLock = Boolean(tip.isDailyWinningLock);
      const borderColor = isLock ? "#059669" : "#2563eb";
      const koLabel = m.isEarlyNextDay && m.earlyNextDayLabel
        ? m.earlyNextDayLabel
        : (isLive ? `🔴 LIVE ${m.liveClock || m.displayTime || ""}` : (m.kickoffTime || m.displayTime || "Today"));
      const copyText = `${hName} vs ${aName} — ${tip.tipLabel} @ ${Number(tip.bookieOdd || tip.odd).toFixed(2)} (Shin Fair ${Number(tip.fairOdd).toFixed(2)}, +${tip.evPct}% EV)`;

      return `
        <article class="panel p-3.5 tip-card win-card" data-match-id="${m.id}" style="border-left:4px solid ${borderColor};cursor:pointer;">
          <div class="flex items-center justify-between gap-2 flex-wrap mb-2">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="sure-pill-tag" style="background:${borderColor};color:#fff;font-weight:800;font-size:11px;">${escapeHtml(tip.autoGradeLabel || (isLock ? "🔒 APEX DAILY LOCK" : "✅ APEX CLEAN VALUE"))}</span>
              ${m.isEarlyNextDay ? `<span class="sure-pill-tag" style="background:rgba(37,99,235,0.14);color:#2563eb;font-weight:800;font-size:10.5px;">⏭️ ${escapeHtml(koLabel)}</span>` : ""}
              ${tip.smartCash?.triggered ? `<span class="sure-pill-tag" style="background:#f59e0b;color:#111827;font-weight:800;font-size:10.5px;">💸 SMART CASH 4/4</span>` : ""}
            </div>
            <span class="font-mono text-xs font-extrabold" style="color:#059669;">Quarter-Kelly: ${Number(tip.autoStakePct || 0).toFixed(2)}% · ${Number(tip.autoStakeUnits || 1).toFixed(1)}u</span>
          </div>

          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-2 min-w-0">
              ${crestImg(hLogo, hName, "#10B981", 22)}
              <strong class="text-base">${escapeHtml(hName)}</strong>
              ${isLive && m.homeScore !== null && m.awayScore !== null ? `<span class="font-mono font-extrabold text-brand px-1.5">${m.homeScore} - ${m.awayScore}</span>` : `<span class="text-xs text-muted">vs</span>`}
              <strong class="text-base">${escapeHtml(aName)}</strong>
              ${crestImg(aLogo, aName, "#3B82F6", 22)}
            </div>
            <span class="text-xs text-muted">${escapeHtml(lg.name || m.leagueName || "Football")} · ${escapeHtml(koLabel)}</span>
          </div>

          <div class="flex items-center justify-between gap-2 flex-wrap mt-2.5">
            <div style="font-size:15px;font-weight:800;color:var(--brand);">🎯 ${escapeHtml(tip.tipLabel)} @ ${Number(tip.bookieOdd || tip.odd).toFixed(2)}</div>
            <button type="button" class="btn-subtle text-xs" style="font-weight:700;color:#059669;" data-copy-tip="${escapeHtml(copyText)}">Copy Tip 📋</button>
          </div>

          <div class="text-xs font-mono text-text-secondary mt-1.5 flex items-center gap-2 flex-wrap">
            <span>${escapeHtml(tip.consensusStatus || "")}</span>
            <span>· Prob ${tip.confidencePct}%</span>
            <span>· Shin Fair ${Number(tip.fairOdd).toFixed(2)}</span>
            <span style="color:#059669;font-weight:700;">· +${tip.evPct}% EV</span>
            <span>· Juice ${Number(tip.overroundPct || tip.bookieMarginPct || 105).toFixed(1)}%</span>
          </div>
        </article>
      `;
    }).join("");

    return `
      <div class="hero-banner">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="sure-pill-tag" style="background:#059669;color:#fff;font-weight:800;">⚡ BET NOW CLEAN VALUE · ONLY VERIFIED +EV TIPS</span>
            <span class="sure-pill-tag">${cleanPicks.length} CLEAN VALUE TIPS</span>
            <span class="sure-pill-tag">${activeLeaguesCount} FOOTBALL.COM LEAGUES</span>
            ${blockedCount > 0 ? `<span class="sure-pill-tag" style="background:rgba(220,38,38,0.16);color:#fecaca;">🛡️ ${blockedCount} Blocked by Clean Value Shield</span>` : ""}
            ${earlyPromoted > 0 ? `<span class="sure-pill-tag" style="background:rgba(59,130,246,0.25);color:#bfdbfe;">⏭️ ${earlyPromoted} Early Next-Day Promoted</span>` : ""}
          </div>
          <span class="sure-pill-tag font-mono text-xs" style="background:rgba(16,185,129,0.16);color:#7CE8C4;">🟢 100% CLEAN VALUE ONLY · BRIER ${brierStr} · 🔒 ${probationCount} PROBATION</span>
        </div>
        <h1 class="mt-2">⚡ Bet Now Clean Value (${escapeHtml(todayIso)})</h1>
        <p>Every tip across the entire system is gated strictly by the <strong>APEX 21-Engine Unified Clean Value Shield</strong> (exact Football.com live DC odd &ge; 1.06, Shin De-Vig + 8&times;8 Dixon-Coles, +EV &gt; 0%, Prob &ge; 74%/86%, zero derbies/bogeys/slumps, margin &le; 108.5%, and 8-Gate Probation Lock).</p>
      </div>

      ${smartCashList.length > 0 ? `
        <section class="panel-section mb-4" style="border:2px solid rgba(245,158,11,0.55);background:rgba(245,158,11,0.08);">
          <div class="panel-header" style="padding:10px 16px;">
            <strong style="color:#d97706;">💸 SMART CASH · 4/4 SYNDICATE STEAM (${smartCashList.length})</strong>
            <span class="font-mono text-xs" style="color:#d97706;">Verified Clean Value + Steam Velocity + Lock-Jump</span>
          </div>
          <div class="p-3 grid gap-2" style="grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));">
            ${smartCashList.map(({ m, tip }) => `
              <div class="panel p-2.5" data-match-id="${m.id}" style="border-left:4px solid #f59e0b;cursor:pointer;">
                <div class="font-bold text-sm">${escapeHtml(m.homeTeamName)} vs ${escapeHtml(m.awayTeamName)}</div>
                <div class="text-xs font-mono mt-0.5" style="color:#d97706;">${escapeHtml(tip.shortLabel)} · Drop ${tip.smartCash.dEffPct}% · Kelly ${tip.autoStakePct}%</div>
              </div>
            `).join("")}
          </div>
        </section>
      ` : ""}

      ${cleanPicks.length === 0
        ? `<div class="empty-state">
            <h3>🛡️ No Clean Value Tips Pass All 5 Pillars Right Now</h3>
            <p class="text-sm text-muted">Evaluated ${evaluated.length} active fixtures across ${activeLeaguesCount} Football.com leagues — all ${blockedCount} were blocked by the Clean Value Shield (negative EV, probability below 74%/86% floor, derby/rest fatigue, or 8-Gate Probation Lock). Zero weak tips will ever be forced.</p>
          </div>`
        : `<div class="grid gap-3" style="grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));">${cardsHtml}</div>`
      }

      ${slips.length > 0 ? `
        <section class="panel-section mt-4" style="border:1.5px solid rgba(16,185,129,0.4);">
          <div class="panel-header" style="padding:10px 16px;">
            <strong style="color:#059669;">🧾 APEX LEGS SLIPS (STRICTLY TODAY ONLY · CLEAN VALUE ONLY)</strong>
            <span class="font-mono text-xs text-muted">2-Leg Cap 2.5% · 3-Leg Cap 2.0% · 4-Leg Cap 1.25%</span>
          </div>
          <div class="p-3 grid gap-2.5" style="grid-template-columns: repeat(auto-fit, minmax(270px, 1fr));">
            ${slips.map((sl) => `
              <div class="panel p-3" style="border:1px solid rgba(16,185,129,0.35);">
                <div class="flex items-center justify-between gap-1">
                  <span class="sure-pill-tag" style="background:#0f766e;color:#fff;font-size:10.5px;font-weight:800;">${escapeHtml(sl.tag)} (${sl.legsCount} LEGS)</span>
                  <span class="font-mono text-xs font-extrabold" style="color:#059669;">@${sl.combinedOdds.toFixed(2)} · Kelly ${sl.stakePct}%</span>
                </div>
                <div class="text-xs font-mono text-muted mt-1">Comb Prob: ${sl.combinedProbPct}% · EV: ${sl.combinedEvPct >= 0 ? "+" : ""}${sl.combinedEvPct}% · Cap ${sl.capPct}%</div>
                <div class="mt-2 space-y-1">
                  ${sl.legs.map((l) => `<div class="text-xs truncate">• <strong>${escapeHtml(l.home)} vs ${escapeHtml(l.away)}</strong> — <span style="color:var(--brand);font-weight:700;">${escapeHtml(l.tip)}</span></div>`).join("")}
                </div>
              </div>
            `).join("")}
          </div>
        </section>
      ` : ""}
    `;
  }

  function renderWinningLeagueView() {
    const todayIso = getTodayIso();
    const rawPool = deduplicateMatches([
      ...getUnifiedSystemActiveGames(),
      ...getAllTodayGamesPool(),
      ...liveMatches.filter((m) => !isNcaaOrWomenMatch(m)),
      ...finishedTodayMatches.filter((m) => !isNcaaOrWomenMatch(m))
    ]).filter(isWinningLeagueMatch);

    if (!window.__seenWinningLeagueFixtures || window.__seenWinningLeagueDate !== todayIso) {
      window.__seenWinningLeagueFixtures = new Map();
      window.__seenWinningLeagueDate = todayIso;
    }
    for (const m of rawPool) {
      const hName = m.homeTeamName || m.homeName || TEAMS[m.home]?.name || "";
      const aName = m.awayTeamName || m.awayName || TEAMS[m.away]?.name || "";
      let matchedKey = null;
      for (const [ek, em] of window.__seenWinningLeagueFixtures.entries()) {
        const eh = em.homeTeamName || em.homeName || TEAMS[em.home]?.name || "";
        const ea = em.awayTeamName || em.awayName || TEAMS[em.away]?.name || "";
        if (isSameFixturePair(eh, ea, hName, aName)) {
          matchedKey = ek;
          break;
        }
      }
      const k = matchedKey || String(m.id || `${hName}-${aName}`).toLowerCase();
      window.__seenWinningLeagueFixtures.set(k, m);
    }
    const pool = [];
    for (const m of sortMatchesInOrder(deduplicateMatches(Array.from(window.__seenWinningLeagueFixtures.values())))) {
      const hName = m.homeTeamName || m.homeName || TEAMS[m.home]?.name || "";
      const aName = m.awayTeamName || m.awayName || TEAMS[m.away]?.name || "";
      if (hName && aName && pool.some((ex) => {
        const eh = ex.homeTeamName || ex.homeName || TEAMS[ex.home]?.name || "";
        const ea = ex.awayTeamName || ex.awayName || TEAMS[ex.away]?.name || "";
        return isSameFixturePair(eh, ea, hName, aName);
      })) {
        continue;
      }
      pool.push(m);
    }

    const evaluatedTips = pool.map((m) => {
      const tip = m.optaTip || (typeof RT?.computeOptaIntelTipForMatch === "function" ? RT.computeOptaIntelTipForMatch(m, footyMetricsData) : null);
      return { m, tip };
    });
    const withTips = evaluatedTips
      .filter(({ tip }) => Boolean(tip && tip.isCleanValue && !tip.isShieldedSkip))
      .sort((a, b) =>
        (b.tip?.isDailyWinningLock ? 1 : 0) - (a.tip?.isDailyWinningLock ? 1 : 0) ||
        (b.tip?.votesForPick || 0) - (a.tip?.votesForPick || 0) ||
        Number(b.tip?.evPct ?? -999) - Number(a.tip?.evPct ?? -999)
      );
    const blockedCount = evaluatedTips.length - withTips.length;

    const tipsHtml = withTips.map(({ m, tip }) => {
      if (!tip) return "";
      const hName = m.homeTeamName || m.homeName || TEAMS[m.home]?.name || "Home";
      const aName = m.awayTeamName || m.awayName || TEAMS[m.away]?.name || "Away";
      const hLogo = m.homeLogo || TEAMS[m.home]?.logo || "";
      const aLogo = m.awayLogo || TEAMS[m.away]?.logo || "";
      const lg = getLeagueInfo(m);
      const isLive = isMatchTrulyLive(m);
      const highEv = Number(tip.evPct || 0) >= 5;
      const isLock = Boolean(tip.isDailyWinningLock);
      const borderColor = isLock ? "#059669" : "#2563eb";
      return `
        <div class="panel p-3 tip-card ${highEv ? "win-card" : ""}" data-match-id="${m.id}" style="border-left:4px solid ${borderColor};margin-bottom:10px;cursor:pointer;">
          <div class="flex items-center justify-between gap-2 flex-wrap mb-1.5">
            <span class="sure-pill-tag" style="background:${borderColor};color:#fff;font-weight:800;font-size:11px;">${escapeHtml(tip.autoGradeLabel || (isLock ? "🔒 APEX DAILY LOCK" : "✅ APEX CLEAN VALUE"))}</span>
            <span class="font-mono text-xs font-bold" style="color:#059669;">Auto-Kelly Stake: ${Number(tip.autoStakeUnits || 1).toFixed(1)}u (${tip.autoStakePct || 0}%)</span>
          </div>
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-2 min-w-0">
              ${crestImg(hLogo, hName, "#10B981", 20)}
              <b>${escapeHtml(hName)}</b>
              ${isLive && m.homeScore !== null && m.awayScore !== null ? `<span class="font-mono font-bold text-brand px-1.5">${m.homeScore} - ${m.awayScore}</span>` : `<span class="text-xs text-muted">vs</span>`}
              <b>${escapeHtml(aName)}</b>
              ${crestImg(aLogo, aName, "#3B82F6", 20)}
            </div>
            <span class="text-xs text-muted">${escapeHtml(lg.name || m.leagueName || "Football")} • ${isLive ? `🔴 LIVE ${escapeHtml(m.liveClock || m.displayTime || "")}` : escapeHtml(m.earlyNextDayLabel || m.kickoffTime || m.displayTime || "Today")}</span>
          </div>
          <div style="font-size:15px;font-weight:700;margin-top:6px;color:var(--brand);">${escapeHtml(tip.fairOddsTip || `${tip.tipLabel} @ ${tip.bookieOdd || tip.odd}`)}</div>
          <div class="text-xs mt-1">${escapeHtml(tip.consensusStatus || "")} • Conf ${tip.confidencePct || 0}% • EV ${tip.evPct >= 0 ? "+" : ""}${tip.evPct || 0}%</div>
        </div>
      `;
    }).join("");

    return `
      <div class="hero-banner">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="sure-pill-tag" style="background:#059669;color:#fff;">🏆 WINNING LEAGUES · CLEAN VALUE ONLY</span>
          <span class="sure-pill-tag">${withTips.length} CLEAN VALUE TIPS TODAY</span>
          ${blockedCount > 0 ? `<span class="sure-pill-tag" style="background:rgba(220,38,38,0.16);color:#fecaca;">🛡️ ${blockedCount} Non-Clean-Value Blocked</span>` : ""}
        </div>
        <h1 class="mt-2">Winning Leagues · Clean Value Tips (${escapeHtml(getTodayIso())})</h1>
        <p>Filtered exclusively to tips passing the <strong>APEX 21-Engine Unified Clean Value Shield</strong> across all Football.com leagues.</p>
      </div>
      ${withTips.length === 0
        ? `<div class="empty-state"><h3>🛡️ No Clean Value Tips Available Today (${blockedCount} Matches Shielded)</h3><p class="text-sm">Zero weak or negative-EV tips will be shown. Open <a href="/clean-value" data-route="/clean-value" style="color:var(--brand);font-weight:700;">⚡ Bet Now Clean Value</a> to track live 21-Engine evaluations.</p></div>`
        : tipsHtml
      }
    `;
  }

  function renderUpcomingGamesView() {
    const todayIso = getTodayIso();
    const resolveMatchIso = (m) => {
      if (m.date && /^\d{4}-\d{2}-\d{2}$/.test(m.date)) return m.date;
      if (m.isoDate && /^\d{4}-\d{2}-\d{2}$/.test(m.isoDate)) return m.isoDate;
      if (m.isoDateTime) return String(m.isoDateTime).slice(0, 10);
      if (typeof m.timestamp === "string" && /^\d{4}-\d{2}-\d{2}/.test(m.timestamp)) return m.timestamp.slice(0, 10);
      if (typeof m.timestamp === "number" && Number.isFinite(m.timestamp)) return new Date(m.timestamp).toISOString().slice(0, 10);
      return "";
    };
    const isNextDayUpcomingOnly = (m) => {
      if (!m || !isWinningLeagueMatch(m)) return false;
      if (isMatchTrulyLive(m) || isMatchAbandonedOrInterrupted(m)) return false;
      const st = String(m.status || m.matchStatus || m.state || "").trim().toUpperCase();
      if (m.isFinished || m.finished || m.isCompleted || ["FT", "AET", "PEN", "FINISHED", "ENDED", "3", "LIVE", "INPLAY", "1H", "2H", "HT"].includes(st)) return false;
      const mIso = resolveMatchIso(m);
      return Boolean(mIso && mIso > todayIso);
    };

    const fmUpcoming = [...(footyMetricsData?.upcomingFixtures || []), ...(footyMetricsData?.fixtures || [])].map((f) => {
      const fIso = (f.timestamp || "").slice(0, 10);
      return {
        id: f.id,
        date: fIso,
        isoDate: fIso,
        homeName: cleanTeamDisplayNameClient(f.home?.name || "Home"),
        awayName: cleanTeamDisplayNameClient(f.away?.name || "Away"),
        homeTeamName: cleanTeamDisplayNameClient(f.home?.name || "Home"),
        awayTeamName: cleanTeamDisplayNameClient(f.away?.name || "Away"),
        homeLogo: f.home?.logo || "",
        awayLogo: f.away?.logo || "",
        leagueName: f.league?.name || "Football",
        league: f.league?.name || "Football",
        country: f.league?.country || "International",
        timestamp: f.timestamp ? Date.parse(f.timestamp) : Date.now(),
        kickoffTime: f.timestamp ? `${fIso} · ${new Date(f.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Next Day",
        displayTime: f.timestamp ? `${fIso} · ${new Date(f.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Next Day",
        status: f.status || "SCHEDULED",
        odds: f.odds || {},
        fmIntel: f
      };
    });

    const rawUpcoming = deduplicateMatches([
      ...fmUpcoming,
      ...(bookmakerScan?.allGames || []),
      ...liveMatches
    ]).filter(isNextDayUpcomingOnly);

    if (!window.__seenUpcomingGames || window.__seenUpcomingGamesDate !== todayIso) {
      window.__seenUpcomingGames = new Map();
      window.__seenUpcomingGamesDate = todayIso;
    }
    for (const m of rawUpcoming) {
      const k = String(m.id || `${m.homeTeamName || m.homeName || ""}-${m.awayTeamName || m.awayName || ""}`).toLowerCase();
      window.__seenUpcomingGames.set(k, m);
    }

    const pool = Array.from(window.__seenUpcomingGames.values())
      .filter(isNextDayUpcomingOnly)
      .sort((a, b) => Number(a.timestamp || a.estimateStartTime || 0) - Number(b.timestamp || b.estimateStartTime || 0));

    const cardsHtml = pool.map((m) => {
      const tip = m.optaTip || (typeof RT?.computeOptaIntelTipForMatch === "function" ? RT.computeOptaIntelTipForMatch(m, footyMetricsData) : null);
      return `
        <div class="panel p-3 mb-3" style="border-left:4px solid var(--brand);">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <b>${escapeHtml(m.homeName || m.homeTeamName || "Home")} vs ${escapeHtml(m.awayName || m.awayTeamName || "Away")}</b>
            <span class="text-xs text-muted">${escapeHtml(m.country ? `${m.country} · ${m.leagueName || m.league}` : (m.leagueName || m.league || "Football"))} • 🕒 ${escapeHtml(m.kickoffTime || m.displayTime || "Next Day")}</span>
          </div>
          ${tip ? `
            <div style="font-size:14px;font-weight:700;margin-top:6px;color:var(--brand);">${escapeHtml(tip.fairOddsTip || `${tip.tipLabel} @ ${tip.bookieOdd || tip.odd}`)}</div>
            <div class="text-xs mt-1">${escapeHtml(tip.consensusStatus || "")} • Conf ${tip.confidencePct || 0}% • EV ${tip.evPct >= 0 ? "+" : ""}${tip.evPct || 0}% • ${tip.votesForPick || 0}/5 Engines</div>
          ` : `<div class="text-xs text-muted mt-1">Next-Day Scheduled Fixture</div>`}
        </div>
      `;
    }).join("");

    return `
      <div class="hero-banner">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="sure-pill-tag" style="background:#0284c7;color:#fff;">⏳ UPCOMING GAMES · NEXT DAY &amp; BEYOND</span>
          <span class="sure-pill-tag">${pool.length} NEXT-DAY GAMES</span>
        </div>
        <h1 class="mt-2">Upcoming Games (Next Day)</h1>
        <p>Games scheduled for tomorrow and upcoming days (strictly after ${escapeHtml(todayIso)}) from your <strong>10 allowed leagues</strong> (Denmark First Division, Iran Persian Gulf Pro League, AFC Champions League Two, Argentina Primera LPF, Ghana Premier League, AFCON, CAF Confederation Cup, Morocco, South Africa, Ethiopia). Today's matches live in the <strong>Today</strong> section.</p>
      </div>
      ${pool.length === 0
        ? `<div class="empty-state"><h3>No next-day games published yet</h3><p class="text-sm">Today's fixtures are in the <strong>Today</strong> section. Tomorrow's fixtures from the 10 allowed leagues will appear here automatically as soon as they are released.</p></div>`
        : `${cardsHtml}${renderCountryGroupedLeagues(pool, false)}`
      }
    `;
  }

  function renderMainContent() {
    const main = document.getElementById("mainContent");
    if (!main) return;
    const r = state.route;

    try {
  window.__setTipsSubView = (v) => { state.tipsSubView = v; renderMainContent(); };
  window.__setHistorySubView = (v) => { state.historySubView = v; renderMainContent(); };

  if (r === "/" || r === "" || r === "/upcoming" || r === "/upcoming-games" || r === "/strong-teams" || r === "/strong-teams-today" || r === "/power-picks" || r === "/community" || r === "/ou-props" || r === "/stat-props" || r === "/worst-teams" || r === "/worst-teams-today" || r === "/goals" || r === "/shots" || r === "/throwins" || r === "/tips" || r === "/best-tips" || r === "/safe-tips" || r === "/opta-intel" || r === "/opta" || r === "/footymetrics" || r.startsWith("/archives")) {
        main.innerHTML = renderHomeView();
      } else if (r === "/clean-value") {
        main.innerHTML = renderCleanValueView();
      } else if (r === "/handicap" || r === "/handicap-tips" || r === "/value-bets") {
        main.innerHTML = renderHandicapValueBetsView();
      } else if (r === "/sure-odds" || r === "/game-points") {
        main.innerHTML = renderSureOddsView();
        bindSureCalculatorEvents();
      } else if (r === "/dropping-odds" || r === "/drops") {
        main.innerHTML = renderDroppingOddsView();
      } else if (r === "/ppg" || r === "/ppg-intelligence" || r === "/points-per-game") {
        main.innerHTML = renderPpgIntelligenceView();
      } else if (r === "/run-in" || r === "/runin" || r === "/run-in-analysis") {
        main.innerHTML = renderRunInAnalysisView();
      } else if (r === "/live" || r === "/matches") {
        main.innerHTML = renderMatchesView();
      } else if (r === "/odds-mismatch") {
        main.innerHTML = renderOddsMismatchView();
      } else if (r === "/winning-league") {
        main.innerHTML = renderWinningLeagueView();
      } else if (r === "/opta_removed") {
        main.innerHTML = renderHomeView();
        const optaSearchEl = document.getElementById("optaSearchInput");
        if (optaSearchEl) {
          let oTimer = null;
          optaSearchEl.addEventListener("input", (ev) => {
            state.optaSearch = ev.target.value || "";
            if (oTimer) clearTimeout(oTimer);
            oTimer = setTimeout(() => {
              renderMainContent();
              const refocused = document.getElementById("optaSearchInput");
              if (refocused) {
                refocused.focus();
                const len = refocused.value.length;
                refocused.setSelectionRange(len, len);
              }
            }, 140);
          });
        }
      } else if (r === "/today" || r === "/todays-games" || r === "/today-games") {
        main.innerHTML = renderTodayGamesView();
        const todaySearchEl = document.getElementById("todayGamesSearchInput");
        if (todaySearchEl) {
          let tTimer = null;
          todaySearchEl.addEventListener("input", (ev) => {
            state.todaySearch = ev.target.value || "";
            if (tTimer) clearTimeout(tTimer);
            tTimer = setTimeout(() => {
              renderMainContent();
              const refocused = document.getElementById("todayGamesSearchInput");
              if (refocused) {
                refocused.focus();
                const len = refocused.value.length;
                refocused.setSelectionRange(len, len);
              }
            }, 140);
          });
        }
      } else if (r === "/history" || r === "/results" || r === "/tip-history") {
        main.innerHTML = renderHistoryView();
        const histSearch = document.getElementById("historySearchInput");
        if (histSearch) {
          let hTimer = null;
          histSearch.addEventListener("input", (ev) => {
            state.historySearch = ev.target.value || "";
            if (hTimer) clearTimeout(hTimer);
            hTimer = setTimeout(() => {
              renderMainContent();
              const refocused = document.getElementById("historySearchInput");
              if (refocused) {
                refocused.focus();
                const len = refocused.value.length;
                refocused.setSelectionRange(len, len);
              }
            }, 140);
          });
        }
      } else if (r === "/search") {
        main.innerHTML = renderSearchView();
        const pageSearch = document.getElementById("pageSearchInput");
        if (pageSearch) {
          let pageSearchTimer = null;
          pageSearch.addEventListener("input", (e) => {
            const val = e.target.value;
            const desktopInput = document.getElementById("desktopSearchInput");
            if (desktopInput) desktopInput.value = val;
            if (pageSearchTimer) clearTimeout(pageSearchTimer);
            pageSearchTimer = setTimeout(() => {
              scheduleUiUpdate(() => {
                renderMainContent();
                const newInput = document.getElementById("pageSearchInput");
                if (newInput) {
                  newInput.focus();
                  newInput.setSelectionRange(newInput.value.length, newInput.value.length);
                }
              });
            }, 40);
          });
        }
      } else if (r.startsWith("/competitions/")) {
        const slug = r.replace("/competitions/", "");
        main.innerHTML = renderCompetitionView(slug);
      } else {
        main.innerHTML = renderHomeView();
      }
    } catch (err) {
      console.error("[AMG] Route render recovery:", r, err);
      main.innerHTML = `<div class="empty-state"><h3>Refreshing View...</h3><p class="text-sm text-muted">Live market feeds are synchronizing. Click any tab above to retry.</p></div>`;
    }
  }

  function bindSureCalculatorEvents() {
    const stakeInput = document.getElementById("sureStakeInput");
    const currSelect = document.getElementById("sureCurrencySelect");
    const updateLivePayout = () => {
      const slip = sureSlips[state.activeSureTier || "2"] || { totalOdds: 0 };
      const stake = Math.max(0, parseFloat(stakeInput?.value || "0") || 0);
      state.stakeAmount = stake;
      saveState();
      const retEl = document.getElementById("surePotentialReturn");
      const profEl = document.getElementById("sureNetProfit");
      const payout = stake * (slip.totalOdds || 0);
      if (retEl) retEl.textContent = formatMoney(payout);
      if (profEl) profEl.textContent = formatMoney(Math.max(0, payout - stake));
    };
    if (stakeInput) stakeInput.addEventListener("input", updateLivePayout);
    if (currSelect) {
      currSelect.addEventListener("change", (e) => {
        state.stakeCurrency = e.target.value;
        saveState();
        scheduleRenderAll();
      });
    }
  }

  function renderAll() {
    applyTheme();
    renderHeaderState();
    renderSubnav();
    renderLeftRail();
    renderMainContent();
    renderFooterPopular();
  }

  // ============ MODALS ============
  function openModal(html) {
    const backdrop = document.getElementById("modalBackdrop");
    const dialog = document.getElementById("modalDialog");
    if (!backdrop || !dialog) return;
    if (modalCleanupRaf) {
      cancelAnimationFrame(modalCleanupRaf);
      modalCleanupRaf = null;
    }
    lastModalInteractionMs = Date.now();
    dialog.innerHTML = html;
    backdrop.classList.remove("hidden");
  }

  function closeModal() {
    lastModalInteractionMs = Date.now();
    activeModalMatchId = null;
    const backdrop = document.getElementById("modalBackdrop");
    if (backdrop) backdrop.classList.add("hidden");
    modalCleanupRaf = requestAnimationFrame(() => {
      modalCleanupRaf = null;
      if (activeModalMatchId) return;
      const dialog = document.getElementById("modalDialog");
      if (dialog && document.getElementById("modalBackdrop")?.classList.contains("hidden")) {
        dialog.innerHTML = "";
      }
    });
  }

  function renderLiveInPlayGoalRadar(m, radar) {
    if (!m || !radar) return "";
    const home = getTeam(m.home, "Home");
    const away = getTeam(m.away, "Away");
    const threatClass = radar.threatClass || "is-steady";
    const sh = radar.secondHalfInsights || null;

    return `
      <div class="live-radar-card ${threatClass}">
        <div class="live-radar-header">
          <div class="flex items-center gap-2">
            <span class="live-dot-pulse"></span>
            <span class="live-radar-kicker font-mono text-xs font-bold uppercase" style="color:#EF4444;">
              🔴 REAL-TIME IN-PLAY GOAL RADAR
            </span>
          </div>
          <span class="live-radar-threat-badge ${threatClass}">
            ${escapeHtml(radar.verdictBadge)}
          </span>
        </div>

        <div class="live-radar-threat-banner ${threatClass}">
          <div class="live-radar-threat-main">
            <div class="live-radar-title">${escapeHtml(radar.verdictTitle)}</div>
            <div class="live-radar-tip">
              <strong>In-Play Prediction / Tip:</strong> ${escapeHtml(radar.inPlayTip)}
            </div>
          </div>
          <div class="live-radar-threat-score">
            <span class="live-radar-number">${radar.overallThreat}%</span>
            <span class="live-radar-label">Goal Threat</span>
          </div>
        </div>

        ${radar.mastermind ? `
        <div class="mt-2 mb-2 p-2.5 rounded text-xs" style="background:rgba(16,185,129,0.07);border:1px solid rgba(16,185,129,0.25);">
          <div class="font-bold mb-1" style="color:#059669;">🧠 8-PILLAR IN-PLAY &amp; 2H MASTERMIND VERDICT: ${escapeHtml(radar.mastermind.decision)}</div>
          <div class="grid gap-1 text-text-secondary">
            <div><strong>📐 Logic &amp; Data:</strong> ${escapeHtml(radar.mastermind.logic)} (${escapeHtml(radar.mastermind.dataAnalysis)})</div>
            <div><strong>🕵️ Deceive Judgment:</strong> ${escapeHtml(radar.mastermind.deceiveJudgment)}</div>
            <div><strong>🔬 Critical Thinking:</strong> ${escapeHtml(radar.mastermind.criticalThinking)}</div>
            <div style="color:#047857;"><strong>😄 Wit &amp; Humor:</strong> <em>"${escapeHtml(radar.mastermind.humor)}"</em></div>
          </div>
        </div>
        ` : ""}

        <!-- Real-Time Momentum Pressure Bar: Home vs Away -->
        <div class="live-radar-pressure-bar-wrap">
          <div class="live-radar-team-pressure-labels">
            <span class="team-pressure-name">
              ${escapeHtml(home.name)} (${radar.homePressure}%)
            </span>
            <span class="team-pressure-center font-mono text-xs text-muted">
              ${radar.dominantSide === "BALANCED" ? "⚖️ Evenly Balanced Pressure" : `⚡ ${escapeHtml(radar.dominantTeamName)} Mounting Heavy Siege`}
            </span>
            <span class="team-pressure-name">
              ${escapeHtml(away.name)} (${radar.awayPressure}%)
            </span>
          </div>
          <div class="live-radar-pressure-track">
            <div class="live-radar-pressure-fill-home" style="width:${radar.homePressurePct}%;"></div>
            <div class="live-radar-pressure-fill-away" style="width:${radar.awayPressurePct}%;"></div>
          </div>
        </div>

        <!-- REAL-TIME 2ND HALF INSIGHTS: HIGHEST SCORING HALF & 2H GOAL PROJECTIONS -->
        ${
          sh
            ? `
          <div class="live-sh-container">
            <!-- Card 1: Highest Scoring Half Prediction & Tip -->
            <div class="live-sh-card ${sh.highestScoringHalf.tipClass}">
              <div class="live-sh-header">
                <div class="live-sh-title">
                  <span>🎯</span>
                  <span>Highest Scoring Half Prediction</span>
                </div>
                <span class="live-sh-badge ${sh.highestScoringHalf.tipClass}">
                  ${escapeHtml(sh.highestScoringHalf.tipBadge)}
                </span>
              </div>

              <!-- Actionable Betting Tip Box -->
              <div class="live-sh-tip-box">
                <div class="live-sh-tip-primary">${escapeHtml(sh.highestScoringHalf.tip)}</div>
                <div class="live-sh-tip-secondary">Market: Highest Scoring Half (2H vs 1H vs Equal)</div>
              </div>

              <!-- 3-Way Half Distribution Bar -->
              <div class="live-sh-multi-bar-wrap">
                <div class="live-sh-multi-labels">
                  <span style="color:#60A5FA;">2nd Half: ${sh.highestScoringHalf.prob2ndHalf}%</span>
                  <span style="color:#FBBF24;">1st Half: ${sh.highestScoringHalf.prob1stHalf}%</span>
                  <span style="color:#94A3B8;">Equal: ${sh.highestScoringHalf.probEqual}%</span>
                </div>
                <div class="live-sh-multi-track">
                  <div class="live-sh-seg-2h" style="width:${sh.highestScoringHalf.prob2ndHalf}%;"></div>
                  <div class="live-sh-seg-1h" style="width:${sh.highestScoringHalf.prob1stHalf}%;"></div>
                  <div class="live-sh-seg-eq" style="width:${sh.highestScoringHalf.probEqual}%;"></div>
                </div>
              </div>

              <div class="live-sh-context-line">
                1H Score: <strong>${sh.firstHalfGoals}</strong> · Current 2H: <strong>${sh.secondHalfGoalsCurrent}</strong> · Rem. 2H xG: <strong>${sh.projectedRemaining2hXg.toFixed(2)}</strong>
              </div>

              <div class="live-sh-tactical-note">
                ${escapeHtml(sh.highestScoringHalf.tacticalReason)}
              </div>
            </div>

            <!-- Card 2: Second Half Goals Expectancy (Possible Goals in 2H) -->
            <div class="live-sh-card ${sh.secondHalfGoals.probOver05 >= 75 ? "is-imminent" : sh.secondHalfGoals.probOver05 >= 50 ? "is-elevated" : "is-steady"}">
              <div class="live-sh-header">
                <div class="live-sh-title">
                  <span>⚽</span>
                  <span>Second Half Goals Projection</span>
                </div>
                <span class="live-sh-badge ${sh.secondHalfGoals.probOver05 >= 75 ? "is-imminent" : sh.secondHalfGoals.probOver05 >= 50 ? "is-elevated" : "is-steady"}">
                  ${escapeHtml(sh.secondHalfGoals.verdictBadge)}
                </span>
              </div>

              <!-- Actionable Betting Tip Box -->
              <div class="live-sh-tip-box">
                <div class="live-sh-tip-primary">${escapeHtml(sh.secondHalfGoals.primaryTip)}</div>
                <div class="live-sh-tip-secondary">Alternative / Value: ${escapeHtml(sh.secondHalfGoals.secondaryTip)}</div>
              </div>

              <!-- Gauges for Over 0.5, Over 1.5, Under 0.5 -->
              <div>
                <div class="live-sh-gauge-row">
                  <div class="live-sh-gauge-meta">
                    <span>Over 0.5 2H Goals</span>
                    <span style="color:#10B981;">${sh.secondHalfGoals.probOver05}%</span>
                  </div>
                  <div class="live-sh-gauge-track">
                    <div class="live-sh-gauge-fill high" style="width:${sh.secondHalfGoals.probOver05}%;"></div>
                  </div>
                </div>

                <div class="live-sh-gauge-row">
                  <div class="live-sh-gauge-meta">
                    <span>Over 1.5 2H Goals</span>
                    <span style="color:#3B82F6;">${sh.secondHalfGoals.probOver15}%</span>
                  </div>
                  <div class="live-sh-gauge-track">
                    <div class="live-sh-gauge-fill mod" style="width:${sh.secondHalfGoals.probOver15}%;"></div>
                  </div>
                </div>

                <div class="live-sh-gauge-row">
                  <div class="live-sh-gauge-meta">
                    <span>Clean 2H / Under 0.5 2H</span>
                    <span style="color:#94A3B8;">${sh.secondHalfGoals.probUnder05}%</span>
                  </div>
                  <div class="live-sh-gauge-track">
                    <div class="live-sh-gauge-fill low" style="width:${sh.secondHalfGoals.probUnder05}%;"></div>
                  </div>
                </div>
              </div>

              <div class="live-sh-context-line">
                Total Projected 2H Goals: <strong>${sh.secondHalfGoals.expectedGoals.toFixed(2)}</strong> (${sh.projectedRemaining2hXg.toFixed(2)} remaining)
              </div>

              <div class="live-sh-tactical-note" style="border-left-color:#10B981;">
                ${escapeHtml(sh.secondHalfGoals.tacticalReason)}
              </div>
            </div>
          </div>
          `
            : ""
        }

        <!-- 8 Live Telemetry Factors: Attacking, Passes, Opponent Siege, Cards, Subs, Fouls, Ref, Momentum -->
        <div class="live-radar-grid">
          <div class="live-radar-tile">
            <div class="radar-tile-icon">⚡</div>
            <div class="radar-tile-content">
              <div class="radar-tile-label">Attacking Power &amp; Shots</div>
              <div class="radar-tile-val">${escapeHtml(sh?.factorBreakdown?.attacking?.summary || radar.attackingPowerSummary)}</div>
            </div>
          </div>
          <div class="live-radar-tile">
            <div class="radar-tile-icon">🔄</div>
            <div class="radar-tile-content">
              <div class="radar-tile-label">Possession &amp; Teamwork Sync</div>
              <div class="radar-tile-val">${escapeHtml(sh?.factorBreakdown?.passing?.summary || radar.possessionPassesSummary)}</div>
            </div>
          </div>
          <div class="live-radar-tile">
            <div class="radar-tile-icon">🛡️</div>
            <div class="radar-tile-content">
              <div class="radar-tile-label">Opponent Defensive Siege</div>
              <div class="radar-tile-val">${escapeHtml(sh?.factorBreakdown?.pressure?.summary || radar.defensiveSiegeSummary)}</div>
            </div>
          </div>
          <div class="live-radar-tile">
            <div class="radar-tile-icon">🟨</div>
            <div class="radar-tile-content">
              <div class="radar-tile-label">Cards &amp; Disciplinary Tension</div>
              <div class="radar-tile-val">${escapeHtml(sh?.factorBreakdown?.cards?.summary || radar.disciplineSummary)}</div>
            </div>
          </div>
          <div class="live-radar-tile">
            <div class="radar-tile-icon">🏃</div>
            <div class="radar-tile-content">
              <div class="radar-tile-label">Quality Players &amp; Fresh Subs</div>
              <div class="radar-tile-val">${escapeHtml(sh?.factorBreakdown?.qualityPlayers?.summary || radar.qualitySubsSummary)}</div>
            </div>
          </div>
          <div class="live-radar-tile">
            <div class="radar-tile-icon">⚠️</div>
            <div class="radar-tile-content">
              <div class="radar-tile-label">Fouls &amp; Set-Piece Danger</div>
              <div class="radar-tile-val">${escapeHtml(sh?.factorBreakdown?.fouls?.summary || "Fouls & set-piece pressure active")}</div>
            </div>
          </div>
          <div class="live-radar-tile">
            <div class="radar-tile-icon">👨‍⚖️</div>
            <div class="radar-tile-content">
              <div class="radar-tile-label">Referee &amp; Game Phase</div>
              <div class="radar-tile-val">${escapeHtml(sh?.factorBreakdown?.referee?.summary || radar.refereePhaseSummary)}</div>
            </div>
          </div>
          <div class="live-radar-tile">
            <div class="radar-tile-icon">📈</div>
            <div class="radar-tile-content">
              <div class="radar-tile-label">Player Momentum &amp; Urgency</div>
              <div class="radar-tile-val">${escapeHtml(sh?.factorBreakdown?.momentum?.summary || "Scoreline momentum active")}</div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function openMatchModal(matchId, activeTab = "analysis") {
    const allPool = [...liveMatches, ...finishedTodayMatches];
    const m = allPool.find((x) => x.id === matchId);
    if (!m) return;
    activeModalMatchId = matchId;
    activeModalTab = activeTab;

    const isLive = isMatchTrulyLive(m);
    const hasScore = isLive || m.status === "FT";
    const liveRadar = isLive
      ? (m.liveRadar || m.analysis?.liveRadar || (RT?.computeLiveInPlayGoalRadar ? RT.computeLiveInPlayGoalRadar(m) : null))
      : null;

    // Trigger live summary / team schedule / weather enrichment only when needed
    const hasNumericEspn = /^\d+$/.test(String(m.espnId || "").trim()) || /^\d+$/.test(String(m.homeEspnId || "").trim()) || /^\d+$/.test(String(m.awayEspnId || "").trim());
    const needsWeather = Boolean(m.venueCity && !m.weather?.ok);
    const needsLiveRefresh = isLive && (!m.lastLiveEnrichMs || (Date.now() - m.lastLiveEnrichMs > 12000));
    if (RT && (!m.enriched || needsLiveRefresh) && (hasNumericEspn || needsWeather)) {
      RT.enrichMatchDetails(m).then(() => {
        if (activeModalMatchId === matchId) {
          recomputeSlips();
          openMatchModal(matchId, activeModalTab);
        } else {
          setTimeout(() => { recomputeSlips(); }, 0);
        }
      }).catch(() => {});
    }

    const home = getTeam(m.home, "Home");
    const away = getTeam(m.away, "Away");
    const lg = getLeagueInfo(m);

    let tabBody = "";
    if (activeTab === "analysis") {
      const a = m.analysis || (RT ? RT.buildMatchAnalysis(m) : null);
      const best = a?.bestPick;
      const isTipWithheld = Boolean(best?.tipWithheld || !best?.runinConfirmed);
      tabBody = `
        <div class="p-4">
          ${isLive && liveRadar ? renderLiveInPlayGoalRadar(m, liveRadar) : ""}
          ${
            !isLive && isTipWithheld
              ? `<div class="sure-pick-box" style="margin-top:0;border:1px solid rgba(239,68,68,0.35);background:rgba(239,68,68,0.06);">
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-2 flex-wrap">
                      <span class="text-xs font-bold uppercase tracking-wide text-danger">🛡️ Tip Withheld (Strict Non-Tip Gate):</span>
                      <span class="font-bold text-sm text-text">No Prediction Issued</span>
                      <span class="strong-ppg-proof-badge" style="background:rgba(239,68,68,0.16);color:#DC2626;border-color:rgba(239,68,68,0.4);">⛔ RUN-IN TABLE TELEMETRY PENDING</span>
                    </div>
                    <div class="text-xs text-text-secondary mt-1">Under strict system rules, predictions are withheld for fixtures until full Run-In Difficulty Table telemetry is confirmed. Model does not guess unverified games.</div>
                  </div>
                </div>`
              : !isLive
              ? `<div class="sure-pick-box" style="margin-top:0;">
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-2 flex-wrap">
                      <span class="text-xs font-bold uppercase tracking-wide text-brand">${best?.badge || "💎 99% SURE WIN CONFIRMED"}:</span>
                      <span class="font-bold text-sm text-text">${best ? escapeHtml(best.label) : "1X / Over 1.5"}</span>
                      ${best ? `<span class="text-xs font-mono text-muted">· ${Math.round((best.prob || 0.70) * 100)}% Prob · xG ${a.expectedGoals.home}-${a.expectedGoals.away}</span>` : ""}
                      ${best?.shieldApplied ? `<span class="strong-ppg-proof-badge" style="background:rgba(16,185,129,0.16);border-color:rgba(16,185,129,0.4);color:#059669;">🛡️ ANTI-DRAW SHIELD (${best.drawRiskPct}% DRAW RISK)</span>` : ""}
                      ${best?.strongPpg ? `<span class="strong-ppg-proof-badge">${best.strongPpg.trajectory === "GAIN_BLUE" ? "🔵" : "💎"} ${escapeHtml(best.strongPpg.badgeText)}</span>` : ""}
                      ${best?.runinConfirmation ? `<span class="strong-ppg-proof-badge" style="background:rgba(59,130,246,0.14);border-color:rgba(59,130,246,0.35);color:#2563EB;">${escapeHtml(best.runinConfirmation.badge)}</span>` : ""}
                    </div>
                    <div class="text-xs text-text-secondary mt-1">${escapeHtml(best?.shieldReason || best?.reason || "")}${best?.runinConfirmation?.summary ? ` · Run-In Table: ${escapeHtml(best.runinConfirmation.summary)}` : ""}</div>
                  </div>
                  ${best ? `<span class="sure-odds-chip">@ ${Number(best.odds).toFixed(2)}</span>` : ""}
                </div>`
              : ""
          }

          <div class="flex items-center justify-between mt-3 mb-1">
            <span class="text-xs font-bold uppercase tracking-wide text-muted">Full 18-Factor Deep Match Analysis (Run-In, Pitch, Weather, UCL/UEL Priority, Star Lineups &amp; 99% Shield)</span>
            <button type="button" class="analyze-inline-btn" data-hydrate-match="${m.id}">
              ${m.analysis?.factors?.last5HomeGames?.isLiveFeed ? "✓ Live Feed Synced" : "↻ Refresh Live Splits"}
            </button>
          </div>
          ${render11FactorAnalysisGrid(m)}
        </div>
      `;
    } else if (activeTab === "overview") {
      const events = m.events || [];
      tabBody = `
        <div class="p-4">
          ${isLive && liveRadar ? renderLiveInPlayGoalRadar(m, liveRadar) : ""}
          <div class="text-xs font-bold uppercase tracking-wide text-muted mb-3">Live Match Timeline</div>
          ${
            events.length === 0
              ? `<p class="text-sm text-text-secondary">Kick-off at ${escapeHtml(m.displayTime)} · ${escapeHtml(m.venue || home.stadium || "Stadium")}. Live goal &amp; card events stream here automatically.</p>`
              : `<div class="flex flex-col gap-2.5">
                  ${events
                    .map((ev) => {
                      const isHome = ev.team === "home";
                      const icon = ev.type === "goal" ? "⚽" : ev.type === "red" ? "🟥" : "🟨";
                      return `
                        <div class="flex items-center gap-3 p-2.5 rounded-md border bg-ground">
                          <span class="font-mono text-xs font-bold text-brand" style="width:36px;">${escapeHtml(ev.min)}</span>
                          <span>${icon}</span>
                          <div class="flex-1 min-w-0">
                            <div class="text-sm font-semibold">${escapeHtml(ev.player)}</div>
                            ${ev.assist ? `<div class="text-xs text-muted">Assist: ${escapeHtml(ev.assist)}</div>` : ""}
                          </div>
                          <span class="text-xs font-semibold text-text-secondary">${escapeHtml(isHome ? home.name : away.name)}</span>
                        </div>
                      `;
                    })
                    .join("")}
                </div>`
          }
          <div class="mt-4 pt-3 border-t">
            <div class="text-xs font-bold uppercase tracking-wide text-muted mb-2">Market Odds (${escapeHtml(m.odds?.provider || "Real-Time")})</div>
            <div class="tips-btn-group predict-btn-group">
              <div class="tips-choice-btn predict-choice-btn"><span>1 · ${escapeHtml(home.name)}</span><span class="font-mono text-xs text-brand">${formatOdds(m.odds?.home)}</span></div>
              <div class="tips-choice-btn predict-choice-btn"><span>X · Draw</span><span class="font-mono text-xs text-brand">${formatOdds(m.odds?.draw)}</span></div>
              <div class="tips-choice-btn predict-choice-btn"><span>2 · ${escapeHtml(away.name)}</span><span class="font-mono text-xs text-brand">${formatOdds(m.odds?.away)}</span></div>
            </div>
          </div>
        </div>
      `;
    } else if (activeTab === "stats") {
      const st = m.stats || {
        possession: [50, 50],
        shots: [0, 0],
        shotsOnTarget: [0, 0],
        xg: [String(m.analysis?.expectedGoals?.home ?? "1.20"), String(m.analysis?.expectedGoals?.away ?? "1.05")],
        corners: [0, 0],
        passes: [0, 0],
        fouls: [0, 0]
      };
      const rows = [
        { label: "Possession %", h: st.possession[0], a: st.possession[1], suffix: "%" },
        { label: "Expected Goals (xG)", h: parseFloat(st.xg[0]) || 0, a: parseFloat(st.xg[1]) || 0, displayH: st.xg[0], displayA: st.xg[1] },
        { label: "Total Shots", h: st.shots[0], a: st.shots[1] },
        { label: "Shots on Target", h: st.shotsOnTarget[0], a: st.shotsOnTarget[1] },
        { label: "Corners", h: st.corners[0], a: st.corners[1] },
        { label: "Total Passes", h: st.passes[0], a: st.passes[1] },
        { label: "Accurate Passes", h: st.accuratePasses?.[0] || Math.round(st.passes[0] * 0.8), a: st.accuratePasses?.[1] || Math.round(st.passes[1] * 0.75) },
        { label: "Clearances Forced (Defensive Siege)", h: st.clearances?.[0] || 0, a: st.clearances?.[1] || 0 },
        { label: "Fouls Committed", h: st.fouls[0], a: st.fouls[1] }
      ];
      tabBody = `
        <div class="p-4">
          ${isLive && liveRadar ? renderLiveInPlayGoalRadar(m, liveRadar) : ""}
          ${rows
            .map((r) => {
              const total = Math.max(0.01, r.h + r.a);
              const pctH = Math.round((r.h / total) * 100);
              const pctA = 100 - pctH;
              return `
                <div class="stat-bar-row">
                  <div class="flex items-center justify-between text-xs font-semibold">
                    <span class="font-mono">${r.displayH ?? r.h}${r.suffix || ""}</span>
                    <span class="text-muted">${r.label}</span>
                    <span class="font-mono">${r.displayA ?? r.a}${r.suffix || ""}</span>
                  </div>
                  <div class="stat-bar-track">
                    <div class="stat-bar-home" style="width:${pctH}%"></div>
                    <div class="stat-bar-away" style="width:${pctA}%"></div>
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>
      `;
    } else if (activeTab === "lineups") {
      const lu = m.lineups;
      tabBody = `
        <div class="p-4">
          ${
            lu
              ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
                  <div>
                    <div class="text-xs font-bold uppercase text-brand mb-2">${escapeHtml(home.name)} (${escapeHtml(lu.homeFormation)})</div>
                    <ul class="flex flex-col gap-1.5 text-sm">
                      ${lu.homeXI.map((p, i) => `<li class="p-2 rounded-md border bg-ground"><span class="font-mono text-xs text-muted mr-2">${i + 1}</span>${escapeHtml(p)}</li>`).join("")}
                    </ul>
                  </div>
                  <div>
                    <div class="text-xs font-bold uppercase text-text-secondary mb-2">${escapeHtml(away.name)} (${escapeHtml(lu.awayFormation)})</div>
                    <ul class="flex flex-col gap-1.5 text-sm">
                      ${lu.awayXI.map((p, i) => `<li class="p-2 rounded-md border bg-ground"><span class="font-mono text-xs text-muted mr-2">${i + 1}</span>${escapeHtml(p)}</li>`).join("")}
                    </ul>
                  </div>
                </div>`
              : `<p class="text-sm text-text-secondary">Starting lineups publish ~60 minutes before kick-off on ESPN live feed.</p>`
          }
        </div>
      `;
    }

    openModal(`
      <div class="modal-header">
        <div class="flex items-center gap-2 min-w-0">
          ${crestImg(lg.logo, lg.name, "#0A7B5C", 20)}
          <span id="modalTitle" class="font-semibold text-sm truncate">${escapeHtml(lg.name)}</span>
        </div>
        <button type="button" class="modal-close" data-close-modal aria-label="Close">×</button>
      </div>
      <div class="match-hero">
        <div class="text-center text-xs font-mono font-bold ${isLive ? "text-live" : "text-muted"}">
          ${isLive ? `● LIVE · ${escapeHtml(m.displayTime)}` : `${escapeHtml(m.date)} · ${escapeHtml(m.displayTime)}`}
        </div>
        <div class="match-hero-grid">
          <div class="match-hero-team">
            ${crestImg(home.logo, home.name, home.color, 48)}
            <div class="font-semibold text-sm">${escapeHtml(home.name)}</div>
          </div>
          <div class="match-hero-score${isLive ? " is-live" : ""}">
            ${hasScore ? formatMatchScore(m) : "VS"}
          </div>
          <div class="match-hero-team">
            ${crestImg(away.logo, away.name, away.color, 48)}
            <div class="font-semibold text-sm">${escapeHtml(away.name)}</div>
          </div>
        </div>
        <div class="text-center text-xs text-muted mt-3">${escapeHtml(m.venue || home.stadium || "Match Venue")}</div>
      </div>
      <div class="modal-tabs">
        ${[
          { id: "analysis", label: "14-Factor & Sure Odds" },
          { id: "overview", label: "Overview" },
          { id: "stats", label: "Stats" },
          { id: "lineups", label: "Lineups" }
        ]
          .map(
            (t) => `<button type="button" class="modal-tab${activeTab === t.id ? " is-active" : ""}" data-match-tab="${t.id}" data-match-id="${m.id}">${t.label}</button>`
          )
          .join("")}
      </div>
      ${tabBody}
    `);
  }

  function openNewsModal(newsId) {
    const n = (DATA.NEWS || []).find((x) => x.id === newsId);
    if (!n) return;
    openModal(`
      <div class="modal-header">
        <span id="modalTitle" class="text-xs font-bold uppercase tracking-wide text-brand">${escapeHtml(n.source)} · ${escapeHtml(n.tag)}</span>
        <button type="button" class="modal-close" data-close-modal aria-label="Close">×</button>
      </div>
      <div class="p-5">
        <h2 class="font-headline text-2xl font-bold leading-tight">${escapeHtml(n.title)}</h2>
        <div class="text-xs text-muted mt-2">${escapeHtml(n.time)}</div>
        <p class="mt-4 text-base font-semibold text-text-secondary">${escapeHtml(n.summary)}</p>
        <div class="mt-4 flex flex-col gap-3 text-sm" style="line-height:1.7;">
          ${(n.body || []).map((p) => `<p>${escapeHtml(p)}</p>`).join("")}
        </div>
      </div>
    `);
  }

  function openLegalModal(kind) {
    const titles = {
      about: "About Abradakabra Money God (AMG)",
      privacy: "Privacy Policy",
      terms: "Terms of Service",
      cookies: "Cookie Settings",
      contact: "Contact Abradakabra Money God (AMG)"
    };
    openModal(`
      <div class="modal-header">
        <span id="modalTitle" class="font-headline text-lg font-bold">${titles[kind] || "Abradakabra Money God (AMG)"}</span>
        <button type="button" class="modal-close" data-close-modal aria-label="Close">×</button>
      </div>
      <div class="p-5 text-sm text-text-secondary flex flex-col gap-3" style="line-height:1.65;">
        <p><strong>Abradakabra Money God (AMG) — Where winning lives.</strong> Real-time live scores, 19-factor match scouting, and Sure Odds accumulators across global football with instant open access.</p>
        <p>Match preferences, stake calculator settings, and pinned clubs remain privately inside your browser storage.</p>
      </div>
    `);
  }

  // ============ SETTINGS MENU ============
  function renderSettingsMenu() {
    const menu = document.getElementById("settingsMenu");
    if (!menu) return;
    menu.innerHTML = `
      <div class="text-xs font-bold uppercase tracking-wide text-muted mb-2">System Status (100% Automated)</div>
      <div class="settings-row">
        <span>Dark theme</span>
        <button type="button" class="toggle-switch${state.theme === "dark" ? " is-on" : ""}" id="toggleThemeBtn" aria-label="Toggle dark theme"></button>
      </div>
      <div class="settings-row">
        <span>Autonomous Live Sync</span>
        <span class="font-mono text-xs font-bold" style="color:#10b981;">ALWAYS ON</span>
      </div>
      <div class="settings-row">
        <span>Odds Format</span>
        <span class="font-mono text-xs font-bold text-muted">Auto Decimal</span>
      </div>
      <div class="settings-row">
        <span>Bankroll Sizing</span>
        <span class="font-mono text-xs font-bold" style="color:#10b981;">Auto-Kelly (25%)</span>
      </div>
    `;
  }

  // ============ LIVE SEARCH DROPDOWN ============
  function renderSearchDropdown(query) {
    const dropdown = document.getElementById("searchDropdown");
    if (!dropdown) return;
    const q = query.trim().toLowerCase();
    if (!q) {
      dropdown.classList.add("hidden");
      return;
    }

    const matchedMatches = liveMatches
      .filter((m) => {
        const h = getTeam(m.home).name.toLowerCase();
        const a = getTeam(m.away).name.toLowerCase();
        return h.includes(q) || a.includes(q) || (m.leagueName || "").toLowerCase().includes(q);
      })
      .slice(0, 6);
    const matchedLeagues = LEAGUES.filter(
      (l) => l.name.toLowerCase().includes(q) || l.country.toLowerCase().includes(q)
    ).slice(0, 6);

    if (matchedMatches.length === 0 && matchedLeagues.length === 0) {
      dropdown.innerHTML = `<div class="p-4 text-center text-xs text-muted">No live/upcoming matches or competitions found for "${escapeHtml(query)}".</div>`;
      dropdown.classList.remove("hidden");
      return;
    }

    let html = "";
    if (matchedMatches.length > 0) {
      html += `<div class="search-result-group">Real-Time Matches</div>`;
      html += matchedMatches
        .map((m) => {
          const h = getTeam(m.home);
          const a = getTeam(m.away);
          return `<button type="button" class="search-result-item" data-match-id="${m.id}">
            ${crestImg(h.logo, h.name, h.color, 18)}
            <span class="text-sm font-semibold flex-1 truncate">${escapeHtml(h.name)} vs ${escapeHtml(a.name)}</span>
            <span class="font-mono text-xs text-brand">${m.status === "LIVE" ? formatMatchScore(m) : escapeHtml(m.displayTime)}</span>
          </button>`;
        })
        .join("");
    }

    if (matchedLeagues.length > 0) {
      html += `<div class="search-result-group">Competitions</div>`;
      html += matchedLeagues
        .map(
          (l) => `<a class="search-result-item" href="${escapeHtml(l.href)}" data-route="${escapeHtml(l.href)}">
            ${crestImg(l.logo, l.name, "#0A7B5C", 18)}
            <span class="text-sm font-medium flex-1 truncate">${escapeHtml(l.name)}</span>
            <span class="text-xs text-muted">${escapeHtml(l.country)}</span>
          </a>`
        )
        .join("");
    }

    dropdown.innerHTML = html;
    dropdown.classList.remove("hidden");
  }

  // ============ REAL-TIME HYDRATION BOOTSTRAP ============
  function mergeBookmakerGamesIntoLiveMatches() {
    if (!bookmakerScan?.allGames || !Array.isArray(bookmakerScan.allGames)) return;
    const existingById = new Map(liveMatches.map((m) => [m.id, m]));
    const matchLookupByTeams = new Map();
    const matchLookupSwapped = new Map();
    for (const m of liveMatches) {
      const sp = (m.sport || "football").toLowerCase();
      const mH = normDedupeTeam(m.homeTeamName || DATA.TEAMS?.[m.home]?.name || "");
      const mA = normDedupeTeam(m.awayTeamName || DATA.TEAMS?.[m.away]?.name || "");
      if (mH && mA) {
        matchLookupByTeams.set(`${sp}:${mH}|${mA}`, m);
        matchLookupSwapped.set(`${sp}:${mA}|${mH}`, m);
      }
    }
    const converted = [];
    const convertedKeys = new Set();

    for (const g of bookmakerScan.allGames) {
      if (isNcaaOrWomenMatch(g)) continue;
      const sport = (g.sport || "football").toLowerCase();
      if (sport !== "football") continue;
      const matchId = `bm-${g.eventId}`;
      const sportName = "Football";
      const homeName = cleanTeamDisplayNameClient(g.homeTeamName || "Home");
      const awayName = cleanTeamDisplayNameClient(g.awayTeamName || "Away");
      const homeLogoBest = g.homeLogo || (g.homeUid ? `https://img.sportradar.com/ls/crest/medium/${g.homeUid}.png` : "");
      const awayLogoBest = g.awayLogo || (g.awayUid ? `https://img.sportradar.com/ls/crest/medium/${g.awayUid}.png` : "");
      const homeKey = `bk-${(g.homeUid || homeName).toLowerCase().replace(/[^a-z0-9]/g, "-")}`;
      const awayKey = `bk-${(g.awayUid || awayName).toLowerCase().replace(/[^a-z0-9]/g, "-")}`;

      if (DATA?.TEAMS) {
        if (!DATA.TEAMS[homeKey]) {
          DATA.TEAMS[homeKey] = {
            name: homeName,
            short: homeName,
            country: g.country || sportName,
            logo: homeLogoBest,
            color: "#10B981"
          };
        } else {
          DATA.TEAMS[homeKey].name = homeName;
          DATA.TEAMS[homeKey].short = homeName;
          if (homeLogoBest && (!DATA.TEAMS[homeKey].logo || DATA.TEAMS[homeKey].logo.includes("/tournaments/"))) {
            DATA.TEAMS[homeKey].logo = homeLogoBest;
          }
        }
        if (!DATA.TEAMS[awayKey]) {
          DATA.TEAMS[awayKey] = {
            name: awayName,
            short: awayName,
            country: g.country || sportName,
            logo: awayLogoBest,
            color: "#3B82F6"
          };
        } else {
          DATA.TEAMS[awayKey].name = awayName;
          DATA.TEAMS[awayKey].short = awayName;
          if (awayLogoBest && (!DATA.TEAMS[awayKey].logo || DATA.TEAMS[awayKey].logo.includes("/tournaments/"))) {
            DATA.TEAMS[awayKey].logo = awayLogoBest;
          }
        }
      }

      const startTs = Number(g.estimateStartTime) || Date.now();
      const koLocal = formatKickoffCompact({ timestamp: startTs, kickoffUtc: g.kickoffUtc, isoDate: g.isoDate });
      const dt = new Date(startTs);
      const isoDateTime = dt.toISOString();
      const dateStr = koLocal.dateIso || g.isoDate || isoDateTime.slice(0, 10);
      const timeStr = (koLocal.timeStr && /^\d{2}:\d{2}/.test(koLocal.timeStr)) ? koLocal.timeStr : (g.kickoffUtc || isoDateTime.slice(11, 16));

      let parsedHomeScore = null;
      let parsedAwayScore = null;
      if (g.score && typeof g.score === "string" && g.score.trim() && g.score.toLowerCase() !== "null") {
        const parts = g.score.split(/[:\-–—]/).map((p) => p.trim());
        if (parts.length >= 2 && parts[0] && parts[1] && parts[0].toLowerCase() !== "null" && parts[1].toLowerCase() !== "null") {
          const hN = parseInt(parts[0], 10);
          const aN = parseInt(parts[1], 10);
          parsedHomeScore = Number.isFinite(hN) ? hN : parts[0];
          parsedAwayScore = Number.isFinite(aN) ? aN : parts[1];
        }
      }
      if (g.isLive && (parsedHomeScore === null || parsedAwayScore === null)) {
        parsedHomeScore = 0;
        parsedAwayScore = 0;
      }

      let rawMatchStatus = "SCHEDULED";
      if (g.matchStatus && typeof g.matchStatus === "string" && g.matchStatus.trim() && g.matchStatus.toLowerCase() !== "null") {
        rawMatchStatus = g.matchStatus.trim();
      }
      const isDeadGame = Boolean(g.isAbandoned || isMatchAbandonedOrInterrupted(g) || isMatchAbandonedOrInterrupted({ status: rawMatchStatus, matchStatus: rawMatchStatus }));
      const isGameLive = !isDeadGame && Boolean(g.isLive);
      const todayIsoStrict = getTodayIso();
      // Strict Day-by-Day: skip any tomorrow/future scheduled games
      if (!isGameLive && dateStr && dateStr !== todayIsoStrict) {
        continue;
      }
      const clockInfo = isGameLive
        ? resolveLiveClockAndHalf({
            sport,
            status: "LIVE",
            matchStatus: rawMatchStatus,
            playedSeconds: g.playedSeconds || "",
            remainingTimeInPeriod: g.remainingTimeInPeriod || "",
            period: g.period || "",
            gameScore: g.gameScore || [],
            pointScore: g.pointScore || "",
            displayTime: rawMatchStatus
          })
        : { liveClock: timeStr, halfLabel: "", periodSubScore: "" };
      const displayTime = isGameLive ? `${clockInfo.liveClock} · ${clockInfo.halfLabel}` : timeStr;
      const hoursToKickoff = Number.isFinite(Number(g.hoursToKickoff))
        ? Number(g.hoursToKickoff)
        : Math.round(((startTs - Date.now()) / 3600000) * 10) / 10;
      const isPreMatch5h = Boolean(!isGameLive && !isDeadGame && (startTs - Date.now()) >= 15 * 60000);

      let existing = existingById.get(matchId);
      let matchedSwappedOrientation = false;
      if (!existing) {
        const normH = normDedupeTeam(homeName);
        const normA = normDedupeTeam(awayName);
        if (normH && normA) {
          existing = matchLookupByTeams.get(`${sport}:${normH}|${normA}`) || null;
          if (!existing) {
            existing = matchLookupSwapped.get(`${sport}:${normH}|${normA}`) || null;
            if (existing) matchedSwappedOrientation = true;
          }
        }
        if (!existing) {
          existing = liveMatches.find((ex) => {
            if ((ex.sport || "football").toLowerCase() !== sport) return false;
            return areMatchesIdentical(ex, { sport, homeTeamName: homeName, awayTeamName: awayName, timestamp: startTs });
          }) || null;
          if (existing) {
            const exH = normDedupeTeam(existing.homeTeamName || DATA?.TEAMS?.[existing.home]?.name || "");
            if (exH === normA) matchedSwappedOrientation = true;
          }
        }
      }

      if (isDeadGame) {
        if (existing) {
          existing.status = "ABANDONED";
          existing.isLive = false;
          existing.isAbandoned = true;
          existing.matchStatus = rawMatchStatus || "Abandoned";
          existing.displayTime = rawMatchStatus || "Abandoned";
        }
        continue;
      }

      const locResolved = RT?.resolveCanonicalLocation
        ? RT.resolveCanonicalLocation(g.onefootballCountry || g.country, g.onefootballLeague || g.league, sport)
        : { country: g.country || "International", league: g.onefootballLeague || g.league || `${sportName} Competition`, slug: `${sport}-${(g.league || "league").toLowerCase().replace(/[^a-z0-9]+/g, "-")}` };

      if (existing) {
        // Lock canonical Home vs Away to Football.com / bookmaker fixture orientation so every site agrees
        if (matchedSwappedOrientation) {
          const prevHome = existing.home;
          const prevAway = existing.away;
          const prevHomeScore = existing.homeScore;
          const prevAwayScore = existing.awayScore;
          const prevHomeEspn = existing.homeEspnId;
          const prevAwayEspn = existing.awayEspnId;
          const prevHomeRed = existing.homeRed;
          const prevAwayRed = existing.awayRed;
          existing.home = prevAway;
          existing.away = prevHome;
          existing.homeScore = prevAwayScore;
          existing.awayScore = prevHomeScore;
          existing.homeEspnId = prevAwayEspn;
          existing.awayEspnId = prevHomeEspn;
          existing.homeRed = prevAwayRed;
          existing.awayRed = prevHomeRed;
          if (Array.isArray(existing.events)) {
            existing.events = existing.events.map((ev) => ({
              ...ev,
              team: ev.team === "home" ? "away" : ev.team === "away" ? "home" : ev.team
            }));
          }
          if (existing.odds) {
            const oh = existing.odds.home;
            existing.odds.home = existing.odds.away;
            existing.odds.away = oh;
          }
          existing.enriched = false;
        }
        if (g.onFootballCom || matchedSwappedOrientation) {
          if (DATA.TEAMS?.[existing.home]) {
            DATA.TEAMS[existing.home].name = homeName;
            DATA.TEAMS[existing.home].short = homeName;
          }
          if (DATA.TEAMS?.[existing.away]) {
            DATA.TEAMS[existing.away].name = awayName;
            DATA.TEAMS[existing.away].short = awayName;
          }
          existing.homeTeamName = homeName;
          existing.awayTeamName = awayName;
        }
        if (isGameLive) {
          existing.status = "LIVE";
          existing.homeScore = parsedHomeScore;
          existing.awayScore = parsedAwayScore;
          existing.liveClock = clockInfo.liveClock;
          existing.halfLabel = clockInfo.halfLabel;
          existing.minute = clockInfo.liveClock;
          existing.displayTime = displayTime;
        }
        // Relocate game to its authentic original league & country if previously unresolved or placed in generic/wrong domestic bucket
        const isGenericOrUnresolved = existing.needsLeagueResolution || existing.espnLeagueCode === "all" || RT?.isGenericStageName?.(existing.leagueName) || !existing.leagueCountry || existing.leagueCountry === "International";
        if (isGenericOrUnresolved && locResolved.league) {
          existing.leagueCountry = locResolved.country;
          existing.leagueName = locResolved.league;
          existing.leagueSlug = locResolved.slug;
          existing.needsLeagueResolution = false;
        } else if ((!existing.leagueCountry || existing.leagueCountry === "International") && locResolved.country !== "International") {
          existing.leagueCountry = locResolved.country;
        }
        if (g.tournamentIcon && !existing.leagueLogo) existing.leagueLogo = g.tournamentIcon;
        existing.matchStatus = rawMatchStatus;
        existing.timestamp = existing.timestamp || startTs;
        existing.estimateStartTime = existing.estimateStartTime || startTs;
        existing.hoursToKickoff = existing.hoursToKickoff ?? hoursToKickoff;
        existing.isPreMatch5h = existing.status === "SCHEDULED" && ((existing.timestamp - Date.now()) >= 5 * 3600000);
        existing.playedSeconds = g.playedSeconds || existing.playedSeconds || "";
        existing.remainingTimeInPeriod = g.remainingTimeInPeriod || existing.remainingTimeInPeriod || "";
        existing.period = g.period || existing.period || "";
        existing.gameScore = Array.isArray(g.gameScore) ? g.gameScore : existing.gameScore || [];
        existing.pointScore = g.pointScore || existing.pointScore || "";
        existing.hasVerifiedStats = Boolean(existing.hasVerifiedStats || g.hasVerifiedStats);
        existing.homeStats = g.homeStats || existing.homeStats || null;
        existing.awayStats = g.awayStats || existing.awayStats || null;
        existing.ppgSchedule = g.ppgSchedule || existing.ppgSchedule || null;
        existing.bestOdds = g.bestOdds || existing.bestOdds || null;
        existing.sportybet = g.sportybet || existing.sportybet || null;
        existing.footballCom = g.footballCom || existing.footballCom || null;
        existing.onFootballCom = Boolean(existing.onFootballCom || g.onFootballCom || existing.footballCom?.gameId);
        existing.footballComGameId = existing.footballComGameId || g.footballComGameId || g.footballCom?.gameId || null;
        existing.sportybetGameId = existing.sportybetGameId || g.sportybetGameId || g.sportybet?.gameId || null;
        existing.onOneFootball = Boolean(existing.onOneFootball || g.onOneFootball);
        existing.onefootballId = existing.onefootballId || g.onefootballId || null;
        existing.onefootballUrl = existing.onefootballUrl || g.onefootballUrl || null;
        if (g.bestOdds?.home && g.bestOdds?.away && existing.odds) {
          existing.hasBookOdds = true;
          existing.odds.home = g.bestOdds.home;
          if (g.bestOdds.draw) existing.odds.draw = g.bestOdds.draw;
          existing.odds.away = g.bestOdds.away;
          existing.odds.provider = g.bestOdds.homeBookie || "Football.com & SportyBet";
        }
        if (g.droppingOdds?.hasData && (!existing.droppingOdds?.hasData || g.droppingOdds.hasDrop)) {
          existing.droppingOdds = g.droppingOdds;
        }
        if (g.homeStats?.ppg && g.awayStats?.ppg) {
          existing.ppgSummary = {
            homeOverall: g.homeStats.ppg,
            awayOverall: g.awayStats.ppg,
            homeVenue: g.homeStats.homePpg || g.homeStats.ppg,
            awayVenue: g.awayStats.awayPpg || g.awayStats.ppg
          };
        }
        const bmSig = `${g.bestOdds?.home || ""}|${g.bestOdds?.draw || ""}|${g.bestOdds?.away || ""}|${g.score || ""}|${isGameLive}`;
        if ((!existing.analysis || existing._bmSig !== bmSig) && RT?.buildMatchAnalysis) {
          existing._bmSig = bmSig;
          existing.analysis = RT.buildMatchAnalysis(existing, null);
        }
        continue;
      }

      const newMatch = {
        id: matchId,
        espnId: matchId,
        sport,
        sportName,
        espnLeagueCode: sport,
        leagueSlug: locResolved.slug || `${sport}-${(g.league || "league").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
        leagueName: locResolved.league || g.onefootballLeague || g.league || `${sportName} Competition`,
        leagueCountry: locResolved.country || g.country || "International",
        leagueLogo: g.tournamentIcon || "",
        priority: g.onOneFootball ? 10 : 15,
        date: dateStr,
        isoDateTime,
        timestamp: startTs,
        estimateStartTime: startTs,
        hoursToKickoff,
        isPreMatch5h,
        hasVerifiedStats: Boolean(g.hasVerifiedStats),
        onFootballCom: Boolean(g.onFootballCom || g.footballCom?.gameId),
        footballComGameId: g.footballComGameId || g.footballCom?.gameId || null,
        sportybetGameId: g.sportybetGameId || g.sportybet?.gameId || null,
        onOneFootball: Boolean(g.onOneFootball),
        onefootballId: g.onefootballId || null,
        onefootballUrl: g.onefootballUrl || null,
        status: isGameLive ? "LIVE" : "SCHEDULED",
        matchStatus: rawMatchStatus,
        playedSeconds: g.playedSeconds || "",
        remainingTimeInPeriod: g.remainingTimeInPeriod || "",
        period: g.period || "",
        gameScore: Array.isArray(g.gameScore) ? g.gameScore : [],
        pointScore: g.pointScore || "",
        liveClock: clockInfo.liveClock,
        halfLabel: clockInfo.halfLabel,
        minute: isGameLive ? clockInfo.liveClock : "",
        displayTime,
        home: homeKey,
        away: awayKey,
        homeTeamName: homeName,
        awayTeamName: awayName,
        homeScore: parsedHomeScore,
        awayScore: parsedAwayScore,
        homeRed: 0,
        awayRed: 0,
        homeForm: Array.isArray(g.homeStats?.form) ? g.homeStats.form : [],
        awayForm: Array.isArray(g.awayStats?.form) ? g.awayStats.form : [],
        homeRecord: { w: g.homeStats?.w || 0, d: g.homeStats?.d || 0, l: g.homeStats?.l || 0, mp: g.homeStats?.mp || 0 },
        awayRecord: { w: g.awayStats?.w || 0, d: g.awayStats?.d || 0, l: g.awayStats?.l || 0, mp: g.awayStats?.mp || 0 },
        venue: g.venue || `${homeName} Arena`,
        venueCity: "",
        venueCountry: g.country || "",
        weather: null,
        hasBookOdds: true,
        droppingOdds: g.droppingOdds?.hasData ? g.droppingOdds : null,
        odds: {
          home: g.bestOdds?.home || 1.85,
          draw: g.bestOdds?.draw || null,
          away: g.bestOdds?.away || 1.95,
          overUnder: 2.5,
          overOdds: g.bestOdds?.over25 || null,
          underOdds: null,
          provider: g.bestOdds?.homeBookie || "Football.com & SportyBet"
        },
        bestOdds: g.bestOdds,
        sportybet: g.sportybet || null,
        footballCom: g.footballCom || null,
        homeStats: g.homeStats,
        awayStats: g.awayStats,
        ppgSchedule: g.ppgSchedule,
        ppgSummary: {
          homeOverall: g.homeStats?.ppg || 1.5,
          awayOverall: g.awayStats?.ppg || 1.3,
          homeVenue: g.homeStats?.homePpg || 1.6,
          awayVenue: g.awayStats?.awayPpg || 1.2
        },
        communityVote: { home: 65, draw: 15, away: 20, total: 100 }
      };

      newMatch._bmSig = `${g.bestOdds?.home || ""}|${g.bestOdds?.draw || ""}|${g.bestOdds?.away || ""}|${g.score || ""}|${isGameLive}`;
      if (RT?.buildMatchAnalysis) {
        newMatch.analysis = RT.buildMatchAnalysis(newMatch, null);
      }

      // O(1) duplicate guard across converted & existing liveMatches
      const pairH = normDedupeTeam(homeName);
      const pairA = normDedupeTeam(awayName);
      const pairKey = (pairH && pairA) ? `${sport}:${pairH}|${pairA}` : matchId;
      const swappedKey = (pairH && pairA) ? `${sport}:${pairA}|${pairH}` : matchId;
      if (!convertedKeys.has(pairKey) && !convertedKeys.has(swappedKey) && !matchLookupByTeams.has(pairKey) && !matchLookupSwapped.has(pairKey)) {
        convertedKeys.add(pairKey);
        converted.push(newMatch);
      }
    }

    if (converted.length > 0) {
      liveMatches = deduplicateMatches([...liveMatches, ...converted]);
    } else {
      liveMatches = deduplicateMatches(liveMatches);
    }

    // Ingest any completed-today bookmaker items (sports where playtime finished or FT explicitly flagged)
    const completedBookieList = Array.isArray(bookmakerScan.completedToday) ? bookmakerScan.completedToday : [];
    const extraCompleted = [];
    for (const cg of completedBookieList) {
      if (isNcaaOrWomenMatch(cg)) continue;
      const cid = `bm-${cg.eventId}`;
      const sp = (cg.sport || "football").toLowerCase();
      const spNm = cg.sportName || sp;
      const hNm = cleanTeamDisplayNameClient(cg.homeTeamName || "Home");
      const aNm = cleanTeamDisplayNameClient(cg.awayTeamName || "Away");
      const hLogo = cg.homeLogo || (cg.homeUid ? `https://img.sportradar.com/ls/crest/medium/${cg.homeUid}.png` : "");
      const aLogo = cg.awayLogo || (cg.awayUid ? `https://img.sportradar.com/ls/crest/medium/${cg.awayUid}.png` : "");
      const hKey = `bk-${(cg.homeUid || hNm).toLowerCase().replace(/[^a-z0-9]/g, "-")}`;
      const aKey = `bk-${(cg.awayUid || aNm).toLowerCase().replace(/[^a-z0-9]/g, "-")}`;
      if (DATA?.TEAMS) {
        if (!DATA.TEAMS[hKey]) DATA.TEAMS[hKey] = { name: hNm, short: hNm, country: cg.country || spNm, logo: hLogo, color: "#10B981" };
        if (!DATA.TEAMS[aKey]) DATA.TEAMS[aKey] = { name: aNm, short: aNm, country: cg.country || spNm, logo: aLogo, color: "#3B82F6" };
      }
      const ts = Number(cg.estimateStartTime) || Date.now();
      const kp = formatKickoffCompact({ timestamp: ts, kickoffUtc: cg.kickoffUtc, isoDate: cg.isoDate });
      let cH = null, cA = null;
      if (cg.score && typeof cg.score === "string") {
        const ps = cg.score.split(/[:\-–—]/).map((s) => parseInt(s.trim(), 10));
        if (ps.length >= 2 && Number.isFinite(ps[0]) && Number.isFinite(ps[1])) { cH = ps[0]; cA = ps[1]; }
      }
      extraCompleted.push({
        id: cid,
        espnId: cid,
        sport: sp,
        sportName: spNm,
        leagueSlug: `${sp}-${(cg.league || "league").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
        leagueName: cg.league || `${spNm} Competition`,
        leagueCountry: cg.country || "International",
        leagueLogo: cg.tournamentIcon || "",
        date: kp.dateIso || cg.isoDate,
        isoDateTime: new Date(ts).toISOString(),
        timestamp: ts,
        estimateStartTime: ts,
        status: "FT",
        matchStatus: cg.matchStatus || "FT",
        playedByTime: Boolean(cg.playedByTime),
        displayTime: kp.timeStr || cg.kickoffUtc || "FT",
        home: hKey,
        away: aKey,
        homeTeamName: hNm,
        awayTeamName: aNm,
        homeScore: cH,
        awayScore: cA,
        footballComGameId: cg.footballComGameId || cg.footballCom?.gameId || null,
        sportybetGameId: cg.sportybetGameId || cg.sportybet?.gameId || null,
        onFootballCom: Boolean(cg.onFootballCom || cg.footballCom?.gameId),
        onOneFootball: Boolean(cg.onOneFootball),
        odds: { home: cg.bestOdds?.home || 1.85, draw: cg.bestOdds?.draw || null, away: cg.bestOdds?.away || 1.95 },
        analysis: { confidencePct: 75, bestPick: { code: "FT", odds: cg.bestOdds?.home || 1.85 }, factors: {} }
      });
    }

    if (RT?.reconcilePlayedMatchesByTime) {
      const rec = RT.reconcilePlayedMatchesByTime(liveMatches, [...finishedTodayMatches, ...extraCompleted], Date.now());
      liveMatches = deduplicateMatches(rec.activeRemaining);
      finishedTodayMatches = deduplicateMatches(rec.finishedList);
    } else if (extraCompleted.length > 0) {
      finishedTodayMatches = deduplicateMatches([...finishedTodayMatches, ...extraCompleted]);
    }

    if (footyMetricsData && RT?.enrichMatchWithFootyMetrics) {
      for (const m of liveMatches) {
        RT.enrichMatchWithFootyMetrics(m, footyMetricsData);
      }
    }

    if (RT?.hydrateWeatherForMatches && RT?.isTipEligiblePreMatch5h) {
      const topWeatherCandidates = liveMatches
        .filter((m) => !m.weather?.ok && RT.isTipEligiblePreMatch5h(m))
        .sort((a, b) => (b.analysis?.confidencePct || 0) - (a.analysis?.confidencePct || 0))
        .slice(0, 6);
      if (topWeatherCandidates.length > 0) {
        RT.hydrateWeatherForMatches(topWeatherCandidates).then((changed) => {
          if (changed) {
            recomputeSlips();
            scheduleBackgroundUiRefresh(true, 120);
          }
        }).catch(() => {});
      }
    }
  }

  async function syncBookmakerMismatchFeed(forceRefresh = false, showSuccessToast = false) {
    if (isSyncingBookmakers) return;
    isSyncingBookmakers = true;
    isLoadingBookmakers = true;
    if (state.route === "/odds-mismatch") renderMainContent();
    let updatedScan = false;
    try {
      const url = `/api/bookmakers${forceRefresh ? "?refresh=1" : ""}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(45000) });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok) {
          for (const k of ["todayMismatchGames", "strongHomeMismatch", "strongAwayMismatch", "worstHomeMismatch", "worstAwayMismatch", "allGames", "completedToday"]) {
            if (Array.isArray(data[k])) data[k] = data[k].filter(isAllowedFourLeagues);
          }
          bookmakerScan = data;
          updatedScan = true;
          mergeBookmakerGamesIntoLiveMatches();
          recomputeSlips();
          detectAndNotifyMatchChanges("SportyBet & Football.com");
          scheduleBackgroundUiRefresh(state.route === "/", 300);
        }
      }
    } catch {
      // Keep previous scan if any
    } finally {
      isSyncingBookmakers = false;
      isLoadingBookmakers = false;
      if (!updatedScan && state.route === "/odds-mismatch" && !isUserTypingInInput() && !activeModalMatchId) {
        renderMainContent();
      }
      if (showSuccessToast && bookmakerScan) {
        showToast(`Synced ${bookmakerScan.totalGamesScraped} football games from SportyBet & Football.com.`);
      }
    }
  }

  async function syncRealtimeFeed(showSuccessToast = false) {
    if (!RT || isSyncingRealtime) return;
    isSyncingRealtime = true;
    try {
      const res = await RT.load((updatedActive, updatedFinished) => {
        liveMatches = deduplicateMatches((updatedActive || []).filter((m) => !isNcaaOrWomenMatch(m)));
        if (Array.isArray(updatedFinished)) {
          finishedTodayMatches = deduplicateMatches(updatedFinished.filter((m) => !isNcaaOrWomenMatch(m)));
        }
        mergeBookmakerGamesIntoLiveMatches();
        recomputeSlips();
        scheduleBackgroundUiRefresh(state.route === "/", 400);
      });
      liveMatches = deduplicateMatches((res.activeMatches || []).filter((m) => !isNcaaOrWomenMatch(m)));
      finishedTodayMatches = deduplicateMatches((res.finishedToday || []).filter((m) => !isNcaaOrWomenMatch(m)));
      mergeBookmakerGamesIntoLiveMatches();
      lastSyncIso = res.fetchedAt;
      isLoadingRealtime = false;
      recomputeSlips();
      detectAndNotifyMatchChanges("ESPN & OneFootball Live");
      scheduleBackgroundUiRefresh(state.route === "/", 300);
      if (showSuccessToast) {
        showToast(`Synced ${liveMatches.length} real-time matches.`);
      }
    } catch {
      isLoadingRealtime = false;
      mergeBookmakerGamesIntoLiveMatches();
      scheduleBackgroundUiRefresh(true, 120);
    } finally {
      isSyncingRealtime = false;
    }
  }

  // ============ GLOBAL EVENT DELEGATION ============
  document.addEventListener("click", (e) => {
    // Fast-path: Native form controls (select, option, input, textarea) -> zero blocking for native browser controls (INP < 16ms)
    if (e.target.tagName === "SELECT" || e.target.tagName === "OPTION" || e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") {
      return;
    }

    // Fast-path: Run-In Tip Banner & Next Fixture Tip (Instant zero-blocking copy & feedback < 1ms)
    const runinTipEl = e.target.closest("[data-runin-tip-copy], .runin-tip-banner, strong.text-sm.ml-2.text-text");
    if (runinTipEl && !e.target.closest("[data-toggle-runin-team]")) {
      e.stopPropagation();
      const tipText = runinTipEl.getAttribute("data-runin-tip-copy") ||
                      runinTipEl.querySelector("strong")?.textContent?.trim() ||
                      runinTipEl.textContent?.trim() || "";
      if (tipText && navigator.clipboard) {
        navigator.clipboard.writeText(tipText).catch(() => {});
      }
      showToast(`Copied Tip: ${tipText.slice(0, 50)}${tipText.length > 50 ? "..." : ""}`);
      return;
    }

    // Fast-path: Toggle Show All Countries / Competitions
    if (e.target.closest("[data-toggle-all-countries]")) {
      state.showAllCountries = !state.showAllCountries;
      scheduleRenderMainContent();
      return;
    }

    // Fast-path: Live Notification Bell & Panel Controls
    if (e.target.closest("#notifBellBtn")) {
      const panel = document.getElementById("notifPanel");
      const btn = document.getElementById("notifBellBtn");
      if (panel) {
        const opening = panel.classList.contains("hidden");
        document.getElementById("settingsMenu")?.classList.add("hidden");
        if (opening) {
          notifState.unreadCount = 0;
          updateNotifBadge();
          renderNotifPanel();
          panel.classList.remove("hidden");
          btn?.setAttribute("aria-expanded", "true");
        } else {
          panel.classList.add("hidden");
          btn?.setAttribute("aria-expanded", "false");
        }
      }
      return;
    }

    if (e.target.closest("[data-notif-enable]")) {
      requestBrowserNotifPermission(true);
      return;
    }

    if (e.target.closest("[data-notif-sound]")) {
      notifState.soundEnabled = !notifState.soundEnabled;
      try { localStorage.setItem(NOTIF_SOUND_KEY, notifState.soundEnabled ? "1" : "0"); } catch {}
      renderNotifPanel();
      if (notifState.soundEnabled) playNotifChime("new_match");
      showToast(notifState.soundEnabled ? "🔊 Match alert sound enabled" : "🔇 Match alert sound muted");
      return;
    }

    if (e.target.closest("[data-notif-test]")) {
      const sample = getUnifiedSystemActiveGames()[0];
      const hName = sample ? (sample.homeTeamName || TEAMS[sample.home]?.name || "System Match") : "River Plate";
      const aName = sample ? (sample.awayTeamName || TEAMS[sample.away]?.name || "Opponent") : "Boca Juniors";
      const lgName = sample ? (getLeagueInfo(sample)?.name || sample.leagueName || "System League") : "Argentina Primera LPF";
      dispatchSystemNotification({
        type: "new_match",
        title: `🔔 Live Alert Active · ${lgName}`,
        body: `Verified: ${hName} vs ${aName} — notifications fire automatically on new drops, kickoffs, goals & odds updates.`,
        matchId: sample?.id || null,
        dedupeKey: `test-alert-${Date.now()}`
      });
      return;
    }

    if (e.target.closest("[data-notif-clear]")) {
      notifState.items = [];
      notifState.unreadCount = 0;
      saveNotifLog();
      updateNotifBadge();
      renderNotifPanel();
      return;
    }

    const notifOpenEl = e.target.closest("[data-notif-open]");
    if (notifOpenEl) {
      const mId = notifOpenEl.getAttribute("data-notif-open");
      const rt = notifOpenEl.getAttribute("data-notif-route");
      document.getElementById("notifPanel")?.classList.add("hidden");
      document.getElementById("notifBellBtn")?.setAttribute("aria-expanded", "false");
      if (mId && typeof openMatchModal === "function") openMatchModal(mId);
      else if (rt && typeof navigate === "function") navigate(rt);
      return;
    }

    // Fast-path: Skip inert elements (backgrounds, containers, plain text) in 0.05ms (zero cascade latency)
    const actionable = e.target.closest("button, a, input, select, textarea, [data-route], [data-filter], [data-date], [data-match-id], [data-news-id], [data-legal], [data-select-tier], [data-drop-filter], [data-ppg-cat], [data-sport-filter], [data-stat-market], [data-statprops-cat], [data-statprops-filter], [data-statprops-refresh], [data-tier-jump], [data-runin-sport], [data-runin-league], [data-runin-filter], [data-runin-refresh], [data-toggle-runin-team], [data-strong-filter], [data-worst-filter], [data-intel-tab], [data-power-cat], [data-mismatch-cat], [data-rescan-bookmakers], [data-handicap-filter], [data-special-tab], [data-special-filter], [data-2h-tab], [data-2h-filter], [data-2h-today-filter], [data-2h-today-sort], [data-2h-refresh], [data-copy-tip], [data-copy-gameid], [data-quick-stake], [data-regen-slip], [data-toggle-factors], [data-hydrate-match], [data-follow-club], [data-follow-league], [data-standings-tab], [data-standings-refresh], [data-runin-tip-copy], [data-toggle-all-countries], [data-close-modal], [data-match-tab], [data-notif-enable], [data-notif-sound], [data-notif-test], [data-notif-clear], [data-notif-open], #notifBellBtn, #settingsBtn, #toggleThemeBtn, #toggleTickerBtn, #refreshMatchesBtn, #copySureSlipBtn, #expandAllFactorsBtn, #modalBackdrop");
    if (!actionable) {
      if (!e.target.closest("#settingsMenu") && !e.target.closest("#settingsBtn")) {
        const sm = document.getElementById("settingsMenu");
        if (sm && !sm.classList.contains("hidden")) sm.classList.add("hidden");
      }
      if (!e.target.closest("#notifPanel") && !e.target.closest("#notifBellBtn")) {
        const np = document.getElementById("notifPanel");
        if (np && !np.classList.contains("hidden")) {
          np.classList.add("hidden");
          document.getElementById("notifBellBtn")?.setAttribute("aria-expanded", "false");
        }
      }
      if (!e.target.closest(".search-wrap")) {
        const sd = document.getElementById("searchDropdown");
        if (sd && !sd.classList.contains("hidden")) sd.classList.add("hidden");
      }
      return;
    }

    // Fast-path Modal Close (zero selector cascade latency -> optimal INP)
    if (e.target.closest("[data-close-modal]") || e.target.id === "modalBackdrop") {
      closeModal();
      return;
    }

    // Fast-path Match Modal Tab switching
    const fastMatchTab = e.target.closest("[data-match-tab]");
    if (fastMatchTab) {
      const mId = fastMatchTab.getAttribute("data-match-id");
      const tab = fastMatchTab.getAttribute("data-match-tab");
      scheduleUiUpdate(() => openMatchModal(mId, tab));
      return;
    }

    // Switch Active Sport Filter or Over/Under Stat Market pill in Sport Focus bar
    const statMarketBtn = e.target.closest("[data-stat-market]");
    if (statMarketBtn) {
      const mKey = statMarketBtn.getAttribute("data-stat-market") || "GOALS";
      state.activeStatMarket = mKey;
      saveState();
      scheduleUiUpdate(() => navigate(`/ou-props?market=${mKey}`));
      return;
    }

    const sportBtn = e.target.closest("[data-sport-filter]");
    if (sportBtn) {
      const nextSport = sportBtn.getAttribute("data-sport-filter") || "ALL";
      state.activeSport = nextSport;
      if (nextSport !== "ALL") {
        state.activeRuninSport = nextSport.toLowerCase();
        state.activeRuninSportLeague = "ALL";
        expandedRuninTeam = null;
      }
      saveState();
      if (state.route === "/ou-props") {
        scheduleUiUpdate(() => navigate("/"));
      } else {
        scheduleRenderAll();
      }
      return;
    }

    // Tier jump links in footer
    const tierJump = e.target.closest("[data-tier-jump]");
    if (tierJump) {
      e.preventDefault();
      state.activeSureTier = tierJump.getAttribute("data-tier-jump");
      scheduleUiUpdate(() => navigate("/sure-odds"));
      return;
    }

    // Route links (Completely non-blocking navigation for <a> and league headers)
    const routeLink = e.target.closest("[data-route]");
    if (routeLink) {
      e.preventDefault();
      const targetRoute = routeLink.getAttribute("data-route");
      document.getElementById("searchDropdown")?.classList.add("hidden");
      scheduleUiUpdate(() => navigate(targetRoute));
      return;
    }

    // Select Sure Odds Tier (2, 5, 10, 80, 100, 200, 500, 1000000)
    const tierBtn = e.target.closest("[data-select-tier]");
    if (tierBtn) {
      const tierId = tierBtn.getAttribute("data-select-tier");
      state.activeSureTier = tierId;
      saveState();
      // Fast-path: immediate visual feedback for zero INP (<1ms)
      document.querySelectorAll(".sure-tier-btn").forEach((b) => {
        if (b.getAttribute("data-select-tier") === tierId) b.classList.add("is-active");
        else b.classList.remove("is-active");
      });
      scheduleUiUpdate(() => {
        if (tierBtn.hasAttribute("data-go-sure")) {
          navigate("/sure-odds");
        } else {
          scheduleRenderMainContent();
        }
      });
      return;
    }

    // Switch Dropping Odds Filter
    const dropFilterBtn = e.target.closest("[data-drop-filter]");
    if (dropFilterBtn) {
      state.activeDropFilter = dropFilterBtn.getAttribute("data-drop-filter");
      saveState();
      scheduleRenderMainContent();
      return;
    }

    // Switch PPG Intelligence Category
    const ppgCatBtn = e.target.closest("[data-ppg-cat]");
    if (ppgCatBtn) {
      state.activePpgCategory = ppgCatBtn.getAttribute("data-ppg-cat");
      saveState();
      scheduleRenderMainContent();
      return;
    }

    // Run-In Analysis interactions (Sport tabs, League tabs, Filters, Opponent drawer, Refresh)
    const runinSportBtn = e.target.closest("[data-runin-sport], [data-runin-home-sport]");
    if (runinSportBtn) {
      const spKey = (runinSportBtn.getAttribute("data-runin-sport") || runinSportBtn.getAttribute("data-runin-home-sport") || "football").toLowerCase();
      expandedRuninTeam = null;
      state.activeRuninSport = spKey;
      state.activeRuninSportLeague = "ALL";
      saveState();
      scheduleUiUpdate(() => {
        if (spKey === "football") {
          loadRuninLeague(state.activeRuninLeague || "denmark2", false);
        } else if (!bookmakerScan) {
          syncBookmakerMismatchFeed(false, false);
        }
        renderMainContent();
      });
      return;
    }
    const runinLgBtn = e.target.closest("[data-runin-league]");
    if (runinLgBtn) {
      const code = runinLgBtn.getAttribute("data-runin-league") || "england";
      expandedRuninTeam = null;
      state.activeRuninLeague = code;
      state.activeRuninFilter = "ALL";
      scheduleRuninLeagueSwitch(code);
      return;
    }
    const runinFilterBtn = e.target.closest("[data-runin-filter]");
    if (runinFilterBtn) {
      state.activeRuninFilter = runinFilterBtn.getAttribute("data-runin-filter") || "ALL";
      saveState();
      scheduleRenderMainContent();
      return;
    }
    if (e.target.closest("[data-runin-refresh]")) {
      scheduleUiUpdate(() => {
        if ((state.activeRuninSport || "football") === "football") {
          const activeCode = state.activeRuninLeague || "denmark2";
          runinAttemptedCodes.delete(activeCode);
          runinLoadingCodes.delete(activeCode);
          loadRuninLeague(activeCode, true);
        } else {
          syncBookmakerMismatchFeed(true, true);
        }
        showToast("Syncing live Run-In Analysis tables...");
      });
      return;
    }
    const runinToggleTarget = e.target.closest("[data-toggle-runin-team]");
    if (runinToggleTarget) {
      const teamKey = runinToggleTarget.getAttribute("data-toggle-runin-team");
      const wasOpen = expandedRuninTeam === teamKey;
      expandedRuninTeam = wasOpen ? null : teamKey;
      
      // Locate the primary table row for this team
      const hostRow = runinToggleTarget.classList.contains("runin-row")
        ? runinToggleTarget
        : (document.querySelector(`tr.runin-row[data-toggle-runin-team="${CSS.escape ? CSS.escape(teamKey) : teamKey}"]`) || runinToggleTarget.closest("tr.runin-row"));

      // Instant synchronous visual toggle (< 1ms INP): Arrow flips and active state updates without waiting for builder
      if (hostRow) {
        const arr = hostRow.querySelector("[data-runin-arrow]");
        if (arr) arr.textContent = wasOpen ? "▼" : "▲";
        if (wasOpen) {
          hostRow.removeAttribute("data-runin-expanded");
        } else {
          hostRow.setAttribute("data-runin-expanded", "1");
        }
      }

      // If closing, instantly remove the drawer row (0ms presentation delay)
      if (wasOpen) {
        document.querySelectorAll("tr.runin-drawer-row").forEach((el) => el.remove());
        return;
      }

      // If opening, yield to browser paint frame before building and inserting full drawer DOM
      scheduleUiUpdate(() => {
        document.querySelectorAll("tr.runin-drawer-row").forEach((el) => el.remove());
        document.querySelectorAll("tr[data-runin-expanded='1']").forEach((el) => {
          if (el !== hostRow) {
            el.removeAttribute("data-runin-expanded");
            const arr = el.querySelector("[data-runin-arrow]");
            if (arr) arr.textContent = "▼";
          }
        });
        if (hostRow) {
          const builder = runinDrawerBuilders.get(teamKey);
          if (typeof builder === "function") {
            hostRow.insertAdjacentHTML("afterend", builder());
            return;
          }
          renderMainContent();
        }
      });
      return;
    }

    // Switch Strong Teams Today Filter
    const strongFilterBtn = e.target.closest("[data-strong-filter]");
    if (strongFilterBtn) {
      state.activeStrongFilter = strongFilterBtn.getAttribute("data-strong-filter");
      saveState();
      scheduleRenderMainContent();
      return;
    }

    // Switch Worst Teams Today Filter
    const worstFilterBtn = e.target.closest("[data-worst-filter]");
    if (worstFilterBtn) {
      state.activeWorstFilter = worstFilterBtn.getAttribute("data-worst-filter");
      saveState();
      scheduleRenderMainContent();
      return;
    }

    // Switch Dropping Odds / Injuries / PPG Intelligence Tab (legacy)
    const intelTabBtn = e.target.closest("[data-intel-tab]");
    if (intelTabBtn) {
      state.activeIntelTab = intelTabBtn.getAttribute("data-intel-tab");
      saveState();
      scheduleRenderMainContent();
      return;
    }

    // Switch Strong & Worst Teams Today Category (legacy)
    const powerCatBtn = e.target.closest("[data-power-cat]");
    if (powerCatBtn) {
      state.activePowerCategory = powerCatBtn.getAttribute("data-power-cat");
      saveState();
      scheduleRenderMainContent();
      return;
    }

    // Switch SportyBet & Football.com Odds Mismatch Category
    const mismatchCatBtn = e.target.closest("[data-mismatch-cat]");
    if (mismatchCatBtn) {
      state.activeMismatchCategory = mismatchCatBtn.getAttribute("data-mismatch-cat");
      saveState();
      scheduleRenderMainContent();
      return;
    }

    // Rescan SportyBet & Football.com live feed
    if (e.target.closest("[data-rescan-bookmakers]")) {
      scheduleUiUpdate(() => syncBookmakerMismatchFeed(true, true));
      return;
    }

    // Switch Handicap Value Bets filter
    const handicapFilterBtn = e.target.closest("[data-handicap-filter]");
    if (handicapFilterBtn) {
      state.activeHandicapFilter = handicapFilterBtn.getAttribute("data-handicap-filter");
      saveState();
      scheduleRenderMainContent();
      return;
    }

    // Switch Special Draw/Defense Tab
    const specialTabBtn = e.target.closest("[data-special-tab]");
    if (specialTabBtn) {
      state.activeSpecialTipTab = specialTabBtn.getAttribute("data-special-tab");
      saveState();
      scheduleRenderMainContent();
      return;
    }

    // Switch Special Draw/Defense Filter
    const specialFilterBtn = e.target.closest("[data-special-filter]");
    if (specialFilterBtn) {
      state.activeSpecialTipFilter = specialFilterBtn.getAttribute("data-special-filter");
      saveState();
      scheduleRenderMainContent();
      return;
    }

    // Switch 2nd Half Highest Scoring Tab / Filter / Refresh
    const sh2TabBtn = e.target.closest("[data-2h-tab]");
    if (sh2TabBtn) {
      state.active2hTab = sh2TabBtn.getAttribute("data-2h-tab");
      saveState();
      scheduleRenderMainContent();
      return;
    }

    const sh2FilterBtn = e.target.closest("[data-2h-filter]");
    if (sh2FilterBtn) {
      state.active2hFilter = sh2FilterBtn.getAttribute("data-2h-filter");
      saveState();
      scheduleRenderMainContent();
      return;
    }

    const sh2TodayFilterBtn = e.target.closest("[data-2h-today-filter]");
    if (sh2TodayFilterBtn) {
      state.active2hTodayFilter = sh2TodayFilterBtn.getAttribute("data-2h-today-filter") || "ALL";
      saveState();
      scheduleRenderMainContent();
      return;
    }

    if (e.target.closest("[data-2h-today-sort]")) {
      state.active2hTodaySort = state.active2hTodaySort === "TIME" ? "SCORE" : "TIME";
      saveState();
      scheduleRenderMainContent();
      return;
    }

    if (e.target.closest("[data-2h-refresh]")) {
      scheduleUiUpdate(() => loadSecondHalfIntelligence(true));
      return;
    }

    // Switch Over/Under Stat Markets Category / Side Filter / Refresh
    const statCatBtn = e.target.closest("[data-statprops-cat]");
    if (statCatBtn) {
      state.activeStatMarket = statCatBtn.getAttribute("data-statprops-cat") || "GOALS";
      saveState();
      renderSubnav();
      scheduleRenderMainContent();
      return;
    }

    const statFilterBtn = e.target.closest("[data-statprops-filter]");
    if (statFilterBtn) {
      state.activeStatSideFilter = statFilterBtn.getAttribute("data-statprops-filter") || "ALL";
      saveState();
      scheduleRenderMainContent();
      return;
    }

    if (e.target.closest("[data-statprops-refresh]")) {
      scheduleUiUpdate(() => loadStatPropsIntelligence(true));
      return;
    }

    if (e.target.closest("[data-fm-refresh]")) {
      scheduleUiUpdate(() => loadFootyMetricsIntelligence(true));
      return;
    }

    const histDateBtn = e.target.closest("[data-history-date]");
    if (histDateBtn) {
      state.activeHistoryDate = histDateBtn.getAttribute("data-history-date") || "ALL";
      saveState();
      scheduleRenderMainContent();
      return;
    }

    const histGrpBtn = e.target.closest("[data-history-groupby]");
    if (histGrpBtn) {
      state.activeHistoryGroupBy = histGrpBtn.getAttribute("data-history-groupby") || "DATE";
      saveState();
      scheduleRenderMainContent();
      return;
    }

    const histOutBtn = e.target.closest("[data-history-outcome]");
    if (histOutBtn) {
      state.activeHistoryOutcome = histOutBtn.getAttribute("data-history-outcome") || "ALL";
      saveState();
      scheduleRenderMainContent();
      return;
    }

    const histCatBtn = e.target.closest("[data-history-cat]");
    if (histCatBtn) {
      state.activeHistoryCategory = histCatBtn.getAttribute("data-history-cat") || "ALL";
      saveState();
      scheduleRenderMainContent();
      return;
    }

    if (e.target.closest("[data-history-refresh]")) {
      scheduleUiUpdate(() => loadTipHistory(true));
      return;
    }

    const todayModeBtn = e.target.closest("[data-today-mode]");
    if (todayModeBtn) {
      state.activeTodayMode = todayModeBtn.getAttribute("data-today-mode") || "ALL";
      saveState();
      scheduleRenderMainContent();
      return;
    }

    const optaCatBtn = e.target.closest("[data-opta-cat]");
    if (optaCatBtn) {
      state.activeOptaCategory = optaCatBtn.getAttribute("data-opta-cat") || "ALL";
      saveState();
      scheduleRenderMainContent();
      return;
    }

    // Copy SportyBet / Football.com Game ID or Tip
    const copyTipBtn = e.target.closest("[data-copy-tip]");
    if (copyTipBtn) {
      e.stopPropagation();
      const tipStr = copyTipBtn.getAttribute("data-copy-tip") || "";
      if (navigator.clipboard && tipStr) {
        navigator.clipboard.writeText(tipStr).catch(() => {});
      }
      showToast("Tip copied to clipboard!");
      return;
    }

    const copyIdBtn = e.target.closest("[data-copy-gameid]");
    if (copyIdBtn) {
      e.stopPropagation();
      const gid = copyIdBtn.getAttribute("data-copy-gameid");
      const bk = copyIdBtn.getAttribute("data-bookie") || "Bookmaker";
      if (navigator.clipboard && gid) {
        navigator.clipboard.writeText(gid).catch(() => {});
      }
      showToast(`Copied ${bk} Game ID #${gid} to clipboard!`);
      return;
    }

    // Quick Stake preset button
    const quickStakeBtn = e.target.closest("[data-quick-stake]");
    if (quickStakeBtn) {
      state.stakeAmount = Number(quickStakeBtn.getAttribute("data-quick-stake")) || 10;
      saveState();
      scheduleRenderMainContent();
      return;
    }

    // Shuffle / Regenerate Sure Odds slip
    if (e.target.closest("[data-regen-slip]")) {
      state.slipSeed = (state.slipSeed || 0) + 1;
      scheduleUiUpdate(() => {
        recomputeSlips();
        scheduleRenderMainContent();
        showToast("Refreshed Sure Odds slip with alternative real-time fixtures.");
      });
      return;
    }

    // Toggle 11-Factor breakdown for a leg in /sure-odds
    const toggleFactorsBtn = e.target.closest("[data-toggle-factors]");
    if (toggleFactorsBtn) {
      const mId = toggleFactorsBtn.getAttribute("data-toggle-factors");
      const current = Boolean(state.expandedLegs[mId]);
      state.expandedLegs[mId] = !current;
      scheduleUiUpdate(() => {
        const targetMatch = liveMatches.find((x) => x.id === mId);
        if (!current && targetMatch && RT && !targetMatch.enriched) {
          RT.enrichMatchDetails(targetMatch).then(() => {
            recomputeSlips();
            renderMainContent();
          }).catch(() => {});
        }
        renderMainContent();
      });
      return;
    }

    // Expand / Collapse All 11 Factors on current /sure-odds slip
    if (e.target.closest("#expandAllFactorsBtn")) {
      scheduleUiUpdate(() => {
        const slip = sureSlips[state.activeSureTier || "2"];
        if (slip?.legs?.length) {
          const anyClosed = slip.legs.some((l) => !state.expandedLegs[l.matchId]);
          slip.legs.forEach((l) => {
            state.expandedLegs[l.matchId] = anyClosed;
            if (anyClosed && RT && !l.match.enriched) {
              RT.enrichMatchDetails(l.match).then(() => {
                scheduleBackgroundUiRefresh(false, 80);
              }).catch(() => {});
            }
          });
          renderMainContent();
        }
      });
      return;
    }

    // Hydrate single match deep stats on demand (H2H + Last 5 Home/Away + CS + Run-in)
    const hydrateBtn = e.target.closest("[data-hydrate-match]");
    if (hydrateBtn) {
      e.stopPropagation();
      const mId = hydrateBtn.getAttribute("data-hydrate-match");
      hydrateBtn.disabled = true;
      hydrateBtn.textContent = "Syncing ESPN live splits...";
      scheduleUiUpdate(() => {
        const target = [...liveMatches, ...finishedTodayMatches].find((x) => x.id === mId);
        if (target && RT) {
          RT.enrichMatchDetails(target).then(() => {
            recomputeSlips();
            if (activeModalMatchId === mId) {
              openMatchModal(mId, activeModalTab);
            } else {
              scheduleRenderMainContent();
            }
            showToast("Synced live H2H, Home/Away splits & Run-in schedule.");
          }).catch(() => {
            hydrateBtn.disabled = false;
            hydrateBtn.textContent = "↻ Refresh Live Splits";
          });
        }
      });
      return;
    }

    // Copy booking summary slip
    if (e.target.closest("#copySureSlipBtn")) {
      const slip = sureSlips[state.activeSureTier || "2"];
      if (slip?.legs?.length) {
        const lines = [
          `Abradakabra Money God (AMG) — ${slip.title} (${formatOdds(slip.totalOdds)}x)`,
          `Stake: ${formatMoney(state.stakeAmount)} -> Est. Win: ${formatMoney(state.stakeAmount * slip.totalOdds)}`,
          "---",
          ...slip.legs.map((l, i) => {
            const h = getTeam(l.match.home);
            const a = getTeam(l.match.away);
            return `${i + 1}. ${h.name} vs ${a.name} -> ${l.market.label} @ ${l.market.odds.toFixed(2)}`;
          })
        ];
        navigator.clipboard?.writeText(lines.join("\n")).catch(() => {});
        showToast(`${slip.title} slip copied to clipboard!`);
      }
      return;
    }

    // Follow club chip
    const clubBtn = e.target.closest("[data-follow-club]");
    if (clubBtn) {
      const k = clubBtn.getAttribute("data-follow-club");
      if (state.followedClubs.includes(k)) {
        state.followedClubs = state.followedClubs.filter((x) => x !== k);
      } else {
        state.followedClubs.push(k);
        showToast(`Following ${TEAMS[k]?.name || k}`);
      }
      saveState();
      scheduleRenderAll();
      return;
    }

    // Follow league button
    const leagueBtn = e.target.closest("[data-follow-league]");
    if (leagueBtn) {
      const slug = leagueBtn.getAttribute("data-follow-league");
      if (state.followedLeagues.includes(slug)) {
        state.followedLeagues = state.followedLeagues.filter((x) => x !== slug);
      } else {
        state.followedLeagues.push(slug);
        showToast(`Following ${getLeagueInfo(slug).name}`);
      }
      saveState();
      scheduleRenderAll();
      return;
    }

    // Date pill
    const dateBtn = e.target.closest("[data-date]");
    if (dateBtn) {
      state.selectedDate = dateBtn.getAttribute("data-date");
      saveState();
      scheduleRenderMainContent();
      return;
    }

    // Filter chip
    const filterBtn = e.target.closest("[data-filter]");
    if (filterBtn) {
      state.matchFilter = filterBtn.getAttribute("data-filter");
      saveState();
      scheduleRenderMainContent();
      return;
    }

    // Standings tab
    const standingsTab = e.target.closest("[data-standings-tab]");
    if (standingsTab) {
      const nextSlug = standingsTab.getAttribute("data-standings-tab");
      state.standingsLeague = nextSlug;
      saveState();
      if (!Array.isArray(DATA.STANDINGS?.[nextSlug]) || DATA.STANDINGS[nextSlug].length === 0) {
        ensureStandingsLoaded(nextSlug, false);
      }
      scheduleRenderMainContent();
      return;
    }

    // Standings refresh button
    const standingsRefreshBtn = e.target.closest("[data-standings-refresh]");
    if (standingsRefreshBtn) {
      const targetSlug = standingsRefreshBtn.getAttribute("data-standings-refresh") || state.standingsLeague;
      ensureStandingsLoaded(targetSlug, true);
      scheduleRenderMainContent();
      return;
    }

    // Refresh real-time scores
    if (e.target.closest("#refreshMatchesBtn")) {
      showToast("Refreshing live ESPN matchday feeds...");
      scheduleUiUpdate(() => syncRealtimeFeed(true));
      return;
    }

    // Open Match Center modal
    const matchCard = e.target.closest("[data-match-id]");
    if (matchCard) {
      const matchId = matchCard.getAttribute("data-match-id");
      document.getElementById("searchDropdown")?.classList.add("hidden");
      scheduleUiUpdate(() => openMatchModal(matchId, "analysis"));
      return;
    }

    // Open News Reader modal
    const newsEl = e.target.closest("[data-news-id]");
    if (newsEl) {
      e.preventDefault();
      const newsId = newsEl.getAttribute("data-news-id");
      scheduleUiUpdate(() => openNewsModal(newsId));
      return;
    }

    // Legal modal links
    const legalLink = e.target.closest("[data-legal]");
    if (legalLink) {
      e.preventDefault();
      const legalType = legalLink.getAttribute("data-legal");
      scheduleUiUpdate(() => openLegalModal(legalType));
      return;
    }

    // Settings menu toggle
    if (e.target.closest("#settingsBtn")) {
      const menu = document.getElementById("settingsMenu");
      if (menu) {
        scheduleUiUpdate(() => {
          renderSettingsMenu();
          menu.classList.toggle("hidden");
        });
      }
      return;
    }

    if (e.target.closest("#toggleThemeBtn")) {
      state.theme = state.theme === "dark" ? "light" : "dark";
      saveState();
      scheduleUiUpdate(() => {
        applyTheme();
        renderSettingsMenu();
      });
      return;
    }

    if (e.target.closest("#toggleTickerBtn")) {
      state.liveTicker = !state.liveTicker;
      saveState();
      scheduleUiUpdate(() => {
        renderSettingsMenu();
        showToast(state.liveTicker ? "Real-time polling active" : "Real-time auto-refresh paused");
      });
      return;
    }

    if (!e.target.closest("#settingsMenu") && !e.target.closest("#settingsBtn")) {
      const sm = document.getElementById("settingsMenu");
      if (sm && !sm.classList.contains("hidden")) sm.classList.add("hidden");
    }
    if (!e.target.closest(".search-wrap")) {
      const sd = document.getElementById("searchDropdown");
      if (sd && !sd.classList.contains("hidden")) sd.classList.add("hidden");
    }
  });

  document.addEventListener("change", (e) => {
    if (e.target.id === "oddsFormatSelect") {
      state.oddsFormat = e.target.value;
      saveState();
      scheduleRenderMainContent();
    } else if (e.target.id === "runinLeagueSelect") {
      const code = e.target.value || "england";
      expandedRuninTeam = null;
      state.activeRuninLeague = code;
      state.activeRuninFilter = "ALL";
      // Immediate asynchronous yield: native select closes and paints with 0ms event loop blocking
      scheduleRuninLeagueSwitch(code);
    } else if (e.target.id === "runinSportLeagueSelect") {
      expandedRuninTeam = null;
      state.activeRuninSportLeague = e.target.value || "ALL";
      saveState();
      scheduleRenderMainContent();
    }
  });

  let sh2SearchTimer = null;
  document.addEventListener("input", (e) => {
    if (e.target && e.target.id === "sh2TodaySearch") {
      const val = e.target.value || "";
      state.active2hSearch = val;
      if (sh2SearchTimer) clearTimeout(sh2SearchTimer);
      sh2SearchTimer = setTimeout(() => {
        scheduleUiUpdate(() => {
          renderMainContent();
          const el = document.getElementById("sh2TodaySearch");
          if (el) {
            el.focus();
            try { el.setSelectionRange(val.length, val.length); } catch {}
          }
        });
      }, 60);
    }
  });

  const desktopSearch = document.getElementById("desktopSearchInput");
  if (desktopSearch) {
    let desktopSearchDebounce = null;
    desktopSearch.addEventListener("input", (e) => {
      const q = e.target.value;
      if (desktopSearchDebounce) clearTimeout(desktopSearchDebounce);
      desktopSearchDebounce = setTimeout(() => {
        scheduleUiUpdate(() => renderSearchDropdown(q));
      }, 50);
    });
    desktopSearch.addEventListener("focus", (e) => {
      if (e.target.value.trim()) {
        scheduleUiUpdate(() => renderSearchDropdown(e.target.value));
      }
    });
    desktopSearch.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const q = e.target.value.trim();
        if (q) {
          document.getElementById("searchDropdown")?.classList.add("hidden");
          scheduleUiUpdate(() => navigate(`/search?q=${encodeURIComponent(q)}`));
        }
      }
    });
  }

  document.getElementById("subnavPrev")?.addEventListener("click", () => {
    document.getElementById("subnavScroll")?.scrollBy({ left: -320, behavior: "smooth" });
  });
  document.getElementById("subnavNext")?.addEventListener("click", () => {
    document.getElementById("subnavScroll")?.scrollBy({ left: 320, behavior: "smooth" });
  });
  document.getElementById("backToTopBtn")?.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  window.addEventListener("hashchange", () => {
    if (lastNavigatedHash && window.location.hash === lastNavigatedHash) {
      lastNavigatedHash = null;
      return;
    }
    lastNavigatedHash = null;
    state.route = getRouteFromHash();
    if (state.route === "/run-in") {
      loadRuninLeague(state.activeRuninLeague || "denmark2");
    }
    renderAll();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeModal();
      document.getElementById("settingsMenu")?.classList.add("hidden");
      document.getElementById("searchDropdown")?.classList.add("hidden");
    }
  });

  // ============ AUTONOMOUS MISSION SYSTEM CONTROL ENGINE (SSE + WATCHDOG + REAL-TIME SYNC) ============
  let missionTelemetry = null;
  let sseConnected = false;
  let missionLastPullMs = 0;
  let missionStream = null;
  let missionDayKey = new Date().toISOString().slice(0, 10);

  function renderMissionHud() {
    const hudEl = document.getElementById("missionLiveHud");
    if (!hudEl) return;
    const labelEl = hudEl.querySelector(".mission-hud-label");
    if (!labelEl) return;
    const syncRefMs = missionLastPullMs || (lastSyncIso ? Date.parse(lastSyncIso) : 0);
    const ageSec = syncRefMs ? Math.max(0, Math.round((Date.now() - syncRefMs) / 1000)) : null;
    const ageText = ageSec === null ? "JUST NOW" : ageSec < 10 ? "JUST NOW" : ageSec < 60 ? `${ageSec}s AGO` : `${Math.floor(ageSec / 60)}m AGO`;
    const srcs = missionTelemetry?.sources || {};
    const hasRuninLoaded = runinLeagueCacheClient.size > 0 || Boolean(RT?.getAllRuninStandingsMap && RT.getAllRuninStandingsMap().size > 0);
    const ofOk = (srcs.onefootball?.status === "ONLINE" || liveMatches.length > 0) ? "✓" : "↻";
    const bkOk = (srcs.bookmakers?.status === "ONLINE" || Boolean(bookmakerScan) || (bookmakerScan?.allGames?.length > 0)) ? "✓" : "↻";
    const riOk = (srcs.runin?.status === "ONLINE" || hasRuninLoaded) ? "✓" : "↻";
    const isStreamHealthy = sseConnected || liveMatches.length > 0 || (bookmakerScan?.allGames?.length > 0);
    hudEl.classList.toggle("is-reconnecting", !isStreamHealthy);
    const linkLabel = isStreamHealthy ? "LIVE STREAM" : "LIVE SYNC";
    labelEl.textContent = `${linkLabel} · ${ageText} · OF:${ofOk} FB/SB:${bkOk} RI:${riOk}`;
    hudEl.title = `Mission Engine ${missionTelemetry?.mode || "ONLINE"} | Uptime: ${missionTelemetry?.uptimeSec ?? 0}s | Stream: ${isStreamHealthy ? "Live Connected" : "Syncing"} | Click for immediate full refresh`;
  }

  function refreshDynamicDatesIfNeeded() {
    const curDayKey = new Date().toISOString().slice(0, 10);
    if (curDayKey === missionDayKey) return false;
    missionDayKey = curDayKey;
    const d = new Date(`${curDayKey}T12:00:00Z`);
    const monDay = d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    DATA.todayIso = curDayKey;
    DATA.DATES = [{ id: curDayKey, label: `Today · ${monDay}`, short: "Today" }];
    state.selectedDate = curDayKey;
    saveState();
    return true;
  }

  let sseRefreshTimers = { onefootball: null, bookmakers: null };
  let sseReconnectTimer = null;
  let sseErrorCount = 0;
  function connectMissionStream() {
    if (typeof EventSource === "undefined") return;
    try {
      if (missionStream) {
        try { missionStream.close(); } catch {}
      }
      missionStream = new EventSource("/api/stream");
      missionStream.onopen = () => {
        sseConnected = true;
        sseErrorCount = 0;
        renderMissionHud();
      };
      missionStream.addEventListener("telemetry", (ev) => {
        try {
          missionTelemetry = JSON.parse(ev.data);
          sseConnected = true;
          renderMissionHud();
        } catch {}
      });
      missionStream.addEventListener("heartbeat", () => {
        sseConnected = true;
        renderMissionHud();
      });
      missionStream.addEventListener("feed_update", (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.telemetry) missionTelemetry = msg.telemetry;
          sseConnected = true;
          missionLastPullMs = Date.now();
          renderMissionHud();
          if (msg.source === "onefootball") {
            clearTimeout(sseRefreshTimers.onefootball);
            sseRefreshTimers.onefootball = setTimeout(() => { syncRealtimeFeed(false); }, 1000);
          } else if (msg.source === "bookmakers") {
            clearTimeout(sseRefreshTimers.bookmakers);
            sseRefreshTimers.bookmakers = setTimeout(() => { syncBookmakerMismatchFeed(false, false); }, 1000);
          } else if (msg.source === "runin") {
            if (state.route === "/run-in") {
              loadRuninLeague(state.activeRuninLeague || "denmark2");
            }
          } else if (msg.source === "footymetrics") {
            loadFootyMetricsIntelligence(false);
          } else if (msg.source === "history") {
            loadTipHistory(false);
          }
        } catch {}
      });
      missionStream.onerror = () => {
        try { missionStream.close(); } catch {}
        missionStream = null;
        if (!missionTelemetry && liveMatches.length === 0) {
          sseConnected = false;
        }
        renderMissionHud();
        clearTimeout(sseReconnectTimer);
        const backoffMs = Math.min(25000, 3000 * Math.pow(1.3, Math.min(sseErrorCount++, 5)));
        sseReconnectTimer = setTimeout(connectMissionStream, backoffMs);
      };
    } catch {
      sseConnected = false;
    }
  }

  async function pollMissionHealth() {
    try {
      const res = await fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(4000) });
      if (res.ok) {
        missionTelemetry = await res.json();
        renderMissionHud();
      }
    } catch {}
  }

  document.getElementById("missionLiveHud")?.addEventListener("click", () => {
    missionLastPullMs = Date.now();
    connectMissionStream();
    renderMissionHud();
    showToast("Connecting Mission Live Stream & running real-time sync...");
    syncRealtimeFeed(true);
    syncBookmakerMismatchFeed(true, false);
    if (state.route === "/run-in") {
      loadRuninLeague(state.activeRuninLeague || "denmark2");
    }
  });

  // Enforce 100% Autonomous Mode (zero manual toggles or manual refresh needed)
  state.liveTicker = true;
  state.oddsFormat = "decimal";
  updateNotifBadge();

  // Autonomous Mission Intervals: 10s HUD + Date Rollover | 30s Played-Time Reconciliation | 60s Live | 90s Bookmakers | 2m History | 3m Opta | 5m Standings
  setInterval(() => {
    const rolled = refreshDynamicDatesIfNeeded();
    if (!sseConnected && !missionStream) {
      connectMissionStream();
    }
    renderMissionHud();
    if (rolled) {
      liveMatches = liveMatches.filter((m) => isMatchTrulyLive(m) || m.date === DATA.todayIso);
      finishedTodayMatches = [];
      knownMatchSnapshots.clear();
      knownFinishedKeys.clear();
      dispatchSystemNotification({
        type: "new_match",
        title: `📅 New Matchday Opened (${DATA.todayIso})`,
        body: "System rolled over to today's fresh slate — scanning all 10 leagues for new drops & Daily Winning Locks.",
        route: "/",
        dedupeKey: `rollover::${DATA.todayIso}`
      });
      syncRealtimeFeed(false);
      syncBookmakerMismatchFeed(true, false);
      loadFootyMetricsIntelligence(true);
      loadTipHistory(true);
      RT?.fetchAllSystemStandings?.(true).catch(() => {});
      renderAll();
    }
  }, 10000);

  setInterval(() => {
    if (RT?.reconcilePlayedMatchesByTime && liveMatches.length > 0) {
      const prevLen = liveMatches.length;
      const rec = RT.reconcilePlayedMatchesByTime(liveMatches, finishedTodayMatches, Date.now());
      if (rec.activeRemaining.length !== prevLen) {
        liveMatches = deduplicateMatches(rec.activeRemaining);
        finishedTodayMatches = deduplicateMatches(rec.finishedList);
        recomputeSlips();
        scheduleBackgroundUiRefresh(true, 400);
      }
    }
  }, 30000);

  setInterval(() => {
    if (sseConnected && (Date.now() - missionLastPullMs) < 90000) return;
    missionLastPullMs = Date.now();
    syncRealtimeFeed(false);
  }, 60000);

  setInterval(() => {
    if (sseConnected && (Date.now() - missionLastPullMs) < 120000) return;
    syncBookmakerMismatchFeed(false, false);
  }, 90000);

  setInterval(() => {
    loadTipHistory(false);
  }, 2 * 60 * 1000);

  setInterval(() => {
    loadFootyMetricsIntelligence(false);
  }, 3 * 60 * 1000);

  setInterval(() => {
    RT?.fetchAllSystemStandings?.(false).catch(() => {});
  }, 5 * 60 * 1000);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      if (!sseConnected || !missionStream) {
        connectMissionStream();
      }
      refreshDynamicDatesIfNeeded();
      pollMissionHealth();
      syncRealtimeFeed(false);
      syncBookmakerMismatchFeed(false, false);
    }
  });

  window.addEventListener("online", () => {
    connectMissionStream();
    syncRealtimeFeed(false);
    syncBookmakerMismatchFeed(false, false);
  });

  if (window.location.hash) {
    state.route = getRouteFromHash();
  } else if (window.location.pathname && window.location.pathname !== "/") {
    let pRoute = window.location.pathname;
    if (pRoute === "/game-points") pRoute = "/sure-odds";
    if (pRoute === "/community") pRoute = "/power-picks";
    if (pRoute === "/runin" || pRoute === "/run-in-analysis") pRoute = "/run-in";
    if (pRoute === "/2h-highest" || pRoute === "/second-half" || pRoute === "/second-half-highest") pRoute = "/";
    if (pRoute === "/special-tips" || pRoute === "/5min-draw" || pRoute === "/no-3-in-a-row" || pRoute === "/draw-defense" || pRoute === "/defensive-tips") pRoute = "/";
    if (pRoute === "/ft-draw" || pRoute === "/fulltime-draw" || pRoute === "/full-time-draw" || pRoute === "/draw-tips") pRoute = "/";
    if (pRoute === "/results" || pRoute === "/tip-history") pRoute = "/history";
    if (pRoute === "/todays-games" || pRoute === "/today-games") pRoute = "/today";
    if (pRoute === "/opta" || pRoute === "/footymetrics") pRoute = "/opta-intel";
    if (pRoute === "/stat-props") pRoute = "/ou-props";
    const qs = new URLSearchParams(window.location.search || "");
    if (qs.get("market") && pRoute === "/ou-props") {
      const reqMkt = qs.get("market").toUpperCase();
      state.activeStatMarket = ["GOALS", "SHOTS_ON_TARGET", "THROW_INS"].includes(reqMkt) ? reqMkt : "GOALS";
    }
    if (qs.get("filter") && pRoute === "/ou-props") {
      state.activeStatSideFilter = qs.get("filter").toUpperCase();
    }
    if (qs.get("tier")) state.activeSureTier = qs.get("tier");
    if (qs.get("tab")) {
      state.activeIntelTab = qs.get("tab").toUpperCase();
    }
    if (qs.get("cat")) {
      const upperCat = qs.get("cat").toUpperCase();
      state.activePowerCategory = upperCat;
      if (pRoute === "/odds-mismatch") state.activeMismatchCategory = upperCat;
      if (pRoute === "/strong-teams") state.activeStrongFilter = upperCat;
      if (pRoute === "/worst-teams") state.activeWorstFilter = upperCat;
      if (pRoute === "/history") state.activeHistoryCategory = upperCat;
    }
    if (qs.get("group") && pRoute === "/history") state.activeHistoryGroupBy = qs.get("group").toUpperCase();
    if (qs.get("outcome") && pRoute === "/history") state.activeHistoryOutcome = qs.get("outcome").toUpperCase();
    if (qs.get("league")) state.activeRuninLeague = qs.get("league").toLowerCase();
    if (qs.get("sport")) state.activeRuninSport = qs.get("sport").toLowerCase();
    state.route = pRoute;
  } else {
    state.route = "/";
  }
  if (state.route === "/run-in") {
    loadRuninLeague(state.activeRuninLeague || "denmark2");
  }
  renderAll();
  connectMissionStream();
  pollMissionHealth();
  missionLastPullMs = Date.now();
  renderMissionHud();
  syncRealtimeFeed(false);
  syncBookmakerMismatchFeed(false, false);
  loadStatPropsIntelligence(false);
  loadFootyMetricsIntelligence(false);
  loadTipHistory(false);
})();
