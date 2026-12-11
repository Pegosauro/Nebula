import { useLayoutEffect, useRef, type RefObject } from "react";

type Change = { id: string; done: boolean; positions: Map<string, DOMRect>; outgoing?: HTMLElement };
const timing = { duration: 300, easing: "cubic-bezier(.22,.74,.28,1)" };
const prefersReduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function rows(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>(".tasks-list [data-task-row]")].filter(row => !row.closest("[hidden]"));
}

export function useTaskListMotion(main: RefObject<HTMLDivElement | null>, enabled: boolean) {
  const pending = useRef<Change>(undefined);
  const running = useRef(new Set<Animation>());

  useLayoutEffect(() => {
    const change = pending.current;
    pending.current = undefined;
    const root = main.current;
    if (!root || !enabled || !change || prefersReduced()) return;

    const currentRows = rows(root);
    for (const animation of running.current) animation.cancel();
    const placements = currentRows.map(row => ({ row, box: row.getBoundingClientRect() }));
    function play(element: HTMLElement, frames: Keyframe[], cleanup?: () => void) {
      const animation = element.animate(frames, timing);
      const active = running.current;
      active.add(animation);
      const release = () => { active.delete(animation); cleanup?.(); };
      void animation.finished.then(release, release);
    }
    for (const { row, box } of placements) {
      const id = row.dataset.taskRow!;
      const previous = change.positions.get(id);
      const movingTask = id === change.id;
      if (!previous) {
        if (movingTask) play(row, [{ opacity: 0, translate: "0 8px" }, { opacity: 1, translate: "none" }]);
        continue;
      }
      const dy = previous.top - box.top;
      if (Math.abs(dy) < 1) continue;
      const zIndex = movingTask ? "3" : "1";
      play(row, [{ translate: `0 ${dy}px`, zIndex }, { translate: "none", zIndex }]);
    }

    const outgoing = change.outgoing;
    const from = change.positions.get(change.id);
    if (!outgoing || !from || placements.some(({ row }) => row.dataset.taskRow === change.id)) return;
    // Keep the visual copy outside the list and clipped to the scrolling pane.
    const viewport = root.getBoundingClientRect();
    const layer = document.createElement("div");
    layer.className = "task-motion-layer";
    layer.inert = true;
    layer.setAttribute("aria-hidden", "true");
    Object.assign(layer.style, {
      left: `${viewport.left}px`, top: `${viewport.top}px`, width: `${root.clientWidth}px`, height: `${root.clientHeight}px`,
    });
    outgoing.removeAttribute("data-task-row");
    outgoing.querySelectorAll("[id]").forEach(node => node.removeAttribute("id"));
    outgoing.classList.add("task-motion-ghost");
    outgoing.classList.toggle("is-done", change.done);
    outgoing.querySelector(".task-check")?.setAttribute("aria-checked", String(change.done));
    Object.assign(outgoing.style, {
      left: `${from.left - viewport.left}px`, top: `${from.top - viewport.top}px`, width: `${from.width}px`, height: `${from.height}px`,
    });
    layer.append(outgoing);
    root.append(layer);
    const hideOnScroll = () => layer.remove();
    root.addEventListener("scroll", hideOnScroll, { once: true });
    play(outgoing, [{ opacity: 1, translate: "none" }, { opacity: 0, translate: "0 8px" }], () => {
      root.removeEventListener("scroll", hideOnScroll);
      layer.remove();
    });
  });

  useLayoutEffect(() => {
    const active = running.current;
    return () => { for (const animation of active) animation.cancel(); };
  }, [enabled]);

  return (id: string, done: boolean) => {
    const root = main.current;
    if (!enabled || !root || prefersReduced() || typeof root.animate !== "function") return;
    const positions = new Map<string, DOMRect>();
    let outgoing: HTMLElement | undefined;
    for (const row of rows(root)) {
      const rowId = row.dataset.taskRow!;
      positions.set(rowId, row.getBoundingClientRect());
      if (rowId === id && done) outgoing = row.cloneNode(true) as HTMLElement;
    }
    pending.current = { id, done, positions, outgoing };
  };
}
