# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-06

### Added

- One device per place (5 at most, latitude and longitude, or the house of Gladys), anywhere in
  the oceans, from the WorldTides API: water level now, rising or falling, next tide as text,
  minutes to the next high and low tides and their heights, tidal range. Heights above the chosen
  datum (chart datum by default, LAT, MLLW, MLW, MSL), in metres or feet.
- Credits spared: one request (one credit, 7 days) per created place every 1 to 4 days, kept in
  `/data`; the level in between is interpolated locally.
- Scene triggers: high or low tide (at its time or up to 6 hours before), water above the upper
  threshold and water below the lower threshold (at that time or up to 6 hours before).
- Scene action "get the next tide" (time, height, minutes, sentence).
- Dashboard widget "Next tides": live tiles, tide curve with its high and low tides, next four
  tides, next crossings of the thresholds, each part can be hidden.
- "Check the key" button: validity of the key and credits left, without spending any.
- Texts and documentation in English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-worldtides/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-worldtides/releases/tag/v1.0.0
