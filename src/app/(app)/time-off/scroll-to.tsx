"use client";
import { Icon } from "@/components/icons";
import { useEffect, useRef } from "react";

/** Opens a wide calendar at the marked week. The rest is there to scroll to, or step to with the buttons. */
export function ScrollTo({ children, label }: { children: React.ReactNode; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const scroller = () => box.current?.querySelector<HTMLElement>(".overflow-x-auto") ?? null;
  const step = () => {
    const days = box.current?.querySelectorAll<HTMLElement>("thead tr:last-child th");
    return days && days.length > 7 ? days[days.length - 1].offsetLeft - days[days.length - 8].offsetLeft : 200;
  };
  const go = (weeks: number) => scroller()?.scrollBy({ left: weeks * step(), behavior: "smooth" });
  const home = () => {
    const el = scroller(), mark = box.current?.querySelector<HTMLElement>("[data-start]"), name = box.current?.querySelector<HTMLElement>("thead th");
    if (!el || !mark || !name) return;
    // The mark is the week before. Where two weeks don't fit, such as on a phone, start at the week itself.
    const narrow = el.clientWidth - name.offsetWidth < step() * 2;
    el.scrollLeft = mark.offsetLeft - name.offsetWidth + (narrow ? step() : 0);
  };
  useEffect(home, []);
  return (
    <div ref={box}>
      <div className="mb-1.5 flex items-center gap-1.5 text-sm">
        <span className="text-slate-500">{label}</span>
        <div className="stepper ml-auto">
          <button type="button" className="stepper-arrow" aria-label="Earlier week" title="Earlier week" onClick={() => go(-1)}><Icon name="back" className="h-4 w-4" /></button>
          <button type="button" className="stepper-label hover:text-slate-900" onClick={home}>Back to these dates</button>
          <button type="button" className="stepper-arrow" aria-label="Later week" title="Later week" onClick={() => go(1)}><Icon name="next" className="h-4 w-4" /></button>
        </div>
      </div>
      {children}
    </div>
  );
}
