import React, { memo, useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { Product } from '../types';
import kraftBoxBack from '../assets/images/kraft-box-back.webp';
import kraftBoxFront from '../assets/images/kraft-box-front.webp';

// Retain decoded Image refs once at module scope so both shared box layers stay hot in cache
const retainedPreloads: HTMLImageElement[] = [];
if (typeof window !== 'undefined') {
  for (const src of [kraftBoxBack, kraftBoxFront]) {
    const img = new Image();
    img.decoding = 'async';
    img.src = src;
    if (typeof img.decode === 'function') {
      img.decode().catch(() => {});
    }
    retainedPreloads.push(img);
  }
}

export { kraftBoxBack, kraftBoxFront };

const ShelfPeekThumb: React.FC<{
  src?: string | null;
  alt: string;
  priority: boolean;
}> = memo(({ src, alt, priority }) => {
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
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setError(true)}
      className="w-full h-full object-cover rounded-[6px]"
    />
  );
});

ShelfPeekThumb.displayName = 'ShelfPeekThumb';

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

interface KraftBoxArtProps {
  count: number;
  id0?: string;
  alt0?: string;
  src0?: string;
  id1?: string;
  alt1?: string;
  src1?: string;
  id2?: string;
  alt2?: string;
  src2?: string;
  priority: boolean;
}

// Memoized purely on primitive props so box artwork never re-renders when menus or parent state change
const KraftBoxArt: React.FC<KraftBoxArtProps> = memo(
  ({ count, id0, alt0, src0, id1, alt1, src1, id2, alt2, src2, priority }) => {
    const items =
      count === 0
        ? []
        : count === 1
        ? [{ id: id0 || '0', alt: alt0 || '', src: src0 }]
        : count === 2
        ? [
            { id: id0 || '0', alt: alt0 || '', src: src0 },
            { id: id1 || '1', alt: alt1 || '', src: src1 },
          ]
        : [
            { id: id0 || '0', alt: alt0 || '', src: src0 },
            { id: id1 || '1', alt: alt1 || '', src: src1 },
            { id: id2 || '2', alt: alt2 || '', src: src2 },
          ];

    return (
      <div className="relative w-full aspect-[4/3] transition-transform duration-200 ease-out group-hover:-translate-y-0.5">
        {/* Soft grounded studio contact shadow using radial gradient (no blur filter cost) */}
        <div
          className="absolute inset-x-[17%] -bottom-[1px] h-3.5 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(59,42,26,0.22)_0%,transparent_70%)] pointer-events-none"
          aria-hidden="true"
        />

        {/* Back layer: wide-open hollow cavity and folded-down side flaps */}
        <img
          src={kraftBoxBack}
          alt=""
          aria-hidden="true"
          draggable={false}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={priority ? 'high' : 'auto'}
          className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none z-0"
        />

        {/* Peeking product cards rising out of the wide-open box mouth */}
        {items.length > 0 && (
          <div className="absolute inset-x-0 -top-[16%] bottom-[63%] flex items-end justify-center pointer-events-none z-10">
            {items.map((item, idx) => (
              <div
                key={item.id}
                className={`absolute bottom-0 rounded-[8px] bg-white p-[2px] shadow-[0_2px_6px_rgba(32,22,12,0.18)] ring-1 ring-black/[0.06] transition-transform duration-200 ease-out ${getPeekSlotClass(
                  idx,
                  items.length
                )}`}
              >
                <ShelfPeekThumb src={item.src} alt={item.alt} priority={priority} />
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
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={priority ? 'high' : 'auto'}
          className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none z-20"
        />
      </div>
    );
  }
);

KraftBoxArt.displayName = 'KraftBoxArt';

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
  priority?: boolean;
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
  priority = false,
  menuSlot,
}) => {
  // Reorder 3 previews so the first (best image) sits in the center front slot
  const orderedPreviews =
    previewProducts.length === 3
      ? [previewProducts[1], previewProducts[2], previewProducts[0]]
      : previewProducts;

  const p0 = orderedPreviews[0];
  const p1 = orderedPreviews[1];
  const p2 = orderedPreviews[2];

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
      className={`group relative flex flex-col items-center cursor-pointer select-none rounded-2xl pt-7 pb-1 active:scale-[0.97] transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A652] focus-visible:ring-offset-2 ${
        isElevated
          ? 'z-30'
          : 'z-0 [content-visibility:auto] [contain-intrinsic-size:auto_220px]'
      }`}
      aria-label={ariaLabel || `Open box ${name}`}
    >
      {menuSlot}

      <KraftBoxArt
        count={orderedPreviews.length}
        id0={p0?.id}
        alt0={p0?.name}
        src0={p0 ? images[p0.id] : undefined}
        id1={p1?.id}
        alt1={p1?.name}
        src1={p1 ? images[p1.id] : undefined}
        id2={p2?.id}
        alt2={p2?.name}
        src2={p2 ? images[p2.id] : undefined}
        priority={priority}
      />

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
