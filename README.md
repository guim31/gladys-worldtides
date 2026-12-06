# WorldTides for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) external integration that brings the **tide
predictions of [WorldTides](https://www.worldtides.info)** for **any point of the oceans**: next
high and low tides, water level now, rising or falling, tidal range, and scene triggers before a
tide or when the water crosses a threshold. It needs a WorldTides **API key**, paid by the credit
(one credit per place and per day by default, a few free at registration).

Free integrations cover some coasts: [**Marées France**](https://github.com/William-De71/gladys-marees-france)
by William-De71 (French harbours, with the coefficients),
[**NOAA Tides**](https://github.com/guim31/gladys-noaa-tides) (United States) and
[**Marégraphes**](https://github.com/guim31/gladys-maregraphes) (water level measured by the SHOM
tide gauges in France). WorldTides is for the rest of the world. Its devices, triggers and widget
follow NOAA Tides.

> **Not for navigation.** Astronomical predictions, without wind or pressure. Not affiliated with
> WorldTides.
>
> **Developed without a WorldTides key: feedback welcome.** Built from the API documentation,
> tested against a fake server faithful to it and the real answers of the service to an invalid
> key.

## Features

- **One device per place** (5 at most, given by latitude and longitude, or the house of Gladys):
  water level now, tide (rising / falling), next tide as text, minutes to the next high and low
  tides and their heights, tidal range. Heights above the datum of your choice (chart datum by
  default, LAT, MLLW, MLW, MSL), in metres or feet.
- **Scene triggers**: high or low tide (at its time or up to 6 h before); water above the upper
  threshold, water below the lower threshold (at that time or up to 6 h before).
- **Scene action**: get the next tide (time, height, minutes, sentence) for the following actions.
- **Dashboard widget** "Next tides": live tiles, the tide curve with its high and low tides and a
  "now" marker, the next four tides, the next crossings of the thresholds; each part can be
  hidden.
- **Check the key**: validity and credits left, from the free account endpoint.
- Texts in English, French, German and Spanish.

## Requirements

- Gladys Assistant 5.1.0 or later.
- A WorldTides account and its API key ([register](https://www.worldtides.info/register),
  [prices](https://www.worldtides.info/developer)).
- Internet access to `www.worldtides.info`.

## Installation

1. In Gladys, open **Integrations → Install from GitHub** and enter
   `https://github.com/guim31/gladys-worldtides` (or install it from the catalog once it is
   listed). The install screen shows the **location** access it asks for (the house is the place
   followed when you enter none).
2. In **Configuration**, paste the **API key**, enter your **places** (`Saint-Malo: 48.64, -2.03`,
   one per line), choose the datum, then save. **Check the key** shows the credits left.
3. Open the **Discover** tab and press **Add to Gladys** on the places. WorldTides is asked only
   for the places added.

The user guide is in [`docs/en.md`](docs/en.md) ([français](docs/fr.md), [Deutsch](docs/de.md),
[español](docs/es.md)); Gladys links it from the Configuration screen.

## How it works

```
Integration container ──HTTPS──▶ www.worldtides.info
      │                            /api/v3?extremes&lat&lon&datum&start&length=604800   1 credit,
      │                                                       each created place, once a day
      │                            /api/account/v1            free, when the key changes or on "Check the key"
      │ SDK (WebSocket + host API)
      ▼
Gladys core ── devices, states, scene events, scene action, widget
```

- One request per created place every 1 to 4 days (setting) gives the high and low tides of 7
  days, for one credit. The water level in between is computed by the cosine interpolation of the
  tide tables instead of buying the heights (a second credit). The answers are kept in `/data`: a
  restart costs nothing.
- Devices are published with `should_poll: false`: the integration computes the states every
  minute and publishes only the changes, plus a heartbeat every 12 hours.
- Scene events are computed from the predictions, one per offset chosen in the manifest (scene
  filters only compare by equality); the threshold crossings are solved exactly on the cosine
  curve. A container stopped for more than 15 minutes does not replay the events it missed.
- Failures: a refused key stops the requests until it changes; no credits left, retried every 6
  hours; HTTP 429, after `Retry-After`; an outage, every 30 minutes.

## Limitations

- Paid service. Predictions only: no measured level, surge or currents. No tide coefficient (it
  is defined for Brest only).
- The level between a high and a low tide is interpolated (a few centimetres off).
- Times are shown in the timezone of Gladys, not of the place.
- Tested against a fake WorldTides and the SDK's fake Gladys; not yet with a real key nor on a
  real Gladys instance: feedback welcome. The error string of an account without credits is not
  documented: the integration recognises the usual words ("credit", "balance", "quota"…) and HTTP 402.

## Development

Node.js 22+, ESM, no build step. The only runtime dependency is
[`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js).

```bash
npm install
npm test              # node --test, against the SDK's fake Gladys and a fake WorldTides
npm run lint
npm run format:check
npx github:GladysAssistant/integration-store --skip-image-check .   # store validator
```

```
index.js              SDK wiring (src/app.js registers the handlers)
src/app.js            handlers → monitor, "Check the key", scene action, widget
src/monitor.js        followed places, requests and credits, states, scene triggers
src/worldtides.js     WorldTides client, parsing, kinds of errors
src/tides.js          tide arithmetic (level, next tide, trend, range, threshold crossings)
src/devices.js        Gladys device of a place (features, names)
src/widgets.js        dashboard widget
src/messages.js       texts and formats, four languages
src/http.js, store.js, config.js
test/fixtures/worldtides/  error answers recorded on 06/12/2026, documented account answer,
                           40 days of synthetic high and low tides (Brest, Dakar)
```

Versions are bumped by the **Release** workflow (Actions → Release), never by hand.

## Credits

- Data: **WorldTides** (Brainware LLC). "Tidal data retrieved from www.worldtides.info. Copyright
  (c) 2014-2026 Brainware LLC. Licensed for use of individual spatial coordinates on behalf of/by
  an end-user." Each answer carries the copyrights of its sources.
- [NOAA Tides](https://github.com/guim31/gladys-noaa-tides) and
  [Marées France](https://github.com/William-De71/gladys-marees-france) by William-De71, for the
  design of the devices, triggers and widget.
- Home Assistant has an equivalent integration,
  [`worldtidesinfo`](https://www.home-assistant.io/integrations/worldtidesinfo/) (Apache-2.0); no
  code copied.
- The cover shows the WorldTides globe logo, from the site's
  [web app icon](https://www.worldtides.info/web-app-manifest-512x512.png), to name the data
  source; its use here implies no endorsement.

Not affiliated with WorldTides.

## License

Apache-2.0, see [LICENSE](LICENSE).
