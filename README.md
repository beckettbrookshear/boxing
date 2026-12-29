# Game Galaxy

Three 3D arcade games in one, built to be played with an **Xbox controller**:

- **🥊 Boxing:** a fighting game with power moves and your own custom fighter.
- **✈️ Airplanes:** a dogfight over the sea with machine guns, homing missiles and barrel rolls.
- **🛏️ Sky Beds:** four teams on floating islands, one bed each. Collect iron, gold and gems,
  buy blocks to bridge across the sky, break the other beds and knock people into the clouds.
  1 player, or 2 together, against 3 CPU teams.
- **⚔️ Dungeon:** a top-down dungeon crawl through one level of monster-filled rooms to a boss,
  for 1 player or 2 players together.

Boxing and Airplanes have the same three modes: **1 player vs a CPU**, **2 players versus each other**, or **2 players
together vs a team of CPUs**. Every CPU opponent is set to extremely easy.

It It runs in a web browser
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

### As a Linux app

Game Galaxy installs as a normal app: it shows up in your app menu with its icon and opens in
its own window (no tabs or address bar). It needs Python 3 and Chrome, Chromium, Edge or Brave
(Firefox works too, as a normal tab).

- **Just for you (no sudo):** `linux/install.sh`. Add `--link` to run straight from this folder,
  so your changes show up without installing again. `linux/install.sh --remove` uninstalls it.
- **A package to share** (Ubuntu, Debian, Mint, Pop!_OS…): `linux/build-deb.sh` builds
  `dist/block-brawlers_<version>_all.deb`. Install it with
  `sudo apt install ./dist/block-brawlers_<version>_all.deb`, then run it from the app menu or with
  `block-brawlers`.

### Mac and Apple TV (personal install)

The `apple/` Xcode project contains a Mac app and a private tvOS app. The Mac app hosts the game
on your local network with an access code; the Apple TV app connects directly to it. Build and
install both from Xcode using the steps in [`apple/README.md`](apple/README.md). Nothing is
published to the App Store or a public game host.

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
3. Press any button on the controller, then choose **Boxing**, **Airplanes** or **Dungeon**.
4. Choose **Toggle Fullscreen** from the menu for the best view. The game asks Edge to send
   controller input straight to the game. If the controller drives a mouse cursor instead, check
   Edge's settings on the console for a controller or gamepad input mode.

A controller plugged into a PC (USB or Bluetooth) works the same way in Edge or Chrome.

## Choosing a game and mode

The title screen asks which game to play. Each game has its own menu with a **Mode** setting:

| Mode | Boxing | Airplanes |
|---|---|---|
| 1 Player vs CPU | You against one roster fighter | You against one CPU plane |
| 2 Players: Versus | Player 1 against player 2 | Split screen, player 1 against player 2 |
| 2 Players vs CPUs | You two against all 3 roster fighters at once | Split screen, you two against 4 CPU planes |

Press **B** / Esc on a game's menu to go back to the game picker. Controls and Fullscreen are on
the game picker. Boxing always uses Blocky graphics; the **Graphics** setting is on the Airplanes menu.

## Controls

| Action | Xbox controller | Keyboard |
|---|---|---|
| **Boxing** | | |
| Move / circle | Left stick / D-pad | WASD |
| Jab / Cross / Hook / Uppercut | A / B / X / Y | J / K / L / I |
| Block (hold) | LT or RT | Space / Shift |
| Slip left / right | LB / RB | Q / E |
| Power move (meter full) | RS (click the right stick) | U |
| Switch camera | View | C |
| **Airplanes** | | |
| Turn, climb, dive (stick up = climb) | Left stick / D-pad | WASD |
| Machine guns (hold) | A | J |
| Homing missile | B | K |
| Boost (hold) | LT or RT | Space / Shift |
| Barrel roll | LB / RB | Q / E |
| Engines off / on | Y | I |
| **Dungeon** | | |
| Move | Left stick / D-pad | WASD |
| Attack (hold to keep swinging) | A | J |
| Shoot your bow | X | L |
| Dodge roll | B | K |
| Health potion | Y | I |
| Take the weapon next to you | LB / RB (or LT / RT) | E or Space (or Q) |
| **All games** | | |
| Pause | Menu | Esc |

