// Scoring rules for one game, kept free of UI and storage so they can be tested.
//
// A game is { players: [{id, name, active}], stakes: [1,2,3], bahtPerPoint, rounds: [...] }
// and each entry in `rounds` is either a round { id, players: [playerId], stake, winners: [playerId] }
// or a foul { id, type: 'penalty', player: playerId, points }.
//
// For each round, in order:
//   pot     = players in the round × stake + points carried over from the round before
//   share   = floor(pot / number of winners), paid to each winner
//   carry   = pot % number of winners, added to the next round's pot
// A foul voids the round being played: nobody pays a stake for it and nobody wins.
// The player who broke the rules loses `points`, which go into the pot for the next round.
// A player's net score = what they won − what they put in − their penalties.

export const isPenalty = (entry) => entry.type === 'penalty';

// How many real rounds (not fouls) are in a list of entries.
export const countRounds = (entries) => entries.filter((e) => !isPenalty(e)).length;

export function computeRound(round, carryIn) {
  const joined = round.players.length;
  const paid = joined * round.stake;
  const pot = paid + carryIn;
  const w = round.winners.length;
  const share = w > 0 ? Math.floor(pot / w) : 0;
  const carryOut = w > 0 ? pot % w : pot;
  return { joined, paid, carryIn, pot, winnerCount: w, share, carryOut };
}

export function computeGame(game) {
  const net = {};
  const won = {};
  const spent = {};
  const wins = {};
  const played = {};
  const penalties = {};
  for (const p of game.players) {
    net[p.id] = 0;
    won[p.id] = 0;
    spent[p.id] = 0;
    wins[p.id] = 0;
    played[p.id] = 0;
    penalties[p.id] = 0;
  }
  const ensure = (id) => {
    if (!(id in net)) {
      net[id] = 0;
      won[id] = 0;
      spent[id] = 0;
      wins[id] = 0;
      played[id] = 0;
      penalties[id] = 0;
    }
  };

  let carry = 0;
  const rounds = [];
  let number = 0;
  for (const round of game.rounds) {
    if (isPenalty(round)) {
      ensure(round.player);
      net[round.player] -= round.points;
      penalties[round.player] += round.points;
      rounds.push({ kind: 'penalty', round, carryIn: carry, carryOut: carry + round.points, afterRound: number });
      carry += round.points;
      continue;
    }
    number += 1;
    const r = computeRound(round, carry);
    for (const id of round.players) {
      ensure(id);
      spent[id] += round.stake;
      net[id] -= round.stake;
      played[id] += 1;
    }
    for (const id of round.winners) {
      ensure(id);
      won[id] += r.share;
      net[id] += r.share;
      wins[id] += 1;
    }
    carry = r.carryOut;
    rounds.push({ ...r, kind: 'round', number, round });
  }

  return { net, won, spent, wins, played, penalties, rounds, carry, roundCount: number };
}

// Check a round before it is saved. Returns a Thai error message, or null when valid.
export function validateRound(round) {
  if (!round.players.length) return 'ยังไม่ได้เลือกคนที่ลงเล่นรอบนี้';
  if (!(round.stake > 0)) return 'ยังไม่ได้เลือกแต้มที่ลง';
  if (!round.winners.length) return 'ยังไม่ได้เลือกผู้ชนะ';
  const joined = new Set(round.players);
  if (round.winners.some((id) => !joined.has(id))) return 'ผู้ชนะต้องเป็นคนที่ลงเล่นรอบนี้';
  return null;
}

export function validatePenalty(entry) {
  if (!entry.player) return 'ยังไม่ได้เลือกคนที่ทำผิดกติกา';
  if (!Number.isInteger(entry.points) || entry.points <= 0) return 'ใส่แต้มที่หักเป็นจำนวนเต็มมากกว่า 0';
  return null;
}

// Who pays whom, in baht, with as few transfers as the greedy match allows.
// Amounts are in satang internally so fractional rates do not drift.
// Net scores add up to −carry, so payers owe that much more than receivers get:
// that part is reported as `unsettled` (the points still in the pot).
export function settle(game, result = computeGame(game)) {
  const rate = Number(game.bahtPerPoint) || 0;
  const toSatang = (points) => Math.round(points * rate * 100);
  const creditors = [];
  const debtors = [];
  for (const [id, points] of Object.entries(result.net)) {
    const s = toSatang(points);
    if (s > 0) creditors.push({ id, left: s });
    else if (s < 0) debtors.push({ id, left: -s });
  }
  creditors.sort((a, b) => b.left - a.left || a.id.localeCompare(b.id));
  debtors.sort((a, b) => b.left - a.left || a.id.localeCompare(b.id));

  const transfers = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amount = Math.min(debtors[i].left, creditors[j].left);
    transfers.push({ from: debtors[i].id, to: creditors[j].id, amount: amount / 100 });
    debtors[i].left -= amount;
    creditors[j].left -= amount;
    if (debtors[i].left === 0) i += 1;
    if (creditors[j].left === 0) j += 1;
  }
  const unsettled = debtors
    .filter((d) => d.left > 0)
    .map((d) => ({ from: d.id, amount: d.left / 100 }));

  return { transfers, unsettled, carryPoints: result.carry, carryBaht: result.carry * rate };
}
