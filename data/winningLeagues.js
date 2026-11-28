// Config-driven Winning Leagues (fixed 5 leagues)
const WINNING_LEAGUES = [
  {
    key: "england_league_one",
    name: "League One",
    country: "England",
    flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    order: 1,
    aliases: ["england league one", "english league one", "league one"]
  },
  {
    key: "denmark_first_division",
    name: "1st Division",
    country: "Denmark",
    flag: "🇩🇰",
    order: 2,
    aliases: ["denmark first division", "danish first division", "nordicbet liga", "1st division"]
  },
  {
    key: "iran_persian_gulf",
    name: "Persian Gulf Pro League",
    country: "Iran",
    flag: "🇮🇷",
    order: 3,
    aliases: ["persian gulf pro league", "iran persian gulf"]
  },
  {
    key: "afc_champions_league_two",
    name: "AFC Champions League Two",
    country: "International",
    flag: "🌏",
    order: 4,
    aliases: ["afc champions league two", "afc cup"]
  },
  {
    key: "argentina_primera_lpf",
    name: "Liga Profesional (LPF)",
    country: "Argentina",
    flag: "🇦🇷",
    order: 5,
    aliases: ["primera lpf", "liga profesional", "argentina primera"]
  }
];

function matchWinningLeague(leagueName = "", countryName = "") {
  const full = `${countryName} ${leagueName}`.toLowerCase();
  for (const lg of WINNING_LEAGUES) {
    if (lg.key === "england_league_one") {
      if (full.includes("england") && full.includes("league one")) return lg;
    } else if (lg.key === "denmark_first_division") {
      if (full.includes("denmark") && (full.includes("first division") || full.includes("1st division") || full.includes("nordicbet"))) return lg;
    } else if (lg.key === "iran_persian_gulf") {
      if (full.includes("iran") && full.includes("persian gulf")) return lg;
    } else if (lg.key === "afc_champions_league_two") {
      if (full.includes("afc champions league two")) return lg;
    } else if (lg.key === "argentina_primera_lpf") {
      if (full.includes("argentina") && (full.includes("primera lpf") || full.includes("liga profesional"))) return lg;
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
