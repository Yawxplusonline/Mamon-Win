const assert = require("assert");
const { WINNING_LEAGUES, matchWinningLeague, mapMatchState, isLocalToday } = require("../data/winningLeagues");

// 1. League config & matching (strictly 10 leagues)
assert.strictEqual(WINNING_LEAGUES.length, 10);
assert.strictEqual(matchWinningLeague("First Division", "Denmark")?.key, "denmark_first_division");
assert.strictEqual(matchWinningLeague("Persian Gulf Pro League", "Iran")?.key, "iran_persian_gulf");
assert.strictEqual(matchWinningLeague("AFC Champions League Two", "International")?.key, "afc_champions_league_two");
assert.strictEqual(matchWinningLeague("Liga Profesional", "Argentina")?.key, "argentina_primera_lpf");
assert.strictEqual(matchWinningLeague("Ghana Premier League", "Ghana")?.key, "ghana_premier_league");
assert.strictEqual(matchWinningLeague("African Cup Of Nations", "Africa")?.key, "africa_cup_of_nations");
assert.strictEqual(matchWinningLeague("CAF Confederation Cup", "Africa")?.key, "caf_confederation_cup");
assert.strictEqual(matchWinningLeague("Botola Pro", "Morocco")?.key, "morocco_league");
assert.strictEqual(matchWinningLeague("Premier Soccer League", "South Africa")?.key, "south_africa_league");
assert.strictEqual(matchWinningLeague("Premier League", "Ethiopia")?.key, "ethiopia_league");
assert.strictEqual(matchWinningLeague("Premier League", "Ethiopia")?.code, "ethiopia");
assert.strictEqual(matchWinningLeague("Africa Cup of Nations", "Africa")?.region, "Africa (CAF)");
assert.strictEqual(matchWinningLeague("CAF Confederation Cup", "Africa")?.level, "Continental Club Cup (2nd Tier)");
assert.strictEqual(matchWinningLeague("League One", "England"), null);
assert.strictEqual(matchWinningLeague("Premier League", "England"), null);

// 2. Status mapping
assert.strictEqual(mapMatchState({ status: "FT", homeScore: 2, awayScore: 1 }).kind, "FINISHED");
assert.strictEqual(mapMatchState({ status: "1H", minute: 34, homeScore: 1, awayScore: 0 }).kind, "LIVE");
assert.strictEqual(mapMatchState({ status: "PST" }).label, "Postponed");
assert.strictEqual(mapMatchState({ kickoffTime: "19:45" }).kind, "SCHEDULED");

// 3. Local date filtering
const now = new Date(2026, 10, 28, 12, 0, 0);
assert.strictEqual(isLocalToday(new Date(2026, 10, 28, 23, 59, 0).getTime(), now), true);
assert.strictEqual(isLocalToday(new Date(2026, 10, 29, 0, 1, 0).getTime(), now), false);

console.log("All winningLeagues tests passed!");
