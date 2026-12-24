// A bot's avatar: the shape in its colour with the eyes cut out. The faces are adapted from bloub (MIT), see
// ../THIRD_PARTY_NOTICES.md. Decoration only: whatever shows one says its name and state in words.
import { type ReactElement, useId } from "react";
import type { Look } from "../contract.ts";
import styles from "./avatar.module.css";
import { EYE_FIT, PATHS } from "./look.ts";

const line = (width: number, ...paths: string[]) => (
	<g fill="none" stroke="#000" strokeLinecap="round" strokeWidth={width}>
		{paths.map((d) => (
			<path d={d} key={d} />
		))}
	</g>
);
const fill = (...paths: string[]) => (
	<g>
		{paths.map((d) => (
			<path d={d} key={d} />
		))}
	</g>
);

const EYES: Record<Look["expression"], ReactElement> = {
	happy: line(7, "M25 46Q35 35 45 46", "M56 46Q66 35 76 46"),
	laughing: line(6, "M24 50Q35 36 46 50", "M54 50Q65 36 76 50"),
	sleepy: line(6, "M27 45H44", "M58 45H75"),
	focused: fill("M24 35L45 39L44 48L25 46Z", "M56 39L77 35L76 46L57 48Z"),
	angry: fill("M22 30L46 40L44 50L23 46Z", "M54 40L78 30L77 46L56 50Z"),
	sad: fill("M24 42L45 32L44 46L25 50Z", "M55 32L76 42L75 50L56 46Z"),
	neutral: (
		<g>
			<rect height="24" rx="5.5" width="11" x="30" y="34" />
			<rect height="24" rx="5.5" width="11" x="59" y="34" />
		</g>
	),
	surprised: (
		<g>
			<circle cx="35" cy="44" r="10" />
			<circle cx="65" cy="44" r="10" />
		</g>
	),
	scared: (
		<g>
			<circle cx="34" cy="44" r="12" />
			<circle cx="66" cy="44" r="12" />
		</g>
	),
	excited: (
		<g>
			<ellipse cx="34" cy="40" rx="9" ry="12" transform="rotate(-8 34 40)" />
			<ellipse cx="66" cy="40" rx="9" ry="12" transform="rotate(8 66 40)" />
		</g>
	),
	suspicious: (
		<g>
			<rect height="22" rx="6" width="12" x="28" y="34" />
			<rect height="8" rx="4" width="16" x="58" y="42" />
		</g>
	),
	confused: (
		<g>
			<rect height="26" rx="5.5" transform="rotate(-18 33.5 43)" width="11" x="28" y="30" />
			<rect height="10" rx="5" transform="rotate(14 65 45)" width="18" x="56" y="40" />
		</g>
	),
	proud: (
		<g>
			<ellipse cx="34" cy="36" rx="8" ry="5" transform="rotate(14 34 36)" />
			<ellipse cx="66" cy="36" rx="8" ry="5" transform="rotate(-14 66 36)" />
		</g>
	),
	shy: (
		<g>
			<ellipse cx="30" cy="50" rx="6" ry="8" />
			<ellipse cx="58" cy="50" rx="6" ry="8" />
		</g>
	),
	unimpressed: (
		<g>
			<rect height="6" rx="3" width="18" x="22" y="42" />
			<rect height="6" rx="3" width="18" x="52" y="42" />
		</g>
	),
	curious: (
		<g>
			<rect height="28" rx="6.5" transform="rotate(-14 35.5 45)" width="13" x="29" y="31" />
			<rect height="25" rx="6" transform="rotate(8 64 41.5)" width="12" x="58" y="29" />
		</g>
	),
};

export function Avatar({
	look,
	size = 36,
	working = false,
}: {
	readonly look: Look;
	readonly size?: number;
	readonly working?: boolean;
}) {
	const id = useId();
	return (
		<svg
			aria-hidden="true"
			className={styles.avatar}
			data-bot-avatar={look.shape}
			data-motion={look.motion}
			data-working={working ? "" : undefined}
			height={size}
			viewBox="0 0 100 100"
			width={size}
		>
			<mask height="100" id={id} maskUnits="userSpaceOnUse" width="100" x="0" y="0">
				<path d={PATHS[look.shape]} fill="#fff" />
				<g className={styles.eyes} transform={EYE_FIT[look.shape]}>
					{EYES[look.expression]}
				</g>
			</mask>
			<path d={PATHS[look.shape]} fill={look.color} mask={`url(#${id})`} />
		</svg>
	);
}
