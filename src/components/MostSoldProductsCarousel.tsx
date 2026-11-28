import React, { useRef, useState, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight, TrendingUp, TrendingDown } from 'lucide-react';
import { LottieAnimation } from './LottieAnimation';
import {
  goldMedalData,
  silverMedalData,
  bronzeMedalData,
} from '../assets/lottie';

export interface TopSoldItem {
  productId: string;
  name: string;
  totalSold: number;
  category?: string;
  revenue?: number;
  percentage: number;
  trendLabel?: string;
  trendDirection?: 'up' | 'down' | 'neutral';
  historyPoints?: number[];
  historyLabels?: string[];
}

interface MostSoldProductsCarouselProps {
  items: TopSoldItem[];
  onItemClick?: (item: TopSoldItem) => void;
}

const MEDAL_BADGES = [
  { rank: 1, name: '1st Place Gold Medal', data: goldMedalData },
  { rank: 2, name: '2nd Place Silver Medal', data: silverMedalData },
  { rank: 3, name: '3rd Place Bronze Medal', data: bronzeMedalData },
];

const HATCHED_BAR_STYLE: React.CSSProperties = {
  backgroundImage:
    'repeating-linear-gradient(-45deg, #F3F5F4, #F3F5F4 3px, #E6EAE7 3px, #E6EAE7 5px)',
};

function normalizeSevenBars(points?: number[]): number[] {
  if (!points || points.length === 0) {
    return [0, 0, 0, 0, 0, 0, 0];
  }
  if (points.length === 7) return points;
  if (points.length > 7) return points.slice(-7);
  return [...new Array(7 - points.length).fill(0), ...points];
}

