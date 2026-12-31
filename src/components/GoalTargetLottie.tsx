import React, { useEffect, useState } from 'react';
import { LottieAnimation } from './LottieAnimation';

export type GoalLottieVariant = 'target' | 'piggy';

const GOAL_LOTTIE_CONFIG: Record<
  GoalLottieVariant,
  { path: string; positionClass: string }
> = {
  target: {
    path: '/assets/aistudio/target_arrows_small_8c82215c.json',
    // Offsets account for transparent margins inside the 1024x1024 Lottie frame (~10% clipped top & right).
    positionClass:
      '-top-[28px] -right-[35px] w-[120px] h-[120px] sm:-top-[30px] sm:-right-[38px] sm:w-[128px] sm:h-[128px]',
  },
  piggy: {
    path: '/assets/aistudio/piggy-bank-coins-small_60508111.json',
    // Offsets account for transparent margins inside the 720x720 Lottie frame (~10% clipped top & right).
    positionClass:
      '-top-[15px] -right-[31px] w-[106px] h-[106px] sm:-top-[16px] sm:-right-[33px] sm:w-[112px] sm:h-[112px]',
  },
};

const cachedAnimationData: Partial<Record<GoalLottieVariant, unknown>> = {};
const fetchPromises: Partial<Record<GoalLottieVariant, Promise<unknown>>> = {};

function loadGoalLottieAnimation(variant: GoalLottieVariant): Promise<unknown> {
  if (cachedAnimationData[variant]) {
    return Promise.resolve(cachedAnimationData[variant]);
  }
  if (!fetchPromises[variant]) {
    const { path } = GOAL_LOTTIE_CONFIG[variant];
    fetchPromises[variant] = fetch(path)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`Failed to load Lottie asset: ${res.status}`);
        }
        return res.json();
      })
      .then((data) => {
        cachedAnimationData[variant] = data;
        return data;
      })
      .catch((err) => {
        delete fetchPromises[variant];
        throw err;
      });
  }
  return fetchPromises[variant]!;
}

/** Alternates goal card animations: arrow target first, then piggy bank. */
export function getGoalLottieVariant(goalIndex: number): GoalLottieVariant {
  return Math.abs(goalIndex) % 2 === 0 ? 'target' : 'piggy';
}

export interface GoalTargetLottieProps {
  variant?: GoalLottieVariant;
  className?: string;
}

/**
 * Decorative looping goal Lottie positioned in the top-right corner of a goal card
 * banner so ~90% is visible and ~10% is cropped by the card edge.
 */
export const GoalTargetLottie = ({
  variant = 'target',
  className = '',
}: GoalTargetLottieProps) => {
  const [animationData, setAnimationData] = useState<unknown>(
    () => cachedAnimationData[variant] ?? null
  );

  useEffect(() => {
    if (cachedAnimationData[variant]) {
      setAnimationData(cachedAnimationData[variant]);
      return;
    }
    setAnimationData(null);
    let cancelled = false;
    loadGoalLottieAnimation(variant)
      .then((data) => {
        if (!cancelled) {
          setAnimationData(data);
        }
      })
      .catch(() => {
        // Ignore transient asset load errors so goal cards stay usable
      });
    return () => {
      cancelled = true;
    };
  }, [variant]);

  if (!animationData) return null;

  const { positionClass } = GOAL_LOTTIE_CONFIG[variant];

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none absolute z-0 ${positionClass} ${className}`}
    >
      <LottieAnimation
        key={variant}
        animationData={animationData}
        loop={true}
        autoplay={true}
        className="w-full h-full"
      />
    </div>
  );
};

export default GoalTargetLottie;
