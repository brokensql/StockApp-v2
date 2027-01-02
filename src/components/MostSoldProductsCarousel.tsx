import React, { useRef, useState, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import medalGoldImg from '../assets/images/medal-gold.webp';
import medalSilverImg from '../assets/images/medal-silver.webp';
import medalBronzeImg from '../assets/images/medal-bronze.webp';
import { useLanguage } from '../i18n/LanguageContext';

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
  { rank: 1, name: '1st Place Gold Medal', src: medalGoldImg },
  { rank: 2, name: '2nd Place Silver Medal', src: medalSilverImg },
  { rank: 3, name: '3rd Place Bronze Medal', src: medalBronzeImg },
];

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
  const { language, t } = useLanguage();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const pauseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Strictly stick to the top 3 completed sold products
  const displayItems = items.filter((item) => item.totalSold > 0).slice(0, 3);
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
    const cardWidth = cardEl ? cardEl.offsetWidth + 12 : clientWidth * 0.72;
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
          {t('home.mostSoldProducts')}
        </h2>

        {/* Looping Carousel Navigation Controls */}
        {totalSlides > 1 && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={scrollPrev}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#68716C] hover:text-[#202522] active:bg-[#E1E6E2] hover:bg-[#F0F3F1] transition-all cursor-pointer"
              aria-label={language === 'fil' ? 'Nakaraang slide' : 'Previous slide'}
            >
              <ChevronLeft size={16} strokeWidth={2.2} />
            </button>
            <button
              type="button"
              onClick={scrollNext}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#68716C] hover:text-[#202522] active:bg-[#E1E6E2] hover:bg-[#F0F3F1] transition-all cursor-pointer"
              aria-label={language === 'fil' ? 'Susunod na slide' : 'Next slide'}
            >
              <ChevronRight size={16} strokeWidth={2.2} />
            </button>
          </div>
        )}
      </div>

      {/* Carousel Track */}
      {displayItems.length === 0 ? (
        <div className="w-full min-h-[136px] sm:min-h-[144px] bg-white border border-[#E5E8E5] rounded-[14px] px-5 py-6 shadow-[0_2px_10px_rgba(32,37,34,0.02)] flex items-center gap-4">
          <img
            src={medalGoldImg}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="w-[64px] h-[86px] sm:w-[68px] sm:h-[92px] object-contain shrink-0 opacity-60 select-none pointer-events-none"
          />

          <div className="flex-1 min-w-0">
            <div className="text-[17px] sm:text-[18px] font-semibold text-[#202522] leading-tight truncate">
              {t('home.noSalesYet')}
            </div>
            <div className="text-[14px] font-medium text-[#68716C] leading-tight mt-1.5 tabular-nums">
              {t('home.soldCount', { count: 0 })}
            </div>
            <div className="flex items-center justify-between gap-3 mt-3.5">
              <span className="text-[13.5px] font-medium text-[#68716C] leading-none tabular-nums whitespace-nowrap">
                {t('home.soldShare', { pct: 0 })}
              </span>
              <div className="flex items-end gap-[3px] h-[24px] shrink-0" aria-hidden="true">
                {Array.from({ length: 7 }).map((_, barIdx) => (
                  <span
                    key={barIdx}
                    className="w-[4px] h-full rounded-full bg-[#E6EBE7]"
                  />
                ))}
              </div>
            </div>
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
          className="flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-smooth no-scrollbar py-1"
        >
          {displayItems.map((item, index) => {
            const medal = MEDAL_BADGES[index % MEDAL_BADGES.length];
            const bars = normalizeSevenBars(item.historyPoints);
            const maxBar = Math.max(...bars, 1);

            return (
              <button
                key={item.productId || `${item.name}-${index}`}
                type="button"
                onClick={() => onItemClick && onItemClick(item)}
                className="snap-start shrink-0 w-[84%] min-w-[270px] sm:w-[292px] min-h-[136px] sm:min-h-[144px] bg-white border border-[#E5E8E5] rounded-[14px] px-5 py-6 text-left shadow-[0_2px_10px_rgba(32,37,34,0.02)] hover:border-[#CBD3CD] hover:shadow-[0_4px_14px_rgba(32,37,34,0.05)] active:scale-[0.99] transition-all flex items-center gap-4 cursor-pointer select-none"
              >
                <img
                  src={medal.src}
                  alt={t('home.medalAlt', { rank: medal.rank })}
                  draggable={false}
                  className="w-[64px] h-[86px] sm:w-[68px] sm:h-[92px] object-contain shrink-0 select-none pointer-events-none"
                />

                <div className="flex-1 min-w-0">
                  <div
                    className="text-[17px] sm:text-[18px] font-semibold text-[#202522] leading-tight truncate"
                    title={item.name}
                  >
                    {item.name}
                  </div>
                  <div className="text-[14px] font-medium text-[#68716C] leading-tight mt-1.5 tabular-nums">
                    {t('home.soldCount', { count: item.totalSold })}
                  </div>
                  <div
                    title={item.trendLabel}
                    className="flex items-center justify-between gap-3 mt-3.5"
                  >
                    <span className="text-[13.5px] font-medium text-[#68716C] leading-none tabular-nums whitespace-nowrap">
                      {t('home.soldShare', { pct: item.percentage })}
                    </span>

                    {/* Compact 7-bar mini equalizer sparkline (real last 7 days) */}
                    <div
                      className="flex items-end gap-[3px] h-[24px] shrink-0"
                      aria-hidden="true"
                    >
                      {bars.map((val, barIdx) => {
                        const isActive = val > 0;
                        const heightPct = isActive
                          ? Math.max(32, Math.round((val / maxBar) * 100))
                          : 100;

                        return (
                          <span
                            key={barIdx}
                            className={`w-[4px] rounded-full transition-all duration-300 ${
                              isActive ? 'bg-[#00A652]' : 'bg-[#E6EBE7]'
                            }`}
                            style={{ height: `${heightPct}%` }}
                          />
                        );
                      })}
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
