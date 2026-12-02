// Unified Live League Standings API for all 10 allowed leagues
// Sources: ESPN API (multi-group aware), SoccerSTATS.com live league tables, TheSportsDB (Ethiopia)

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const STANDINGS_LEAGUES = [
  {
    code: "denmark2",
    slug: "denmark-first-division",
    espnCode: "den.2",
    soccerStatsCode: "denmark2",
    theSportsDbId: "4683",
    name: "Denmark First Division",
    country: "Denmark",
    region: "Europe (UEFA)",
    level: "Domestic 2nd Tier (Denmark)",
    flag: "🇩🇰",
    sources: ["soccerstats", "thesportsdb", "espn"]
  },
  {
    code: "iran",
    slug: "iran-persian-gulf-pro-league",
    espnCode: "irn.1",
    soccerStatsCode: "iran",
    theSportsDbId: "4742",
    name: "Iran Persian Gulf Pro League",
    country: "Iran",
    region: "Asia (AFC)",
    level: "Domestic Top Tier (Iran)",
    flag: "🇮🇷",
    sources: ["soccerstats", "thesportsdb", "espn"]
  },
  {
    code: "afc2",
    slug: "afc-champions-league-two",
    espnCode: "afc.cup",
    soccerStatsCode: null,
    name: "AFC Champions League Two",
    country: "Asia",
    region: "Asia (AFC)",
    level: "Continental Club Cup (2nd Tier)",
    flag: "🌏",
    sources: ["espn"]
  },
  {
    code: "argentina",
    slug: "argentina-liga-profesional",
    espnCode: "arg.1",
    soccerStatsCode: "argentina",
    name: "Argentina Primera LPF / Liga Profesional",
    country: "Argentina",
    region: "South America (CONMEBOL)",
    level: "Domestic Top Tier (Argentina)",
    flag: "🇦🇷",
    sources: ["espn", "soccerstats"]
  },
  {
    code: "ghana",
    slug: "ghana-premier-league",
    espnCode: "gha.1",
    soccerStatsCode: null,
    name: "Ghana Premier League",
    country: "Ghana",
    region: "Africa (CAF)",
    level: "Domestic Top Tier (Ghana)",
    flag: "🇬🇭",
    sources: ["espn"]
  },
  {
    code: "afcon",
    slug: "africa-cup-of-nations",
    espnCode: "caf.nations",
    soccerStatsCode: null,
    name: "Africa Cup of Nations (AFCON)",
    country: "Africa",
    region: "Africa (CAF)",
    level: "Continental National Team Tournament",
    flag: "🌍",
    sources: ["espn"]
  },
  {
    code: "cafcc",
    slug: "caf-confederation-cup",
    espnCode: "caf.confed",
    soccerStatsCode: null,
    name: "CAF Confederation Cup",
    country: "Africa",
    region: "Africa (CAF)",
    level: "Continental Club Cup (2nd Tier)",
    flag: "🌍",
    sources: ["espn"]
  },
  {
    code: "morocco",
    slug: "morocco-botola-pro",
    espnCode: "mar.1",
    soccerStatsCode: "morocco",
    theSportsDbId: "4520",
    name: "Morocco League (Botola Pro)",
    country: "Morocco",
    region: "Africa (CAF)",
    level: "Domestic Top Tier (Morocco)",
    flag: "🇲🇦",
    sources: ["soccerstats", "thesportsdb", "espn"]
  },
  {
    code: "southafrica",
    slug: "south-africa-premier-league",
    espnCode: "rsa.1",
    soccerStatsCode: "southafrica",
    name: "South African League (PSL)",
    country: "South Africa",
    region: "Africa (CAF)",
    level: "Domestic Top Tier (South Africa)",
    flag: "🇿🇦",
    sources: ["espn", "soccerstats"]
  },
  {
    code: "ethiopia",
    slug: "ethiopia-premier-league",
    espnCode: "eth.1",
    soccerStatsCode: null,
    theSportsDbId: "4959",
    name: "Ethiopia League",
    country: "Ethiopia",
    region: "Africa (CAF)",
    level: "Domestic Top Tier (Ethiopia)",
    flag: "🇪🇹",
    sources: ["thesportsdb", "espn"]
  }
];

