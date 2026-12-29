// Mega Mix maps: ready-made worlds to pick from on the Mega Mix menu
// (main.js). Each map is its own adventure with its own save.
//
//   classic  the Countryside: one big continent with lakes and rivers, out in the sea
//   sky      Sky Islands: the same land floating high above the clouds; the sea,
//            lakes and rivers are open sky, so the rivers split it into islands
//            joined by bridges (render/skyislands.js)
//
// The game plays the same on every map: only the look changes.
export const MAPS = {
  classic: { icon: '🌳', name: 'Countryside', blurb: 'Fields, lakes and rivers on a big island in the sea' },
  sky: { icon: '☁️', name: 'Sky Islands', blurb: 'Floating islands high above the clouds, with bridges over the gaps' },
};
export const MAP_IDS = Object.keys(MAPS);
export const mapOf = (id) => (MAPS[id] ? id : 'classic');
// Where each map's adventure is saved (the Countryside keeps the old name, so old saves still load)
export const saveSlotFor = (id) => (mapOf(id) === 'classic' ? 'megamix' : `megamix-${id}`);
