"use client";

import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useFormatter, useLocale } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { formats, type NumberFormatName } from "@/i18n/formats";
import { REDUCED_MOTION, useMediaQuery } from "@/lib/hooks/use-media-query";
import { countPlan, frameFormat, numberSpec, restThreshold, springSettled, springStep, type SpringState } from "@/lib/utils/count-up";

const LONGEST_FRAME_MS = 64;

export default function AnimatedNumber({
  value,
  format = "integer",
  fromZero = false,
  className,
}: {
  value: number;
  format?: NumberFormatName;
  fromZero?: boolean;
  className?: string;
}) {
  const formatter = useFormatter();
  const locale = useLocale();
  const reduced = useMediaQuery(REDUCED_MOTION);
  const mountedOnClient = useHydrated();
  const finalText = formatter.number(value, format);
  const spec = useMemo(() => numberSpec(locale, formats.number[format], value), [locale, format, value]);
  const frame = useMemo(() => frameFormat(spec), [spec]);

  const [entry] = useState(() => countPlan(null, value, { reduced, fromZero: fromZero && mountedOnClient, step: spec.step }));
  const [waiting, setWaiting] = useState(() => entry.animate && typeof IntersectionObserver !== "undefined");
  const [display, setDisplay] = useState(() => (entry.animate ? { text: frame(entry.from), value: entry.from } : { text: finalText, value }));
  const spring = useRef<SpringState>({ position: entry.from, velocity: 0 });
  const root = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const node = root.current;
    if (!waiting || !node) return;
    const observer = new IntersectionObserver((records) => {
      if (!records.some((record) => record.isIntersecting)) return;
      observer.disconnect();
      setWaiting(false);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [waiting]);

  useEffect(() => {
    if (waiting) return;
    const start = spring.current;
    const plan = countPlan(start.position, value, { reduced, fromZero: false, step: spec.step });
    let handle = 0;
    if (!plan.animate) {
      spring.current = { position: value, velocity: 0 };
      handle = requestAnimationFrame(() => setDisplay({ text: finalText, value }));
      return () => cancelAnimationFrame(handle);
    }
    const threshold = restThreshold(start.position, value, spec.step);
    let last = performance.now();
    const tick = (now: number) => {
      const seconds = Math.min(Math.max(0, now - last), LONGEST_FRAME_MS) / 1000;
      last = now;
      const next = springStep(spring.current, value, seconds);
      if (springSettled(next, value, threshold)) {
        spring.current = { position: value, velocity: 0 };
        setDisplay({ text: finalText, value });
        return;
      }
      spring.current = next;
      const text = frame(next.position);
      setDisplay((current) => (current.text === text ? current : { text, value: next.position }));
      handle = requestAnimationFrame(tick);
    };
    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, [waiting, value, reduced, spec.step, frame, finalText]);

  const moving = countPlan(display.value, value, { reduced, fromZero: false, step: spec.step }).animate;
  const shown = (waiting && !reduced) || moving ? display.text : finalText;

  return (
    <span ref={root} className={`inline-grid tabular-nums ${className ?? ""}`}>
      <span className="col-start-1 row-start-1 select-none opacity-0">{finalText}</span>
      <span aria-hidden className="col-start-1 row-start-1">
        {shown}
      </span>
    </span>
  );
}