export const MostSoldProductsCarousel: React.FC<MostSoldProductsCarouselProps> = ({
  items,
  onItemClick,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const pauseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Strictly stick to the top 3 products
  const displayItems = items.slice(0, 3);
  const totalSlides = Math.max(1, displayItems.length);

  // Smoothly scrolls to a specific slide index
  const scrollToSlide = useCallback((index: number) => {
    if (!scrollRef.current) return;
    const container = scrollRef.current;
    if (index === 0) {
      container.scrollTo({
        left: 0,
        behavior: 'smooth',
      });
      setActiveIndex(0);
      return;
    }
    const cardEl = container.children[index] as HTMLElement | null;
    if (cardEl) {
      const paddingLeft = parseFloat(window.getComputedStyle(container).paddingLeft) || 0;
      const targetLeft = Math.max(0, cardEl.offsetLeft - container.offsetLeft - paddingLeft);
      container.scrollTo({
        left: targetLeft,
        behavior: 'smooth',
      });
      setActiveIndex(index);
    }
  }, []);

  // Sync active slide index during manual swipe or scroll
  const handleScroll = () => {
    if (!scrollRef.current) return;
    const { scrollLeft, clientWidth } = scrollRef.current;
    const cardEl = scrollRef.current.firstElementChild as HTMLElement | null;
    const cardWidth = cardEl ? cardEl.offsetWidth + 14 : clientWidth * 0.86;
    const newIndex = Math.min(
      Math.max(0, Math.round(scrollLeft / cardWidth)),
      totalSlides - 1
    );
    if (newIndex !== activeIndex) {
      setActiveIndex(newIndex);
    }
  };

  // Temporarily pause autoplay during touch/drag or interaction
  const pauseAutoplay = useCallback(() => {
    if (pauseTimeoutRef.current) {
      clearTimeout(pauseTimeoutRef.current);
      pauseTimeoutRef.current = null;
    }
    setIsPaused(true);
  }, []);

  // Resume autoplay after user finishes interaction
  const resumeAutoplay = useCallback((delayMs = 2800) => {
    if (pauseTimeoutRef.current) {
      clearTimeout(pauseTimeoutRef.current);
    }
    pauseTimeoutRef.current = setTimeout(() => {
      setIsPaused(false);
    }, delayMs);
  }, []);

  // Automatic moving carousel loop
  useEffect(() => {
    if (isPaused || totalSlides <= 1) return;

    const interval = setInterval(() => {
      setActiveIndex((current) => {
        const next = (current + 1) % totalSlides;
        scrollToSlide(next);
        return next;
      });
    }, 3600);

    return () => clearInterval(interval);
  }, [totalSlides, isPaused, scrollToSlide]);

  // Clean up pause timeout on unmount
  useEffect(() => {
    return () => {
      if (pauseTimeoutRef.current) {
        clearTimeout(pauseTimeoutRef.current);
      }
    };
  }, []);

  // Infinite looping Prev / Next chevrons
  const scrollPrev = () => {
    pauseAutoplay();
    const prevIndex = (activeIndex - 1 + totalSlides) % totalSlides;
    scrollToSlide(prevIndex);
    resumeAutoplay(4000);
  };

  const scrollNext = () => {
    pauseAutoplay();
    const nextIndex = (activeIndex + 1) % totalSlides;
    scrollToSlide(nextIndex);
    resumeAutoplay(4000);
  };

  return (
    <div id="most-sold-products-card" className="w-full mb-5">
      {/* Section Header */}
      <div className="flex items-center justify-between mb-2.5 px-0.5">
        <h2 className="text-[17px] font-bold text-[#202522] tracking-[-0.015em]">
          Most sold products
        </h2>

        {/* Looping Carousel Navigation Controls */}
        {totalSlides > 1 && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={scrollPrev}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#68716C] hover:text-[#202522] active:bg-[#E1E6E2] hover:bg-[#F0F3F1] transition-all cursor-pointer"
              aria-label="Previous slide"
            >
              <ChevronLeft size={16} strokeWidth={2.2} />
            </button>
            <button
              type="button"
              onClick={scrollNext}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#68716C] hover:text-[#202522] active:bg-[#E1E6E2] hover:bg-[#F0F3F1] transition-all cursor-pointer"
              aria-label="Next slide"
            >
              <ChevronRight size={16} strokeWidth={2.2} />
            </button>
          </div>
        )}
      </div>

      {/* Carousel Track */}
      {displayItems.length === 0 ? (
        <div className="w-full bg-white border border-[#E5E8E5] rounded-[22px] sm:rounded-[24px] p-4 sm:p-5 shadow-[0_2px_10px_rgba(32,37,34,0.02)] flex flex-col">
          {/* Top Header Row: Title + Medal (no container) */}
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <span className="text-[14.5px] font-semibold text-[#202522] truncate">
              No sales yet
            </span>

            <div className="w-9 h-9 shrink-0 opacity-50 pointer-events-none select-none">
              <LottieAnimation
                animationData={goldMedalData}
                loop={false}
                autoplay={false}
                className="w-full h-full"
              />
            </div>
          </div>

          {/* Primary Metric & Percentage Below */}
          <div className="mb-4">
            <div className="text-[28px] sm:text-[30px] font-bold text-[#191D1A] tracking-tight leading-none tabular-nums">
              0 sold
            </div>
            <div className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#EDF6E7] text-[#2F7D32] text-[12px] font-semibold tabular-nums">
              <TrendingUp size={13} strokeWidth={2.3} />
              <span>0%</span>
            </div>
          </div>

          {/* 7-Bar Capsule Chart (Last 7 Days) */}
          <div className="grid grid-cols-7 gap-2 items-end h-[54px]" aria-hidden="true">
            {Array.from({ length: 7 }).map((_, barIdx) => (
              <div
                key={barIdx}
                className="w-full h-full rounded-full"
                style={HATCHED_BAR_STYLE}
              />
            ))}
          </div>
        </div>
      ) : (
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          onMouseEnter={pauseAutoplay}
          onMouseLeave={() => resumeAutoplay(1000)}
          onTouchStart={pauseAutoplay}
          onTouchEnd={() => resumeAutoplay(3000)}
          className="flex gap-3.5 overflow-x-auto snap-x snap-mandatory scroll-smooth no-scrollbar -mx-2 px-2 py-1.5"
        >
          {displayItems.map((item, index) => {
            const medal = MEDAL_BADGES[index % MEDAL_BADGES.length];
            const bars = normalizeSevenBars(item.historyPoints);
            const maxBar = Math.max(...bars, 1);
            const isDown = item.trendDirection === 'down';

            return (
              <button
                key={item.productId || `${item.name}-${index}`}
                type="button"
                onClick={() => onItemClick && onItemClick(item)}
                className="snap-start shrink-0 w-[88%] sm:w-[320px] bg-white border border-[#E5E8E5] rounded-[22px] sm:rounded-[24px] p-4 sm:p-5 text-left shadow-[0_2px_10px_rgba(32,37,34,0.02)] hover:border-[#CBD3CD] hover:shadow-[0_4px_16px_rgba(32,37,34,0.05)] active:scale-[0.99] transition-all flex flex-col cursor-pointer select-none"
              >
                {/* Top Header Row: Product Name + Containerless Medal in top-right */}
                <div className="flex items-center justify-between gap-2 w-full mb-2.5">
                  <span
                    className="text-[14.5px] font-semibold text-[#202522] truncate"
                    title={item.name}
                  >
                    {item.name}
                  </span>

                  <div
                    className="w-9 h-9 shrink-0 pointer-events-none select-none"
                    aria-label={medal.name}
                  >
                    <LottieAnimation
                      animationData={medal.data}
                      loop={true}
                      autoplay={true}
                      className="w-full h-full"
                    />
                  </div>
                </div>

                {/* Big Metric & Percentage Below */}
                <div className="mb-4">
                  <div className="text-[28px] sm:text-[30px] font-bold text-[#191D1A] tracking-tight leading-none tabular-nums">
                    {item.totalSold} sold
                  </div>
                  <div
                    className={`mt-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[12px] font-semibold tabular-nums ${
                      isDown
                        ? 'bg-red-50 text-[#D94841]'
                        : 'bg-[#EDF6E7] text-[#2F7D32]'
                    }`}
                  >
                    {isDown ? (
                      <TrendingDown size={13} strokeWidth={2.3} />
                    ) : (
                      <TrendingUp size={13} strokeWidth={2.3} />
                    )}
                    <span>{item.percentage}%</span>
                  </div>
                </div>

                {/* 7-Bar Capsule Chart (Real Daily Sales over Last 7 Days) */}
                <div className="w-full" aria-hidden="true">
                  <div className="grid grid-cols-7 gap-2 items-end w-full h-[54px]">
                    {bars.map((val, barIdx) => {
                      const isActive = val > 0;
                      const heightPct = isActive
                        ? Math.max(28, Math.round((val / maxBar) * 100))
                        : 0;

                      return (
                        <div
                          key={barIdx}
                          className="w-full h-full rounded-full overflow-hidden flex items-end"
                          style={HATCHED_BAR_STYLE}
                        >
                          {isActive && (
                            <div
                              className="w-full rounded-full bg-[#5CB319] transition-all duration-300"
                              style={{ height: `${heightPct}%` }}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {item.historyLabels && item.historyLabels.length === 7 && (
                    <div className="grid grid-cols-7 gap-2 mt-1.5 text-center">
                      {item.historyLabels.map((lbl, idx) => (
                        <span
                          key={idx}
                          className={`text-[10px] leading-none ${
                            idx === 6
                              ? 'font-semibold text-[#68716C]'
                              : 'font-medium text-[#9CA5A0]'
                          }`}
                        >
                          {lbl}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