Rumble works on controllers that support it.

### 2 players

Pick a 2-player mode on a game's menu. Boxing fights use the broadcast camera by default (switch
with View / C); Airplanes splits the screen left and right. The bottom-right corner of the menu
shows who is using what:

- **Two controllers:** one each.
- **One controller:** player 1 uses the controller; player 2 uses the keyboard keys in the table above.
- **No controllers:** share the keyboard.

| Action | Player 1 (left) | Player 2 (right) |
|---|---|---|
| Move / fly | W A S D | Arrow keys |
| Jab (guns) / Cross (missile) / Hook / Uppercut | F / G / R / T | J / K / L / I |
| Block / boost (hold) | Space or Left Shift | M or Right Shift |
| Slip / barrel roll | Q / E | U / O |
| Power move | V | Enter |

Either player can pause with Menu or Esc.

## 🥊 Boxing

- **Rounds:** each fight is best of 3 rounds (1, 3 or 5 on the title menu). Every round starts
  on full health; the power meter carries over.
- **K.O.:** empty your opponent's health bar to win the round. In **2 Players vs CPUs**, a knocked-out
  fighter is out until the next round; knock out the whole other side to win it. If the clock runs out, whoever has
  more health left takes it (an exact tie gives both fighters the round). Win a round without
  taking any damage for a **Perfect**.
- **Stamina:** every punch costs stamina. A tired fighter moves slower and hits softer.
- **Counters:** hitting someone while they are winding up or recovering does 1.5× damage.
- **Blocking and guards:** absorbs most damage but drains stamina. Run out of stamina and your
  guard breaks. Every punch comes in on a line: jabs and crosses **high**, hooks from the **side**,
  uppercuts **low**. Hold block for a high guard, or tilt the stick (left/right = side, down = low);
  the wrong guard doesn't stop the punch. Raise the right guard just before it lands to **PARRY**:
  no damage, and the attacker is left wide open.
- **Slips:** a well-timed LB/RB slip dodges a punch entirely.
- **The arena** (Arena on the Boxing menu): **Platform** has no walls. Knock your opponent off the
  edge for a **RING OUT**; the more hurt a fighter is, the farther punches send them. **Barrier**
  surrounds the floor with a glowing energy wall instead.
- **2 Players vs Boss:** in 2 Players vs CPU, set **Opponents** to **1 Big CPU Boss** to team up
  against one huge, heavy CPU boxer with almost twice the health.

There are 3 roster fighters with different strengths, and options for the number of rounds and
the round time (30, 60 or 99 seconds). CPU boxers are extremely easy: slow to react, they throw one
punch at a time, hit softer, and almost never block.

### Power moves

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

Choose **Create Fighter** on the Boxing menu to design your own fighter: name, skin, hair, shorts and
hand wraps, plus your own power move. Name the move, pick its style and element, and spend 10 points
across **Power**, **Speed** and **Reach** (1–5 each). A live preview in the arena shows the move
whenever you change it (press X to see it again). Your fighter is saved on the device and becomes
the **Fighter** you play as; you can also pick any roster fighter from the same menu.

The move data and rules live in `public/js/game/powers.js`, so adding a new style or element starts
there (plus a pose in `POWER_POSE` in `render/blocky.js`).

## ✈️ Airplanes

A dogfight over the sea between two teams of blocky aircraft.

- **Choose your aircraft** with **Aircraft** on the Airplanes menu (each player picks their own in
  2-player modes):

  | Aircraft | Speed | Turning | Health | Special |
  |---|---|---|---|---|
  | Fighter Jet | Medium | Good | 100 | All-rounder |
  | Quadcopter | Slow | Spins on the spot | 85 | Up/down on the stick climbs and sinks straight, so it can hover-fight; smaller target |
  | Rocket | Very fast | Wide | 120 | Boosting outruns missiles; boost refills fastest |

  CPU pilots in 2 vs CPU fly a mix of all three.

