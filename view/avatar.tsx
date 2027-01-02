// A bot's avatar: the shape in its colour with the eyes cut out. Which expressions there are follows bloub (MIT), see
// ../THIRD_PARTY_NOTICES.md; the eyes are drawn here, from circles, bars and arcs. Decoration only: whatever shows one
// says its name and state in words.
import { type ReactElement, useId } from "react";
import type { Look } from "../contract.ts";
import styles from "./avatar.module.css";
import { eyesIn, PATHS } from "./look.ts";
import { faceOf, type Mood } from "./state.ts";

/** -1 for the left eye, 1 for the right one. */
type Side = -1 | 1;
const both = (eye: (side: Side) => ReactElement) => (
	<>
		{eye(-1)}
		{eye(1)}
	</>
);
/** `lean`: how far the eye turns clockwise, in degrees. */
const placed = (side: Side, lean = 0, [dx, dy] = [0, 0]) => ({
	transform: `translate(${50 + side * (17 + dx)} ${48 + dy}) rotate(${lean})`,
});
const line = (d: string, width = 8) => (
	<path d={d} fill="none" stroke="#000" strokeLinecap="round" strokeLinejoin="round" strokeWidth={width} />
);
const bar = (width: number, height: number) => (
	<rect height={height} rx={Math.min(width, height) / 2} width={width} x={-width / 2} y={-height / 2} />
);
/** A round eye of radius `r` under a straight lid, `open` above its middle; below it where that is negative. */
const lidded = (r: number, open: number) => {
	const half = Math.round(Math.sqrt(r * r - open * open) * 10) / 10;
	return <path d={`M${-half} ${-open}A${r} ${r} 0 ${open > 0 ? 1 : 0} 0 ${half} ${-open}Z`} />;
};
/** An arch as wide as `2 * r`, `rise` high; it hangs where that is negative. */
const arch = (r: number, rise: number) =>
	line(`M${-r} ${rise / 2}A${r} ${Math.abs(rise)} 0 0 ${rise > 0 ? 1 : 0} ${r} ${rise / 2}`);
/** Four points, the sides drawn in towards the middle. */
const sparkle = (r: number) => {
	const waist = r * 0.28;
	const tips = [0, 1, 2, 3].map((quarter) => {
		const [x, y] = [Math.sin((quarter * Math.PI) / 2), -Math.cos((quarter * Math.PI) / 2)].map(Math.round) as [
			number,
			number,
		];
		return `${x * r} ${y * r}L${(x - y) * waist} ${(x + y) * waist}`;
	});
	return <path d={`M${tips.join("L")}Z`} stroke="#000" strokeLinejoin="round" strokeWidth="3" />;
};

/** Each has a silhouette of its own, to be told apart at 20 pixels too. */
const EYES: Record<Look["expression"], ReactElement> = {
	curious: (
		<>
			<circle r="13" {...placed(-1, 0, [0, -1])} />
			<circle r="8" {...placed(1, 0, [0, -6])} />
		</>
	),
	happy: both((side) => <g {...placed(side)}>{arch(11, 13)}</g>),
	// Small eyes close under level brows.
	focused: both((side) => (
		<>
			<g {...placed(side, 0, [0, -9])}>{bar(25, 7)}</g>
			<circle r="7.5" {...placed(side, 0, [0, 5])} />
		</>
	)),
	sleepy: both((side) => <g {...placed(side, 0, [0, 8])}>{arch(11, -6)}</g>),
	neutral: both((side) => <g {...placed(side)}>{bar(13, 20)}</g>),
	// A ring with its pupil.
	surprised: both((side) => (
		<g {...placed(side)}>
			<circle fill="none" r="12" stroke="#000" strokeWidth="6" />
			<circle r="4" />
		</g>
	)),
	excited: both((side) => <g {...placed(side)}>{sparkle(13)}</g>),
	laughing: both((side) => <g {...placed(side)}>{line(`M${side * 8} -9L${side * -6} 0L${side * 8} 9`)}</g>),
	angry: both((side) => <g {...placed(side, side * -26)}>{lidded(13, 1)}</g>),
	sad: both((side) => <g {...placed(side, side * 30, [1, 1])}>{lidded(13, 2)}</g>),
	scared: both((side) => <g {...placed(side, 0, [-4, -4])}>{bar(9, 9)}</g>),
	suspicious: (
		<>
			<g {...placed(-1)}>{bar(13, 18)}</g>
			<g {...placed(1, 0, [0, 5])}>{bar(24, 8)}</g>
		</>
	),
	confused: (
		<>
			<g {...placed(-1, 24)}>{bar(22, 9)}</g>
			<circle fill="none" r="10" stroke="#000" strokeWidth="7" {...placed(1)} />
		</>
	),
	// Eyes pushed up by the cheeks.
	proud: both((side) => <g {...placed(side, 180)}>{lidded(13, -1)}</g>),
	// Small eyes over two warm cheeks.
	shy: both((side) => (
		<>
			<circle r="7" {...placed(side, 0, [-4, -4])} />
			<g {...placed(side, side * -14, [4, 13])}>{bar(13, 6)}</g>
		</>
	)),
	unimpressed: both((side) => <g {...placed(side)}>{bar(24, 8)}</g>),
};

/** The sizes a face blinks at; where many stand in a list, they are smaller. */
const BLINKS: readonly number[] = [44, 64];

/** `look`: the one that was picked. `mood`: what `stateOf` says of the bot, where that is said beside it. */
export function Avatar({
	look,
	size = 36,
	mood = "idle",
}: {
	readonly look: Look;
	readonly size?: number;
	readonly mood?: Mood;
}) {
	const id = useId();
	const { expression } = faceOf(look, mood);
	return (
		<svg
			aria-hidden="true"
			className={styles.avatar}
			data-blinks={BLINKS.includes(size) ? "" : undefined}
			data-bot-avatar={look.shape}
			data-expression={expression}
			data-motion={look.motion}
			data-working={mood === "working" ? "" : undefined}
			height={size}
			viewBox="0 0 100 100"
			width={size}
		>
			<mask height="100" id={id} maskUnits="userSpaceOnUse" width="100" x="0" y="0">
				<path d={PATHS[look.shape]} fill="#fff" />
				<g transform={eyesIn(look.shape)}>
					<g className={styles.eyes}>{EYES[expression]}</g>
				</g>
			</mask>
			<path d={PATHS[look.shape]} fill={look.color} mask={`url(#${id})`} />
		</svg>
	);
}
