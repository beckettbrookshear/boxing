# Block Brawlers

A 3D arcade fighting game built to be played with an **Xbox controller**. It runs in a web browser
(including Microsoft Edge on the Xbox itself), is served by a tiny server, and is set up so it can
be packaged as an installable app later.

Right now it uses **blocky graphics** built entirely in code. The game logic and the graphics are
kept separate, so the visuals can be upgraded step by step without rewriting the gameplay.

## Run it

You need **Python 3** (no extra packages).

```bash
python3 server.py
```

It prints two addresses:

- `http://localhost:8080`: open this on the computer running the server
- `http://<your-ip>:8080`: open this on your **Xbox** or any other device on the same Wi-Fi

### Inside VS Code (built-in browser)

1. Start the server: **Terminal → Run Task… → Start game server** (or run `python3 server.py`).
2. Press **Ctrl+Shift+P**, run **Simple Browser: Show**, and enter `http://localhost:8080`.
3. Click **"Click here to play"** to give the game focus. Without focus your keys go to VS Code.
   The fight pauses automatically whenever you click back into the editor.

Inside VS Code the Fullscreen option is hidden because the built-in browser doesn't allow it. If
the bottom-right corner says the view blocks controllers, open the same address in Chrome or Edge
to use the controller. A USB cable is the easiest way to connect it on Linux.

### GitHub Pages (free hosting, no server)

The game is plain HTML and JavaScript that runs entirely in the browser, so GitHub Pages can host
it as-is. `server.py` is only a convenience for playing on your own network.

1. Push this project to a GitHub repository (branch `main`).
2. In the repo, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. The workflow in `.github/workflows/pages.yml` publishes the `public/` folder on every push.
   The game appears at `https://<your-username>.github.io/<repo-name>/`.

Pages serves over HTTPS, so the game also works offline and can be installed as an app. It works
in Edge on the Xbox too: just open that address instead of a local IP.

### Docker (for running on a real server)

```bash
docker build -t block-brawl .
docker run -p 8080:8080 block-brawl
```

## Playing on Xbox

1. Start the server on a computer that's on the same network as the Xbox.
2. On the Xbox, open **Microsoft Edge** and go to `http://<your-ip>:8080`.
3. Press any button on the controller, then choose **Start Fight**.
4. Choose **Toggle Fullscreen** from the menu for the best view. The game asks Edge to send
   controller input straight to the game. If the controller drives a mouse cursor instead, check
   Edge's settings on the console for a controller or gamepad input mode.

A controller plugged into a PC (USB or Bluetooth) works the same way in Edge or Chrome.

## Controls

| Action | Xbox controller | Keyboard |
|---|---|---|
| Move / circle | Left stick / D-pad | WASD |
| Jab | A | J |
| Cross | B | K |
| Hook | X | L |
| Uppercut | Y | I |
| Block (hold) | LT or RT | Space / Shift |
| Slip left / right | LB / RB | Q / E |
| Power move (meter full) | RS (click the right stick) | U |
| Switch camera | View | C |
| Pause | Menu | Esc |

Hit-landed rumble works on controllers that support it.

### 2 players

Set **Players: 2 (Versus)** on the title menu, pick a fighter for each player, and start the fight.
2-player fights use the broadcast camera by default (switch with View / C). The bottom-right corner
of the title screen shows who is using what:

- **Two controllers:** one each.
- **One controller:** player 1 uses the controller; player 2 uses the keyboard keys in the table above.
- **No controllers:** share the keyboard.

| Action | Player 1 (left) | Player 2 (right) |
|---|---|---|
| Move | W A S D | Arrow keys |
| Jab / Cross / Hook / Uppercut | F / G / R / T | J / K / L / I |
| Block (hold) | Space or Left Shift | M or Right Shift |
| Slip left / right | Q / E | U / O |
| Power move | V | Enter |

Either player can pause with Menu or Esc.

## How the fight works

