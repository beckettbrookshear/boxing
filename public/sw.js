// Service worker: caches the game so it works offline and can be installed as an app.
// Bump VERSION whenever you ship changes.
const VERSION = 'v95';
const CACHE = `blockbrawl-${VERSION}`;
const ADDONS = [
  'postprocessing/EffectComposer.js', 'postprocessing/Pass.js', 'postprocessing/ShaderPass.js',
  'postprocessing/MaskPass.js', 'postprocessing/RenderPass.js', 'postprocessing/UnrealBloomPass.js',
  'postprocessing/OutputPass.js', 'shaders/CopyShader.js', 'shaders/LuminosityHighPassShader.js',
  'shaders/OutputShader.js', 'environments/RoomEnvironment.js', 'utils/BufferGeometryUtils.js', 'loaders/GLTFLoader.js', 'utils/SkeletonUtils.js',
].map((f) => `./vendor/addons/${f}`);
const FILES = [
  './', './index.html', './css/style.css', './manifest.webmanifest',
  './js/main.js', './js/input.js', './js/audio.js', './js/ui.js', './js/airui.js', './js/airdesign.js', './js/dungeonui.js', './js/armyui.js', './js/bedsui.js', './js/worldui.js', './js/worldcmd.js', './js/savestore.js', './js/net.js',
  './js/game/fighter.js', './js/game/match.js', './js/game/controllers.js', './js/game/powers.js', './js/game/air.js', './js/game/dungeon.js', './js/game/army.js', './js/game/beds.js', './js/game/world.js', './js/game/warzones.js', './js/game/citizen.js', './js/game/save.js', './js/game/trade.js', './js/game/ranch.js', './js/game/mine.js', './js/game/tunnels.js', './js/game/workers.js',
  './js/game/warbots.js', './js/game/reset.js', './js/game/hunger.js', './js/game/heist.js', './js/game/boats.js', './js/game/maps.js', './js/game/orbs.js', './js/game/elytra.js', './js/game/addons.js', './js/game/smith.js', './js/game/forged.js', './js/smithui.js', './js/render/smith.js',
  './js/render/blocky.js', './js/render/smooth.js', './js/render/hd.js', './js/render/knockdown.js', './js/render/sky.js', './js/render/dungeon.js', './js/render/army.js', './js/render/beds.js', './js/render/world.js', './js/render/warzones.js', './js/render/citizen.js', './js/render/cozy.js', './js/render/ranch.js', './js/render/mine.js', './js/render/tunnels.js', './js/render/heist.js', './js/render/people.js', './js/render/grass.js', './js/render/scenery.js', './js/render/real.js', './js/render/look.js', './js/render/elytra.js', './js/render/creatures.js', './js/render/farcull.js', './js/render/skyislands.js',
  './vendor/three.module.js', ...ADDONS,
  './models/monsters/skeleton.glb', './models/people/soldier.glb', './models/people/michelle.glb', './models/people/man.glb', './models/monsters/slime.glb',
  ...['grass', 'sand', 'dirt', 'mud', 'rock', 'mossy_rock', 'bark', 'plaster', 'planks', 'floor', 'roof_tiles', 'roof_slate', 'brick'].flatMap((n) => [`./textures/${n}.jpg`, `./textures/${n}_normal.jpg`]), './textures/leaves.png',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Network first (so updates arrive), fall back to cache when offline.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).pathname.includes('/api/')) return;   // saved games: never cached
  e.respondWith(
    fetch(new Request(e.request, { cache: 'no-cache' }))
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request)),
  );
});
