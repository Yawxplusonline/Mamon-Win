// Config-driven Winning Leagues (strictly 10 allowed competitions with full metadata)
const WINNING_LEAGUES = [
  {
    key: "denmark_first_division",
    code: "denmark2",
    name: "Denmark First Division",
    country: "Denmark",
    region: "Europe (UEFA)",
    level: "Domestic 2nd Tier (Denmark)",
    flag: "🇩🇰",
    order: 1,
    aliases: ["denmark first division", "danish first division", "nordicbet liga", "1st division"]
  },
  {
    key: "iran_persian_gulf",
    code: "iran",
    name: "Iran Persian Gulf Pro League",
    country: "Iran",
    region: "Asia (AFC)",
    level: "Domestic Top Tier (Iran)",
    flag: "🇮🇷",
    order: 2,
    aliases: ["persian gulf pro league", "iran persian gulf"]
  },
  {
    key: "afc_champions_league_two",
    code: "afc2",
    name: "AFC Champions League Two",
    country: "Asia",
    region: "Asia (AFC)",
    level: "Continental Club Cup (2nd Tier)",
    flag: "🌏",
    order: 3,
    aliases: ["afc champions league two", "afc cup"]
  },
  {
    key: "argentina_primera_lpf",
    code: "argentina",
    name: "Argentina Primera LPF / Liga Profesional",
    country: "Argentina",
    region: "South America (CONMEBOL)",
    level: "Domestic Top Tier (Argentina)",
    flag: "🇦🇷",
    order: 4,
    aliases: ["primera lpf", "liga profesional", "argentina primera"]
  },
  {
    key: "ghana_premier_league",
    code: "ghana",
    name: "Ghana Premier League",
    country: "Ghana",
    region: "Africa (CAF)",
    level: "Domestic Top Tier (Ghana)",
    flag: "🇬🇭",
    order: 5,
    aliases: ["ghana premier league"]
  },
  {
    key: "africa_cup_of_nations",
    code: "afcon",
    name: "Africa Cup of Nations (AFCON)",
    country: "Africa",
    region: "Africa (CAF)",
    level: "Continental National Team Tournament",
    flag: "🌍",
    order: 6,
    aliases: ["africa cup of nations", "african cup of nations", "afcon"]
  },
  {
    key: "caf_confederation_cup",
    code: "cafcc",
    name: "CAF Confederation Cup",
    country: "Africa",
    region: "Africa (CAF)",
    level: "Continental Club Cup (2nd Tier)",
    flag: "🌍",
    order: 7,
    aliases: ["caf confederation cup", "confederation cup"]
  },
  {
    key: "morocco_league",
    code: "morocco",
    name: "Morocco League (Botola Pro)",
    country: "Morocco",
    region: "Africa (CAF)",
    level: "Domestic Top Tier (Morocco)",
    flag: "🇲🇦",
    order: 8,
    aliases: ["morocco", "botola"]
  },
  {
    key: "south_africa_league",
    code: "southafrica",
    name: "South African League (PSL)",
    country: "South Africa",
    region: "Africa (CAF)",
    level: "Domestic Top Tier (South Africa)",
    flag: "🇿🇦",
    order: 9,
    aliases: ["south africa", "south african", "betway premiership", "psl"]
  },
  {
    key: "ethiopia_league",
    code: "ethiopia",
    name: "Ethiopia League",
    country: "Ethiopia",
    region: "Africa (CAF)",
    level: "Domestic Top Tier (Ethiopia)",
    flag: "🇪🇹",
    order: 10,
    aliases: ["ethiopia", "ethiopian"]
  }
];

