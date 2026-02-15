
import React from 'react';

export const DiceIcon = ({ value, size = 40, color = 'white' }: { value: number; size?: number; color?: string }) => {
  const dots: Record<number, [number, number][]> = {
    1: [[50, 50]],
    2: [[25, 25], [75, 75]],
    3: [[25, 25], [50, 50], [75, 75]],
    4: [[25, 25], [25, 75], [75, 25], [75, 75]],
    5: [[25, 25], [25, 75], [50, 50], [75, 25], [75, 75]],
    6: [[25, 25], [25, 50], [25, 75], [75, 25], [75, 50], [75, 75]],
  };

  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className="inline-block">
      <rect x="5" y="5" width="90" height="90" rx="15" fill={value === 1 ? '#ef4444' : '#334155'} stroke={color} strokeWidth="2" />
      {dots[value]?.map(([cx, cy], i) => (
        <circle key={i} cx={cx} cy={cy} r="8" fill="white" />
      ))}
    </svg>
  );
};
