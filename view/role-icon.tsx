// The badge of a special thread: its icon in its accent. The glyphs are Lucide's, see ../THIRD_PARTY_NOTICES.md.
import type { SpecialRole } from "../contract.ts";
import styles from "./view.module.css";

const GLYPHS: Record<SpecialRole["icon"], readonly string[]> = {
	rocket: [
		"M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z",
		"m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z",
		"M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0",
		"M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5",
	],
	merge: ["M15 18a3 3 0 1 0 6 0a3 3 0 1 0-6 0", "M3 6a3 3 0 1 0 6 0a3 3 0 1 0-6 0", "M6 21V9a9 9 0 0 0 9 9"],
	shield: [
		"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
		"m9 12 2 2 4-4",
	],
	sparkles: [
		"M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z",
	],
	flame: [
		"M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z",
	],
	compass: ["M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0", "M16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88z"],
	wrench: [
		"M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z",
	],
	crown: [
		"M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z",
		"M5 21h14",
	],
};

/** Decoration only: whatever shows one says the role's name. */
export function RoleIcon({ icon, color }: Pick<SpecialRole, "icon" | "color">) {
	return (
		<span aria-hidden="true" className={styles.badge} data-role-icon={icon} style={{ color }}>
			<svg aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24">
				{GLYPHS[icon].map((d) => (
					<path d={d} key={d} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.1" />
				))}
			</svg>
		</span>
	);
}