const standingsCache = new Map(); // slug -> { expiresAt, payload }
const inFlight = new Map();
const CACHE_TTL_MS = 15 * 60 * 1000;

function decodeHtml(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveStandingsMeta(query) {
  const q = String(query || "denmark-first-division").trim().toLowerCase();
  return (
    STANDINGS_LEAGUES.find(
      (l) =>
        l.slug === q ||
        l.code === q ||
        l.espnCode.toLowerCase() === q ||
        l.name.toLowerCase() === q
    ) || STANDINGS_LEAGUES[0]
  );
}

function formatGd(gdNum) {
  const n = Number(gdNum) || 0;
  return n > 0 ? `+${n}` : String(n);
}

function assignZone(rank, totalRows, isGrouped) {
  if (isGrouped) {
    return rank <= 2 ? "ucl" : "";
  }
  if (rank <= 3) return "ucl";
  if (rank <= 5) return "uel";
  if (totalRows >= 10 && rank >= totalRows - 2) return "rel";
  return "";
}

async function fetchFromEspn(meta) {
  if (!meta.espnCode) return null;
  const url = `https://site.api.espn.com/apis/v2/sports/soccer/${meta.espnCode}/standings`;
  const resp = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "application/json" },
    signal: AbortSignal.timeout(7000)
  });
  if (!resp.ok) return null;
  const data = await resp.json();

  const children = Array.isArray(data?.children) ? data.children : [];
  const rawGroups = [];

  if (children.length > 0) {
    for (const ch of children) {
      const entries = ch?.standings?.entries || [];
      if (entries.length > 0) {
        rawGroups.push({
          name: ch.name || ch.shortName || meta.name,
          entries
        });
      }
    }
  } else if (Array.isArray(data?.standings?.entries) && data.standings.entries.length > 0) {
    rawGroups.push({
      name: data.name || meta.name,
      entries: data.standings.entries
    });
  }

  if (rawGroups.length === 0) return null;
  const isMultiGroup = rawGroups.length > 1;
  const allRows = [];

  for (const grp of rawGroups) {
    const grpRows = grp.entries.map((entry, idx) => {
      const stMap = new Map();
      for (const s of entry.stats || []) {
        if (s.abbreviation) stMap.set(s.abbreviation, Number(s.value));
        if (s.name) stMap.set(s.name, Number(s.value));
      }
      const tid = String(entry.team?.id || `${meta.code}-${idx + 1}`);
      const teamName = String(entry.team?.displayName || entry.team?.name || "Club").trim();
      const shortName = String(entry.team?.abbreviation || teamName.slice(0, 3).toUpperCase()).trim();
      const logo = entry.team?.logos?.[0]?.href || "";
      const mp = Number.isFinite(stMap.get("GP")) ? stMap.get("GP") : (stMap.get("gamesPlayed") || 0);
      const w = Number.isFinite(stMap.get("W")) ? stMap.get("W") : (stMap.get("wins") || 0);
      const d = Number.isFinite(stMap.get("D")) ? stMap.get("D") : (stMap.get("ties") || 0);
      const l = Number.isFinite(stMap.get("L")) ? stMap.get("L") : (stMap.get("losses") || 0);
      const gf = Number.isFinite(stMap.get("F")) ? stMap.get("F") : (stMap.get("pointsFor") || 0);
      const ga = Number.isFinite(stMap.get("A")) ? stMap.get("A") : (stMap.get("pointsAgainst") || 0);
      const gdNum = Number.isFinite(stMap.get("GD")) ? stMap.get("GD") : (Number.isFinite(stMap.get("pointDifferential")) ? stMap.get("pointDifferential") : (gf - ga));
      const pts = Number.isFinite(stMap.get("P")) ? stMap.get("P") : (Number.isFinite(stMap.get("points")) ? stMap.get("points") : (w * 3 + d));
      const pos = Number.isFinite(stMap.get("R")) ? stMap.get("R") : (Number.isFinite(stMap.get("rank")) ? stMap.get("rank") : (idx + 1));
      const ppg = mp > 0 ? Math.round((pts / mp) * 100) / 100 : 0;

      return {
        pos,
        team: `espn-${tid}`,
        espnId: tid,
        customName: teamName,
        shortName,
        logo,
        mp,
        w,
        d,
        l,
        gf,
        ga,
        gdNum,
        gd: formatGd(gdNum),
        pts,
        ppg,
        group: isMultiGroup ? grp.name : "",
        zone: assignZone(pos, grp.entries.length, isMultiGroup)
      };
    });

    grpRows.sort((a, b) => a.pos - b.pos || b.pts - a.pts || b.gdNum - a.gdNum);
    grpRows.forEach((r, i) => {
      if (!r.pos || r.pos <= 0) r.pos = i + 1;
      r.zone = assignZone(r.pos, grpRows.length, isMultiGroup);
    });
    allRows.push(...grpRows);
  }

  return {
    source: "ESPN Live",
    groups: isMultiGroup ? rawGroups.map((g) => g.name) : [],
    rows: allRows
  };
}

