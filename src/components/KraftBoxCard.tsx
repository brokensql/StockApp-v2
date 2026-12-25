import React, { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { Product } from '../types';
import kraftBoxBack from '../assets/images/kraft-box-back.webp';
import kraftBoxFront from '../assets/images/kraft-box-front.webp';

// Warm-cache both shared kraft box layers once so every box renders instantaneously
if (typeof window !== 'undefined') {
  const backPreload = new Image();
  backPreload.src = kraftBoxBack;
  const frontPreload = new Image();
  frontPreload.src = kraftBoxFront;
}

export { kraftBoxBack, kraftBoxFront };

const ShelfPeekThumb: React.FC<{
  src?: string | null;
  alt: string;
}> = ({ src, alt }) => {
  const [error, setError] = useState(false);

  useEffect(() => {
    setError(false);
  }, [src]);

  if (!src || error) {
    return (
      <div className="w-full h-full rounded-[6px] bg-[#F6F2EA] text-[#8E8272] flex items-center justify-center">
        <Package size={16} strokeWidth={1.6} className="opacity-70" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      decoding="sync"
      referrerPolicy="no-referrer"
      onError={() => setError(true)}
      className="w-full h-full object-cover rounded-[6px]"
    />
  );
};

// Scaled percentage slots so items rise cleanly out of the wide-open box mouth
function getPeekSlotClass(index: number, total: number): string {
  if (total === 1) {
    return 'w-[39%] h-[88%] -rotate-2 translate-x-0 z-10 group-hover:-translate-y-1.5';
  }
  if (total === 2) {
    return index === 0
      ? 'w-[34%] h-[78%] -rotate-6 -translate-x-[36%] z-0 group-hover:-translate-y-1 group-hover:-rotate-8'
      : 'w-[35%] h-[86%] rotate-5 translate-x-[34%] z-10 group-hover:-translate-y-1.5 group-hover:rotate-7';
  }
  if (index === 0) {
    return 'w-[30%] h-[72%] -rotate-8 -translate-x-[48%] z-0 group-hover:-translate-y-1 group-hover:-rotate-10';
  }
  if (index === 1) {
    return 'w-[30%] h-[72%] rotate-8 translate-x-[48%] z-0 group-hover:-translate-y-1 group-hover:rotate-10';
  }
  return 'w-[36%] h-[88%] -rotate-1 translate-x-0 z-10 group-hover:-translate-y-1.5';
}

interface KraftBoxCardProps {
  id?: string;
  name: string;
  productCount: number;
  totalUnits: number;
  previewProducts: Product[];
  images: Record<string, string>;
  onClick: () => void;
  ariaLabel?: string;
  isElevated?: boolean;
  menuSlot?: React.ReactNode;
}

export const KraftBoxCard: React.FC<KraftBoxCardProps> = ({
  id,
  name,
  productCount,
  totalUnits,
  previewProducts,
  images,
  onClick,
  ariaLabel,
  isElevated = false,
  menuSlot,
}) => {
  // Reorder 3 previews so the first (best image) sits in the center front slot
  const orderedPreviews =
    previewProducts.length === 3
      ? [previewProducts[1], previewProducts[2], previewProducts[0]]
      : previewProducts;

  return (
    <div
      id={id}
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className={`group relative flex flex-col items-center cursor-pointer select-none rounded-2xl pt-5 pb-1 active:scale-[0.97] transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2F7D32] focus-visible:ring-offset-2 ${
        isElevated ? 'z-30' : 'z-0'
      }`}
      aria-label={ariaLabel || `Open box ${name}`}
    >
      {menuSlot}

      {/* Realistic fully-open kraft cardboard box sticker with peeking products */}
      <div className="relative w-full aspect-[4/3] transition-transform duration-200 ease-out group-hover:-translate-y-0.5">
        {/* Soft grounded studio contact shadow */}
        <div
          className="absolute inset-x-[17%] bottom-[1px] h-2.5 rounded-full bg-[#3B2A1A]/18 blur-[4px] pointer-events-none"
          aria-hidden="true"
        />

        {/* Back layer: wide-open hollow cavity and folded-down side flaps */}
        <img
          src={kraftBoxBack}
          alt=""
          aria-hidden="true"
          draggable={false}
          decoding="sync"
          fetchPriority="high"
          className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none z-0"
        />

        {/* Peeking product cards rising out of the wide-open box mouth */}
        {orderedPreviews.length > 0 && (
          <div className="absolute inset-x-0 -top-[18%] bottom-[52%] flex items-end justify-center pointer-events-none z-10">
            {orderedPreviews.map((product, idx) => (
              <div
                key={product.id}
                className={`absolute bottom-0 rounded-[8px] bg-white p-[2px] shadow-[0_3px_10px_rgba(32,22,12,0.22)] ring-1 ring-black/[0.06] transition-transform duration-200 ease-out will-change-transform ${getPeekSlotClass(
                  idx,
                  orderedPreviews.length
                )}`}
              >
                <ShelfPeekThumb src={images[product.id]} alt={product.name} />
              </div>
            ))}
          </div>
        )}

        {/* Front layer: folded-down front flap with corrugated bottom edge and front wall */}
        <img
          src={kraftBoxFront}
          alt=""
          aria-hidden="true"
          draggable={false}
          decoding="sync"
          fetchPriority="high"
          className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none z-20"
        />
      </div>

      {/* Minimal box label directly beneath the box sticker */}
      <div className="mt-2 w-full px-1 text-center min-w-0">
        <h3
          className="text-[14px] font-semibold text-[#202522] leading-snug truncate"
          title={name}
        >
          {name}
        </h3>
        <p className="text-[12px] font-medium text-[#68716C] tabular-nums mt-0.5 truncate">
          {productCount === 0
            ? 'Empty'
            : `${productCount} ${productCount === 1 ? 'item' : 'items'} · ${totalUnits} ${
                totalUnits === 1 ? 'unit' : 'units'
              }`}
        </p>
      </div>
    </div>
  );
};
