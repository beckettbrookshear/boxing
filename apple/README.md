# Private Mac and Apple TV builds

These are personal-device builds. The Mac app starts the existing game server
on port 8080 and binds it to the local network so the Apple TV can reach it.
The game is not uploaded to a hosting service. Do not configure router port
forwarding for port 8080; keep the Mac and Apple TV on your trusted home network.

## Requirements

- A Mac with Xcode 15 or newer and Python 3 available as `python3`.
- An Apple ID signed in to Xcode for installing a development build on your own
  Apple TV. A free Personal Team signature may need refreshing after seven days.
- A Bluetooth or USB game controller paired with the Apple TV. The Siri Remote
  can navigate and make basic button inputs, but a full controller is best for
  gameplay.

## Build and install

1. Open `apple/BlockBrawlers.xcodeproj` in Xcode.
2. Select the `BlockBrawlersMac` scheme, choose **My Mac**, and run it. The app
   starts the server and opens the game in a window. Allow incoming local
   network connections if macOS asks.
3. Select the `BlockBrawlersTV` scheme, choose your paired Apple TV, select your
   Personal Team under **Signing & Capabilities**, and run it. Enable Developer
   Mode on the Apple TV if Xcode asks.
4. On Apple TV, enter the Mac's LAN address shown by `server.py` on port `8080`,
   for example `http://192.168.1.20:8080`. The Mac app must stay open while you
   play on Apple TV.

The game saves on the Mac that hosts it, so progress and settings are shared
between the Mac app and Apple TV. The Apple TV wrapper forwards paired controller
input to the existing gamepad controls.

If Xcode reports signing errors, set a unique bundle identifier and select your
Personal Team for both app targets. These targets are intended for personal
installation, not App Store distribution.