- **Rounds:** each fight is best of 3 rounds (1, 3 or 5 on the title menu). Every round starts
  on full health; the power meter carries over.
- **K.O.:** empty your opponent's health bar to win the round. If the clock runs out, whoever has
  more health left takes it (an exact tie gives both fighters the round). Win a round without
  taking any damage for a **Perfect**.
- **Stamina:** every punch costs stamina. A tired fighter moves slower and hits softer.
- **Counters:** hitting someone while they are winding up or recovering does 1.5× damage.
- **Blocking:** absorbs most damage but drains stamina. Run out of stamina and your guard breaks.
  Uppercuts get through a guard the most.
- **Slips:** a well-timed LB/RB slip dodges a punch entirely.
- **The arena:** a glowing energy barrier surrounds the floor. Get pinned against it and you can't
  back away.

There are 3 opponents with different strengths, 3 difficulty levels, and options for the number of
rounds and the round time (30, 60 or 99 seconds).

## Power moves

Every fighter has a signature **power move**. Landing punches (and, more slowly, taking them, blocking
and slipping) fills the purple power meter under the stamina bar. When it's full, the fists glow in
the move's color and the move's name lights up on the HUD; press **RS** / **U** to unleash it. Power
moves hit at full strength even when you're tired, so save one for when your opponent is open.

| Fighter | Power move | Style | Element |
|---|---|---|---|
| Brick Malone | Wrecking Ball | Tornado Hook | Wind |
| Cubic Carl | Ice Cube Uppercut | Rocket Uppercut | Ice |
| Voxel Vega | Pixel Storm | Blitz Rush | Lightning |
| Your fighter (default) | Knockout Comet | Comet Dash | Fire |

**Styles** (each has its own animation):

- **Haymaker:** huge overhand bomb. Slow, but hits like a truck.
- **Rocket Uppercut:** crouch, then launch skyward. Smashes through a guard.
- **Blitz Rush:** charge in with a six-punch flurry.
- **Tornado Hook:** full spin into a wide hook. Longest reach, big knockback.
- **Comet Dash:** rocket across the arena into a straight right.

**Elements** set the color and add a twist: Fire (+15% damage), Ice (longer stun), Lightning
(drains stamina), Wind (blasts them back), Shadow (pierces the guard).

### Create Fighter

Choose **Create Fighter** on the title menu to design your own fighter: name, skin, hair, shorts and
hand wraps, plus your own power move. Name the move, pick its style and element, and spend 10 points
across **Power**, **Speed** and **Reach** (1–5 each). A live preview in the arena shows the move
whenever you change it (press X to see it again). Your fighter is saved on the device and becomes
the **Fighter** you play as; you can also pick any roster fighter from the same menu.

The move data and rules live in `public/js/game/powers.js`, so adding a new style or element starts
there (plus a pose in `POWER_POSE` in `render/blocky.js`).

## Block Street (exploration)

Choose **Explore Block Street** on the title menu to walk your fighter around the neighborhood
between fights: the street, the Iron Block Gym, the park, and the alleys and backlots behind the
buildings.

- **Challenge fighters where they hang out.** Walk up to Brick Malone, Cubic Carl or Voxel Vega and
  press **A** (Enter) to see their power move and pick a fight. Win, and their marker turns gold.
  After the fight, **Back to Block Street** puts you right back in front of them.
- **Find the 6 Golden Blocks.** Each one unlocks a new hair or outfit color in **Create Fighter**.
  Some are in plain sight; others are tucked down alleys, behind buildings or on top of things.
- **Ask Coach Cube** (near the start) for a hint about where to look next.

Move with the left stick or WASD; press **B** / Esc to go back to the title. Progress (blocks found,
fighters beaten) is saved on the device. The layout and rewards live in `public/js/game/hub.js`;
the 3D scene is `render/hubscene.js`, which reuses the current graphics style's fighter models.

## Project layout

