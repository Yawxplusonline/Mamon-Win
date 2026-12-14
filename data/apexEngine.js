// APEX 21-ENGINE INTEL — Universal Quantitative Engine (Browser + Node.js)
// Implements Shin De-Vigging, O/U Inversion, 8x8 Dixon-Coles, Anti-Double-Counting Bayesian Alpha,
// 21-Engine Syndicate Audit, Unified Clean Value Shield, 8-Gate Probation Lock, Legs Slips, and Smart Cash.
(function (root) {
  "use strict";

  const HARD_EXCLUDED_REGEX = /\bsrl\b|simulated|esoccer|e-soccer|e-football|cyber|virtual|\bdfb[\s-]*pokal\b|\bncaa\b|\bnacca\b|\bwomen('s)?\b|\(w\)\b|\b-w\b|\bladies\b|\bfemenil\b|\bfeminina\b|\bfeminino\b|\bfemminile\b|\bfrauen\b|\bwsl\b|\bnwsl\b/i;

  const PUBLIC_GIANT_CLUBS = new Set([
    "real madrid", "barcelona", "manchester city", "man city", "arsenal", "liverpool",
    "bayern munich", "bayern munchen", "paris saint germain", "psg", "chelsea",
    "manchester united", "man utd", "inter milan", "internazionale", "ac milan",
    "juventus", "atletico madrid", "borussia dortmund", "tottenham", "napoli"
  ]);

  const FIERCE_DERBY_PAIRS = [
    ["real madrid", "barcelona"], ["real madrid", "atletico madrid"], ["barcelona", "espanyol"],
    ["sevilla", "real betis"], ["athletic bilbao", "real sociedad"], ["valencia", "levante"],
    ["manchester united", "liverpool"], ["manchester united", "manchester city"],
    ["arsenal", "tottenham"], ["arsenal", "chelsea"], ["chelsea", "tottenham"],
    ["liverpool", "everton"], ["newcastle", "sunderland"], ["aston villa", "birmingham"],
    ["west ham", "millwall"], ["celtic", "rangers"],
    ["ac milan", "inter"], ["roma", "lazio"], ["juventus", "torino"], ["juventus", "inter"],
    ["napoli", "roma"], ["genoa", "sampdoria"],
    ["bayern munich", "borussia dortmund"], ["schalke", "borussia dortmund"], ["hamburger", "st pauli"],
    ["psg", "marseille"], ["lyon", "saint etienne"],
    ["ajax", "feyenoord"], ["ajax", "psv"], ["benfica", "porto"], ["benfica", "sporting"], ["porto", "sporting"],
    ["galatasaray", "fenerbahce"], ["galatasaray", "besiktas"], ["fenerbahce", "besiktas"],
    ["olympiacos", "panathinaikos"], ["red star belgrade", "partizan"],
    ["boca juniors", "river plate"], ["independiente", "racing club"], ["san lorenzo", "huracan"],
    ["flamengo", "fluminense"], ["palmeiras", "corinthians"], ["gremio", "internacional"],
    ["al ahly", "zamalek"], ["raja casablanca", "wydad casablanca"], ["kaizer chiefs", "orlando pirates"],
    ["asante kotoko", "hearts of oak"], ["persepolis", "esteghlal"], ["fc copenhagen", "brondby"]
  ];

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function factorial(n) {
    let r = 1;
    for (let i = 2; i <= n; i++) r *= i;
    return r;
  }

  function normalizeClubTokens(name = "") {
    return String(name || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/ø/g, "o")
      .replace(/\b(kobenhavn|kopenhagen)\b/g, "copenhagen")
      .replace(/\bmunchen\b/g, "munich")
      .replace(/\b(fc|sc|ac|cf|cd|as|cr|ir|afc|fk|bk|sk|ik|if|nk|ca|ud|sd|rc|us|ss|sv|vfb|vfl|tsg|rb)\b/g, " ")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function isHardExcludedEvent(text = "") {
    return HARD_EXCLUDED_REGEX.test(String(text || ""));
  }

  function isPublicGiantClub(name = "") {
    const n = normalizeClubTokens(name);
    if (!n) return false;
    for (const g of PUBLIC_GIANT_CLUBS) {
      if (n === g || n.includes(g) || g.includes(n)) return true;
    }
    return false;
  }

  function isFierceDerby(homeName = "", awayName = "") {
    const h = normalizeClubTokens(homeName);
    const a = normalizeClubTokens(awayName);
    if (!h || !a) return false;
    for (const [t1, t2] of FIERCE_DERBY_PAIRS) {
      const m1 = h.includes(t1) || t1.includes(h);
      const m2 = a.includes(t2) || t2.includes(a);
      const r1 = h.includes(t2) || t2.includes(h);
      const r2 = a.includes(t1) || t1.includes(a);
      if ((m1 && m2) || (r1 && r2)) return true;
    }
    return false;
  }

  function isDenmarkFirstDiv(leagueName = "", countryName = "") {
    const full = `${countryName} ${leagueName}`.toLowerCase();
    return (
      full.includes("den.2") ||
      ((full.includes("denmark") || full.includes("danish")) &&
        (full.includes("first division") || full.includes("1st division") || full.includes("1. division") || full.includes("nordicbet")))
    );
  }

  // 2.1 Bookmaker Overround (%)
  function calcOverround(o1, ox, o2) {
    if (!o1 || !ox || !o2 || o1 <= 1 || ox <= 1 || o2 <= 1) return 108.0;
    return Math.round(((1 / o1) + (1 / ox) + (1 / o2)) * 10000) / 100;
  }

  // 2.2 Shin's Method De-Vigging (24-iteration bisection on z in [0, 0.45])
  function shinDeVig(o1, ox, o2) {
    const valid = o1 > 1.01 && ox > 1.01 && o2 > 1.01;
    if (!valid) {
      return { p1: 0.40, px: 0.28, p2: 0.32, z: 0, overround: 108.0 };
    }
    const q1 = 1 / o1;
    const qx = 1 / ox;
    const q2 = 1 / o2;
    const S = q1 + qx + q2;
    const overround = Math.round(S * 10000) / 100;

    if (S <= 1.0001) {
      return { p1: q1 / S, px: qx / S, p2: q2 / S, z: 0, overround };
    }

    const pForZ = (q, z) => {
      const disc = z * z + (4 * (1 - z) * q * q) / S;
      return (Math.sqrt(Math.max(0, disc)) - z) / (2 * (1 - z));
    };

    let lo = 0;
    let hi = 0.45;
    for (let iter = 0; iter < 24; iter++) {
      const mid = (lo + hi) / 2;
      const sum = pForZ(q1, mid) + pForZ(qx, mid) + pForZ(q2, mid);
      if (sum > 1) lo = mid;
      else hi = mid;
    }

    const z = (lo + hi) / 2;
    const raw1 = pForZ(q1, z);
    const rawx = pForZ(qx, z);
    const raw2 = pForZ(q2, z);
    const tot = raw1 + rawx + raw2 || 1;
    return {
      p1: raw1 / tot,
      px: rawx / tot,
      p2: raw2 / tot,
      z,
      overround
    };
  }

  // 2.3 Market-Implied Total Goals Inversion (18-iteration bisection on [0.6, 5.8])
  function invertTotalGoals(oOver, oUnder, line = 2.5) {
    if (!oOver || !oUnder || oOver <= 1.01 || oUnder <= 1.01) {
      return null;
    }
    const qOver = 1 / oOver;
    const qUnder = 1 / oUnder;
    const pOverTarget = qOver / (qOver + qUnder);
    const K = Math.floor(line);

    const probOver = (lam) => {
      let cdf = 0;
      const expLam = Math.exp(-lam);
      for (let g = 0; g <= K; g++) {
        cdf += (Math.pow(lam, g) * expLam) / factorial(g);
      }
      return 1 - cdf;
    };

    let lo = 0.6;
    let hi = 5.8;
    for (let iter = 0; iter < 18; iter++) {
      const mid = (lo + hi) / 2;
      if (probOver(mid) < pOverTarget) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  // 2.4 Dixon-Coles 8x8 Bivariate Poisson Score Matrix
  function dixonColesMatrix(lamH, lamA, rho = -0.06) {
    const grid = [];
    let Z = 0;
    const expH = Math.exp(-lamH);
    const expA = Math.exp(-lamA);

    for (let h = 0; h <= 7; h++) {
      const pH = (Math.pow(lamH, h) * expH) / factorial(h);
      for (let a = 0; a <= 7; a++) {
        const pA = (Math.pow(lamA, a) * expA) / factorial(a);
        let tau = 1;
        if (h === 0 && a === 0) tau = Math.max(0.01, 1 - lamH * lamA * rho);
        else if (h === 0 && a === 1) tau = Math.max(0.01, 1 + lamH * rho);
        else if (h === 1 && a === 0) tau = Math.max(0.01, 1 + lamA * rho);
        else if (h === 1 && a === 1) tau = Math.max(0.01, 1 - rho);
        const raw = pH * pA * tau;
        grid.push([h, a, raw]);
        Z += raw;
      }
    }

    const norm = Z || 1;
    let pHome = 0, pDraw = 0, pAway = 0, pO15 = 0, pO25 = 0, pBtts = 0;
    for (let i = 0; i < grid.length; i++) {
      const h = grid[i][0];
      const a = grid[i][1];
      const p = grid[i][2] / norm;
      if (h > a) pHome += p;
      else if (h === a) pDraw += p;
      else pAway += p;
      if (h + a >= 2) pO15 += p;
      if (h + a >= 3) pO25 += p;
      if (h >= 1 && a >= 1) pBtts += p;
    }

    return {
      pHome,
      pDraw,
      pAway,
      p1X: Math.min(0.985, pHome + pDraw),
      pX2: Math.min(0.985, pAway + pDraw),
      pO15,
      pO25,
      pBtts
    };
  }

  // Step 1: Market-Implied (lamH_mkt, lamA_mkt) 14-iteration Inversion
  function invertMarketLambdas(p1Mkt, pxMkt, p2Mkt, lambdaTotalMkt = 2.65, rho = -0.06) {
    let T = clamp(lambdaTotalMkt || 2.65, 1.25, 4.20);
    let s = clamp(0.5 + 0.65 * (p1Mkt - p2Mkt), 0.15, 0.85);
    let lamH = Math.max(0.22, T * s);
    let lamA = Math.max(0.22, T * (1 - s));

    for (let iter = 0; iter < 14; iter++) {
      lamH = Math.max(0.22, T * s);
      lamA = Math.max(0.22, T * (1 - s));
      const m = dixonColesMatrix(lamH, lamA, rho);
      T = clamp(T - 3.6 * (pxMkt - m.pDraw), 1.25, 4.20);
      s = clamp(s + 0.32 * ((p1Mkt - p2Mkt) - (m.pHome - m.pAway)), 0.12, 0.88);
    }

    lamH = Math.max(0.22, T * s);
    lamA = Math.max(0.22, T * (1 - s));
    return { lamHMkt: lamH, lamAMkt: lamA, lambdaTotalMkt: T };
  }

  // Step 2: Conservative Anti-Double-Counting Bayesian Alpha & Structural Penalties
  function applyBayesianAlphaAndPenalties(lamHMkt, lamAMkt, ctx = {}) {
    const isCup = ctx.isCup === true;
    const netCap = isCup ? 0.03 : 0.055;
    let alphaH = 1.0;
    let alphaA = 1.0;

    if (ctx.hasStandingsGfGa && Number.isFinite(ctx.gfH) && Number.isFinite(ctx.gaH) && Number.isFinite(ctx.gfA) && Number.isFinite(ctx.gaA)) {
      const deltaNet = clamp((((ctx.gfH - ctx.gaH) - (ctx.gfA - ctx.gaA)) - (lamHMkt - lamAMkt)) * 0.04, -netCap, netCap);
      alphaH += deltaNet;
      alphaA -= deltaNet;
    }

    let alphaTot = 1.0;
    const lamMktTotal = ctx.lambdaTotalMkt || (lamHMkt + lamAMkt);
    if (ctx.hasStandingsGfGa && Number.isFinite(ctx.gfH) && Number.isFinite(ctx.gaH) && Number.isFinite(ctx.gfA) && Number.isFinite(ctx.gaA)) {
      const tObs = (ctx.gfH + ctx.gaA + ctx.gfA + ctx.gaH) / 2;
      alphaTot = 1 + clamp(((tObs - lamMktTotal) / Math.max(1.6, lamMktTotal)) * 0.28, -0.075, 0.075);
    }

    if (Number.isFinite(ctx.ppgH5) && Number.isFinite(ctx.ppgH) && Number.isFinite(ctx.ppgA5) && Number.isFinite(ctx.ppgA)) {
      const deltaMom = clamp(((ctx.ppgH5 - ctx.ppgH) - (ctx.ppgA5 - ctx.ppgA)) * 0.035, -0.04, 0.04);
      alphaH += deltaMom;
      alphaA -= deltaMom;
    }

    alphaH = clamp(alphaH, 0.88, 1.12);
    alphaA = clamp(alphaA, 0.88, 1.12);

    let lamH = lamHMkt * alphaH * alphaTot;
    let lamA = lamAMkt * alphaA * alphaTot;

    // Structural Penalty Multipliers (applied sequentially)
    if (ctx.h2hBogeySide === "HOME") {
      lamH *= 0.91;
      lamA *= 1.09;
    } else if (ctx.h2hBogeySide === "AWAY") {
      lamA *= 0.91;
      lamH *= 1.09;
    }

    if (Number.isFinite(ctx.restHoursH) && ctx.restHoursH < 64) {
      lamH *= 0.92;
      lamA *= 1.06;
    }
    if (Number.isFinite(ctx.restHoursA) && ctx.restHoursA < 64) {
      lamA *= 0.92;
      lamH *= 1.06;
    }

    if (Number.isFinite(ctx.awayTravelKm) && ctx.awayTravelKm > 1500) {
      lamA *= 0.94;
      lamH *= 1.04;
    }

    if (isCup) {
      const meanGoal = (lamH + lamA) / 2 || 1.3;
      lamH = lamH * 0.94 + meanGoal * 0.06;
      lamA = lamA * 0.94 + meanGoal * 0.06;
    }

    lamH = clamp(lamH, 0.24, 3.60);
    lamA = clamp(lamA, 0.22, 3.40);
    return { lamH, lamA, alphaH, alphaA, alphaTot };
  }

  // 2.5 EV, Quarter-Kelly, Shannon Entropy, Half-Split & Interval Models
  function calcEvPct(pModel, bookOdd) {
    if (!Number.isFinite(pModel) || !Number.isFinite(bookOdd) || bookOdd <= 1) return -100;
    return Math.round(((pModel * bookOdd) - 1) * 1000) / 10;
  }

  function calcQuarterKelly(pModel, bookOdd, floorOdd = 1.06, capPct = 3.0) {
    if (!Number.isFinite(pModel) || !Number.isFinite(bookOdd) || bookOdd < floorOdd) return 0;
    const b = bookOdd - 1;
    const q = 1 - pModel;
    const fStar = (b * pModel - q) / b;
    if (!Number.isFinite(fStar) || fStar <= 0) return 0;
    return Math.round(clamp(0.25 * fStar * 100, 0.25, capPct) * 100) / 100;
  }

  function calcShannonEntropy(p1, px, p2) {
    const probs = [p1, px, p2].map((p) => clamp(p || 0.0001, 0.0001, 0.9999));
    let H = 0;
    for (const p of probs) {
      H -= p * Math.log2(p);
    }
    return Math.round(((H / Math.log2(3)) * 100) * 10) / 10;
  }

  function calcHalfSplitAndIntervals(lamH, lamA, anchorTier = "NORMAL") {
    const totalLambda = (lamH || 1.3) + (lamA || 1.2);
    const s1H = anchorTier === "CORE_100" ? 0.365 : anchorTier === "ANCHOR" ? 0.385 : 0.43;
    const lam1H = totalLambda * s1H;
    const lam2H = totalLambda * (1 - s1H);
    const p2hOver05 = 1 - Math.exp(-lam2H);
    const p5mUnder05 = Math.exp(-totalLambda * (5 / 90) * 0.78);
    const p10mDraw = Math.min(0.96, Math.exp(-totalLambda * (10 / 90) * 0.82) + 0.005);
    return {
      lam1H: Math.round(lam1H * 100) / 100,
      lam2H: Math.round(lam2H * 100) / 100,
      p2hOver05: Math.round(p2hOver05 * 1000) / 10,
      p5mUnder05: Math.round(p5mUnder05 * 1000) / 10,
      p10mDraw: Math.round(p10mDraw * 1000) / 10
    };
  }

  function calcClvPct(openOdd, closeOdd) {
    if (!openOdd || !closeOdd || closeOdd <= 1) return 0;
    return Math.round(((openOdd / closeOdd) - 1) * 1000) / 10;
  }

  function calcBrierScore(settledItems = []) {
    const valid = settledItems.filter((x) => (x.result === "WON" || x.result === "LOST") && Number.isFinite(Number(x.modelProb)));
    if (valid.length === 0) return null;
    const sum = valid.reduce((acc, x) => {
      const y = x.result === "WON" ? 1 : 0;
      const p = Number(x.modelProb);
      return acc + Math.pow(p - y, 2);
    }, 0);
    return Math.round((sum / valid.length) * 10000) / 10000;
  }

  // Section 8: Priority Market Selection Logic
  function selectPriorityMarket({ isDen2, matrix, o1, o2, o1x, ox2, o15, ev1X, evX2, homeVerified, awayVerified, awayInProbation }) {
    if (isDen2 && o15 && o15 >= 1.06) {
      return {
        marketCode: "O1.5",
        side: "GOALS",
        tipLabel: "Over 1.5 Goals (Denmark 1st Div Priority)",
        shortLabel: `O1.5 @ ${o15.toFixed(2)}`,
        effectiveOdd: o15,
        pModelRaw: matrix.pO15
      };
    }

    const bothVerified = Boolean(homeVerified && awayVerified);
    let pickCode = "1X";

    if (!bothVerified && (!awayInProbation || matrix.pX2 >= 0.82)) {
      const trig1 = matrix.pX2 >= 0.72 && matrix.pX2 > matrix.p1X + 0.06;
      const trig2 = awayVerified && !homeVerified && Number.isFinite(o2) && Number.isFinite(o1) && o2 < o1 && matrix.pX2 >= 0.70;
      const trig3 = evX2 > ev1X + 5.0 && matrix.pX2 >= 0.70;
      if (trig1 || trig2 || trig3) {
        pickCode = "X2";
      }
    }

    if (pickCode === "X2" && ox2 && ox2 >= 1.02) {
      return {
        marketCode: "X2",
        side: "AWAY",
        tipLabel: "X2 Double Chance (Away or Draw)",
        shortLabel: `X2 @ ${ox2.toFixed(2)}`,
        effectiveOdd: ox2,
        pModelRaw: matrix.pX2
      };
    }

    const odd1x = o1x || 1.25;
    return {
      marketCode: "1X",
      side: "HOME",
      tipLabel: "1X Double Chance (Home or Draw)",
      shortLabel: `1X @ ${odd1x.toFixed(2)}`,
      effectiveOdd: odd1x,
      pModelRaw: matrix.p1X
    };
  }

  // Section 3: 21-Engine Syndicate Consensus Audit
  function audit21Engines(ctx) {
    const engines = [];
    const add = (id, name, scope, status, reason) => engines.push({ id, name, scope, status, reason });

    const backedLam = ctx.pickSide === "AWAY" ? ctx.lamA : ctx.lamH;
    const oppLam = ctx.pickSide === "AWAY" ? ctx.lamH : ctx.lamA;

    // E1
    if (!ctx.hasStandingsOrForm) add("E1", "Form & xG Superiority", "TEAM", "NEUTRAL", "Standings/form missing");
    else if (backedLam < oppLam - 0.15) add("E1", "Form & xG Superiority", "TEAM", "FAIL", `Backed λ ${backedLam.toFixed(2)} < Opp λ ${oppLam.toFixed(2)} - 0.15`);
    else add("E1", "Form & xG Superiority", "TEAM", "PASS", `Backed λ ${backedLam.toFixed(2)} vs Opp λ ${oppLam.toFixed(2)}`);

    // E2
    if (ctx.context === "CUP_VARIANCE") add("E2", "Competition Context", "MATCH", "FAIL", "Cup knockout variance");
    else add("E2", "Competition Context", "MATCH", "PASS", "Standard competition format");

    // E3
    if (ctx.context === "FATIGUE" || (ctx.missingSpinePlayers >= 2) || ctx.rssInjuryFlag) add("E3", "Spine Injuries & News", "TEAM", "FAIL", "Fatigue or spine injuries");
    else if (ctx.lineupsConfirmed || ctx.spineChecked) add("E3", "Spine Injuries & News", "TEAM", "PASS", "Spine availability clean");
    else add("E3", "Spine Injuries & News", "TEAM", "NEUTRAL", "Spine/lineup telemetry pending");

    // E4
    if (ctx.rainMm >= 4 || ctx.windKmh >= 35 || ctx.altitudeM >= 2000 || ctx.tacticalProfileFail) add("E4", "Tactical & Weather Fit", "TEAM", "FAIL", "Extreme weather/altitude or tactical mismatch");
    else add("E4", "Tactical & Weather Fit", "TEAM", "PASS", "Tactical & pitch conditions normal");

    // E5
    if (ctx.overround > 108.5 || ctx.steamPct < -2.5 || ctx.evPct < 0 || (ctx.isCrashedBottom && ctx.evPct < 1.5)) {
      add("E5", "Odds Juice, RLM & Steam", "MATCH", "FAIL", `Juice ${ctx.overround}% / Steam ${ctx.steamPct}% / EV ${ctx.evPct}%`);
    } else {
      add("E5", "Odds Juice, RLM & Steam", "MATCH", "PASS", `Juice ${ctx.overround}% & +${ctx.evPct}% EV clean`);
    }

    // E6
    if (ctx.slowStartLeague && ctx.earlyGoalRate >= 12) add("E6", "Early-Goal Discipline", "MATCH", "FAIL", "Early-goal volatility");
    else add("E6", "Early-Goal Discipline", "MATCH", "PASS", "Opening phase discipline clean");

    // E7
    if (ctx.isDerby || (ctx.refFoulsPerGame >= 30 || ctx.refCardsPerGame >= 6.0)) add("E7", "Derby & Referee Volatility", "MATCH", "FAIL", ctx.isDerby ? "Fierce Local Derby" : "High-card/foul referee");
    else if (ctx.hasRefData) add("E7", "Derby & Referee Volatility", "MATCH", "PASS", "Non-derby & calm referee");
    else add("E7", "Derby & Referee Volatility", "MATCH", "NEUTRAL", "Non-derby · referee stats pending");

    // E8
    if (ctx.rssTurmoilFlag) add("E8", "Off-Pitch Turmoil (RSS)", "TEAM", "FAIL", "Verified off-pitch turmoil");
    else if (ctx.rssChecked) add("E8", "Off-Pitch Turmoil (RSS)", "TEAM", "PASS", "RSS feed clean");
    else add("E8", "Off-Pitch Turmoil (RSS)", "TEAM", "NEUTRAL", "RSS feed pending");

    // E9
    if (ctx.effectiveOdd < 1.16 || ctx.context === "TRAP" || ctx.evPct < 0) add("E9", "Floor & Trap Audit", "MATCH", "FAIL", `Odd ${ctx.effectiveOdd} / EV ${ctx.evPct}%`);
    else add("E9", "Floor & Trap Audit", "MATCH", "PASS", `Odd ${ctx.effectiveOdd} clears 1.16 floor`);

    // E10
    if (ctx.kellyStakePct <= 0) add("E10", "Quarter-Kelly Viability", "MATCH", "FAIL", "Non-positive Kelly stake");
    else add("E10", "Quarter-Kelly Viability", "MATCH", "PASS", `Quarter-Kelly ${ctx.kellyStakePct}%`);

    // E11
    if (!ctx.hasSetPieceData) add("E11", "Set-Piece Advantage", "TEAM", "NEUTRAL", "Set-piece xG pending");
    else if (ctx.backedSetPieceXg + 0.12 < ctx.oppSetPieceXg) add("E11", "Set-Piece Advantage", "TEAM", "FAIL", "Set-piece xG deficit");
    else add("E11", "Set-Piece Advantage", "TEAM", "PASS", "Set-piece balance favorable");

    // E12
    if (!ctx.hasBenchData) add("E12", "Bench Depth (60'+ Subs)", "TEAM", "NEUTRAL", "Bench score pending");
    else if (ctx.backedBenchScore + 0.8 < ctx.oppBenchScore) add("E12", "Bench Depth (60'+ Subs)", "TEAM", "FAIL", "Bench depth deficit");
    else add("E12", "Bench Depth (60'+ Subs)", "TEAM", "PASS", "Bench depth adequate");

    // E13
    const backedRest = ctx.pickSide === "AWAY" ? ctx.restHoursA : ctx.restHoursH;
    const badTurnaround = Number.isFinite(backedRest) && (backedRest < 64 || (backedRest < 96 && (ctx.isDerby || ctx.effectiveOdd < 1.25)));
    if (badTurnaround || (ctx.pickSide === "AWAY" && ctx.awayTravelKm > 2000)) {
      add("E13", "Rest & Travel Fatigue", "TEAM", "FAIL", "Short rest or >2000km travel");
    } else if (Number.isFinite(backedRest) || Number.isFinite(ctx.awayTravelKm)) {
      add("E13", "Rest & Travel Fatigue", "TEAM", "PASS", "Rest & travel schedule clean");
    } else {
      add("E13", "Rest & Travel Fatigue", "TEAM", "NEUTRAL", "Rest hours pending");
    }

    // E14
    if (!ctx.hasPinnacle) add("E14", "Pinnacle Sharp Benchmark", "MATCH", "NEUTRAL", "Pinnacle line unavailable");
    else if (ctx.sharpEdgePct < 0) add("E14", "Pinnacle Sharp Benchmark", "MATCH", "FAIL", `Trails Pinnacle by ${ctx.sharpEdgePct}%`);
    else add("E14", "Pinnacle Sharp Benchmark", "MATCH", "PASS", `Beats Pinnacle (+${ctx.sharpEdgePct}%)`);

    // E15
    if (ctx.lineupsConfirmed) add("E15", "45-60m Starting XI Gate", "MATCH", "PASS", "11v11 lineups confirmed");
    else add("E15", "45-60m Starting XI Gate", "MATCH", "NEUTRAL", "Awaiting 45-60m lineups");

    // E16
    if (ctx.entropyPct >= 98.5) add("E16", "Shannon Entropy", "MATCH", "FAIL", `3-way coin flip (${ctx.entropyPct}%)`);
    else add("E16", "Shannon Entropy", "MATCH", "PASS", `Entropy ${ctx.entropyPct}% < 98.5%`);

    // E17
    if (ctx.rainMm >= 8 || ctx.windKmh >= 45 || ctx.altitudeM >= 2000) add("E17", "Stadium & Altitude", "MATCH", "FAIL", "Severe venue conditions");
    else if (ctx.hasWeather) add("E17", "Stadium & Altitude", "MATCH", "PASS", "Venue & weather favorable");
    else add("E17", "Stadium & Altitude", "MATCH", "NEUTRAL", "Venue weather pending");

    // E18
    if (ctx.marketCode === "1X" && Number.isFinite(ctx.homeUnbeatenRatePct)) {
      if (ctx.homeUnbeatenRatePct < 60) add("E18", "Home Fortress", "TEAM", "FAIL", `Home unbeaten ${ctx.homeUnbeatenRatePct}% < 60%`);
      else add("E18", "Home Fortress", "TEAM", "PASS", `Home unbeaten ${ctx.homeUnbeatenRatePct}%`);
    } else {
      add("E18", "Home Fortress", "TEAM", "NEUTRAL", "Home unbeaten split pending");
    }

    // E19
    if (!ctx.hasRealOdds || ctx.overround > 110) add("E19", "Bookmaker Juice Limit", "MATCH", "FAIL", !ctx.hasRealOdds ? "Missing live odds" : `Overround ${ctx.overround}% > 110%`);
    else add("E19", "Bookmaker Juice Limit", "MATCH", "PASS", `Juice ${ctx.overround}% <= 110%`);

    // E20
    if (ctx.h2hBogeyAgainstBacked || ctx.backedLast5Losses >= 3) add("E20", "H2H Bogey & Last-5 Form", "TEAM", "FAIL", ctx.h2hBogeyAgainstBacked ? "H2H bogey matchup" : `${ctx.backedLast5Losses} losses in last 5`);
    else if (ctx.hasH2hOrForm5) add("E20", "H2H Bogey & Last-5 Form", "TEAM", "PASS", "H2H & Last-5 form clean");
    else add("E20", "H2H Bogey & Last-5 Form", "TEAM", "NEUTRAL", "H2H/Last-5 pending");

    // E21
    const asymFail = !ctx.hasRealOdds || (ctx.effectiveOdd < 1.30 && ctx.pModel < (1 / ctx.effectiveOdd) + 0.015);
    if (asymFail) add("E21", "Asymmetric Risk & Real Odds", "MATCH", "FAIL", "Insufficient cushion for <1.30 odd");
    else add("E21", "Asymmetric Risk & Real Odds", "MATCH", "PASS", "Asymmetric edge verified");

    const passCount = engines.filter((e) => e.status === "PASS").length;
    const failCount = engines.filter((e) => e.status === "FAIL").length;
    const neutralCount = engines.filter((e) => e.status === "NEUTRAL").length;
    const teamFails = engines.filter((e) => e.scope === "TEAM" && e.status === "FAIL");
    const matchFails = engines.filter((e) => e.scope === "MATCH" && e.status === "FAIL");

    return { engines, passCount, failCount, neutralCount, teamFails, matchFails };
  }

  // Section 5: Silent 8-Gate Deep Lost-Game Probation Lock
  function evaluateProbationLock(ctx, audit) {
    if (!ctx.inProbation) return { inProbation: false, passed: true, gatesPassed: 8, reason: "" };

    const backedLam = ctx.pickSide === "AWAY" ? ctx.lamA : ctx.lamH;
    const oppLam = ctx.pickSide === "AWAY" ? ctx.lamH : ctx.lamA;
    const g1 = audit.teamFails.length === 0;
    const g2 = audit.passCount >= 19 && audit.failCount === 0;
    const g3 = ctx.steamPct >= 0 && ctx.overround <= 106.5 && !ctx.isCrashedBottom;
    const g4 = Boolean(ctx.lineupsConfirmed) && ctx.evPct >= 5.0;
    const g5 = ctx.marketCode === "X2" ? ctx.pModel >= 0.82 : ctx.pModel >= 0.78;
    const g6 = (backedLam - oppLam) >= 0.45 && oppLam <= 1.15;
    const g7 = ctx.context !== "CUP_VARIANCE" && ctx.context !== "TRAP" && (!Number.isFinite(ctx.backedRestHours) || ctx.backedRestHours >= 72) && (!Number.isFinite(ctx.awayTravelKm) || ctx.awayTravelKm <= 1500);
    const g8 = !(ctx.marketCode === "X2" && ctx.effectiveOdd > 1.40);

    const gates = [g1, g2, g3, g4, g5, g6, g7, g8];
    const gatesPassed = gates.filter(Boolean).length;
    const passed = gatesPassed === 8;
    return {
      inProbation: true,
      passed,
      gatesPassed,
      reason: passed ? "" : `Silent 8-Gate Probation Lock (${gatesPassed}/8 gates cleared)`
    };
  }

  // Section 4: Unified Clean Value Shield (Single Source of Truth)
  function evaluateCleanValueShield(ctx, audit, probation) {
    const reasons = [];

    // Pillar 1: Double-Chance Protection (1X or X2; Denmark O1.5 also allowed)
    const p1 = ctx.marketCode === "1X" || ctx.marketCode === "X2" || (ctx.isDen2 && ctx.marketCode === "O1.5");
    if (!p1) reasons.push("Not 1X/X2 (or Denmark O1.5)");

    // Pillar 2: Exact Live Bookmaker Price >= 1.06
    const p2 = ctx.hasRealOdds !== false && ctx.isFootballComExact === true && ctx.effectiveOdd >= 1.06;
    if (!p2) reasons.push("Requires exact live Football.com odd >= 1.06");

    // Pillar 3: Zero-Noise Anti-Loss Shields
    const restOk = !Number.isFinite(ctx.backedRestHours) || ctx.backedRestHours >= 96;
    const rlmOk = ctx.marketCode === "X2" ? ctx.steamPct >= -1.0 : ctx.steamPct >= -2.5;
    const p3 =
      !ctx.isDerby &&
      ctx.context !== "FATIGUE" &&
      restOk &&
      !ctx.h2hBogeyAgainstBacked &&
      ctx.backedLast5Losses < 2 &&
      ctx.context !== "CUP_VARIANCE" &&
      ctx.context !== "TRAP" &&
      !ctx.isCrashedBottom &&
      ctx.overround <= 108.5 &&
      rlmOk &&
      audit.teamFails.length === 0 &&
      probation.passed;

    if (ctx.isDerby) reasons.push("Fierce Local Derby blocked");
    if (ctx.context === "FATIGUE" || !restOk) reasons.push("Rest <96h / fatigue risk");
    if (ctx.h2hBogeyAgainstBacked) reasons.push("H2H bogey opponent");
    if (ctx.backedLast5Losses >= 2) reasons.push(">=2 losses in last 5");
    if (ctx.context === "CUP_VARIANCE" || ctx.context === "TRAP") reasons.push(`${ctx.context} context blocked`);
    if (ctx.isCrashedBottom) reasons.push("Crashed bottom drop >=12%");
    if (ctx.overround > 108.5) reasons.push(`High juice ${ctx.overround}% > 108.5%`);
    if (!rlmOk) reasons.push(`Negative RLM steam ${ctx.steamPct}%`);
    if (audit.teamFails.length > 0) reasons.push(`${audit.teamFails.length} TEAM engine fail(s)`);
    if (!probation.passed) reasons.push(probation.reason);

    // Pillar 4: Strong Probability & Strictly Positive EV
    const probFloor = ctx.effectiveOdd < 1.16 ? 0.86 : 0.74;
    const p4 = ctx.pModel >= probFloor && ctx.evPct > 0;
    if (ctx.pModel < probFloor) reasons.push(`Prob ${(ctx.pModel * 100).toFixed(1)}% < ${(probFloor * 100)}% floor`);
    if (ctx.evPct <= 0) reasons.push(`EV ${ctx.evPct}% <= 0%`);

    // Pillar 5: Clean Value Tier Confirmation
    const p5 = ctx.tier !== "MARKET ALERT" || ctx.trapVerdict === "CLEAN VALUE" || (ctx.effectiveOdd >= 1.06 && ctx.effectiveOdd < 1.16 && ctx.pModel >= 0.86 && ctx.evPct > 0);
    if (!p5) reasons.push("Market Alert / Trap not cleared");

    const passed = p1 && p2 && p3 && p4 && p5;
    return {
      passed,
      reasons,
      primaryReason: reasons[0] || ""
    };
  }

  // Section 7: Smart Cash — 4-Signal Syndicate Steam Forensics
  function evaluateSmartCashSteam(ctx, shieldPassed) {
    const openOdd = Number(ctx.openPickOdd || ctx.effectiveOdd || 0);
    const liveOdd = Number(ctx.effectiveOdd || 0);
    const dTot = openOdd > 1.01 && liveOdd > 1.01 ? ((openOdd - liveOdd) / openOdd) * 100 : 0;
    const d20m = Number(ctx.drop20mPct || 0);
    const d5m = Number(ctx.drop5mPct || 0);
    const dEff = Math.max(dTot, d20m);
    const bottomCap = (ctx.marketCode === "1X" || ctx.marketCode === "X2") ? 12.0 : 20.0;
    const isCrashedBottom = dTot >= bottomCap;

    const s1 = dEff >= 3.0 && !isCrashedBottom;
    const s2 = !isPublicGiantClub(ctx.homeName) && !isPublicGiantClub(ctx.awayName);
    const mins = Number(ctx.minutesToKickoff);
    const s3 = Number.isFinite(mins) && (mins >= 300 || (mins >= 45 && mins <= 105));
    const marketLockedDetected = d5m >= 5.0;
    const s4 = marketLockedDetected && dEff >= 3.0 && !isCrashedBottom;

    const signalCount = [s1, s2, s3, s4].filter(Boolean).length;
    const triggered = Boolean(shieldPassed && signalCount === 4);

    return {
      triggered,
      signalCount,
      signals: { speed3pct20m: s1, leagueLiquidityNonGiant: s2, preKoTimingWindow: s3, lockJump5pct5m: s4 },
      dTotPct: Math.round(dTot * 10) / 10,
      d20mPct: Math.round(d20m * 10) / 10,
      dEffPct: Math.round(dEff * 10) / 10,
      d5mPct: Math.round(d5m * 10) / 10,
      isCrashedBottom,
      marketLockedDetected
    };
  }

  // Master Match Evaluator
  function evaluateMatchApex(match = {}, context = {}) {
    const hName = match.homeTeamName || match.homeName || "";
    const aName = match.awayTeamName || match.awayName || "";
    const lgName = match.league || match.leagueName || "";
    const country = match.country || match.leagueCountry || "";
    const odds = match.bestOdds || match.odds || {};

    const o1 = Number(odds.home || odds.o1 || 0);
    const ox = Number(odds.draw || odds.ox || 0);
    const o2 = Number(odds.away || odds.o2 || 0);
    const o1x = Number(odds.dc1X || odds.o1x || (o1 > 1.02 && ox > 1.02 ? 1 / (1 / o1 + 1 / ox) : 0));
    const ox2 = Number(odds.dcX2 || odds.ox2 || (o2 > 1.02 && ox > 1.02 ? 1 / (1 / o2 + 1 / ox) : 0));
    const o15 = Number(odds.over15 || odds.o15 || 0);
    const o25 = Number(odds.over25 || 0);
    const u25 = Number(odds.under25 || 0);

    const hasRealOdds = Boolean(o1 > 1.01 && ox > 1.01 && o2 > 1.01);
    const isFootballComExact = Boolean(
      match.isFootballComExact ||
      (match.footballCom && (match.footballCom.odds?.dc1X || match.footballCom.odds?.dcX2))
    );

    const shin = shinDeVig(o1, ox, o2);
    const invertedTot = invertTotalGoals(o25, u25, 2.5);
    const leagueAvgGoals = context.leagueAvgGoals || 1.32;
    const lambdaTotalMkt = invertedTot || (leagueAvgGoals * 2);

    const isDen2 = isDenmarkFirstDiv(lgName, country);
    const rho = isDen2 ? -0.045 : -0.06;
    const inv = invertMarketLambdas(shin.p1, shin.px, shin.p2, lambdaTotalMkt, rho);

    const hs = match.homeStats || context.homeStats || {};
    const as = match.awayStats || context.awayStats || {};
    const gfH = Number(hs.gfAvg);
    const gaH = Number(hs.gaAvg);
    const gfA = Number(as.gfAvg);
    const gaA = Number(as.gaAvg);
    const hasStandingsGfGa = Number.isFinite(gfH) && Number.isFinite(gaH) && Number.isFinite(gfA) && Number.isFinite(gaA);

    const isCup = /\b(cup|champions|confed|afcon|nations|trophy|qualif)\b/i.test(lgName);
    const isDerby = isFierceDerby(hName, aName);

    const bayes = applyBayesianAlphaAndPenalties(inv.lamHMkt, inv.lamAMkt, {
      isCup,
      lambdaTotalMkt: inv.lambdaTotalMkt,
      hasStandingsGfGa,
      gfH, gaH, gfA, gaA,
      ppgH: Number(hs.ppg), ppgH5: Number(hs.ppg5),
      ppgA: Number(as.ppg), ppgA5: Number(as.ppg5),
      h2hBogeySide: context.h2hBogeySide || null,
      restHoursH: context.restHoursH,
      restHoursA: context.restHoursA,
      awayTravelKm: context.awayTravelKm
    });

    const matrix = dixonColesMatrix(bayes.lamH, bayes.lamA, rho);
    const ev1X = calcEvPct(matrix.p1X, o1x || 1.25);
    const evX2 = calcEvPct(matrix.pX2, ox2 || 1.25);

    const probationSet = context.probationSet instanceof Set ? context.probationSet : new Set();
    const hKey = normalizeClubTokens(hName);
    const aKey = normalizeClubTokens(aName);

    const priority = selectPriorityMarket({
      isDen2,
      matrix,
      o1, o2, o1x, ox2, o15,
      ev1X, evX2,
      homeVerified: Number(hs.ppg || 0) >= 1.55,
      awayVerified: Number(as.ppg || 0) >= 1.55,
      awayInProbation: probationSet.has(aKey)
    });

    // Post-Matrix Volatility Haircuts on 1X/X2 probability
    let pModel = priority.pModelRaw;
    const backedRestHours = priority.side === "AWAY" ? context.restHoursA : context.restHoursH;
    if (priority.marketCode === "1X" || priority.marketCode === "X2") {
      if (isDerby) pModel = Math.max(0.40, pModel - 0.035);
      if (Number.isFinite(backedRestHours) && backedRestHours < 96 && (isDerby || priority.effectiveOdd < 1.25)) {
        pModel = Math.max(0.40, pModel - 0.025);
      }
    }

    const evPct = calcEvPct(pModel, priority.effectiveOdd);
    const fairOdd = Math.round((1 / Math.max(0.01, pModel)) * 100) / 100;
    const kellyStakePct = calcQuarterKelly(pModel, priority.effectiveOdd, 1.06, 3.0);
    const entropyPct = calcShannonEntropy(shin.p1, shin.px, shin.p2);
    const intervals = calcHalfSplitAndIntervals(bayes.lamH, bayes.lamA);

    const lm = match.lineMovement || {};
    const openPickOdd = priority.marketCode === "X2"
      ? Number(lm.openOx2 || match.openOx2 || priority.effectiveOdd)
      : Number(lm.openO1x || match.openO1x || priority.effectiveOdd);
    const steamPct = openPickOdd > 1.01
      ? Math.round(((openPickOdd - priority.effectiveOdd) / openPickOdd) * 1000) / 10
      : 0;
    const isCrashedBottom = (priority.marketCode === "1X" || priority.marketCode === "X2") && steamPct >= 12.0;

    const backedLosses5 = priority.side === "AWAY"
      ? String(as.form || "").slice(-5).split("L").length - 1
      : String(hs.form || "").slice(-5).split("L").length - 1;
    const inProbation = priority.side === "AWAY" ? probationSet.has(aKey) : priority.side === "HOME" ? probationSet.has(hKey) : false;

    const auditCtx = {
      pickSide: priority.side,
      marketCode: priority.marketCode,
      lamH: bayes.lamH,
      lamA: bayes.lamA,
      hasStandingsOrForm: hasStandingsGfGa || Number.isFinite(Number(hs.ppg)),
      context: isCup ? "CUP_VARIANCE" : (evPct < -3.0 ? "TRAP" : "NORMAL"),
      missingSpinePlayers: 0,
      rssInjuryFlag: false,
      spineChecked: false,
      lineupsConfirmed: Boolean(context.lineupsConfirmed),
      rainMm: Number(match.weather?.rainMm || 0),
      windKmh: Number(match.weather?.windKmh || 0),
      altitudeM: Number(match.weather?.altitudeM || 0),
      hasWeather: Boolean(match.weather?.ok),
      overround: shin.overround,
      steamPct,
      evPct,
      isCrashedBottom,
      isDerby,
      refFoulsPerGame: Number(match.fmIntel?.referee?.foulsPerGame || 0),
      refCardsPerGame: Number(match.fmIntel?.referee?.cardsPerGame || 0),
      hasRefData: Boolean(match.fmIntel?.referee),
      rssChecked: false,
      rssTurmoilFlag: false,
      effectiveOdd: priority.effectiveOdd,
      kellyStakePct,
      hasSetPieceData: false,
      hasBenchData: false,
      restHoursH: context.restHoursH,
      restHoursA: context.restHoursA,
      backedRestHours,
      awayTravelKm: context.awayTravelKm,
      hasPinnacle: false,
      sharpEdgePct: 0,
      entropyPct,
      homeUnbeatenRatePct: Number.isFinite(Number(hs.homeUnbeatenPct)) ? Number(hs.homeUnbeatenPct) : null,
      hasRealOdds,
      pModel,
      h2hBogeyAgainstBacked: context.h2hBogeySide === priority.side,
      backedLast5Losses: backedLosses5,
      hasH2hOrForm5: Boolean(hs.form || as.form || context.hasH2h),
      inProbation
    };

    const audit = audit21Engines(auditCtx);
    const probation = evaluateProbationLock(auditCtx, audit);

    const tier = evPct >= 4.0 && audit.failCount === 0 ? "CLEAN VALUE" : evPct > 0 ? "VALUE" : "MARKET ALERT";
    const shield = evaluateCleanValueShield({
      ...auditCtx,
      isDen2,
      isFootballComExact,
      tier,
      trapVerdict: evPct >= 2.0 && audit.teamFails.length === 0 ? "CLEAN VALUE" : tier
    }, audit, probation);

    const smartCash = evaluateSmartCashSteam({
      homeName: hName,
      awayName: aName,
      marketCode: priority.marketCode,
      openPickOdd,
      effectiveOdd: priority.effectiveOdd,
      drop20mPct: Number(lm.drop20mPct || 0),
      drop5mPct: Number(lm.drop5mPct || 0),
      minutesToKickoff: context.minutesToKickoff
    }, shield.passed);

    const isDailyLock = shield.passed && pModel >= 0.80 && evPct >= 2.0 && audit.failCount === 0;
    const autoGrade = shield.passed ? (isDailyLock ? "DAILY_LOCK" : "CLEAN_VALUE") : "SHIELDED_SKIP";
    const autoGradeLabel = isDailyLock
      ? "🔒 APEX DAILY LOCK"
      : shield.passed
        ? "✅ APEX CLEAN VALUE"
        : "🛡️ SHIELDED SKIP";

    return {
      marketCode: priority.marketCode,
      side: priority.side,
      tipLabel: priority.tipLabel,
      shortLabel: priority.shortLabel,
      bookieOdd: Math.round(priority.effectiveOdd * 100) / 100,
      fairOdd,
      modelProb: Math.round(pModel * 1000) / 1000,
      confidencePct: Math.round(pModel * 100),
      evPct,
      kellyStakePct,
      overroundPct: shin.overround,
      shinZ: Math.round(shin.z * 1000) / 1000,
      entropyPct,
      lamH: Math.round(bayes.lamH * 100) / 100,
      lamA: Math.round(bayes.lamA * 100) / 100,
      matrix,
      intervals,
      audit,
      probation,
      shield,
      smartCash,
      autoGrade,
      autoGradeLabel,
      isDailyWinningLock: isDailyLock,
      isCleanValue: shield.passed,
      isShieldedSkip: !shield.passed,
      shieldReason: shield.primaryReason
    };
  }

  // Section 6: Legs Slips — Multi-Leg Builder Mathematics (Strictly Today Only)
  function buildApexLegsSlips(evaluatedMatches = []) {
    const seenPairs = new Set();
    const eligible = [];

    for (const item of evaluatedMatches) {
      const m = item.match || item;
      const apex = item.apex || item;
      if (!m || !apex || m.isEarlyNextDay === true || !apex.isCleanValue) continue;
      const pairKey = `${normalizeClubTokens(m.homeTeamName || m.home)}::${normalizeClubTokens(m.awayTeamName || m.away)}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      const p = Number(apex.modelProb || 0);
      const o = Number(apex.bookieOdd || 0);
      const ev = Number(apex.evPct || 0);
      const rankScore =
        100 * p +
        2.4 * Math.min(12, Math.max(0, ev)) +
        (apex.marketCode === "1X" ? 4.0 : 0) +
        (o >= 1.16 ? 3.5 : 0);

      eligible.push({ match: m, apex, rankScore, p, o, ev });
    }

    eligible.sort((a, b) => b.rankScore - a.rankScore);

    const buildSlip = (k, title, tag, capPct) => {
      if (eligible.length < k) return null; // Never pad partial slips with weaker games
      const legs = eligible.slice(0, k);
      let oComb = 1;
      let pComb = 1;
      for (const leg of legs) {
        oComb *= leg.o;
        pComb *= leg.p;
      }
      const evComb = ((pComb * oComb) - 1) * 100;
      const stakePct = calcQuarterKelly(pComb, oComb, 1.06, capPct);
      return {
        legsCount: k,
        title,
        tag,
        capPct,
        combinedOdds: Math.round(oComb * 100) / 100,
        combinedProbPct: Math.round(pComb * 1000) / 10,
        combinedEvPct: Math.round(evComb * 10) / 10,
        stakePct,
        legs: legs.map((l) => ({
          id: l.match.id,
          home: l.match.homeTeamName || l.match.home,
          away: l.match.awayTeamName || l.match.away,
          league: l.match.leagueName || l.match.league,
          tip: l.apex.shortLabel,
          odd: l.o,
          probPct: Math.round(l.p * 1000) / 10,
          evPct: l.ev
        }))
      };
    };

    return {
      eligibleCount: eligible.length,
      slips: [
        buildSlip(2, "2-Leg Institutional Optimal", "INSTITUTIONAL OPTIMAL", 2.5),
        buildSlip(3, "3-Leg Engine 10 Max Multi", "ENGINE 10 MAX MULTI", 2.0),
        buildSlip(4, "4-Leg Balanced Quartet", "BALANCED QUARTET", 1.25)
      ].filter(Boolean)
    };
  }

  const API = {
    isHardExcludedEvent,
    isPublicGiantClub,
    isFierceDerby,
    isDenmarkFirstDiv,
    normalizeClubTokens,
    calcOverround,
    shinDeVig,
    invertTotalGoals,
    dixonColesMatrix,
    invertMarketLambdas,
    applyBayesianAlphaAndPenalties,
    calcEvPct,
    calcQuarterKelly,
    calcShannonEntropy,
    calcHalfSplitAndIntervals,
    calcClvPct,
    calcBrierScore,
    selectPriorityMarket,
    audit21Engines,
    evaluateProbationLock,
    evaluateCleanValueShield,
    evaluateSmartCashSteam,
    evaluateMatchApex,
    buildApexLegsSlips
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = API;
  }
  if (root) {
    root.APEX_ENGINE = API;
  }
})(typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : null);
