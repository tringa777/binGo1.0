import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { StyleSheet } from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";
import Svg, { Circle, Path } from "react-native-svg";
import { getFillLevel, type FillLevel } from "../../lib/binFill";
import { FILL_LOOK } from "../fill";
import { colors } from "../theme";
import type { MapCanvasHandle, MapCanvasProps } from "./MapCanvas.types";
import { PIN } from "./pin";

const ZOOM = { latitudeDelta: 0.014, longitudeDelta: 0.014 };

type BinPinProps = {
  latitude: number;
  longitude: number;
  level: FillLevel;
  damaged: boolean;
  selected: boolean;
  label: string;
  onPress: () => void;
};

function BinPin({ latitude, longitude, level, damaged, selected, label, onPress }: BinPinProps) {
  // Android snapshots custom markers. Keep that on just long enough to catch
  // the first drawing, because leaving it on makes the whole map stutter.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(true), 800);
    return () => clearTimeout(timer);
  }, []);

  const { color } = FILL_LOOK[level];
  const waste = PIN.waste[level];
  const scale = selected ? 1.3 : 1;

  return (
    <Marker
      coordinate={{ latitude, longitude }}
      anchor={{ x: 0.5, y: 1 }}
      centerOffset={{ x: 0, y: (-PIN.height * scale) / 2 }}
      tracksViewChanges={!settled}
      zIndex={selected ? 10 : 1}
      onPress={onPress}
      accessibilityLabel={label}
    >
      <Svg width={PIN.width * scale} height={PIN.height * scale} viewBox={PIN.viewBox}>
        <Path d={PIN.drop} fill={color} stroke="#fff" strokeWidth={2.5} />
        <Path d={PIN.lid} stroke="#fff" strokeWidth={2.5} strokeLinecap="round" />
        <Path d={PIN.bin} fill={color} stroke="#fff" strokeWidth={2.2} strokeLinejoin="round" />
        {waste ? <Path d={waste} fill="#fff" /> : null}
        {level === "unknown" ? (
          <Path d={PIN.question} fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" />
        ) : null}
        {damaged ? (
          <>
            <Circle cx={36} cy={9} r={7.5} fill={colors.ink} stroke="#fff" strokeWidth={2} />
            <Path d="M36 5.500 V9.500 M36 12.300 V12.400" stroke="#fff" strokeWidth={2} strokeLinecap="round" />
          </>
        ) : null}
      </Svg>
    </Marker>
  );
}

export const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(function MapCanvas(
  { bins, selectedId, location, initialCenter, route, describeBin, onSelectBin, onPickPoint },
  ref,
) {
  const mapRef = useRef<MapView | null>(null);

  useImperativeHandle(ref, () => ({
    focus: (point) => mapRef.current?.animateToRegion({ ...point, ...ZOOM }, 500),
    fit: (points) =>
      mapRef.current?.fitToCoordinates(points, {
        edgePadding: { top: 170, right: 60, bottom: 240, left: 60 },
        animated: true,
      }),
  }));

  return (
    <MapView
      ref={mapRef}
      style={StyleSheet.absoluteFill}
      initialRegion={{ ...initialCenter, ...ZOOM }}
      onPress={({ nativeEvent }) => {
        // Tapping a pin is reported here too.
        if (nativeEvent.action !== "marker-press") onPickPoint?.(nativeEvent.coordinate);
      }}
      showsUserLocation={location !== null}
      showsMyLocationButton={false}
      toolbarEnabled={false}
      showsPointsOfInterests={false}
    >
      {route.length > 1 ? (
        <>
          <Polyline coordinates={route} strokeColor="#fff" strokeWidth={10} />
          <Polyline coordinates={route} strokeColor={colors.forest} strokeWidth={5} />
        </>
      ) : null}
      {bins.map((bin) => {
        const level = getFillLevel(bin);
        const damaged = bin.currentStatus === "damaged";
        const selected = bin.id === selectedId;
        return (
          <BinPin
            // Remounted when its look changes, so Android takes a new snapshot.
            key={`${bin.id}:${level}:${damaged}:${selected}`}
            latitude={bin.latitude}
            longitude={bin.longitude}
            level={level}
            damaged={damaged}
            selected={selected}
            label={describeBin(bin)}
            onPress={() => onSelectBin(bin)}
          />
        );
      })}
    </MapView>
  );
});
