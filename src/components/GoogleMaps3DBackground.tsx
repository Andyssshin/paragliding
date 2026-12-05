import React, { useEffect, useRef } from 'react';
import { Map3D, MapMode, useMap3D } from '@vis.gl/react-google-maps/3d';
import { LaunchSite } from '../types/flight';

export interface Map3DCameraSyncState {
  lat: number;
  lon: number;
  altitude: number;
  headingDeg: number;
  tiltDeg: number;
  rangeM: number;
  rollDeg: number;
}

interface Map3DSyncControllerProps {
  cameraStateRef: React.RefObject<Map3DCameraSyncState>;
  active: boolean;
}

const Map3DSyncController: React.FC<Map3DSyncControllerProps> = ({
  cameraStateRef,
  active,
}) => {
  const map3d = useMap3D('earth-flight-map3d');

  useEffect(() => {
    if (!active || !map3d) return;

    let rafId = 0;
    const syncFrame = () => {
      const cam = cameraStateRef.current;
      if (cam && map3d) {
        map3d.center = {
          lat: cam.lat,
          lng: cam.lon,
          altitude: cam.altitude,
        };
        map3d.heading = cam.headingDeg;
        map3d.tilt = cam.tiltDeg;
        map3d.range = cam.rangeM;
        map3d.roll = cam.rollDeg;
      }
      rafId = requestAnimationFrame(syncFrame);
    };
    rafId = requestAnimationFrame(syncFrame);

    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [active, map3d, cameraStateRef]);

  return null;
};

interface GoogleMaps3DBackgroundProps {
  site: LaunchSite;
  cameraStateRef: React.RefObject<Map3DCameraSyncState>;
  active: boolean;
  onMapError?: () => void;
}

export const GoogleMaps3DBackground: React.FC<GoogleMaps3DBackgroundProps> = ({
  site,
  cameraStateRef,
  active,
  onMapError,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!active) return;
    const handleGmpError = (ev: Event) => {
      console.error('Google Map3D error event:', ev);
      onMapError?.();
    };
    const el = containerRef.current;
    el?.addEventListener('gmp-error', handleGmpError, true);
    return () => {
      el?.removeEventListener('gmp-error', handleGmpError, true);
    };
  }, [active, onMapError]);

  if (!active) return null;

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 w-full h-full pointer-events-none z-0"
    >
      <Map3D
        id="earth-flight-map3d"
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        mode={MapMode.SATELLITE}
        defaultCenter={{
          lat: site.lat,
          lng: site.lon,
          altitude: site.launchAltitude,
        }}
        defaultHeading={site.headingDeg}
        defaultTilt={76}
        defaultRange={26}
        defaultRoll={0}
        style={{ width: '100%', height: '100%' }}
      >
        <Map3DSyncController cameraStateRef={cameraStateRef} active={active} />
      </Map3D>
    </div>
  );
};
