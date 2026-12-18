const OFFSET = 2 ** 25;
const STRIDE = 2 ** 26;

const DELTAS: number[] = (() => {
	const d = [];
	for (let dy = -1; dy <= 1; dy++) {
		for (let dx = -1; dx <= 1; dx++) {
			if (dy || dx) {
				d.push(dy * STRIDE + dx)
			}
		}
	}
	return d;
})();

const encode = (x: number, y: number) => (y + OFFSET) * STRIDE + (x + OFFSET);
const decodeX = (xy: number) => (xy % STRIDE) - OFFSET;
const decodeY = (xy: number) => Math.floor(xy / STRIDE) - OFFSET;

export {
	OFFSET,
	STRIDE,
	DELTAS,
	encode,
	decodeX,
	decodeY
}