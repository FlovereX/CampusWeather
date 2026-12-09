# Campus Weather

Broadcast weather graphics for college newscasts, for macOS and Windows.

Campus Weather turns live National Weather Service data into clean 1920×1080 graphics that a
student newscast can take straight to air or export as PNGs. It is free for any U.S. school.

Originally built for Chattanooga State Community College. Developed by FlovereX.

## What it does

- **Graphics:** current conditions, today's forecast, hourly, 7-day, radar, and weather alerts,
  branded with your show's name.
- **Live output:** a separate, chrome-less Broadcast Output window for the display that feeds
  your switcher, with cut, dissolve, and fade-through-black transitions.
- **Rundown control:** step through the graphics with on-screen buttons, the keyboard, or a
  presentation clicker.
- **Animated radar:** a loop of recent NOAA radar frames over a map of your area.
- **Manual overrides:** reword any value before it goes to air; overrides survive refreshes.
- **Export:** single graphics or a dated newscast package of PNGs at exactly 1920×1080.
- **Presenter ID:** an optional name lower third, and a safe area for a chroma-keyed presenter.
- **Automatic refresh:** weather, alerts, and radar update every 10 minutes.

## Install

Download the installer for your computer from the
[latest release](https://github.com/FlovereX/CampusWeather/releases/latest):

- **Windows:** run the `.exe`. Windows may show a SmartScreen warning because the app is not
  code-signed; choose **More info**, then **Run anyway**.
- **macOS:** open the `.dmg` and drag Campus Weather to Applications. The app is not signed with
  an Apple Developer ID, so the first time, right-click it and choose **Open**.

## First launch

A short setup asks for:

1. **Your school**, found by name, which sets the forecast and radar location.
2. **Graphics branding:** the show name on every graphic and the short label on the radar map.
3. **The broadcast display** that feeds your switcher.
4. **Presenters** (optional).

Everything can be changed later in Settings.

## Updates

- **Windows:** new versions download in the background and install when the app is closed.
- **macOS:** the app shows a notice with a download link when a new version is available.

## Requirements and limits

- Forecasts, alerts, and radar come from the U.S. National Weather Service and NOAA, so the
  app works for locations in the United States only.
- An internet connection is required.

## Data sources

- Forecasts, observations, and alerts: [National Weather Service](https://www.weather.gov/documentation/services-web-api)
- Radar: NOAA MRMS base reflectivity
- Base map and school search: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors

## Development

The app is in [`desktop/`](desktop/); see its [README](desktop/README.md) for how to run it
from source, build installers, and publish a release.
