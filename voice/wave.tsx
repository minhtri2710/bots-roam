// The button's icon while he talks live: five bars that move with the sound. Each state has a shape and a movement of its
// own, and eases into the next; with reduced motion the shapes stand still.
import { useEffect, useRef } from "react";
import type { LiveNow } from "./live-mode.ts";
import styles from "./wave.module.css";

/** Where a bar stands from the middle of the icon, and how long it is, from 0 (a point) to 1. */
type Bar = readonly [x: number, y: number, length: number];
const BARS = [-2, -1, 0, 1, 2] as const;
const APART = 4;
const POINT = 0.02;
/** Seconds in which a bar comes most of the way to where it belongs, and the sound to the next bar outwards. */
const EASE = 0.11;
const RUN = 0.05;
const turn = (seconds: number, period: number, late = 0) => Math.sin((2 * Math.PI * seconds) / period - late);
/** Speech is some hundredths of what is possible, and has to show. */
const shownOf = (loudness: number) => Math.min(1, Math.sqrt(Math.max(0, loudness - 0.002) * 7));

const STILL: Readonly<Record<LiveNow, (bar: number) => Bar>> = {
	starting: (bar) => [bar * APART, 0, POINT],
	listening: (bar) => [bar * APART, 0, [0.85, 0.5, 0.2][Math.abs(bar)]!],
	sending: (bar) => [bar * 2.8, 0, 0.42],
	thinking: (bar) => [bar * APART, -3.5 * Math.sin(bar * 1.3), POINT],
	speaking: (bar) => [bar * APART, 0, [0.35, 0.85, 0.35][Math.abs(bar)]!],
};
/** `at`: seconds on the page, `since`: in this state; `loud`: the sound as it reached this bar, from 0 to 1. */
const MOVING: Readonly<Record<LiveNow, (bar: number, at: number, since: number, loud: number) => Bar>> = {
	starting: (bar, at) => [bar * APART, 0, POINT + 0.05 * (1 + turn(at, 1.8))],
	listening: (bar, at, _, loud) => {
		const far = Math.abs(bar);
		return [bar * APART, 0, [0.3, 0.2, 0.1][far]! + 0.05 * turn(at, 4, far * 0.6) + [0.65, 0.6, 0.45][far]! * loud];
	},
	sending: (bar, _, since) => [bar * (3.6 - 0.8 * Math.min(1, since / 0.8)), 0, 0.42],
	thinking: (bar, at) => [bar * APART, 3.5 * turn(at, 2.4, bar * 1.1), POINT],
	speaking: (bar, at, _, loud) => [
		bar * APART,
		0,
		0.2 + (0.12 + 0.28 * loud) * (1 + turn(at, 1.2, Math.abs(bar) * 1.7)),
	],
};
const placed = ([x, y, length]: Bar) =>
	`translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scaleY(${Math.max(POINT, Math.min(1, length)).toFixed(3)})`;

export function Wave({ live, loudness }: { readonly live: LiveNow; readonly loudness: () => number }) {
	const icon = useRef<SVGSVGElement>(null);
	const latest = useRef(loudness);
	latest.current = loudness;
	/** Where the bars are: the next state goes on from there. */
	const now = useRef<Bar[]>(BARS.map(STILL.starting));
	useEffect(() => {
		const bars = [...icon.current!.querySelectorAll("line")];
		const draw = () => {
			for (const [at, bar] of bars.entries()) bar.style.transform = placed(now.current[at]!);
		};
		if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
			now.current = BARS.map(STILL[live]);
			return draw();
		}
		const loud = [0, 0, 0];
		const began = performance.now();
		let last = began;
		let frame = requestAnimationFrame(function step(time) {
			const passed = Math.min(0.1, Math.max(0, time - last) / 1_000);
			last = time;
			const near = (from: number, to: number, within: number) =>
				from + (to - from) * (1 - Math.exp(-passed / within));
			let sound = shownOf(latest.current());
			for (const far of loud.keys()) {
				loud[far] = near(loud[far]!, sound, RUN);
				sound = loud[far]!;
			}
			now.current = BARS.map((bar, at) => {
				const to = MOVING[live](bar, time / 1_000, (time - began) / 1_000, loud[Math.abs(bar)]!);
				const from = now.current[at]!;
				return [near(from[0], to[0], EASE), near(from[1], to[1], EASE), near(from[2], to[2], EASE)];
			});
			draw();
			frame = requestAnimationFrame(step);
		});
		return () => cancelAnimationFrame(frame);
	}, [live]);
	return (
		<svg aria-hidden="true" className={styles.wave} data-wave={live} ref={icon} viewBox="-10 -10 20 20">
			{BARS.map((bar) => (
				<line key={bar} style={{ transform: placed(STILL.starting(bar)) }} y1="-8" y2="8" />
			))}
		</svg>
	);
}