- **Scoring:** every plane shot down scores a point for the other side, and it's back in the air
  3.5 seconds later (blinking, and safe for a moment). First side to the target (3, 5 or 10) wins;
  if the time limit (2, 3 or 5 minutes) runs out first, more points wins.
- **Guns:** hold A / J. They aim themselves a little toward an enemy near your crosshair.
- **Missiles:** a red box shows the enemy a missile will chase; press B / K to fire one. They
  reload in 5 seconds.
- **Boost:** hold LT/RT / Space. It drains the blue meter, which refills when you let go.
- **Barrel roll:** LB/RB / Q/E. You can't be hit while rolling, and it usually shakes off a missile
  that's chasing you.
- **Engines off:** press Y / I to switch your engines off and glide. You slowly lose height and
  speed; dive to keep your speed up, but climb too steeply and you stall and drop. Press again and
  the engines spool back up in a couple of seconds. (No boost while they're off.)
- **Landing:** the islands are solid ground (the hills on them aren't). Come in low and gentle over
  flat land and you touch down; the plane brakes to a stop by itself. Sitting still repairs your
  plane and reloads your missile. To take off, have your engines on and pull back on the stick
  (or hold boost) to speed down the ground, then keep pulling up. Each team has a home island with
  a runway, a hangar and a tower. Hitting a hill, or the ground or sea too steeply, is a crash.
  The bottom-left of the screen shows your height and speed to help you land.
- **Rocket landing:** the Rocket lands like a real booster. Switch the engines off and it flips
  tail-down and drops, then fires its landing thrusters for the last 35 m and sets down upright on
  four legs, on an island or the sea. Stick up comes down slower, stick down faster, and boost drifts
  you forward to pick a spot. Coming down on a hill is a crash. To launch, switch the engines back
  on and push the stick up: it blasts straight up and tips over into normal flight.
- **Water landing:** the sea works like a seaplane runway. Come down low and gentle over the water
  for a **SPLASHDOWN** and you float. With the engines on you taxi slowly (steer with the stick);
  pull back or hold boost to speed up across the water and take off (it takes a little longer
  than on land). Floating and stopped repairs your plane at half speed. You can taxi up onto a
  beach, and an island's edge drops you into the water if you roll off slowly.
- **The edges:** the arena is big (520 m from the middle). Fly past it and your plane turns back
  by itself; with the engines on, flying too low over a hill pulls you up (over the sea, a low,
  gentle approach eases you down onto the water instead).
  A red arrow points to the nearest enemy when they're off screen.

CPU pilots are extremely easy: they turn lazily, fire short, inaccurate bursts only when lined up,
and hardly ever use missiles. The rules are in `public/js/game/air.js`, the 3D scene in
`render/sky.js`, and the HUD in `js/airui.js`.

## ⚔️ Dungeon

One level of six rooms, seen from above, ending at the Bone King's throne. Play alone or with a
friend (**Players: 2** on the Dungeon menu; you share one screen and the camera keeps you both in
view).

- **Rooms:** walk into a room and iron gates shut behind you. Beat every wave of monsters and the
  gates open again (and everyone gets a little health back).
- **Weapons:** you start with a Sword and a Bow. Chests (they open when you walk up) and the floor
  have more. Stand on one and press LB/RB / Q to swap; your old one stays on the floor.

  | Melee | | Bows (use arrows) | |
  |---|---|---|---|
  | Sword | Fast and balanced | Bow | Quick shots |
  | Axe | Wide, heavy chops | Crossbow | Slow, shoots through enemies |
  | Spear | Long reach | Triple Bow | Three arrows at once |
  | Daggers | Very fast stabs | | |
  | Hammer | Slow, smashes all around you | | |

  Every third swing in a row hits harder. Attacks turn you toward the nearest monster in front.
- **Monsters:** Zombies (slow, grab you), Skeletons (shoot arrows from a distance), Spiders (fast,
  leap at you), Slimes (split into small slimes), Blast Bugs (run up, glow and explode: get away
  from the red circle) and the **Bone King**: he smashes the ground (purple circle), fires fans of
  bone bolts and calls in more monsters, and gets faster at half health.
- **Health:** a potion (Y / I) heals over half your health, then takes 18 seconds to refill.
  Monsters sometimes drop food (heals) and arrows. Gems are just for your score.
- **Lives:** you share 3. A knocked-out hero comes back after 3 seconds (next to their partner, or
  at the room's door). Lose them all and it's game over.

The rules are in `public/js/game/dungeon.js`, the 3D scene in `render/dungeon.js`, and the HUD
in `js/dungeonui.js`. `dev/dungeon.html` plays it on its own for testing (`?demo=1` lets a CPU
hero play, `?skip=5` starts at the boss, `?god=1` can't be hurt). `index.html?autostart=dungeon`
(or `dungeon2`) jumps straight in, and `index.html?menu=dungeon` opens its menu.

## 🎯 Army

You're a sniper for the blue army. The red army attacks in 7 waves (soldiers, heavies, and
increasing numbers of tanks). Your CPU soldiers march out and fight on their own, and you pick enemies off. Beat every
wave to win; if too many enemies reach your base, you lose. Play alone or with a friend
(**Players: 2** on the Army menu: a split screen, both of you on the blue team).

- **Walking:** you start on the sniper tower. Walk off the back or sides to go down onto the
  battlefield (the sandbags stop you falling off the front), and walk under the tower to climb its
  ladder back up.
- **Tank:** approach the blue tank and press Y (controller), T (one-player keyboard), V (player
  one), or B (player two) to drive it. Movement controls steer and drive; your aim controls move
  the turret, and your usual fire button launches an explosive cannon shell. Press the same key
  again to get out.
- **Health:** red soldiers and tanks shoot at a sniper who comes in range. You heal after a few
  seconds without being hit. If you go down, you're back on the tower 5 seconds later.
- **Guns:** Classic Sniper, Rapid Marksman (hold to fire), Thunder .50 (shoots through a line of
  soldiers) and Boom Rifle (explodes). Switch any time with LB / RB.

| | Controller | Keyboard (1 player) | Keyboard left (2 players) | Keyboard right (2 players) |
|---|---|---|---|---|
| Walk | Left stick | WASD | WASD | Arrows |
| Aim | Right stick | Mouse / arrows | Mouse | I J K L |
| Scope (hold) | LT | Right-click / Space | Right-click / Space | U |
| Scope on/off | B | K | G | M |
| Shoot | RT / A | Click / J | Click / F | O / Enter |
| Reload | X | R | R | H |
| Switch gun | LB / RB | Q / E / wheel | Q / E | , / . |
| Enter / leave nearby tank | Y | T | V | B |

The rules are in `public/js/game/army.js`, the 3D scene in `render/army.js`, and the HUD in
`js/armyui.js`. `dev/zz-army-test.html` checks the rules. `index.html?autostart=army` (or
`army2`) jumps straight in.

## 🌍 Mega Mix

One big world that mixes all the games, for 1 or 2 players (split screen). Walk around, fight,
take on quests and challengers, travel between areas in your own vehicle, and step into the four
landmarks to play the other games as missions for trophies.

Small blue and Red Army skirmishes break out across the land, with larger battles at the named
war zones. Skirmishes continue to receive reinforcements while players are nearby.

- **Maps:** pick a ready-made world under **🗺️ Map** on the Mega Mix menu. Each map has its own
  saved adventure.
  | Map | What it's like |
  |---|---|
  | 🌳 Countryside | Fields, lakes and rivers on a big island in the sea |
  | ☁️ Sky Islands | The same land floating high above a sea of clouds. The sea, lakes and rivers are open sky, so the rivers split the land into floating islands joined by bridges |
- **🌐 Online with friends:** play together from different houses, even across the country. One
  person hosts and the others join from a web browser on their own computer.
  1. Everyone installs [Tailscale](https://tailscale.com) (free), a private network for you and
     your friends. A grown-up signs in and adds the friends: either sign in to the same Tailscale
     account, or use **Share** on the host's computer in the Tailscale admin page.
  2. The host opens the game (the Mac app, or `python3 server.py`) and picks **🌍 Mega Mix →
     🌐 Host an online game**. The game shows a link like `http://100.x.y.z:8080/?key=...`.
  3. Friends open that link in Chrome, Edge or Safari, set **🏷️ Your online name**, and pick
     **🌍 Mega Mix → 🌐 Join a friend's game**.

  The host's computer runs the game, and everyone sees each other with their names above their
  heads. Friends can walk, fight, fly or drive their own vehicle, and help with monsters. The world
  keeps going for friends while the host is in a menu or a mini-game. Only the host can trade,
  build, or start the mini-games for now, and friends don't see the war-zone battles, boats or
  tunnels yet. Only invite people you know: anyone with the link can join while you host. The code
  is in `public/js/net.js`; `server.py` (`/net`) passes the messages along.

  To try it out on one computer as if the players were far apart, start the server with a pretend
  delay: `NET_LAG_MS=45 NET_JITTER_MS=15 python3 server.py` (45 ms each way, plus up to 15 ms more
  at random), then open the game in two or more browser windows.
- **On foot:** use the arrow keys or WASD to walk. Double-click the game to look around with the
  mouse; double-click again to get the regular cursor back. Press **C** to switch between first-
  and third-person views.
- **🪽 Elytra (glider wings):** there's a pair in the chest just outside your home, and every town's
  Boatwright sells them, plus the 🎆 fireworks that push you along. **Space** (LT / RT on a
  controller; **M** for the right half of a shared keyboard) takes off, and in the air sets off
  another firework. Steer by looking (mouse, right stick, arrows) or with the left stick / WASD:
  down is fast, up is slow. **C / View** switches the camera. Glide down gently to land; a steep dive
  or hitting a wall hurts, roofs and treetops bounce you, and water washes you back to shore. You can
  also jump off a sniper tower. The flying uses Minecraft's own sums (`public/js/game/elytra.js`).
- **⚒️ Smithy:** the furnace and anvil near your front door (a Forge or Smelter you build works too).
  Press **Y / I** there. **Smelt ore** yourself in a mini-game: hold the button to pump the fire and
  keep the needle in the green, then pour to the line; three stars doubles your bars. **Forge custom
  weapons** from the bars: pick the type, metal, magic (fire, ice, lightning, life), handle color and
  name, then hammer in time for a stronger weapon. Swap between them there, or from the pause menu
  under 🗡️ My weapons. The rules are in `public/js/game/smith.js` and `game/forged.js`.
- **🧩 Add-ons:** packs that change the rules or the look of your world, on every map: Elytra Pack,
  Moon Gravity, Giant Monsters, Gold Rush, Endless Night, texture packs and more. Switch them on from
  the Mega Mix menu, the pause menu, or with `/addon giant monsters`. **Make your own:** pick *Get an
  example* in the add-ons menu, change the numbers in the `.json` file, then *Add your own*. Every
  rule and its limits are listed in `RULES` and `LOOK` in `public/js/game/addons.js`.
- **Start With:** on the Mega Mix menu, pick the vehicle each player starts with:
  | Vehicle | How it moves |
  |---|---|
  | ✈️ Fighter Jet | Fast; take off and land on a runway-length of flat ground |
  | 🛸 Quadcopter | Slow; spins on the spot, stick up/down climbs and sinks, lands straight down anywhere |
  | 🚀 Rocket | Very fast, turns wide; needs a long landing |
  | 🚁 Helicopter | Hovers and lands straight down like the quadcopter, but faster |
  | 🚗 Car | Land only: stick up to go, down to brake then reverse, left/right to steer, LT/RT / Space to boost; it can fire its gun |
  | 🚜 Excavator | Slow, on tracks, land only. **A / J** swings its arm and scoops a hole in front of it, with a ladder down into a 3 × 3 room of tunnel (see Dig tunnels). Stopped, **X / L** drives it down into the tunnels right there (or back up to open land above); down there **A** carves out wide tunnels as you drive, and you can get out and climb back in |
  | 🤖 Battle Mech | A giant robot you ride, on two legs: walks over land, up hills and through forests, and turns on the spot. **A / J** fires the cannons on both arms, **X / L** the heavy weapon (**View / C** picks it), and **RS / U** fires its jump jets: it leaps up and slams down, flattening monsters and Red Army soldiers where it lands |
- **Your sniper rifle:** every hero starts with a 🎯 Sniper Rifle (X / L to shoot) with unlimited
  ammo. Bows from chests and the rifle you earn use ammo; when it runs out you're back on the
  sniper rifle.
- **Day and night:** a full day takes 6 minutes (the clock is at the top left). Monsters wander
  the open countryside around you: a few by day, many more at night, when the sky darkens and the
  stars come out. At daybreak the night monsters wander off. Towns and your home stay clear.
- **Get in / out:** walk up to your vehicle and press **Y / I**. Stop (or land) and press it again
  to get out.
- **Vehicle Garage:** the glowing yellow pad under the 🔧 GARAGE sign beside the home runway. Stand
  on it and press **Y / I** to swap your vehicle for the next kind; the new one waits on the runway.
- **Aircraft weapons:** hold **A / J** for guns, press **X / L** to drop a bomb, or **B / K**
  to open and close the sniper scope. Press **RS (right stick click) / U** to launch a missile
  while airborne and outside the scope. It locks onto a live Red Army plane ahead within range,
  or flies straight without a lock; missiles recharge in 5 seconds. The car cannot fire missiles.
  In two-keyboard split screen, missiles use **V** for player 1 and **Enter** for player 2
  (with one controller and one keyboard, the keyboard uses **U**).

- **The war:** the whole countryside is a battlefield (Red Army patrols and skirmishes
  everywhere except around Home Field and in towns). Each of the 8 war zones has a **Red Army camp**
  just behind its front line, with a 💀 dungeon entrance. Killing soldiers doesn't win a zone, because
  the camp keeps sending more. Go down into the camp's dungeon (ice, lava, maze or crypt) and bring out
  what the army guards: the camp is freed and its zone is won. Free all 8 camps to win the war.
  The whole country looks the part: churned brown earth and scorched patches, dead trees, shell
  craters, tank traps, barbed wire, burnt-out tanks (some still burning and smoking), rubble, and a
  dusty haze. Home Field and the towns stay green. When you win, the land heals: the grass and
  leaves come back and the wreckage is cleared.
- **Peacetime (after you win the war):** three of the camps (Old Farm, Pine Hill, Lakeshore Line)
  become new cities (Liberty Harbor, Cliffside City, Peace City). All the fighting stops, and every
  town grows into a real city: blocks of tall buildings (windows light up at night), four avenues
  with street lights, parked cars and more people. **Go inside the buildings:** walk up to a glass
  front door and press **Y**. Take the 🛗 elevator in the back from floor to floor (lobby, apartments
  with a bed you can sleep in, offices, gyms, cafés and arcades) all the way up to the roof for a view
  of the city; from the roof it goes back down to the lobby, and the door takes you outside and 12 businesses open across all six towns. Your new goal:
  - **Help every business:** owners with a ❗ ask a favor: deliver something to another town,
    collect things scattered around the town, or chase off pests. A yellow beam marks where to go.
  - **Get a job:** after you've helped a business, talk to the owner again to work a paid shift
    (Baker, Farmhand, Fishmonger, Mail Carrier, Gym Trainer, Medic Runner, Dock Worker, Delivery
    Driver, Miner, Security Guard, Taxi Driver, Builder). Your jobs show at the top left.
  - **Spend your gold** at the 🛒 shop counters: meals (full health), a gym membership
    (+25 max health), and a rifle or rifle ammo at the gunsmith.
  The rules are in `public/js/game/citizen.js`, drawn by `render/citizen.js`.

- **Dev shortcut (testing peacetime):** when the game runs from this computer or your home network
  (localhost, 192.168.x and so on), the Mega Mix menu has **🛠️ Dev: Skip the war → peacetime**, and
  **F9** in game frees every camp at once. On the public GitHub Pages site both are hidden and do
  nothing (`LOCAL_DEV` in `public/js/main.js`).

- **🪏 Dig tunnels:** pick up the shovel leaning by your front door (one shovel for the whole
  team). Stand still on open flat land and press **Y** to dig down. Underground you can only walk
  where you've dug: **A** digs the wall you're facing (two hits a block), and new blocks sometimes
  turn up buried coins, coal, iron, gold or gems. On a ladder, **Y** climbs out; anywhere else,
  **Y** digs a new way up to the surface. You can't dig under water, and nothing can hurt you
  down there. **🌀 Warp:** every ladder is a warp point. Standing at one underground (or next to its
  hole up top), **X / L** whisks you to your next tunnel exit (in the order you dug them), however far away, so dig
  holes all over the map for fast travel. Your tunnels and the shovel are kept in your saved game (`game/tunnels.js`, drawn
  by `render/tunnels.js`). Dev page: `dev/world.html?dig=1` starts you in a small tunnel network.
- **⚒️ Jackhammer:** it stands on the other side of your front door from the shovel. Walk into it
  to pick it up, then hold **A** underground: it rattles through two blocks at once in under a
  fifth of a second (the shovel takes two slow hits for one), and drills down (**X**) faster too. **B** swaps between the
  jackhammer and the shovel. It can dig a tunnel down from the surface just like the shovel.
- **💣 Dynamite underground:** the Blasting Charge works in your tunnels too: press **View / C**
  down there and it's in the build menu. Five seconds after you set it, it blows out a big round
  room around it, throws up ore, and knocks you back down the tunnel (it never hurts you).
- **⛏️ Your underground home:** your tunnels work like your house. Press **View / C** anywhere
  underground to build: furniture, a 🛏️ bed (**Y** next to it sleeps through the night, or rests by
  day), and workshops and machines too (forge, oven, loom, auto-miner...). Not animals or fields:
  they need the sun. Things have to fit inside the tunnel and keep the ladders clear. You can build
  beds in your house as well.
- **💡 Tunnel lights:** every tunnel lights itself: a lamp on the wall every other block, lanterns
  hanging in big rooms and daylight down each ladder, with warm pools of light and shadow between
  them. A 💡 lamp you build down there lights it up too, and car and excavator headlights shine on top.

The world's rules are in `public/js/game/world.js` (vehicles: `CRAFT`), drawn by `render/world.js`.

## Project layout

```
server.py                 Static web server (Python stdlib); also /healthz for hosting,
                          and /net, which passes messages between online players
Dockerfile                Container for deploying to any server
public/
  index.html, css/        Page, HUD and menus (sized for TVs, with title-safe margins)
  manifest.webmanifest    Makes it an installable app (PWA)
  sw.js                   Offline caching (works on https or localhost)
  js/main.js              Game picker, menus, modes, roster
  js/input.js             Xbox controller + keyboard, rumble
  js/audio.js             Synthesized sound effects (no audio files yet)
  js/net.js               Mega Mix online: the host sends the world, friends send their controls
  js/game/                PURE GAME LOGIC: fighter.js, match.js (teams too), controllers.js (AI),
                          powers.js, air.js (Airplanes), dungeon.js (Dungeon)
  js/render/              Boxing graphics tiers (blocky.js, smooth.js, hd.js), sky.js (Airplanes),
                          dungeon.js (Dungeon)
  js/airui.js             Airplanes HUD, pause and results screens
  js/dungeonui.js         Dungeon HUD, pause and results screens
  vendor/three.module.js  Three.js r170, stored locally so it works offline
  vendor/addons/          Official Three.js add-ons used by HD (bloom, reflections)
  dev/sim.html            Simulates 12 CPU-vs-CPU fights, for balance testing
  dev/modes-sim.html      Plays every mode of both games without graphics (balance and crash check)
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

   Boxing is currently locked to Blocky (see `wantedTier()` in `main.js`); Smooth and HD are
   kept for later. `dev/model.html?g=hd&view=face` still shows close-ups of those fighter models.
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
