type Camera = {
	x: number;
	y: number;
	scale: number;
}
type Coords = {
	x: number;
	y: number;
}
type DOMCanvas = {
	cam: Camera;
	minScale: number;
	maxScale: number;
	dragging: boolean;
	draggedCam: boolean;
	toolState: string;
	lastX: number;
	lastY: number;
	lastClickX: number;
	lastClickY: number;
	golCanvas: HTMLCanvasElement;
	gridCanvas: HTMLCanvasElement;
	generation: number;
	genCounter: HTMLElement;
	popCounter: HTMLElement;
	cursorPosition: HTMLElement;
	lastClickPosition: HTMLElement;
	importFileName: HTMLElement;
	importFileError: HTMLElement;
	uploadModal: HTMLDialogElement;
	golCtx: CanvasRenderingContext2D;
	gridCtx: CanvasRenderingContext2D;
	gridSize: number;
	speedPerFrame: number;
	filterStrength: number;
	img: HTMLImageElement;
	imgURL: string;
	cellColor: string;
	decodeX(xy : number) : number;
	decodeY(xy : number) : number;
	screenToWorld(x: number, y: number): Coords;
	drawSquare(x: number, y: number, color: string): void;
	drawGrid(step: number, color: string, width: number, left: number, right: number, top: number, bottom: number): void;
	clearGol(): void;
	clearGrid(): void;
	gridCoords(x: number, y: number): Coords;
	updateSpeed(fps: number): void;
	zoom(x: number, y: number, scrollDelta: number): void;
	setCam(x: number, y: number, scale: number) : void;
};

const OFFSET = 2 ** 25;
const STRIDE = 2 ** 26;
class GridTemplate implements DOMCanvas {
	cam: Camera;
	minScale: number;
	maxScale: number;
	dragging: boolean;
	draggedCam: boolean;
	lastButton: number;
	toolState: string;
	lastX: number;
	lastY: number;
	lastClickX: number;
	lastClickY: number;
	golCanvas: HTMLCanvasElement;
	gridCanvas: HTMLCanvasElement;
	generation: number;
	genCounter: HTMLElement;
	popCounter: HTMLElement;
	cursorPosition: HTMLElement;
	lastClickPosition: HTMLElement;
	importFileName: HTMLElement;
	importFileError: HTMLElement;
	uploadModal: HTMLDialogElement;
	golCtx: CanvasRenderingContext2D;
	gridCtx: CanvasRenderingContext2D;
	gridSize: number;
	thenTime: number;
	speedPerFrame: number;
	fpsInterval: number;
	filterStrength: number;
	img: HTMLImageElement;
	imgURL: string;
	patternURL: string;
	cellColor: string;
	static readonly MOUSE_LEFT = 0;
	static instance: GridTemplate = new GridTemplate();
	constructor() {
		this.golCanvas = document.getElementById("golCanvas") as HTMLCanvasElement;
		this.gridCanvas = document.getElementById("gridCanvas") as HTMLCanvasElement;
		if (this.golCanvas == null || this.gridCanvas == null) {
			throw new Error("Cannot get canvas");
		}
		this.golCtx = this.golCanvas.getContext("2d")!;
		this.gridCtx = this.gridCanvas.getContext("2d")!;
		this.generation = 0;
		this.genCounter = document.getElementById("genCounter") as HTMLElement;
		this.popCounter = document.getElementById("popCounter") as HTMLElement;
		this.cursorPosition = document.getElementById("cursorPosition") as HTMLElement;
		this.lastClickPosition = document.getElementById("lastClickPosition") as HTMLElement;
		this.importFileName = document.getElementById("importFileName") as HTMLElement;
		this.importFileError = document.getElementById("importFileError") as HTMLElement;
		this.uploadModal = document.getElementById("uploadModal") as HTMLDialogElement;
		if (this.genCounter === null || this.popCounter === null) {
			throw new Error("Generation or population counter not found")
		}
		this.genCounter.innerHTML = "0";
		this.popCounter.innerHTML = "0";
		this.gridSize = 10;
		this.cam = {x: 0, y: 0, scale: 1};
		this.minScale = 0.005;
		this.maxScale = 10;
		this.dragging = false;
		this.draggedCam = false;
		this.lastButton = 0;
		this.toolState = "pointer"
		this.lastX = 0;
		this.lastY = 0;
		this.lastClickX = 0;
		this.lastClickY = 0;
		this.thenTime = window.performance.now();
		const speedValue = (document.getElementById("speed") as HTMLInputElement).value;
		this.speedPerFrame = 1;
		this.fpsInterval = 1000 / Number(speedValue)
		this.filterStrength = 0.67 * 255;
		this.img = new Image();
		this.imgURL = "";
		this.patternURL = "";
		this.cellColor = "#62fc03"
		this.render([]);
	}
	decodeX = (xy: number) => (xy % STRIDE) - OFFSET;

	decodeY = (xy: number) => Math.floor(xy / STRIDE) - OFFSET;

