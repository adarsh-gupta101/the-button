import React from "react";
import { clock, day } from "./shared";

// An analog countdown on a 24-hour face. The red wedge is the time left out of
// 24 hours; the short hand points at the hours left, the long hand at the
// minutes and the thin red hand at the seconds.
export function Dial({ remaining }: { remaining: number }) {
  const seconds = Math.ceil(remaining / 1000);
  const fraction = Math.min(1, Math.max(0, remaining / day));
  const hourAngle = fraction * 360;
  const minuteAngle = ((seconds % 3600) / 3600) * 360;
  const secondAngle = ((seconds % 60) / 60) * 360;
  const point = (angle: number, radius: number) => {
    const r = ((angle - 90) * Math.PI) / 180;
    return [100 + radius * Math.cos(r), 100 + radius * Math.sin(r)];
  };
  const [ex, ey] = point(hourAngle, 86);
  const wedge =
    fraction >= 0.9999
      ? "M100 14 A86 86 0 1 1 99.99 14 Z"
      : fraction <= 0
        ? ""
        : `M100 100 L100 14 A86 86 0 ${fraction > 0.5 ? 1 : 0} 1 ${ex} ${ey} Z`;
  return (
    <div className="dial" role="timer" aria-label={clock(seconds) + " left"}>
      <div className="bezel">
      <svg viewBox="0 0 200 200" aria-hidden="true">
        <circle className="face" cx="100" cy="100" r="96" />
        <path className="left" d={wedge} />
        {Array.from({ length: 96 }, (_, i) => {
          const major = i % 4 === 0;
          const big = i % 24 === 0;
          const [x1, y1] = point(i * 3.75, big ? 76 : major ? 81 : 86);
          const [x2, y2] = point(i * 3.75, 91);
          return (
            <line
              key={i}
              className={big ? "tick big" : major ? "tick major" : "tick"}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
            />
          );
        })}
        {[24, 6, 12, 18].map((hour, i) => {
          const [x, y] = point(i * 90, 64);
          return (
            <text key={hour} x={x} y={y} className="number">
              {hour}
            </text>
          );
        })}
        <g className="hands">
          <Hand className="hour" angle={hourAngle} length={44} />
          <Hand className="minute" angle={minuteAngle} length={70} />
          <Hand className="second" angle={secondAngle} length={78} tail={14} />
          <circle className="pin" cx="100" cy="100" r="4.5" />
        </g>
      </svg>
      </div>
      <span>
        <b>{clock(seconds)}</b> left
      </span>
    </div>
  );
}

function Hand({
  className,
  angle,
  length,
  tail = 8,
}: {
  className: string;
  angle: number;
  length: number;
  tail?: number;
}) {
  return (
    <line
      className={"hand " + className}
      x1="100"
      y1={100 + tail}
      x2="100"
      y2={100 - length}
      style={{ transform: `rotate(${angle}deg)` }}
    />
  );
}
