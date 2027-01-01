import React, { useEffect, useState } from 'react';
import { LottieAnimation } from './LottieAnimation';

const FIRE_LOTTIE_PATH = '/assets/aistudio/fire_small_16abf51e.json';

let cachedFireAnimationData: unknown = null;
let fireFetchPromise: Promise<unknown> | null = null;

function loadFireLottieAnimation(): Promise<unknown> {
  if (cachedFireAnimationData) {
    return Promise.resolve(cachedFireAnimationData);
  }
  if (!fireFetchPromise) {
    fireFetchPromise = fetch(FIRE_LOTTIE_PATH)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`Failed to load fire Lottie asset: ${res.status}`);
        }
        return res.json();
      })
      .then((data) => {
        cachedFireAnimationData = data;
        return data;
      })
      .catch((err) => {
        fireFetchPromise = null;
        throw err;
      });
  }
  return fireFetchPromise;
}

export interface FireLottieProps {
  className?: string;
}

export const FireLottie: React.FC<FireLottieProps> = ({ className = '' }) => {
  const [animationData, setAnimationData] = useState<unknown>(
    () => cachedFireAnimationData
  );

  useEffect(() => {
    if (cachedFireAnimationData) {
      setAnimationData(cachedFireAnimationData);
      return;
    }
    let cancelled = false;
    loadFireLottieAnimation()
      .then((data) => {
        if (!cancelled) {
          setAnimationData(data);
        }
      })
      .catch(() => {
        // Ignore transient asset load errors so the stats card stays usable
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!animationData) return null;

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none flex items-center justify-center ${className}`}
    >
      <LottieAnimation
        animationData={animationData}
        loop={true}
        autoplay={true}
        className="w-full h-full -translate-y-[12.5%]"
      />
    </div>
  );
};

export default FireLottie;
