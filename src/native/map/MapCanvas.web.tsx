import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import L from "leaflet";
import { MapContainer, Marker, Polyline, TileLayer, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { getFillLevel, type FillLevel } from "../../lib/binFill";
import { colors } from "../theme";
import type { LatLon, MapCanvasHandle, MapCanvasProps } from "./MapCanvas.types";
import { PIN, pinSvg } from "./pin";

const ZOOM = 15;

// CARTO's Voyager style is calmer than plain OpenStreetMap tiles, so the pins
// stand out. It needs a key; without one the free OSM tiles are used.
const CARTO_API_KEY = process.env.EXPO_PUBLIC_CARTO_API_KEY;
const OSM_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const TILES = CARTO_API_KEY
  ? {
      url: `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=${CARTO_API_KEY}`,
      attribution: `${OSM_CREDIT} &copy; <a href="https://carto.com/attributions">CARTO</a>`,
      subdomains: "abcd",
    }
  : {
      url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      attribution: OSM_CREDIT,
      subdomains: "abc",
    };

const userIcon = L.divIcon({
  className: "",
  html: `<div style="box-sizing:border-box;width:24px;height:24px;border-radius:50%;background:#2B7FD4;border:3px solid #fff;box-shadow:0 0 0 7px rgba(43,127,212,.22),0 1px 5px rgba(0,0,0,.4)"></div>`,
  iconSize: [24, 24],
  iconAnchor: [12, 12],
});

const iconCache = new Map<string, L.DivIcon>();

function binIcon(level: FillLevel, damaged: boolean, selected: boolean): L.DivIcon {
  const key = `${level}:${damaged}:${selected}`;
  let icon = iconCache.get(key);
  if (!icon) {
    const scale = selected ? 1.3 : 1;
    icon = L.divIcon({
      className: "",
      html: `<div style="filter:drop-shadow(0 3px 3px rgba(23,53,42,.35))">${pinSvg(level, damaged, scale)}</div>`,
      iconSize: [PIN.width * scale, PIN.height * scale],
      iconAnchor: [(PIN.width * scale) / 2, PIN.height * scale],
    });
    iconCache.set(key, icon);
  }
  return icon;
}

const toPair = (point: LatLon): [number, number] => [point.latitude, point.longitude];

function PickPoint({ onPick }: { onPick: (point: LatLon) => void }) {
  const map = useMapEvents({
    click: (event) => onPick({ latitude: event.latlng.lat, longitude: event.latlng.lng }),
  });
  // MapContainer only reads its style once, so the cursor is set here.
  useEffect(() => {
    const { style } = map.getContainer();
    style.cursor = "crosshair";
    return () => {
      style.cursor = "";
    };
  }, [map]);
  return null;
}

export const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(function MapCanvas(
  { bins, selectedId, location, initialCenter, route, describeBin, onSelectBin, onPickPoint },
  ref,
) {
  const mapRef = useRef<L.Map | null>(null);

  useImperativeHandle(ref, () => ({
    focus: (point) => mapRef.current?.flyTo(toPair(point), ZOOM + 1, { duration: 0.6 }),
    fit: (points) =>
      mapRef.current?.fitBounds(L.latLngBounds(points.map(toPair)), {
        paddingTopLeft: [50, 170],
        paddingBottomRight: [50, 220],
      }),
  }));

  return (
    <MapContainer
      ref={mapRef}
      center={toPair(initialCenter)}
      zoom={ZOOM}
      zoomControl={false}
      // zIndex 0 keeps Leaflet's own layers underneath the floating controls.
      style={{ position: "absolute", inset: 0, zIndex: 0 }}
    >
      <TileLayer {...TILES} />
      {onPickPoint ? <PickPoint onPick={onPickPoint} /> : null}
      {route.length > 1 ? (
        <>
          <Polyline positions={route.map(toPair)} pathOptions={{ color: "#fff", weight: 10 }} />
          <Polyline positions={route.map(toPair)} pathOptions={{ color: colors.forest, weight: 5 }} />
        </>
      ) : null}
      {location ? <Marker position={toPair(location)} icon={userIcon} interactive={false} /> : null}
      {bins.map((bin) => (
        <Marker
          // Leaflet only reads title and alt once, so a new description needs a new marker.
          key={`${bin.id}:${describeBin(bin)}`}
          position={toPair(bin)}
          icon={binIcon(getFillLevel(bin), bin.currentStatus === "damaged", bin.id === selectedId)}
          title={describeBin(bin)}
          alt={describeBin(bin)}
          zIndexOffset={bin.id === selectedId ? 1000 : 0}
          eventHandlers={{ click: () => onSelectBin(bin) }}
        />
      ))}
    </MapContainer>
  );
});