async function fetchFromSoccerStats(meta) {
  if (!meta.soccerStatsCode) return null;
  const url = `https://www.soccerstats.com/latest.asp?league=${encodeURIComponent(meta.soccerStatsCode)}`;
  const resp = await fetch(url, {
    headers: {
      "User-Agent": UA,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-GB,en;q=0.9"
    },
    signal: AbortSignal.timeout(9000)
  });
  if (!resp.ok) return null;
  const html = await resp.text();

  const tableRegex = /<table[^>]*>([\s\S]*?)<\/table>/gi;
  let match;
  let bestRows = [];

  while ((match = tableRegex.exec(html)) !== null) {
    const inner = match[1];
    if (!inner.includes("GP") || !inner.includes("GF") || !inner.includes("GA") || !inner.includes("Pts")) {
      continue;
    }
    const trs = inner.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
    let headerCols = [];
    const parsed = [];

    for (const tr of trs) {
      const rawCells = tr.match(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi) || [];
      if (rawCells.length < 9) continue;
      const cells = rawCells.map((c) => decodeHtml(c.replace(/<[^>]+>/g, "")));

      if (headerCols.length === 0 && cells.includes("GP") && cells.includes("GF") && cells.includes("GA")) {
        headerCols = cells.map((h) => h.toUpperCase());
        continue;
      }

      if (!/^\d+$/.test(cells[0]) || !cells[1] || !/^\d+$/.test(cells[2])) continue;

      const idxW = headerCols.indexOf("W");
      const idxD = headerCols.indexOf("D");
      const idxL = headerCols.indexOf("L");
      const idxGF = headerCols.indexOf("GF");
      const idxGA = headerCols.indexOf("GA");
      const idxGD = headerCols.indexOf("GD");
      const idxPPG = headerCols.indexOf("PPG");

      // SoccerSTATS main table layout: ["#", "Team", "GP", "Pts", "W", "D", "L", "GF", "GA", "GD", "Pts", "Form", "PPG", ...]
      // Compact layout: ["#", "Team", "GP", "W", "D", "L", "GF", "GA", "GD", "Pts", "PPG"]
      const hasDupPtsCol = headerCols[3] === "PTS";
      const pos = parseInt(cells[0], 10);
      const teamName = cells[1];
      const mp = parseInt(cells[2], 10) || 0;
      const w = parseInt(cells[idxW >= 0 ? idxW : (hasDupPtsCol ? 4 : 3)], 10) || 0;
      const d = parseInt(cells[idxD >= 0 ? idxD : (hasDupPtsCol ? 5 : 4)], 10) || 0;
      const l = parseInt(cells[idxL >= 0 ? idxL : (hasDupPtsCol ? 6 : 5)], 10) || 0;
      const gf = parseInt(cells[idxGF >= 0 ? idxGF : (hasDupPtsCol ? 7 : 6)], 10) || 0;
      const ga = parseInt(cells[idxGA >= 0 ? idxGA : (hasDupPtsCol ? 8 : 7)], 10) || 0;
      const gdRaw = cells[idxGD >= 0 ? idxGD : (hasDupPtsCol ? 9 : 8)];
      const gdNum = Number.isFinite(parseInt(gdRaw, 10)) ? parseInt(gdRaw, 10) : (gf - ga);
      const ptsRaw = hasDupPtsCol ? cells[3] : cells[9];
      const pts = Number.isFinite(parseInt(ptsRaw, 10)) ? parseInt(ptsRaw, 10) : (w * 3 + d);
      const ppgRaw = idxPPG >= 0 ? parseFloat(cells[idxPPG]) : NaN;
      const ppg = Number.isFinite(ppgRaw) ? Math.round(ppgRaw * 100) / 100 : (mp > 0 ? Math.round((pts / mp) * 100) / 100 : 0);

      const slugKey = `ss-${meta.code}-${teamName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      parsed.push({
        pos,
        team: slugKey,
        espnId: "",
        customName: teamName,
        shortName: teamName.slice(0, 3).toUpperCase(),
        logo: "",
        mp,
        w,
        d,
        l,
        gf,
        ga,
        gdNum,
        gd: formatGd(gdNum),
        pts,
        ppg,
        group: "",
        zone: ""
      });
    }

    if (parsed.length > bestRows.length) {
      bestRows = parsed;
    }
  }

  if (bestRows.length === 0) return null;
  bestRows.sort((a, b) => a.pos - b.pos || b.pts - a.pts || b.gdNum - a.gdNum);
  bestRows.forEach((r, idx) => {
    r.pos = r.pos || idx + 1;
    r.zone = assignZone(r.pos, bestRows.length, false);
  });

  return {
    source: "SoccerSTATS Live",
    groups: [],
    rows: bestRows
  };
}

async function fetchFromTheSportsDb(meta) {
  if (!meta.theSportsDbId) return null;
  const seasons = ["2026-2027", "2025-2026"];
  for (const season of seasons) {
    try {
      const url = `https://www.thesportsdb.com/api/v1/json/123/lookuptable.php?l=${encodeURIComponent(meta.theSportsDbId)}&s=${encodeURIComponent(season)}`;
      const resp = await fetch(url, {
        headers: { "User-Agent": UA, Accept: "application/json" },
        signal: AbortSignal.timeout(7000)
      });
      if (!resp.ok) continue;
      const data = await resp.json();
      const tbl = Array.isArray(data?.table) ? data.table : [];
      if (tbl.length === 0) continue;

      const rows = tbl.map((entry, idx) => {
        const pos = parseInt(entry.intRank, 10) || (idx + 1);
        const mp = parseInt(entry.intPlayed, 10) || 0;
        const w = parseInt(entry.intWin, 10) || 0;
        const d = parseInt(entry.intDraw, 10) || 0;
        const l = parseInt(entry.intLoss, 10) || 0;
        const gf = parseInt(entry.intGoalsFor, 10) || 0;
        const ga = parseInt(entry.intGoalsAgainst, 10) || 0;
        const gdNum = Number.isFinite(parseInt(entry.intGoalDifference, 10)) ? parseInt(entry.intGoalDifference, 10) : (gf - ga);
        const pts = Number.isFinite(parseInt(entry.intPoints, 10)) ? parseInt(entry.intPoints, 10) : (w * 3 + d);
        const ppg = mp > 0 ? Math.round((pts / mp) * 100) / 100 : 0;
        const teamName = String(entry.strTeam || "Club").trim();
        const tid = String(entry.idTeam || `${meta.code}-${idx + 1}`);
        return {
          pos,
          team: `tsdb-${tid}`,
          espnId: "",
          customName: teamName,
          shortName: teamName.slice(0, 3).toUpperCase(),
          logo: entry.strBadge || "",
          mp,
          w,
          d,
          l,
          gf,
          ga,
          gdNum,
          gd: formatGd(gdNum),
          pts,
          ppg,
          group: "",
          zone: assignZone(pos, tbl.length, false)
        };
      });

      rows.sort((a, b) => a.pos - b.pos || b.pts - a.pts);
      return {
        source: `TheSportsDB Live (${season})`,
        groups: [],
        rows
      };
    } catch {
      // Try next season
    }
  }
  return null;
}

