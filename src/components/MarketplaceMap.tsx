import React, { useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  type MapMouseEvent,
} from '@vis.gl/react-google-maps';
import { useTheme } from '../context/ThemeContext.tsx';

export interface MapProductPin {
  id: number;
  title: string;
  priceUsd: number;
  businessName: string;
  city: string;
  imageUrl?: string;
  lat: number;
  lng: number;
}

export interface TrackingPoint {
  lat: number;
  lng: number;
  label?: string;
}

const DEFAULT_CENTER = { lat: -17.8292, lng: 31.0522 }; // Harare fallback camera center only

const ProductMarker: React.FC<{
  product: MapProductPin;
  primaryColor: string;
  onSelect: (id: number) => void;
}> = ({ product, primaryColor, onSelect }) => {
  const [open, setOpen] = useState(false);
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: product.lat, lng: product.lng }}
        title={`${product.title} — $${Number(product.priceUsd).toFixed(2)}`}
        onClick={() => setOpen(true)}
      >
        <Pin background={primaryColor} borderColor="#FFFFFF" glyphColor="#FFFFFF" scale={1.05} />
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow anchor={marker} maxWidth={220} onCloseClick={() => setOpen(false)}>
          <div className="space-y-1.5 text-[#111111] p-0.5">
            {product.imageUrl && (
              <img
                src={product.imageUrl}
                alt={product.title}
                className="w-full h-24 object-cover rounded-lg"
              />
            )}
            <p className="text-xs font-bold leading-snug">{product.title}</p>
            <p className="text-[11px] text-[#555555]">
              {product.businessName} · {product.city}
            </p>
            <div className="flex items-center justify-between pt-1">
              <span className="text-xs font-bold" style={{ color: primaryColor }}>
                ${Number(product.priceUsd).toFixed(2)}
              </span>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onSelect(product.id);
                }}
                style={{ backgroundColor: primaryColor, color: '#FFFFFF' }}
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer"
              >
                View
              </button>
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

export const MarketplaceMap: React.FC<{
  mode: 'browse' | 'track' | 'pick';
  products?: MapProductPin[];
  onSelectProduct?: (id: number) => void;
  pickup?: TrackingPoint | null;
  dropoff?: TrackingPoint | null;
  rider?: TrackingPoint | null;
  pickedCoords?: { lat: number; lng: number } | null;
  onPickCoords?: (coords: { lat: number; lng: number }) => void;
  heightClass?: string;
}> = ({
  mode,
  products = [],
  onSelectProduct,
  pickup,
  dropoff,
  rider,
  pickedCoords,
  onPickCoords,
  heightClass = 'h-[320px] sm:h-[380px]',
}) => {
  const { theme: c } = useTheme();
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

  if (!apiKey) {
    return (
      <div
        className={`w-full ${heightClass} rounded-[20px] border flex items-center justify-center p-6 text-center`}
        style={{ backgroundColor: c.card, borderColor: c.line, color: c.grey }}
      >
        <p className="text-sm">Live map is unavailable until Google Maps key is configured.</p>
      </div>
    );
  }

  const center =
    mode === 'track'
      ? rider || pickup || dropoff || DEFAULT_CENTER
      : mode === 'pick'
        ? pickedCoords || DEFAULT_CENTER
        : products.length > 0
          ? { lat: products[0].lat, lng: products[0].lng }
          : DEFAULT_CENTER;

  const handleMapClick = (ev: MapMouseEvent) => {
    if (mode !== 'pick' || !onPickCoords || !ev.detail?.latLng) return;
    onPickCoords({
      lat: Number(ev.detail.latLng.lat.toFixed(6)),
      lng: Number(ev.detail.latLng.lng.toFixed(6)),
    });
  };

  return (
    <div
      className={`w-full ${heightClass} rounded-[20px] overflow-hidden border relative`}
      style={{ borderColor: c.line }}
    >
      <APIProvider apiKey={apiKey} libraries={['marker']} language="en" region="ZW">
        <GoogleMap
          mapId="DEMO_MAP_ID"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          defaultCenter={center}
          defaultZoom={mode === 'track' ? 13 : 12}
          gestureHandling="greedy"
          streetViewControl={false}
          mapTypeControl={false}
          fullscreenControl={false}
          onClick={handleMapClick}
          style={{ width: '100%', height: '100%' }}
        >
          {mode === 'browse' &&
            products.map((p) => (
              <ProductMarker
                key={p.id}
                product={p}
                primaryColor={c.primary}
                onSelect={(id) => onSelectProduct?.(id)}
              />
            ))}

          {mode === 'track' && pickup && (
            <AdvancedMarker position={{ lat: pickup.lat, lng: pickup.lng }} title={pickup.label || 'Pickup'}>
              <Pin background="#0F5F2F" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
            </AdvancedMarker>
          )}

          {mode === 'track' && dropoff && (
            <AdvancedMarker position={{ lat: dropoff.lat, lng: dropoff.lng }} title={dropoff.label || 'Drop-off'}>
              <Pin background="#111111" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
            </AdvancedMarker>
          )}

          {mode === 'track' && rider && (
            <AdvancedMarker position={{ lat: rider.lat, lng: rider.lng }} title="Vusani Rider (Live)">
              <div
                style={{
                  backgroundColor: c.primary,
                  color: c.onPrimary,
                  border: '2px solid #FFFFFF',
                }}
                className="px-2.5 py-1 rounded-full text-[11px] font-bold shadow-lg whitespace-nowrap"
              >
                Rider
              </div>
            </AdvancedMarker>
          )}

          {mode === 'pick' && pickedCoords && (
            <AdvancedMarker position={pickedCoords} title="Selected pin">
              <Pin background={c.primary} borderColor="#FFFFFF" glyphColor="#FFFFFF" />
            </AdvancedMarker>
          )}
        </GoogleMap>
      </APIProvider>
    </div>
  );
};

export default MarketplaceMap;