function matchWinningLeague(leagueName = "", countryName = "") {
  const full = `${countryName} ${leagueName}`.toLowerCase();
  for (const lg of WINNING_LEAGUES) {
    if (lg.key === "denmark_first_division") {
      if (
        full.includes("den.2") ||
        ((full.includes("denmark") || full.includes("danish")) &&
          (full.includes("first division") || full.includes("1st division") || full.includes("1. division") || full.includes("nordicbet")))
      ) return lg;
    } else if (lg.key === "iran_persian_gulf") {
      if (
        full.includes("irn.1") ||
        full.includes("persian gulf pro league") ||
        (full.includes("iran") && (full.includes("persian gulf") || full.includes("pro league")))
      ) return lg;
    } else if (lg.key === "afc_champions_league_two") {
      if (
        full.includes("afc.cup") ||
        full.includes("afc champions league two") ||
        full.includes("afc champions league 2") ||
        full.includes("afc cup")
      ) return lg;
    } else if (lg.key === "argentina_primera_lpf") {
      if (
        full.includes("arg.1") ||
        full.includes("primera lpf") ||
        full.includes("liga profesional de f") ||
        full.includes("argentine liga") ||
        (full.includes("argentina") && (full.includes("liga profesional") || full.includes("primera division") || full.includes("primera división") || full.includes("torneo apertura") || full.includes("torneo clausura")))
      ) return lg;
    } else if (lg.key === "ghana_premier_league") {
      if (full.includes("gha.1") || ((full.includes("ghana") || full.includes("ghanaian")) && full.includes("premier league"))) return lg;
    } else if (lg.key === "africa_cup_of_nations") {
      if (full.includes("caf.nations") || full.includes("africa cup of nations") || full.includes("african cup of nations") || /\bafcon\b/.test(full)) return lg;
    } else if (lg.key === "caf_confederation_cup") {
      if (full.includes("caf.confed") || full.includes("caf confederation") || (full.includes("caf") && full.includes("confederation cup"))) return lg;
    } else if (lg.key === "morocco_league") {
      if (full.includes("mar.1") || full.includes("morocco") || full.includes("moroccan") || full.includes("botola")) return lg;
    } else if (lg.key === "south_africa_league") {
      if (full.includes("rsa.1") || full.includes("south africa") || full.includes("south african") || full.includes("betway premiership")) return lg;
    } else if (lg.key === "ethiopia_league") {
      if (full.includes("eth.1") || full.includes("ethiopia") || full.includes("ethiopian")) return lg;
    }
  }
  return null;
}

function mapMatchState(m) {
  const st = String(m.status || m.matchStatus || m.state || "").trim().toUpperCase();
  const hScore = m.homeScore ?? m.score?.home ?? null;
  const aScore = m.awayScore ?? m.score?.away ?? null;
  if (["PST", "POSTPONED", "CANC", "CANCELLED", "SUSP", "SUSPENDED", "ABD"].includes(st)) {
    return { kind: "DISRUPTED", label: st === "PST" || st === "POSTPONED" ? "Postponed" : st.startsWith("CANC") ? "Cancelled" : "Suspended" };
  }
  if (m.isFinished || m.finished || ["FT", "AET", "PEN", "FINISHED", "ENDED", "3"].includes(st)) {
    const score = hScore !== null && aScore !== null ? `${hScore} - ${aScore}` : "FT";
    return { kind: "FINISHED", label: `${score} (${st === "AET" || st === "PEN" ? st : "FT"})` };
  }
  if (m.isLive || ["1H", "2H", "HT", "ET", "LIVE", "IN_PLAY"].includes(st)) {
    const min = m.minute || m.elapsed || "";
    const score = hScore !== null && aScore !== null ? `${hScore} - ${aScore}` : "0 - 0";
    return { kind: "LIVE", label: `LIVE ${min ? `${min}' ` : ""}${score}` };
  }
  return { kind: "SCHEDULED", label: m.kickoffTime || m.displayTime || "Today" };
}

function isLocalToday(ts, now = new Date()) {
  if (!ts) return true;
  const d = new Date(ts);
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

module.exports = { WINNING_LEAGUES, matchWinningLeague, mapMatchState, isLocalToday };
