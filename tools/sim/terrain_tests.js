// Test courses for the real ground (Terrain in index.html), used by
// `node terrain_check.js selftest` and `node jumpwall.js selftest`: things no
// one map has all of. Each is built by S4.build like a season map.
//   tt1  a descent (starts 34 m up) with a hairpin, a jump and a bridge, under a peak
//   tt2  a climb along a ridge, with a jump
//   tt3  a road in a valley (the ground rises on both sides)
//   tt4  a ledge above the sea (up on the left, down to the water on the right), with a bridge
//   tt5  islets: a road at sea level whose every stretch stands on its own rock, a bridge and a jump between them
module.exports = (m) => [
  { id: 'tt1', name: 'descent, jump, bridge, peak', build: () => m.S4.build('tt1', 12, [['H', -4, 40], ['w', 14], ['TR', 30, 170, 8, -4], ['w', 12], ['H', -3, 40], ['S', 30], ['J', 2], ['S', 30],
    ['bh', 3, 40], ['b', 30], ['bh', -5, 40], ['TR', 40, -90, 6, -3], ['H', -5, 40]], { y: 34, terrain: { shape: [{ peak: [-150, 40, 110, 240] }], hold: 170, reach: 330 } }) },
  { id: 'tt2', name: 'climb, jump, ridge', build: () => m.S4.build('tt2', 12, [['H', 5, 50], ['TR', 60, 60, 6, 4], ['S', 30], ['J', 3], ['S', 30], ['TR', 50, -70, 6, 3], ['H', 4, 40]],
    { y: 2, terrain: { shape: [{ ridge: [80, 0, 200, 420, 70, 150] }], hold: 150, reach: 300 } }) },
  { id: 'tt3', name: 'valley', build: () => m.S4.build('tt3', 11, [['H', 3, 40], ['TR', 70, 40, 4, 3], ['TR', 70, -60, 4, 3], ['H', 4, 50], ['TR', 60, 50, 4, 2]],
    { y: 1, terrain: { shape: [{ side: [0.55, 0.45, 70] }], hold: 110, reach: 240 } }) },
  { id: 'tt4', name: 'ledge above the sea, bridge', build: () => m.S4.build('tt4', 10, [['S', 30], ['TR', 60, 50, 6, 2], ['TR', 60, -60, 4, 1], ['bh', 2, 30], ['b', 30], ['bh', -2, 30], ['TR', 50, 60, 6, -2], ['S', 30]],
    { y: 40, terrain: { sea: true, slope: 0.1, shape: [{ side: [0.75, -1.4, 50] }], hold: 90, reach: 200 } }) },
  { id: 'tt5', name: 'islets, bridge, jump', build: () => m.S4.build('tt5', 12, [['S', 30], ['bh', 3, 30], ['b', 20], ['bh', -3, 30], ['T', 80, 35, 6], ['S', 30], ['J', 2], ['S', 30]],
    { y: 3, terrain: { sea: true, hold: 16, reach: 60, nTrees: 0, poles: 0 } }) }
];
