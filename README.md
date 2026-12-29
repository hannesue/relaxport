# Nook
Find places to relax at airports, free or paid, and get guided there.

## Run it
Static web app, no build step, no API keys. Locally: `python3 -m http.server` and open http://localhost:8000.
On GitHub: Settings → Pages → Deploy from a branch → `main` / root. GPS needs the https address Pages gives you.
Add to your phone's home screen to use it like an app.

## What works
- Map of scheduled-service airports, nearest one picked from your location
- Free / Paid switch, hand-collected spots for 12 airports with sources (`data/spots.json`)
- Other airports: live lookup on OpenStreetMap (no reviews)
- 3D guide with route, floor switching, GPS follow and preview walk

## Limits
- Indoor routes depend on what OpenStreetMap volunteers have mapped; some airports have little or nothing
- Phone GPS drifts indoors and cannot detect the floor
- Security, passport control and closed doors are not modelled
- Prices and hours change; check before you pay

## Data and libraries
Airports: OurAirports (public domain). Map: OpenFreeMap, © OpenStreetMap contributors. MapLibre GL, three.js.

## iPhone app
On a Mac with Xcode and Node 22+:

    git clone https://github.com/hannesue/relaxport && cd relaxport
    npm ci
    npm run ios

In Xcode: select the App target, open Signing & Capabilities, pick your Team, plug in the iPhone and press Run.
With a free Apple account the app stops opening after 7 days; run it again. The $99/year Apple Developer Program adds TestFlight.
After changing web files, run `npm run ios` again.
