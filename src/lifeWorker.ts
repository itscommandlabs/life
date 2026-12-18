import { DELTAS } from "./utils";

let live = new Set<number>();
let playing = false;
let generation = 0;

let fpsInterval = 1000 / 30;
let speedPerFrame = 1;
let thenTime = performance.now();
let lastSnapshot = 0;

const stepInf = () => {
	const counts = new Map<number, number>();

	for (const xy of live) {
		for (let i = 0; i < 8; i++) {
			const neighborXY = xy + DELTAS[i];
			counts.set(neighborXY, (counts.get(neighborXY) ?? 0) + 1);
		}
	}

	const newLive = new Set<number>();

	for (const [xy, numNeighbors] of counts) {
		if (numNeighbors === 3 || (numNeighbors === 2 && live.has(xy))) {
			newLive.add(xy);
		}
	}

	live = newLive;
	generation++;
}

const sendState = () => {
	const snapshot = Float64Array.from(live);

	self.postMessage({
		type: "state",
		cells: snapshot,
		population: live.size,
		generation,
	}, {
		transfer: [snapshot.buffer],
	});
}

self.onmessage = (event: MessageEvent) => {
	const message = event.data;

	switch (message.type) {
		case "setCells":
			live = new Set<number>(message.cells);
			generation = message.generation ?? 0;
			sendState();
			break;

		case "setAlive":
			live.add(message.xy);
			break;

		case "setDead":
			live.delete(message.xy);
			break;

		case "clear":
			live.clear();
			generation = 0;
			playing = false;
			sendState();
			break;

		case "play":
			playing = true;
			thenTime = performance.now();
			break;

		case "pause":
			playing = false;

			sendState();
			break;

		case "step":
			stepInf();
			sendState();
			break;

		case "speed": {
			const speed = Math.max(1, Number(message.speed));

			if (speed <= 80) {
				speedPerFrame = 1;
				fpsInterval = 1000 / speed;
			} else {
				fpsInterval = 12.5;
				speedPerFrame = speed - 80;
			}

			break;
		}
	}
};

const loop = () => {
	const now = performance.now();

	if (playing) {
		const elapsed = now - thenTime;

		if (elapsed >= fpsInterval) {
			thenTime = now - (elapsed % fpsInterval);

			const start = performance.now();

			for (let i = 0; i < speedPerFrame; i++) {
				stepInf();

				if (performance.now() - start >= 6) break;
			}
		}
	}

	const snapshotInterval = 1000 / 30;
	if (playing && now - lastSnapshot >= snapshotInterval) {
		sendState();
		lastSnapshot = now;
	}
	const delay = Math.max(0, fpsInterval - (performance.now() - thenTime));
	setTimeout(loop, delay);
}
loop();