async function fetchLeagueStandings(query, forceRefresh = false) {
  const meta = resolveStandingsMeta(query);
  const now = Date.now();
  const cached = standingsCache.get(meta.slug);

  if (!forceRefresh && cached && now < cached.expiresAt && Array.isArray(cached.payload?.rows) && cached.payload.rows.length > 0) {
    return { ...cached.payload, cache: "HIT" };
  }

  if (inFlight.has(meta.slug)) {
    return inFlight.get(meta.slug);
  }

  const promise = (async () => {
    try {
      let result = null;
      for (const src of meta.sources || []) {
        try {
          if (src === "espn") result = await fetchFromEspn(meta);
          else if (src === "soccerstats") result = await fetchFromSoccerStats(meta);
          else if (src === "thesportsdb") result = await fetchFromTheSportsDb(meta);
          if (result && Array.isArray(result.rows) && result.rows.length > 0) break;
        } catch {
          // Fall through to next configured source
        }
      }

      if (!result || result.rows.length === 0) {
        if (cached && Array.isArray(cached.payload?.rows) && cached.payload.rows.length > 0) {
          return { ...cached.payload, cache: "STALE" };
        }
        return {
          ok: false,
          league: meta,
          source: "Unavailable",
          fetchedAt: new Date().toISOString(),
          groups: [],
          rows: [],
          cache: "EMPTY"
        };
      }

      const payload = {
        ok: true,
        league: meta,
        source: result.source,
        fetchedAt: new Date().toISOString(),
        groups: result.groups || [],
        rows: result.rows
      };

      standingsCache.set(meta.slug, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        payload
      });
      return { ...payload, cache: "MISS" };
    } finally {
      inFlight.delete(meta.slug);
    }
  })();

  inFlight.set(meta.slug, promise);
  return promise;
}

