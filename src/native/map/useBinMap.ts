import { useCallback, useEffect, useRef, useState } from "react";
import * as Location from "expo-location";
import { useFocusEffect } from "expo-router";
import { useAuth } from "../../lib/AuthContext";
import { pickBestBin } from "../../lib/binFill";
import {
  addBinToDatabase,
  applyReport,
  fetchBinReports,
  loadBins,
  logDeposit,
  removeBinFromDatabase,
  reportBinStatus,
  subscribeToBinsRealtimeUpdates,
  type BinMarker,
  type BinReport,
  type BinReportStatus,
  type RealtimeConnectionStatus,
} from "../../lib/bins";
import { distanceInMeters } from "../../lib/geo";
import { useI18n } from "../../lib/i18n/I18nContext";
import { clearActiveRoute, getActiveRoute } from "../../lib/route";
import type { LatLon } from "./MapCanvas.types";

export type BinRoute = {
  destination: BinMarker;
  /** Empty until the route has been worked out. */
  points: LatLon[];
  distanceMeters: number | null;
};

/** Ignore GPS jitter while standing still. */
const MIN_MOVE_METERS = 2;
/** Two bins closer than this are the same bin. */
const SAME_BIN_METERS = 3;

async function fetchWalkingRoute(from: LatLon, to: LatLon): Promise<Omit<BinRoute, "destination">> {
  const straightLine = {
    points: [from, { latitude: to.latitude, longitude: to.longitude }],
    distanceMeters: distanceInMeters(from.latitude, from.longitude, to.latitude, to.longitude),
  };

  try {
    const response = await fetch(
      `https://router.project-osrm.org/route/v1/foot/${from.longitude},${from.latitude};${to.longitude},${to.latitude}?overview=full&geometries=geojson`,
    );
    if (!response.ok) return straightLine;

    const route = (await response.json())?.routes?.[0];
    const line: unknown = route?.geometry?.coordinates;
    if (!Array.isArray(line) || line.length < 2) return straightLine;

    const street: LatLon[] = line.map(([longitude, latitude]: [number, number]) => ({ latitude, longitude }));
    const [start, end] = [street[0], street[street.length - 1]];
    return {
      // The router snaps to streets, so join both ends to the real points.
      points: [from, ...street, straightLine.points[1]],
      distanceMeters:
        Number(route.distance) +
        distanceInMeters(from.latitude, from.longitude, start.latitude, start.longitude) +
        distanceInMeters(end.latitude, end.longitude, to.latitude, to.longitude),
    };
  } catch {
    return straightLine;
  }
}

