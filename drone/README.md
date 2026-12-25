# Allswell ground station — drone photo wall

The ground-station display for the Allswell drones. Each drone carries an Android phone running
[Allswell Cortex](https://github.com/yuchannn/ALLSWELL-CORTEX), which takes photos on a timer and uploads them
over the drone's mesh radio. This app is what they upload to, and what shows them on the TV:

- a **receiver** (`POST /api/photos`) that stores every photo with its metadata on disk, once, however often
  the phone retries;
- a **wall** (`/`) with one tile per drone showing its newest photo with capture time and position, the
  fleet on the left and the list of sightings on the right, updated the moment a photo lands.

Everything on the wall comes from the uploads. The photos carry no classifier output, so the wall shows no
species, confidence, detection box or biomass, and it says so where you would look for them.

## Run it

Node.js 20.9 or newer. Installing and building need internet access (npm packages, fonts); do both before
going to the field. Running needs none.

```bash
cd drone
npm ci
npm run build
WALL_DRONES="ALW-01:1,ALW-02:2" npm start          # all interfaces, port 3000
```

At start-up the station prints where it can be reached:

```
[ground-station] photo store /home/gs/allswell_pelogic/drone/data — 0 photo(s), live
[ground-station] Allswell ground station — live
[ground-station]   roster       ALW-01 (system id 1), ALW-02 (system id 2)
[ground-station]   wall         http://10.223.0.10:3000/
[ground-station]   upload URL   http://10.223.0.10:3000/api/photos   (enter this in Cortex)
```

Stop it with Ctrl+C. Photos already received are still there after a restart.

## On the mesh network

The station is an ordinary HTTP server; it has to be reachable from the phones at an address that does not
change, because that address is typed into each phone.

1. Give the station computer a fixed address on the mesh (the radios' network — `10.223.0.0/16` on the Doodle
   Labs Mesh Rider set-up described in the Cortex README). The examples below use `10.223.0.10`.
2. Choose what to listen on. These are the options of `next start`, passed through `npm start --`:

   | Command | Listens on |
   |---|---|
   | `npm start` | every interface, port 3000 |
   | `npm start -- -p 8080` (or `PORT=8080 npm start`) | every interface, port 8080 |
   | `npm start -- -H 10.223.0.10 -p 3000` | the mesh interface only |

   With `-H <address>` the station answers on that address only — not on `localhost` either, so a browser on
   the station itself must then also use `http://10.223.0.10:3000/`. `-H 127.0.0.1` makes it unreachable for
   the phones; the wall and the start-up log warn when that is the case.
3. Allow inbound TCP on that port in the station's firewall.
4. Check from another machine on the mesh: `curl http://10.223.0.10:3000/api/status` answers with JSON.

Settings, read from the environment when the station starts:

| Variable | Default | |
|---|---|---|
| `WALL_DRONES` | none | Roster of expected aircraft as `CALLSIGN:SYSID` pairs, e.g. `ALW-01:1,ALW-02:2`. Listed aircraft get a tile from the start, in this order. Without a roster a tile appears for each aircraft as it uploads. |
| `WALL_DATA_DIR` | `./data` | Where photos and their metadata are kept. |
| `WALL_MAX_PHOTO_MB` | `32` | Largest JPEG accepted (at most 48). Larger uploads are refused with 413. |
| `WALL_DEMO` | off | `1` starts a demo station, see [Demo station](#demo-station-and-development). |

There is no authentication: anyone who can reach the port can upload and view. The mesh is the trust
boundary, so keep the port off any other network (bind with `-H`, or firewall it).

## Point a Cortex phone at it

In Cortex, set the upload URL to the one the station prints (it is also shown on the wall, top left):

```
http://10.223.0.10:3000/api/photos
```

- The phone must have an address on the mesh network; see "Static IP on USB Ethernet" in the Cortex README.
  Opening `http://10.223.0.10:3000/` in the phone's browser is a quick check that it can reach the station.
- The station speaks plain HTTP. Android only lets an app send cleartext HTTP if the app allows it for that
  host, so Cortex has to permit cleartext traffic to the station's address.
- `droneId` is the drone's callsign and `systemId` the MAVLink system id of the aircraft the phone flies in.
  Both decide which tile a photo goes to, so give every phone its own callsign and put the same pairs in
  `WALL_DRONES`.

To try the station without a phone, from any machine on the mesh:

```bash
curl -X POST http://10.223.0.10:3000/api/photos \
  -F image=@photo.jpg \
  -F photoId=0b5c0a5e-6f0c-4d7e-9a57-2f6f4f0c9b11 \
  -F droneId=ALW-01 -F systemId=1 \
  -F capturedAt=1798171793000 \
  -F lat=-3.1142 -F lon=156.6312 \
  -F altM=401 -F headingDeg=316 \
  -F width=4000 -F height=3000
```

Sent once it answers `201`; sent again unchanged it answers `200` with `"duplicate": true`, and the wall
still shows the photo once.

Without a photo at hand, `npm run sample-photos -- --save ./samples --url http://10.223.0.10:3000` draws a few
frames marked SAMPLE and prints the matching `curl` command for each. Photos uploaded this way are stored like
any other, so point the station at a scratch `WALL_DATA_DIR` while trying it out.

## Upload contract

`POST /api/photos`, `multipart/form-data`:

| Field | | |
|---|---|---|
| `image` | required | The JPEG, as a file part. |
| `photoId` | required | Stable unique id of the photo. A retry sends the same id. At most 200 characters. |
| `droneId` | required | Callsign, e.g. `ALW-01`. Case and surrounding spaces do not matter. |
| `systemId` | required | MAVLink system id, integer 0–255. |
| `capturedAt` | required | Capture time, epoch **milliseconds** UTC. |
| `lat`, `lon` | expected | Decimal degrees. |
| `altM` | optional | Altitude in metres. |
| `headingDeg` | optional | Heading in degrees. |
| `width`, `height` | expected | Pixel size of the image. |

Answers, all JSON:

| Status | Meaning | What the phone should do |
|---|---|---|
| `201` | Stored. `photo` is the stored record, `warnings` lists metadata that was dropped. | Done. |
| `200`, `"duplicate": true` | This `photoId` is already stored; nothing was added. | Done. |
| `400` `invalid_fields` / `not_jpeg` / `malformed_body`, `415` `not_multipart` | The request itself is wrong; `fields` names each problem. | Do not retry unchanged. |
| `409` `photo_id_conflict` | This `photoId` is already stored with different image data. The first copy was kept. | Do not retry; ids must be unique. |
| `413` `too_large` | Larger than `WALL_MAX_PHOTO_MB`. | Do not retry unchanged. |
| `503` `storage_unavailable`, `507` `storage_full`, `500` | The station cannot store photos right now. | Retry later with the same `photoId`. |
| no answer | | Retry with the same `photoId`. |

An upload is refused only when the photo could not be stored, de-duplicated, attributed to a drone or ordered
in time: when a *required* field is missing or invalid. The *expected* fields should always be sent, but a
photo is never lost over them: a missing or out-of-range `lat`/`lon` is stored as "position unknown" (never
as 0, 0) and missing `width`/`height` as unknown. An unparsable `altM` or `headingDeg` is dropped. Each of
these is reported in `warnings` and shown on the wall as unknown.

Refused uploads are counted on the wall (station card, "Refused") together with the latest reason and the
sender's address, and logged by the station.

## The wall on the TV

Open `http://10.223.0.10:3000/` in a current Chrome, Edge, Firefox or Safari on whatever drives the TV, and
make it full screen (the button at the bottom right, or F11). For a dedicated screen, start Chrome or
Chromium in kiosk mode:

```bash
chromium --kiosk --app="http://10.223.0.10:3000/?panels=0"
```

- **Size.** The wall is laid out for a 1280 × 720 screen and scaled to the window, so it looks the same on a
  720p, 1080p or 4K TV. `A−` / `A+` at the bottom right make everything larger or smaller; `Auto` returns to
  the fitted size. As the text grows, first the side panels and then each drone's earlier photos give way, so
  the newest photo of every drone stays large; labels that no longer fit are left out rather than cut short.
- **Layout.** `Grid` shows every drone at equal size; with one or two drones there is room underneath each
  for its earlier photos. `Focus` shows one photo as large as the screen allows and the other drones as
  thumbnails below it. With `Follow newest` on, the large frame switches to whichever drone delivered last;
  with it off, it stays on the drone you choose (click its thumbnail, or press its number).
  `Side panels` (or P) hides the fleet and sightings panels and leaves the screen to the photos.
- **What a tile shows.** Callsign and system id; the newest photo with a camera-style overlay (drone, capture
  date and time in UTC, position, and altitude and heading when the phone sent them); underneath, the capture
  time, how long ago that was, and the position. A tile's border pulses when a photo arrives, and the photo
  carries a NEW tag for its first three minutes. Photos are ordered by capture time, newest first; one that
  arrives late takes its place in that order.
- **Identity.** A tile is one callsign and system id pair. A pair that is not in the roster still gets a
  tile, marked as not in the roster; the same callsign under two system ids, or the same system id under two
  callsigns, is flagged on both tiles rather than merged.
- **Clocks.** Ages are measured against the station's clock, capture times are the phone's. If a photo
  claims to have been taken after the station received it, it is tagged `CLOCK?`: set the clocks.
- **Link.** Bottom left: `LIVE` (photos are pushed to the wall as they are stored), `POLLING` (push
  unavailable, asking every 3 s), `CONNECTING`, or `OFFLINE` with a banner saying the photos shown may be out
  of date. The wall reconnects by itself.
- **Keys.** 1–9 drone · ↑ ↓ through the sightings · F full-screen view of the selected photo (← → in it) ·
  Esc back · P side panels.

The view can be preset in the address, which is handy for a kiosk:

| Parameter | Values | |
|---|---|---|
| `lang` | `zh`, `en` | Language (Traditional Chinese by default). |
| `layout` | `grid`, `focus` | |
| `follow` | `1`, `0` | Focus layout: follow the newest photo. |
| `panels` | `1`, `0` | Side panels. |
| `scale` | `auto`, or a number such as `1.8` | Text and layout size. |

Settings changed on screen are remembered by that browser; parameters in the address win over them.

The browser can only keep the screen awake on `https` or `localhost`. If the TV's browser reaches the station
over plain `http` from another machine, turn off the sleep timer of that machine and of the TV.

## Photos on disk

```
data/
  store.json                                          what this directory holds: live photos or demo samples
  photos/2026-12-25/
    20261225T040953Z_ALW-01_sys1_3fa9c2d41b07.jpg     the JPEG exactly as uploaded
    20261225T040953Z_ALW-01_sys1_3fa9c2d41b07.json    its metadata, field for field as in the contract
```

Folders are by UTC capture date; the folder can be copied off the station as it is. Nothing is ever deleted
automatically. The wall shows the free disk space, and the station refuses uploads with `507` once less than
200 MB is left. To start a mission with an empty wall, stop the station and either move `data/` away or
start with `WALL_DATA_DIR` pointing at a new directory. One station process uses a data directory at a time.

If the data directory cannot be used, or its disk does not answer, the station still starts. It says so in
its log, the wall shows the reason in a red banner, and uploads are refused with `503` (the phones keep
retrying). Once the directory can be used, the station carries on without a restart.

The screen-sized renditions the wall displays are cached under `.next/cache/images` (1 GB at most) and can be
deleted at any time; they are made again from the stored JPEGs when needed.

## Demo station and development

There is no simulated data in the wall. To develop or rehearse without aircraft, run a **demo station**: the
same app with `WALL_DEMO=1`, fed sample photos through the real upload endpoint by a script that stands in
for the phones.

```bash
npm run demo                     # demo station on port 3100 + sample photos every 5 s
npm run demo -- --prod           # the same on the production build (after npm run build)
```

A demo station keeps its photos in `./data-demo` (emptied at each `npm run demo`), says so in a banner across
the wall, and is kept apart from the live one by the `store.json` marker: a demo station will not open a
directory of live photos, and a live station will not show a directory of samples.

`scripts/send-sample-photos.mjs` can also be pointed at a station you started yourself:

```bash
npm run sample-photos -- --url http://localhost:3100 --count 10 --interval 2
npm run sample-photos -- --help
```

It draws frames that say SAMPLE across the picture, uploads them per the contract, and re-sends one in three
with the same `photoId` as a retry would. It refuses to upload to a live station unless given
`--allow-live` — the samples would be stored with the real photos — which is meant for bench-testing a
station that points at a scratch `WALL_DATA_DIR`.

```bash
npm run dev        # development server, live mode, photos in ./data
npm test           # builds, then tests the upload contract against the running server
npm run lint
```

## Other endpoints

| | |
|---|---|
| `GET /api/photos` | The newest photos (newest capture first) and one entry per tile. `?boot=<bootId>&after=<seq>` returns only what arrived since. |
| `GET /api/events` | Server-sent events: `hello`, then `photo` for every newly stored photo, and a `ping` every 10 s. |
| `GET /api/photos/<id>/image` | The JPEG as uploaded. The wall itself shows screen-sized renditions of it, made on demand and cached. |
| `GET /api/status` | Addresses, disk space, counters of received, duplicate and refused uploads. |