async function fetchAllStandings(forceRefresh = false) {
  const settled = await Promise.allSettled(
    STANDINGS_LEAGUES.map((l) => fetchLeagueStandings(l.slug, forceRefresh))
  );
  const leagues = {};
  let loadedCount = 0;
  for (let i = 0; i < STANDINGS_LEAGUES.length; i++) {
    const slug = STANDINGS_LEAGUES[i].slug;
    const res = settled[i];
    if (res.status === "fulfilled" && res.value) {
      leagues[slug] = res.value;
      if (res.value.ok && res.value.rows.length > 0) loadedCount++;
    } else {
      leagues[slug] = {
        ok: false,
        league: STANDINGS_LEAGUES[i],
        source: "Error",
        fetchedAt: new Date().toISOString(),
        groups: [],
        rows: []
      };
    }
  }
  return {
    ok: true,
    totalLeagues: STANDINGS_LEAGUES.length,
    loadedCount,
    fetchedAt: new Date().toISOString(),
    leagues
  };
}

async function handler(req, res) {
  try {
    const reqUrl = new URL(req.url || "/", "http://localhost");
    const refresh = reqUrl.searchParams.get("refresh") === "1" || reqUrl.searchParams.get("force") === "1";
    const all = reqUrl.searchParams.get("all") === "1" || reqUrl.searchParams.get("mode") === "all";
    const leagueParam = reqUrl.searchParams.get("league") || "";

    const data = all || !leagueParam
      ? await fetchAllStandings(refresh)
      : await fetchLeagueStandings(leagueParam, refresh);

    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(data));
  } catch (err) {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: false, error: err?.message || "Standings error", rows: [], leagues: {} }));
  }
}

handler.STANDINGS_LEAGUES = STANDINGS_LEAGUES;
handler.fetchLeagueStandings = fetchLeagueStandings;
handler.fetchAllStandings = fetchAllStandings;

module.exports = handler;