/** Everything the map screen knows and can do, without any of its looks. */
export function useBinMap() {
  const { t } = useI18n();
  const { user } = useAuth();
  const [location, setLocation] = useState<LatLon | null>(null);
  const [locating, setLocating] = useState(true);
  const [bins, setBins] = useState<BinMarker[]>([]);
  const [binsLoaded, setBinsLoaded] = useState(false);
  const [connection, setConnection] = useState<RealtimeConnectionStatus>("connected");
  const [message, setMessage] = useState<string | null>(null);
  const [route, setRoute] = useState<BinRoute | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reports, setReports] = useState<BinReport[] | null>(null);
  const [saving, setSaving] = useState(false);
  const routeRequest = useRef(0);
  // Mirrors `location` so that routing doesn't restart every time you move.
  const locationRef = useRef<LatLon | null>(null);

  const selectedBin = bins.find((bin) => bin.id === selectedId) ?? null;

  useEffect(() => {
    let cancelled = false;
    let subscription: Location.LocationSubscription | null = null;

    const moveTo = ({ latitude, longitude }: LatLon) => {
      const previous = locationRef.current;
      const isJitter =
        previous !== null &&
        distanceInMeters(previous.latitude, previous.longitude, latitude, longitude) < MIN_MOVE_METERS;
      if (cancelled || isJitter) return;
      locationRef.current = { latitude, longitude };
      setLocation(locationRef.current);
    };

    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (cancelled) return;
        if (status !== "granted") {
          setMessage(t("map.locationOff"));
          return;
        }

        const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        moveTo(current.coords);

        const watcher = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, timeInterval: 4000, distanceInterval: 5 },
          ({ coords }) => moveTo(coords),
        );
        if (cancelled) watcher.remove();
        else subscription = watcher;
      } catch (err) {
        console.error("Location error:", err);
        if (!cancelled) setMessage(t("map.couldNotReadLocation"));
      } finally {
        if (!cancelled) setLocating(false);
      }
    })();

    return () => {
      cancelled = true;
      subscription?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-once: a language change must not ask for permission again
  }, []);

  useEffect(() => {
    let cancelled = false;

    loadBins().then((loaded) => {
      if (cancelled) return;
      setBins(loaded);
      setBinsLoaded(true);
    });
    const unsubscribe = subscribeToBinsRealtimeUpdates(
      (updated) => {
        if (!cancelled) setBins(updated);
      },
      (status) => {
        if (!cancelled) setConnection(status);
      },
    );

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  const clearRoute = useCallback(() => {
    routeRequest.current += 1;
    setRoute(null);
  }, []);

  /** Without a location yet, the effect below draws the line once there is one. */
  const routeTo = useCallback(async (destination: BinMarker) => {
    const request = ++routeRequest.current;
    setMessage(null);
    setRoute({ destination, points: [], distanceMeters: null });
    if (!locationRef.current) return;

    const walk = await fetchWalkingRoute(locationRef.current, destination);
    if (routeRequest.current === request) setRoute({ destination, ...walk });
  }, []);

  const routeToBestBin = useCallback(
    (exceptId?: string) => {
      if (!location) {
        setMessage(t("map.locationNotAvailable"));
        return;
      }
      const best = pickBestBin(
        bins.filter((bin) => bin.id !== exceptId),
        location,
      );
      if (best) void routeTo(best);
      else setMessage(t("map.noBinsAddOne"));
    },
    [bins, location, routeTo, t],
  );

  // `binsLoaded` matters: before the first load the list is empty, which looks
  // just like "the destination was deleted" and would drop a fresh route.
  const waitingForLocation = route !== null && route.points.length === 0;
  const hadLocation = useRef(false);
  useEffect(() => {
    if (!binsLoaded || !route) return;

    if (!bins.some((bin) => bin.id === route.destination.id)) {
      if (location && bins.length > 0) routeToBestBin();
      else clearRoute();
    } else if (waitingForLocation && location && !hadLocation.current) {
      void routeTo(route.destination);
    }
    hadLocation.current = location !== null;
  }, [bins, binsLoaded, clearRoute, location, route, routeTo, routeToBestBin, waitingForLocation]);

  // A scan leaves the bin it picked in storage for this screen to collect.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      getActiveRoute().then(async (request) => {
        if (!active || !request) return;
        await clearActiveRoute();
        void routeTo(request.destination);
      });
      return () => {
        active = false;
      };
    }, [routeTo]),
  );

  const select = useCallback((bin: BinMarker) => {
    setMessage(null);
    setSelectedId(bin.id);
    setReports(null);
    fetchBinReports(bin.id).then(setReports);
  }, []);

  const deselect = useCallback(() => {
    setSelectedId(null);
    setMessage(null);
  }, []);

  const addBin = useCallback(
    async (point: LatLon, source: "current" | "manual") => {
      if (!user) {
        setMessage(t("map.signInToAddBins"));
        return;
      }
      const isTaken = bins.some(
        (bin) =>
          distanceInMeters(bin.latitude, bin.longitude, point.latitude, point.longitude) < SAME_BIN_METERS,
      );
      if (isTaken) {
        setMessage(t("map.binAlreadyExists"));
        return;
      }

      setSaving(true);
      const saved = await addBinToDatabase({
        id: `bin-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        latitude: point.latitude,
        longitude: point.longitude,
        source,
        isOfficial: false,
        kind: null,
        name: null,
        capacityLiters: null,
        fillPercent: null,
        fillUpdatedAt: null,
        currentStatus: null,
        statusUpdatedAt: null,
      });
      setSaving(false);

      if (!saved) {
        setMessage(t("map.couldNotAddBin"));
        return;
      }
      // Realtime may have delivered it already.
      setBins((previous) => [...previous.filter((bin) => bin.id !== saved.id), saved]);
      setMessage(null);
      select(saved);
    },
    [bins, select, t, user],
  );

  const removeBin = useCallback(
    async (bin: BinMarker) => {
      if (!user) {
        setMessage(t("map.signInToRemoveBins"));
        return;
      }
      setSaving(true);
      const removed = await removeBinFromDatabase(bin.id);
      setSaving(false);
      if (!removed) {
        setMessage(t("map.couldNotRemoveBin"));
        return;
      }
      setBins((previous) => previous.filter((item) => item.id !== bin.id));
      deselect();
    },
    [deselect, t, user],
  );

  const replaceBin = (next: BinMarker) =>
    setBins((previous) => previous.map((bin) => (bin.id === next.id ? next : bin)));

  const report = useCallback(
    async (bin: BinMarker, status: BinReportStatus) => {
      if (!user) {
        setMessage(t("map.signInToReport"));
        return;
      }
      setSaving(true);
      const saved = await reportBinStatus(bin.id, status);
      setSaving(false);
      if (!saved) {
        setMessage(t("map.couldNotSubmitReport"));
        return;
      }
      setMessage(null);
      replaceBin(applyReport(bin, status, new Date().toISOString()));
      setReports(await fetchBinReports(bin.id));
    },
    [t, user],
  );

  /** Resolves to true when the items were counted. */
  const deposit = useCallback(
    async (bin: BinMarker, items: number): Promise<boolean> => {
      if (!user) {
        setMessage(t("map.signInToReport"));
        return false;
      }
      setSaving(true);
      const updated = await logDeposit(bin, items);
      setSaving(false);
      if (!updated) {
        setMessage(t("map.couldNotSubmitReport"));
        return false;
      }
      setMessage(null);
      replaceBin(updated);
      return true;
    },
    [t, user],
  );

  return {
    addBin,
    bins,
    clearRoute,
    connection,
    deposit,
    deselect,
    loading: locating || !binsLoaded,
    location,
    message,
    removeBin,
    report,
    reports,
    route,
    routeTo,
    routeToBestBin,
    saving,
    select,
    selectedBin,
    setMessage,
  };
}
