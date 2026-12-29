import { useCallback, useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Crosshair,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { isValidLatLng, parseCoord } from '../lib/geo.ts';

export interface CampusGeofenceValue {
  campusLat: string;
  campusLng: string;
  campusPlaceLabel: string;
  geofenceEnabled: boolean;
  geofenceRadiusMeters: number;
}

interface CampusMapPickerProps {
  value: CampusGeofenceValue;
  onChange: (next: CampusGeofenceValue) => void;
  disabled?: boolean;
  onLocateError?: (message: string) => void;
}

const DEFAULT_CENTER = { lat: -17.8252, lng: 31.0335 };
const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();

function dispatchQuotaExceeded() {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
}

function isQuotaError(err: unknown): boolean {
  const text = err instanceof Error ? err.message : String(err ?? '');
  return (
    text.includes('429') ||
    text.includes('RESOURCE_EXHAUSTED') ||
    text.includes('OVER_QUERY_LIMIT') ||
    text.includes('OverQuotaMapError') ||
    text.includes('QuotaExceededError')
  );
}

interface CircleOverlayProps {
  lat: number | null;
  lng: number | null;
  radiusMeters: number;
  enabled: boolean;
}

function GeofenceCircleOverlay({ lat, lng, radiusMeters, enabled }: CircleOverlayProps) {
  const map = useMap();
  const circleRef = useRef<google.maps.Circle | null>(null);

  useEffect(() => {
    if (!map) return;

    const hasValidPoint = lat !== null && lng !== null && isValidLatLng(lat, lng);
    if (!hasValidPoint) {
      if (circleRef.current) {
        circleRef.current.setMap(null);
        circleRef.current = null;
      }
      return;
    }

    const center = { lat, lng };
    const fillColor = enabled ? '#356DF3' : '#64748b';
    const strokeColor = enabled ? '#2558D9' : '#475569';

    if (!circleRef.current) {
      circleRef.current = new google.maps.Circle({
        map,
        center,
        radius: radiusMeters,
        fillColor,
        fillOpacity: enabled ? 0.16 : 0.08,
        strokeColor,
        strokeOpacity: enabled ? 0.75 : 0.4,
        strokeWeight: 2,
        clickable: false,
      });
    } else {
      circleRef.current.setMap(map);
      circleRef.current.setCenter(center);
      circleRef.current.setRadius(radiusMeters);
      circleRef.current.setOptions({
        fillColor,
        fillOpacity: enabled ? 0.16 : 0.08,
        strokeColor,
        strokeOpacity: enabled ? 0.75 : 0.4,
      });
    }
  }, [map, lat, lng, radiusMeters, enabled]);

  useEffect(() => {
    return () => {
      if (circleRef.current) {
        circleRef.current.setMap(null);
        circleRef.current = null;
      }
    };
  }, []);

  return null;
}

interface MapViewportSyncProps {
  lat: number | null;
  lng: number | null;
  panTrigger: number;
}

function MapViewportSync({ lat, lng, panTrigger }: MapViewportSyncProps) {
  const map = useMap();

  useEffect(() => {
    if (!map || lat === null || lng === null || panTrigger === 0) return;
    if (!isValidLatLng(lat, lng)) return;
    map.panTo({ lat, lng });
    const currentZoom = map.getZoom() ?? 12;
    if (currentZoom < 15) {
      map.setZoom(16);
    }
  }, [map, lat, lng, panTrigger]);

  return null;
}

interface SuggestionItem {
  id: string;
  primaryText: string;
  secondaryText: string;
  prediction: google.maps.places.PlacePrediction;
}

interface PlaceSearchInputProps {
  disabled?: boolean;
  onSelectPlace: (place: { lat: number; lng: number; label: string }) => void;
}

function PlaceSearchInput({ disabled, onSelectPlace }: PlaceSearchInputProps) {
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [retryCounter, setRetryCounter] = useState(0);

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string>('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!placesLib || disabled || trimmed.length < 2) {
      setSuggestions([]);
      setLoading(false);
      if (trimmed.length < 2) {
        setErrorMsg(null);
      }
      return;
    }

    const fetchKey = `${trimmed}::${retryCounter}`;
    if (lastFetchedKeyRef.current === fetchKey) return;

    const timer = window.setTimeout(async () => {
      lastFetchedKeyRef.current = fetchKey;
      setLoading(true);
      setErrorMsg(null);

      try {
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
        }
        const response = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current,
        });
        const items: SuggestionItem[] = [];
        for (const s of response.suggestions ?? []) {
          const pred = s.placePrediction;
          if (!pred) continue;
          const primaryText = pred.mainText?.text || pred.text?.text || '';
          const secondaryText = pred.secondaryText?.text || '';
          if (!primaryText) continue;
          items.push({
            id: pred.placeId || `${primaryText}-${secondaryText}`,
            primaryText,
            secondaryText,
            prediction: pred,
          });
        }
        setSuggestions(items);
        setOpen(true);
      } catch (err) {
        setSuggestions([]);
        if (isQuotaError(err)) {
          dispatchQuotaExceeded();
          setErrorMsg('Place search quota exceeded. Try again shortly or click directly on the map.');
        } else {
          setErrorMsg('Could not load place suggestions. You can still click on the map to set the pin.');
        }
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => window.clearTimeout(timer);
  }, [placesLib, query, disabled, retryCounter]);

  const handleChoose = async (item: SuggestionItem) => {
    setLoading(true);
    setErrorMsg(null);
    setOpen(false);
    try {
      const place = item.prediction.toPlace();
      await place.fetchFields({
        fields: ['location', 'displayName', 'formattedAddress'],
      });
      const loc = place.location;
      if (loc) {
        const lat = loc.lat();
        const lng = loc.lng();
        const label =
          [place.displayName, place.formattedAddress].filter(Boolean).join(', ') ||
          [item.primaryText, item.secondaryText].filter(Boolean).join(', ');
        setQuery(label);
        lastFetchedKeyRef.current = `${label.trim()}::${retryCounter}`;
        onSelectPlace({ lat, lng, label });
      }
      if (placesLib) {
        sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
      } else {
        sessionTokenRef.current = null;
      }
    } catch (err) {
      if (isQuotaError(err)) {
        dispatchQuotaExceeded();
        setErrorMsg('Place lookup quota exceeded. Click on the map to place the campus pin.');
      } else {
        setErrorMsg('Could not retrieve coordinates for that place.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <label className="block text-xs font-semibold text-slate-500 mb-1">
        Search Campus or Workplace Location
      </label>
      <div className="relative">
        <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          disabled={disabled}
          onFocus={() => {
            if (suggestions.length > 0) setOpen(true);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setErrorMsg(null);
          }}
          placeholder="Type school, campus, or office address..."
          className="w-full pl-10 pr-10 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-[#101828] dark:text-slate-100 disabled:opacity-60"
        />
        {loading && (
          <Loader2 className="h-4 w-4 text-[#356DF3] animate-spin absolute right-3.5 top-1/2 -translate-y-1/2" />
        )}
      </div>

      {errorMsg && (
        <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-[#9c6508] dark:text-[#F5A623]">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => {
              lastFetchedKeyRef.current = '';
              setRetryCounter((c) => c + 1);
            }}
            className="inline-flex items-center gap-1 font-semibold underline shrink-0"
          >
            <RefreshCw className="h-3 w-3" />
            Retry
          </button>
        </div>
      )}

      {open && suggestions.length > 0 && (
        <div className="absolute z-30 left-0 right-0 mt-1.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#172133] shadow-xl overflow-hidden max-h-60 overflow-y-auto">
          {suggestions.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => void handleChoose(item)}
              className="w-full text-left px-3.5 py-2.5 hover:bg-[#F5F7FB] dark:hover:bg-[#1e2b42] flex items-start gap-2.5 border-b border-slate-100 dark:border-[#223047] last:border-b-0 transition-colors"
            >
              <MapPin className="h-4 w-4 text-[#356DF3] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#101828] dark:text-slate-100 truncate">
                  {item.primaryText}
                </p>
                {item.secondaryText && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {item.secondaryText}
                  </p>
                )}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function CampusMapPicker({
  value,
  onChange,
  disabled = false,
  onLocateError,
}: CampusMapPickerProps) {
  const [locating, setLocating] = useState(false);
  const [panTrigger, setPanTrigger] = useState(0);

  const latNum = parseCoord(value.campusLat);
  const lngNum = parseCoord(value.campusLng);
  const hasCoords = latNum !== null && lngNum !== null && isValidLatLng(latNum, lngNum);
  const mapCenter = hasCoords ? { lat: latNum, lng: lngNum } : DEFAULT_CENTER;

  const updatePoint = useCallback(
    (lat: number, lng: number, label?: string, pan = false) => {
      onChange({
        ...value,
        campusLat: lat.toFixed(6),
        campusLng: lng.toFixed(6),
        campusPlaceLabel: label !== undefined ? label : value.campusPlaceLabel,
      });
      if (pan) {
        setPanTrigger((t) => t + 1);
      }
    },
    [onChange, value],
  );

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      onLocateError?.('Location services are not available in this browser.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        updatePoint(pos.coords.latitude, pos.coords.longitude, value.campusPlaceLabel || 'Current campus location', true);
      },
      () => {
        setLocating(false);
        onLocateError?.('Could not read your location. Allow location permission or click on the map.');
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 },
    );
  };

  const handleClear = () => {
    onChange({
      campusLat: '',
      campusLng: '',
      campusPlaceLabel: '',
      geofenceEnabled: false,
      geofenceRadiusMeters: value.geofenceRadiusMeters || 250,
    });
  };

  const radius = Math.max(50, Math.min(5000, Math.round(value.geofenceRadiusMeters || 250)));

  return (
    <div className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <MapPin className="h-4.5 w-4.5 text-[#356DF3]" />
            <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
              Campus Check-In Geofence (Optional)
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Pin your school or workplace location and radius. Scans outside this radius are{' '}
            <span className="font-semibold text-[#101828] dark:text-slate-200">
              flagged for review, never blocked
            </span>
            .
          </p>
        </div>

        <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0 cursor-pointer">
          <span>{value.geofenceEnabled ? 'Flagging On' : 'Flagging Off'}</span>
          <button
            type="button"
            role="switch"
            aria-checked={value.geofenceEnabled}
            disabled={disabled}
            onClick={() =>
              onChange({
                ...value,
                geofenceEnabled: !value.geofenceEnabled,
              })
            }
            className={`relative h-6 w-11 rounded-full transition-colors disabled:opacity-50 ${
              value.geofenceEnabled ? 'bg-[#356DF3]' : 'bg-slate-200 dark:bg-[#223047]'
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                value.geofenceEnabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </label>
      </div>

      {MAPS_API_KEY ? (
        <APIProvider apiKey={MAPS_API_KEY} language="en">
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1 min-w-0">
                <PlaceSearchInput
                  disabled={disabled}
                  onSelectPlace={({ lat, lng, label }) => updatePoint(lat, lng, label, true)}
                />
              </div>
              <button
                type="button"
                disabled={disabled || locating}
                onClick={handleUseCurrentLocation}
                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#172133] hover:bg-slate-50 dark:hover:bg-[#1e2b42] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
              >
                {locating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#356DF3]" />
                ) : (
                  <Crosshair className="h-3.5 w-3.5 text-[#356DF3]" />
                )}
                Use My Location
              </button>
            </div>

            <div className="h-[340px] w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-[#223047] bg-slate-100 dark:bg-[#172133]">
              <GoogleMap
                mapId="DEMO_MAP_ID"
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                defaultCenter={mapCenter}
                defaultZoom={hasCoords ? 16 : 12}
                gestureHandling="cooperative"
                streetViewControl={false}
                mapTypeControl={false}
                className="h-full w-full"
                onClick={(ev) => {
                  if (disabled) return;
                  const ll = ev.detail.latLng;
                  if (ll) {
                    updatePoint(ll.lat, ll.lng, value.campusPlaceLabel || undefined, false);
                  }
                }}
              >
                {hasCoords && (
                  <AdvancedMarker
                    position={{ lat: latNum, lng: lngNum }}
                    draggable={!disabled}
                    title={value.campusPlaceLabel || 'Campus Pin'}
                    onDragEnd={(ev) => {
                      if (disabled || !ev.latLng) return;
                      updatePoint(ev.latLng.lat(), ev.latLng.lng(), value.campusPlaceLabel || undefined, false);
                    }}
                  >
                    <Pin
                      background="#356DF3"
                      borderColor="#101828"
                      glyphColor="#FFFFFF"
                    />
                  </AdvancedMarker>
                )}
                <GeofenceCircleOverlay
                  lat={latNum}
                  lng={lngNum}
                  radiusMeters={radius}
                  enabled={value.geofenceEnabled}
                />
                <MapViewportSync lat={latNum} lng={lngNum} panTrigger={panTrigger} />
              </GoogleMap>
            </div>
          </div>
        </APIProvider>
      ) : (
        <div className="rounded-xl border border-[#F5A623]/40 bg-[#F5A623]/10 px-4 py-3 text-xs text-[#925e04] dark:text-[#F5A623] flex items-start gap-2.5">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Interactive map preview unavailable</p>
            <p className="mt-0.5 opacity-90">
              You can still set or adjust campus coordinates manually below, or use your browser location.
            </p>
          </div>
        </div>
      )}

      {/* Coordinates, Label, and Radius Controls */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-1">
        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-slate-500 mb-1">Campus Place Label</label>
          <input
            value={value.campusPlaceLabel}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, campusPlaceLabel: e.target.value })}
            placeholder="e.g. Main Gate, East Wing Campus"
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-500 mb-1">Latitude</label>
          <input
            type="text"
            inputMode="decimal"
            disabled={disabled}
            value={value.campusLat}
            onChange={(e) => onChange({ ...value, campusLat: e.target.value })}
            placeholder="-17.825200"
            className="w-full px-3.5 py-2.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] tabular-nums"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-500 mb-1">Longitude</label>
          <input
            type="text"
            inputMode="decimal"
            disabled={disabled}
            value={value.campusLng}
            onChange={(e) => onChange({ ...value, campusLng: e.target.value })}
            placeholder="31.033500"
            className="w-full px-3.5 py-2.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] tabular-nums"
          />
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-[#1f2c42]">
        <div className="flex-1 max-w-md space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-500">Check-In Radius</span>
            <span className="font-mono font-semibold text-[#101828] dark:text-slate-100 tabular-nums">
              {radius >= 1000 ? `${(radius / 1000).toFixed(2)} km` : `${radius} m`}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={50}
              max={5000}
              step={25}
              disabled={disabled}
              value={radius}
              onChange={(e) =>
                onChange({
                  ...value,
                  geofenceRadiusMeters: Number(e.target.value),
                })
              }
              className="flex-1 accent-[#356DF3]"
            />
            <input
              type="number"
              min={50}
              max={5000}
              step={25}
              disabled={disabled}
              value={radius}
              aria-label="Geofence radius in meters"
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n)) {
                  onChange({
                    ...value,
                    geofenceRadiusMeters: Math.max(50, Math.min(5000, Math.round(n))),
                  });
                }
              }}
              className="w-24 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] tabular-nums"
            />
          </div>
        </div>

        <div className="flex items-center gap-3">
          {!MAPS_API_KEY && (
            <button
              type="button"
              disabled={disabled || locating}
              onClick={handleUseCurrentLocation}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#223047] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-[#172133]"
            >
              <Crosshair className="h-3.5 w-3.5 text-[#356DF3]" />
              Use My Location
            </button>
          )}
          {hasCoords && !disabled && (
            <button
              type="button"
              onClick={handleClear}
              className="px-3 py-2 rounded-xl text-xs font-semibold text-[#E5484D] hover:bg-[#E5484D]/10 inline-flex items-center gap-1.5 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Pin
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
