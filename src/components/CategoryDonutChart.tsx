import React, { useMemo, useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { PieChart } from 'lucide-react';
import { Product, SaleTransaction } from '../types';
import { getProductColor } from '../utils/productColors';

export interface CategoryStatItem {
  name: string;
  count: number;
  revenue: number;
  percentage: number;
}

interface CategoryDonutChartProps {
  products?: Product[];
  filteredSales?: SaleTransaction[];
  categories?: CategoryStatItem[];
  totalRevenue: number;
  formatCurrency: (val: number) => string;
}

interface DonutItem {
  id: string;
  name: string;
  value: number;
  formattedValue: string;
  percentage: number;
  color: string;
}

interface ComputedSlice extends DonutItem {
  startAngle: number;
  endAngle: number;
  paths: string[];
  textPos: { x: number; y: number };
}

function computeArcSlicePath(
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  startAngle: number,
  endAngle: number,
  rc: number,
  padAngle: number
): string {
  const span = endAngle - startAngle;
  const effPad = Math.min(padAngle, span * 0.35);
  if (span <= effPad) return '';

  const a0 = startAngle + effPad / 2;
  const a1 = endAngle - effPad / 2;
  const effRc = Math.min(rc, (rOut - rIn) / 4, ((a1 - a0) * rIn) / 3);
  const daOut = effRc / rOut;
  const daIn = effRc / rIn;

  const p1 = { x: cx + rOut * Math.cos(a0 + daOut), y: cy + rOut * Math.sin(a0 + daOut) };
  const p2 = { x: cx + rOut * Math.cos(a1 - daOut), y: cy + rOut * Math.sin(a1 - daOut) };
  const p3 = { x: cx + (rOut - effRc) * Math.cos(a1), y: cy + (rOut - effRc) * Math.sin(a1) };
  const p4 = { x: cx + (rIn + effRc) * Math.cos(a1), y: cy + (rIn + effRc) * Math.sin(a1) };
  const p5 = { x: cx + rIn * Math.cos(a1 - daIn), y: cy + rIn * Math.sin(a1 - daIn) };
  const p6 = { x: cx + rIn * Math.cos(a0 + daIn), y: cy + rIn * Math.sin(a0 + daIn) };
  const p7 = { x: cx + (rIn + effRc) * Math.cos(a0), y: cy + (rIn + effRc) * Math.sin(a0) };
  const p8 = { x: cx + (rOut - effRc) * Math.cos(a0), y: cy + (rOut - effRc) * Math.sin(a0) };

  const outLarge = (a1 - daOut) - (a0 + daOut) > Math.PI ? 1 : 0;
  const inLarge = (a1 - daIn) - (a0 + daIn) > Math.PI ? 1 : 0;

  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${rOut} ${rOut} 0 ${outLarge} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `A ${effRc.toFixed(2)} ${effRc.toFixed(2)} 0 0 1 ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `L ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    `A ${effRc.toFixed(2)} ${effRc.toFixed(2)} 0 0 1 ${p5.x.toFixed(2)} ${p5.y.toFixed(2)}`,
    `A ${rIn} ${rIn} 0 ${inLarge} 0 ${p6.x.toFixed(2)} ${p6.y.toFixed(2)}`,
    `A ${effRc.toFixed(2)} ${effRc.toFixed(2)} 0 0 1 ${p7.x.toFixed(2)} ${p7.y.toFixed(2)}`,
    `L ${p8.x.toFixed(2)} ${p8.y.toFixed(2)}`,
    `A ${effRc.toFixed(2)} ${effRc.toFixed(2)} 0 0 1 ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export const CategoryDonutChart: React.FC<CategoryDonutChartProps> = ({
  products = [],
  filteredSales = [],
  totalRevenue,
  formatCurrency,
}) => {
  const vbWidth = 348;
  const vbHeight = 264;
  const cx = 174;
  const cy = 132;
  const rIn = 60;
  const rOut = 98;
  const cornerRadius = 6;

  const hasSalesInPeriod = totalRevenue > 0;

  // Process top product sales
  const chartItems = useMemo<DonutItem[]>(() => {
    if (!hasSalesInPeriod || filteredSales.length === 0) {
      return [];
    }

    const map: Record<string, { id: string; name: string; revenue: number }> = {};

    filteredSales.forEach((sale) => {
      if (sale.items && sale.items.length > 0) {
        sale.items.forEach((item) => {
          const key = item.productId || item.name;
          if (!map[key]) {
            map[key] = {
              id: item.productId || item.name,
              name: item.name,
              revenue: 0,
            };
          }
          map[key].revenue += item.unitPrice * item.quantity;
        });
      } else if (sale.primaryItemName) {
        const key = sale.primaryItemName;
        if (!map[key]) {
          map[key] = {
            id: key,
            name: sale.primaryItemName,
            revenue: 0,
          };
        }
        map[key].revenue += sale.total;
      }
    });

    const items = Object.values(map)
      .filter((i) => i.revenue > 0)
      .sort((a, b) => b.revenue - a.revenue);

    if (items.length === 0) {
      return [];
    }

    const sumRevenue = items.reduce((acc, i) => acc + i.revenue, 0) || totalRevenue || 1;

    // Take top 5
    const top5 = items.slice(0, 5);

    return top5.map((item) => ({
      id: item.id,
      name: item.name,
      value: item.revenue,
      formattedValue: formatCurrency(item.revenue),
      percentage: (item.revenue / sumRevenue) * 100,
      color: getProductColor(item.id, products),
    }));
  }, [hasSalesInPeriod, filteredSales, totalRevenue, products, formatCurrency]);

  // Compute donut slices
  const slices = useMemo<ComputedSlice[]>(() => {
    if (chartItems.length === 0) return [];

    const total = chartItems.reduce((acc, i) => acc + i.value, 0);
    if (total <= 0) return [];

    if (chartItems.length === 1) {
      const single = chartItems[0];
      const h1 = computeArcSlicePath(cx, cy, rIn, rOut, -Math.PI / 2, Math.PI / 2, cornerRadius, 0.04);
      const h2 = computeArcSlicePath(cx, cy, rIn, rOut, Math.PI / 2, (3 * Math.PI) / 2, cornerRadius, 0.04);
      return [
        {
          ...single,
          percentage: 100,
          startAngle: 0,
          endAngle: 2 * Math.PI,
          paths: [h1, h2],
          textPos: { x: cx, y: cy - (rIn + rOut) / 2 },
        },
      ];
    }

    let currentAngle = -Math.PI / 2; // 12 o'clock start
    const padAngle = 0.08; // ~4.6 degrees gap

    return chartItems.map((item) => {
      const share = item.value / total;
      const angleSpan = share * (2 * Math.PI);
      const startAngle = currentAngle;
      const endAngle = currentAngle + angleSpan;
      currentAngle = endAngle;

      const path = computeArcSlicePath(
        cx,
        cy,
        rIn,
        rOut,
        startAngle,
        endAngle,
        cornerRadius,
        padAngle
      );

      const midAngle = (startAngle + endAngle) / 2;
      const midR = (rIn + rOut) / 2;
      const textPos = {
        x: cx + midR * Math.cos(midAngle),
        y: cy + midR * Math.sin(midAngle),
      };

      return {
        ...item,
        percentage: share * 100,
        startAngle,
        endAngle,
        paths: [path],
        textPos,
      };
    });
  }, [chartItems, cx, cy, rIn, rOut, cornerRadius]);

  const [selectedSliceId, setSelectedSliceId] = useState<string | null>(null);

  useEffect(() => {
    if (selectedSliceId && !slices.some((s) => s.id === selectedSliceId)) {
      setSelectedSliceId(null);
    }
  }, [slices, selectedSliceId]);

  const selectedSlice = useMemo(
    () => slices.find((s) => s.id === selectedSliceId) ?? null,
    [slices, selectedSliceId]
  );

  // Compute callout line and label coordinates anchored to the selected slice's position
  const selectedCallout = useMemo(() => {
    if (!selectedSlice) return null;

    const isSingle = slices.length === 1;
    const effAngle = isSingle
      ? -Math.PI / 4
      : (selectedSlice.startAngle + selectedSlice.endAngle) / 2;
    const cosA = Math.cos(effAngle);
    const sinA = Math.sin(effAngle);
    const side: 1 | -1 = Math.abs(cosA) < 0.08 ? 1 : cosA >= 0 ? 1 : -1;

    const liftDistance = isSingle ? 0 : 7.5;
    const rRim = rOut + liftDistance;
    const sx = cx + rRim * cosA;
    const sy = cy + rRim * sinA;

    // Move near-equator slices slightly into upper/lower space so labels have comfortable width
    const sinAdjusted =
      Math.abs(sinA) < 0.42 ? (sinA >= 0 ? 0.65 : -0.65) : sinA;
    const rawEy = cy + (rRim + 14) * sinAdjusted;
    const ey = Math.max(28, Math.min(vbHeight - 28, rawEy));

    const dy = Math.abs(ey - cy);
    const circleEdgeAtEy =
      dy < rRim ? Math.sqrt(rRim * rRim - dy * dy) : 0;

    const minOffset = Math.max(circleEdgeAtEy + 10, 34);
    const radialEx = Math.abs(sx - cx) + 4;
    const exOffset =
      Math.abs(sinA) < 0.42
        ? Math.max(circleEdgeAtEy + 10, radialEx)
        : Math.max(minOffset, Math.min(radialEx + 4, 108));

    const ex = cx + side * Math.min(exOffset, 110);
    const endX = side === 1 ? vbWidth - 2 : 2;
    const maxLabelWidthUnits = Math.max(60, Math.abs(endX - ex));

    return {
      slice: selectedSlice,
      side,
      sx,
      sy,
      ex,
      ey,
      endX,
      maxLabelWidthUnits,
      pathD: `M ${sx.toFixed(2)} ${sy.toFixed(2)} L ${ex.toFixed(2)} ${ey.toFixed(2)} L ${endX.toFixed(2)} ${ey.toFixed(2)}`,
    };
  }, [selectedSlice, slices.length, cx, cy, rOut, vbWidth, vbHeight]);

  // Render unselected slices first and the selected slice last so its lifted shadow sits above neighbors
  const orderedSlices = useMemo(() => {
    if (!selectedSliceId) return slices;
    return [
      ...slices.filter((s) => s.id !== selectedSliceId),
      ...slices.filter((s) => s.id === selectedSliceId),
    ];
  }, [slices, selectedSliceId]);

  const handleToggleSlice = (id: string) => {
    setSelectedSliceId((prev) => (prev === id ? null : id));
  };

  return (
    <section aria-label="Top 5 product sales" className="select-none">
      <div className="bg-white border border-[#E1E6E2] rounded-[22px] sm:rounded-[24px] p-4.5 sm:p-5 shadow-[0_2px_8px_rgba(32,37,34,0.02)]">
        <h2 className="text-[17px] font-bold text-[#202522] mb-2">
          Top 5 product sales
        </h2>

        {chartItems.length === 0 ? (
          <div className="py-8 text-center text-[14px] text-[#68716C] flex flex-col items-center">
            <PieChart size={32} strokeWidth={1.5} className="text-[#68716C]/60 mb-2" />
            <span>No sales recorded for this timeframe yet.</span>
          </div>
        ) : (
          <div className="flex flex-col items-center">
            {/* Centered Interactive Donut Chart with Slice-Anchored Callout */}
            <div
              className="relative w-full max-w-[430px] mx-auto my-0.5 flex items-center justify-center"
              style={{ aspectRatio: `${vbWidth} / ${vbHeight}` }}
            >
              <svg
                viewBox={`0 0 ${vbWidth} ${vbHeight}`}
                className="w-full h-full overflow-visible"
              >
                {orderedSlices.map((slice) => {
                  const isSelected = slice.id === selectedSliceId;
                  const isSingle = slices.length === 1;
                  const midAngle = (slice.startAngle + slice.endAngle) / 2;
                  const liftDistance = isSingle ? 0 : 7.5;
                  const liftX = isSelected ? Math.cos(midAngle) * liftDistance : 0;
                  const liftY = isSelected ? Math.sin(midAngle) * liftDistance : 0;

                  return (
                    <motion.g
                      key={slice.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={isSelected}
                      aria-label={`${slice.name}: ${selectedSlice?.id === slice.id ? 'hide' : 'show'} details (${Math.round(slice.percentage)}%, ${slice.formattedValue})`}
                      onClick={() => handleToggleSlice(slice.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleToggleSlice(slice.id);
                        }
                      }}
                      initial={false}
                      animate={{
                        x: liftX,
                        y: liftY,
                        scale: isSelected ? 1.035 : 1,
                        opacity: selectedSlice && !isSelected ? 0.55 : 1,
                      }}
                      transition={{ type: 'spring', stiffness: 360, damping: 26 }}
                      style={{
                        transformOrigin: `${cx}px ${cy}px`,
                        filter: isSelected
                          ? 'drop-shadow(0px 7px 12px rgba(32, 37, 34, 0.18))'
                          : 'none',
                      }}
                      className="cursor-pointer focus:outline-none"
                    >
                      {slice.paths.map((p, pathIdx) => (
                        <path
                          key={pathIdx}
                          d={p}
                          fill={slice.color}
                        />
                      ))}

                      {/* Percentage label right on the slice */}
                      {slice.percentage >= 9 && (
                        <text
                          x={slice.textPos.x}
                          y={slice.textPos.y}
                          textAnchor="middle"
                          dominantBaseline="central"
                          className="font-bold text-[10.5px] select-none pointer-events-none fill-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]"
                        >
                          {Math.round(slice.percentage)}%
                        </text>
                      )}
                    </motion.g>
                  );
                })}

                {/* Callout Connecting Line */}
                <AnimatePresence>
                  {selectedCallout && (
                    <motion.g
                      key={`line-${selectedCallout.slice.id}`}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.18 }}
                      className="pointer-events-none"
                    >
                      <motion.circle
                        cx={selectedCallout.sx}
                        cy={selectedCallout.sy}
                        r={2.5}
                        fill="#68716C"
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        exit={{ scale: 0 }}
                        transition={{ duration: 0.18, ease: 'easeOut' }}
                      />
                      <motion.path
                        d={selectedCallout.pathD}
                        fill="none"
                        stroke="#949C97"
                        strokeWidth={1.35}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        initial={{ pathLength: 0 }}
                        animate={{ pathLength: 1 }}
                        exit={{ pathLength: 0 }}
                        transition={{ duration: 0.24, ease: 'easeOut' }}
                      />
                    </motion.g>
                  )}
                </AnimatePresence>
              </svg>

              {/* Slice-Anchored Header Label (no color dot, no duplicate percentage) */}
              <AnimatePresence>
                {selectedCallout && (
                  <motion.div
                    key={`label-${selectedCallout.slice.id}`}
                    initial={{ opacity: 0, x: selectedCallout.side * 6 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: selectedCallout.side * 4 }}
                    transition={{ duration: 0.22, ease: 'easeOut', delay: 0.05 }}
                    className="absolute h-0 pointer-events-none"
                    style={{
                      top: `${(selectedCallout.ey / vbHeight) * 100}%`,
                      ...(selectedCallout.side === 1
                        ? { right: `${((vbWidth - selectedCallout.endX) / vbWidth) * 100}%` }
                        : { left: `${(selectedCallout.endX / vbWidth) * 100}%` }),
                      width: `${(selectedCallout.maxLabelWidthUnits / vbWidth) * 100}%`,
                    }}
                  >
                    <span
                      className={`block absolute bottom-[4px] w-full text-[13px] sm:text-[13.5px] font-semibold text-[#202522] leading-tight truncate ${
                        selectedCallout.side === 1 ? 'right-0 text-right' : 'left-0 text-left'
                      }`}
                    >
                      {selectedCallout.slice.name}
                    </span>
                    <span
                      className={`block absolute top-[4px] w-full text-[11.5px] sm:text-[12px] font-normal text-[#68716C] tabular-nums leading-tight truncate ${
                        selectedCallout.side === 1 ? 'right-0 text-right' : 'left-0 text-left'
                      }`}
                    >
                      {selectedCallout.slice.formattedValue}
                    </span>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Center Revenue metric */}
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-3">
                <span className="text-[21px] sm:text-[23px] font-bold text-[#202522] tracking-tight tabular-nums leading-none">
                  ₱{Math.round(totalRevenue || 0).toLocaleString('en-PH')}
                </span>
                <span className="text-[11px] sm:text-[12px] font-medium text-[#68716C] mt-1.5 leading-none">
                  Total Revenue
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