	screenToWorld(x: number, y: number): Coords {
		return {x: this.cam.x + x / this.cam.scale, y: this.cam.y + y / this.cam.scale };
	};
	worldToScreen(x: number, y: number): Coords {
		return {x: (x - this.cam.x) * this.cam.scale, y: (y - this.cam.y) * this.cam.scale}
	}
	snap(val: number) : number {
		return Math.floor(val / this.gridSize);
	}
	clearGol(): void {
		this.golCtx.clearRect(0, 0, this.golCanvas.width, this.golCanvas.height);
	};
	clearGrid(): void {
		this.gridCtx.clearRect(0, 0, this.gridCanvas.width, this.gridCanvas.height);
	};
	gridCoords(x: number, y: number): Coords {
		const world = this.screenToWorld(x, y);
		const wx = this.snap(world.x);
		const wy = this.snap(world.y);
		return {x: wx, y: wy};
	}
	mouseCoords(event: MouseEvent): Coords{
		const rect = this.golCanvas.getBoundingClientRect();
		return {x: event.clientX - rect.left, y: event.clientY - rect.top};
	}
	drawGrid(step: number, color: string, width: number, left: number, right: number, top: number, bottom: number): void {
		this.gridCtx.beginPath();
		this.gridCtx.strokeStyle = color;
		this.gridCtx.lineWidth = width / this.cam.scale;

		for (let gx: number = Math.floor(left / step) * step; gx <= right; gx += step) {
			this.gridCtx.moveTo(gx, top);
			this.gridCtx.lineTo(gx, bottom);
		}
		for (let gy: number = Math.floor(top / step) * step; gy <= bottom; gy += step) {
			this.gridCtx.moveTo(left, gy);
			this.gridCtx.lineTo(right, gy);
		}
		this.gridCtx.stroke();
	}
	drawSquare(x: number, y: number, color: string) {
		// console.log(`Drawing square on ${x}, ${y}`)
		this.golCtx.fillStyle = color;
		this.golCtx.fillRect(x * this.gridSize + 0.3, y * this.gridSize + 0.3, this.gridSize - 0.6, this.gridSize - 0.6);
	};
	updateSpeed(speed: number) {
		if (speed <= 80) {
			this.speedPerFrame = 1;
			this.fpsInterval = 1000 / speed;
		} else {
			this.fpsInterval = 12.5;
			this.speedPerFrame = speed - 80;
		}
	};
	updateFilterStrength(filterStrengthPercentage: number) {
		this.filterStrength = (filterStrengthPercentage / 100) * 255;
	}
	updateImage(image: HTMLImageElement, imageURL: string) {
		URL.revokeObjectURL(this.imgURL);
		this.img = image;
		this.imgURL = imageURL;
	}
	updatePattern(patternURL: string) {
		URL.revokeObjectURL(this.patternURL);
		this.patternURL = patternURL;
	}
	zoom(x: number, y: number, scrollDelta: number) {
		const {x: wx, y : wy} = this.screenToWorld(x, y);
		const next = Math.max(this.minScale, Math.min(this.maxScale, this.cam.scale * Math.pow(1.1, scrollDelta)))
		this.setCam(wx - x / next, wy - y / next, next);
	};
	setCam(x: number, y: number, scale: number) {
		this.cam.x = x;
		this.cam.y = y;
		this.cam.scale = scale;
	};
	focusCam(width: number, height: number) {
		// Calculate camera scale that keeps image in frame by taking min of canvas to image width or height ratios
		this.setCam(0, 0, 0.01);
		const scaleMax = 1;
		const scaleBuffer = 0.01;
		const newCamScale = Math.min(this.golCanvas.width / (width * this.gridSize) - scaleBuffer, this.golCanvas.height / (height * this.gridSize) - scaleBuffer, scaleMax);
		this.cam.scale = newCamScale;
		// Move camera to center of camera viewpoint
		const centerCoords = this.gridCoords(this.golCanvas.width / 2, this.golCanvas.height / 2);
		const w = (centerCoords.x - (width / 2)) * this.gridSize;
		const h = (centerCoords.y - (height / 2)) * this.gridSize;
		this.setCam(-w, -h, this.cam.scale)
	}
	updateCounters(conwayGridLive: Set<number>, restart=false, skip=false) {
		if (restart) {
			this.generation = 0;
		}
		this.popCounter.innerHTML = `${conwayGridLive.size}`;
		if (skip) {
			return;
		}
		this.genCounter.innerHTML = `${this.generation}`;
	}
	updateCursorPosition(x: number, y: number) {
		this.cursorPosition.innerHTML = `x: ${x} y: ${y}`;
	}
	updateLastClickPosition(x: number, y: number) {
		this.lastClickPosition.innerHTML = `x: ${x} y: ${y}`;
	}
	render(conwayGridLive: Iterable<number>) {
		this.clearGol();
		this.clearGrid();
		this.gridCtx.setTransform(this.cam.scale, 0, 0, this.cam.scale, -this.cam.x * this.cam.scale, -this.cam.y * this.cam.scale);
		this.golCtx.setTransform(this.cam.scale, 0, 0, this.cam.scale, -this.cam.x * this.cam.scale, -this.cam.y * this.cam.scale);

		const p1 = this.screenToWorld(0, 0);
		const p2 = this.screenToWorld(this.golCanvas.clientWidth, this.golCanvas.clientHeight);
		const left = p1.x;
		const right = p2.x;
		const top = p1.y;
		const bottom = p2.y;

		const gridColor = "#3c4043"
		const gridLineWidth = Math.min(3, Math.max(3 * ((this.cam.scale) / 10), 0.75));

		if (this.cam.scale >= 0.25) this.drawGrid(this.gridSize, gridColor, gridLineWidth, left, right, top, bottom);
		for (let xy of conwayGridLive) {
			const x = this.decodeX(xy);
			const y = this.decodeY(xy);
			const worldX = x * this.gridSize;
			const worldY = y * this.gridSize;
			if (worldX + this.gridSize < left || worldX > right || worldY + this.gridSize < top || worldY > bottom) continue;
			this.drawSquare(x, y, this.cellColor);
		}
		this.golCtx.setTransform(1, 0, 0, 1, 0, 0);
		this.gridCtx.setTransform(1, 0, 0, 1, 0, 0);
	};
}

export { GridTemplate }