import { describe, expect, it } from 'vitest';
import { computeGame, computeRound, settle, validateRound } from './scoring.js';

const players = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((id) => ({ id, name: id, active: true }));
const game = (rounds, extra = {}) => ({ players, stakes: [1, 2, 3], bahtPerPoint: 10, rounds, ...extra });
const nine = players.map((p) => p.id);

describe('computeRound', () => {
  it('splits the pot between winners and carries the remainder', () => {
    expect(computeRound({ players: nine, stake: 2, winners: ['a', 'b', 'c', 'd'] }, 0)).toMatchObject({
      pot: 18,
      share: 4,
      carryOut: 2,
    });
  });

  it('adds the carry from the previous round to the pot', () => {
    expect(computeRound({ players: ['a', 'b', 'c'], stake: 1, winners: ['a'] }, 2)).toMatchObject({
      pot: 5,
      share: 5,
      carryOut: 0,
    });
  });
});

describe('computeGame', () => {
  it('matches the example from the spreadsheet: 9 players, stake 2, 2 winners', () => {
    const r = computeGame(game([{ id: 'r1', players: nine, stake: 2, winners: ['a', 'b'] }]));
    expect(r.net.a).toBe(7);
    expect(r.net.b).toBe(7);
    expect(r.net.c).toBe(-2);
    expect(r.carry).toBe(0);
  });

  it('rounds each round on its own, not the total', () => {
    const round = { players: ['a', 'b', 'c'], stake: 1, winners: ['a', 'b'] };
    const r = computeGame(game([{ id: 'r1', ...round }, { id: 'r2', ...round }]));
    // round 1: pot 3, each gets 1, 1 carried; round 2: pot 4, each gets 2.
    expect(r.won.a).toBe(3);
    expect(r.carry).toBe(0);
  });

  it('supports any number of winners', () => {
    const r = computeGame(game([{ id: 'r1', players: nine, stake: 3, winners: ['a', 'b', 'c', 'd', 'e'] }]));
    expect(r.rounds[0].share).toBe(5);
    expect(r.carry).toBe(2);
    expect(r.net.a).toBe(2);
  });

  it('keeps every point: the nets plus the carry add up to zero', () => {
    const rounds = [
      { id: '1', players: nine, stake: 2, winners: ['a', 'b', 'c', 'd'] },
      { id: '2', players: ['a', 'b', 'c', 'd', 'e'], stake: 3, winners: ['e'] },
      { id: '3', players: nine.slice(0, 7), stake: 1, winners: ['b', 'c', 'g'] },
    ];
    const r = computeGame(game(rounds));
    const total = Object.values(r.net).reduce((s, n) => s + n, 0);
    expect(total + r.carry).toBe(0);
  });

  it('counts a player who only joined some rounds', () => {
    const r = computeGame(game([{ id: '1', players: ['a', 'b'], stake: 1, winners: ['a'] }]));
    expect(r.net.c).toBe(0);
    expect(r.played.c).toBe(0);
  });
});

describe('validateRound', () => {
  it('requires players, a stake and winners', () => {
    expect(validateRound({ players: [], stake: 1, winners: [] })).toMatch('ลงเล่น');
    expect(validateRound({ players: ['a'], stake: 0, winners: ['a'] })).toMatch('แต้ม');
    expect(validateRound({ players: ['a'], stake: 1, winners: [] })).toMatch('ผู้ชนะ');
  });

  it('rejects a winner who did not join the round', () => {
    expect(validateRound({ players: ['a'], stake: 1, winners: ['b'] })).toMatch('ผู้ชนะต้อง');
    expect(validateRound({ players: ['a', 'b'], stake: 1, winners: ['b'] })).toBeNull();
  });
});

describe('settle', () => {
  it('turns points into baht transfers that balance', () => {
    const g = game([{ id: '1', players: ['a', 'b', 'c'], stake: 2, winners: ['a'] }]);
    const s = settle(g);
    expect(s.transfers).toEqual([
      { from: 'b', to: 'a', amount: 20 },
      { from: 'c', to: 'a', amount: 20 },
    ]);
    expect(s.unsettled).toEqual([]);
  });

  it('reports the points left in the pot as unsettled', () => {
    const g = game([{ id: '1', players: ['a', 'b', 'c'], stake: 1, winners: ['a', 'b'] }]);
    const s = settle(g);
    // pot 3: a and b get 1 each (net 0), c pays 1, 1 point stays in the pot.
    expect(s.transfers).toEqual([]);
    expect(s.unsettled).toEqual([{ from: 'c', amount: 10 }]);
    expect(s.carryPoints).toBe(1);
    expect(s.carryBaht).toBe(10);
  });

  it('handles fractional baht rates without drift', () => {
    const g = game([{ id: '1', players: ['a', 'b', 'c'], stake: 1, winners: ['a'] }], { bahtPerPoint: 0.1 });
    const s = settle(g);
    expect(s.transfers.reduce((t, x) => t + x.amount, 0)).toBeCloseTo(0.2, 10);
  });
});
