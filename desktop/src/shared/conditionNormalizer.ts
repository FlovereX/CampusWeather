interface PrecipitationSignal {
  type: string
  isSignificant: boolean
}

function precipitationSignal(text: string): PrecipitationSignal | null {
  const lowProbabilityQualifiers = ['slight chance', 'isolated', 'patchy', 'flurries']
  const isLowProbability = lowProbabilityQualifiers.some((q) => text.includes(q))

  if (text.includes('thunderstorm') || text.includes('tstorm')) {
    return { type: 'STORMS', isSignificant: true }
  }
  if (text.includes('snow') || text.includes('sleet') || text.includes('ice') || text.includes('freezing')) {
    return { type: 'SNOW', isSignificant: !isLowProbability }
  }
  if (text.includes('shower') || text.includes('rain') || text.includes('drizzle')) {
    return { type: 'SHOWERS', isSignificant: !isLowProbability }
  }
  return null
}

function skyLabel(text: string): string | null {
  if (text.includes('mostly sunny')) return 'MOSTLY SUNNY'
  // Checked before plain "sunny", which would otherwise swallow it.
  if (text.includes('partly cloudy') || text.includes('partly sunny')) return 'PARTLY CLOUDY'
  if (text.includes('sunny')) return 'SUNNY'
  if (text.includes('mostly clear')) return 'MOSTLY CLEAR'
  if (text.includes('clear')) return 'CLEAR'
  if (text.includes('mostly cloudy')) return 'MOSTLY CLOUDY'
  if (text.includes('cloudy') || text.includes('overcast')) return 'CLOUDY'
  if (text.includes('fog')) return 'FOGGY'
  if (text.includes('haze')) return 'HAZY'
  if (text.includes('windy') || text.includes('breezy')) return 'WINDY'
  return null
}

// Last resort for phrasing we don't recognize; kept short so it never overflows a column.
function fallbackLabel(raw: string): string {
  return raw
    .toUpperCase()
    .split(' ')
    .filter((word) => word.length > 0)
    .slice(0, 2)
    .join(' ')
}

/**
 * Converts verbose NWS forecast phrasing into short, broadcast-friendly labels
 * (e.g. "Chance Showers And Thunderstorms" -> "STORMS POSSIBLE") so 7-day
 * columns and other tight layouts never clip or overlap.
 */
export function broadcastLabel(rawForecast: string): string {
  const normalized = rawForecast.toLowerCase()

  // "X then Y" describes a change during the period; the second half usually matters
  // more for a TV audience, but only if it's a meaningful precipitation risk.
  const thenIndex = normalized.indexOf(' then ')
  if (thenIndex !== -1) {
    const first = normalized.slice(0, thenIndex)
    const second = normalized.slice(thenIndex + ' then '.length)

    const secondPrecip = precipitationSignal(second)
    if (secondPrecip?.isSignificant) return `PM ${secondPrecip.type}`
    const sky = skyLabel(first)
    if (sky) return sky
    const firstPrecip = precipitationSignal(first)
    if (firstPrecip?.isSignificant) return `${firstPrecip.type} POSSIBLE`
    return fallbackLabel(rawForecast)
  }

  const precip = precipitationSignal(normalized)
  if (precip?.isSignificant) {
    const isUncertain = normalized.includes('chance') || normalized.includes('isolated')
    return isUncertain ? `${precip.type} POSSIBLE` : precip.type
  }

  return skyLabel(normalized) ?? fallbackLabel(rawForecast)
}