```
server.py                 Static web server (Python stdlib); also /healthz for hosting
Dockerfile                Container for deploying to any server
public/
  index.html, css/        Page, HUD and menus (sized for TVs, with title-safe margins)
  manifest.webmanifest    Makes it an installable app (PWA)
  sw.js                   Offline caching (works on https or localhost)
  js/main.js              Game flow, menus, roster
  js/input.js             Xbox controller + keyboard, rumble
  js/audio.js             Synthesized sound effects (no audio files yet)
  js/game/                PURE GAME LOGIC: fighter.js, match.js, controllers.js (AI)
  js/render/blocky.js     Current graphics tier (Three.js boxes)
  vendor/three.module.js  Three.js r170, stored locally so it works offline
  vendor/addons/          Official Three.js add-ons used by HD (bloom, reflections)
  dev/sim.html            Simulates 12 CPU-vs-CPU fights, for balance testing
tools/make_icons.py       Regenerates the PNG app icons
```

## Roadmap: blocky to high-end graphics

Gameplay never touches the graphics code. A renderer only has to provide `setFighters()`,
`effect()`, `render()` and `resize()`.

1. **Blocky** (`render/blocky.js`): boxes built in code, procedural animation, synthesized audio.
2. **Smooth** (`render/smooth.js`): rounded bodies with muscles and faces, wrapped fists, satin
   shorts, rounded arena pillars, colored rim lighting, and a rounded crowd.
3. **HD** (`render/hd.js`, the default): real human proportions (a ~1.92 m heavyweight with a
   real-size head, shoulders and wrapped fists), one continuous sculpted torso and a head with
   the brow, nose, lips and chin sculpted into it, arms with fixed bone lengths (no stretching),
   knees and ankles for a crouched fighting stance, reflections on skin, glowing lights,
   smoother edges, and soft shadows. It is still built entirely in code. If a device can't run
   it, the game falls back to Smooth, then Blocky.

   Every tier shares the K.O. animation in `render/knockdown.js`: the legs buckle, the fighter
   sits down hard and falls onto their back, then (if the match goes on) rolls onto one knee and
   stands for the next round. To freeze any moment of it:
   `dev/model.html?g=hd&view=down&state=getup&t=0.95` (`state` is down, ko or getup; `t` is
   seconds in; `effort` 0 to 1 is how hard they're struggling).

   Switch between styles with **Graphics** on the title menu. `dev/model.html?g=hd&view=face`
   shows close-ups of the fighter models.
4. **Modeled:** replace the code-built bodies with `.glb` models (made in Blender) loaded with
   Three.js's `GLTFLoader`, and add recorded sound effects.
5. **Detailed:** rigged and skinned characters with mocap animations, PBR materials,
   post-processing (bloom, depth of field, motion blur), and sweat and impact effects.
6. **High end:** if you outgrow the browser, the logic in `js/game/` is simple enough to port to
   Unity or Unreal (the only route to a native, retail Xbox release through the ID@Xbox program).

To add a tier, create `js/render/hd.js` with the same methods and switch the import in `main.js`.
You can also offer both as a "Graphics quality" setting.

## Turning it into an app later

The game is already a **Progressive Web App** (manifest, icons, service worker). Host it on HTTPS
and then:

- **Xbox / Windows (Microsoft Store):** go to [PWABuilder](https://www.pwabuilder.com), enter your
  site's URL and download the Windows package. Submit it through Partner Center. PWAs can be
  published to the Xbox Store as UWP/MSIX apps.
- **Install directly:** in Edge or Chrome on PC, use the "Install app" icon in the address bar.
- **Android / iOS:** wrap `public/` with [Capacitor](https://capacitorjs.com).
- **Desktop (Steam, etc.):** wrap `public/` with Electron or Tauri.

Online multiplayer would plug into the same structure: a `NetworkController` in
`js/game/controllers.js` next to the human and AI controllers, plus a WebSocket endpoint on the
server.
