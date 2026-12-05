// Redemption catalog (shared by server + client). The SERVER copy is authoritative for prices.
// Nothing here is delivered automatically: every order becomes a PENDING request the admin fulfils by hand.
(function (root) {
  const ff = []; for (let i = 1; i <= 31; i++) ff.push({ id: 'ff' + i * 50, amt: i * 50, coins: i * 150000 });
  // PUBG Mobile UC: official global packs; cheapest (60 UC, $0.99) = 150,000 coins, others scale with official USD price.
  const pubgP = [[60, 0.99], [325, 4.99], [660, 9.99], [1800, 24.99], [3850, 49.99], [8100, 99.99]];
  const pubg = pubgP.map(([a, p]) => ({ id: 'pg' + a, amt: a, coins: a === 60 ? 150000 : Math.round(p / 0.99 * 150000 / 10000) * 10000 }));
  // Roblox Robux: official roblox.com packs (400 / 800 / 1,700 / 4,500 / 10,000 / 22,500); cheapest ($4.99) = 150,000 coins.
  const rbxP = [[400, 4.99], [800, 9.99], [1700, 19.99], [4500, 49.99], [10000, 99.99], [22500, 199.99]];
  const rbx = rbxP.map(([a, p]) => ({ id: 'rb' + a, amt: a, coins: Math.round(p / 4.99 * 150000 / 10000) * 10000 }));
  const C = {
    ff: { name: 'Free Fire', cur: 'Diamonds', idLabel: 'Free Fire Player ID', idRe: '^[0-9]{6,14}$', rows: ff },
    pubg: { name: 'PUBG Mobile', cur: 'UC', idLabel: 'PUBG Player ID', idRe: '^[0-9]{6,14}$', rows: pubg },
    rbx: { name: 'Roblox', cur: 'Robux', idLabel: 'Roblox username', idRe: '^[A-Za-z0-9_]{3,20}$', rows: rbx },
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = C; else root.CATALOG = C;
})(typeof window !== 'undefined' ? window : globalThis);
