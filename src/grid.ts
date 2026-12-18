import {encode, decodeX, decodeY, DELTAS} from "./utils";
const MAX_LINE_COL = 70;
type Grid = {
	playing: boolean;
	live: Set<number>;
	renderCells: Float64Array;
	worker: Worker;
	clearGrid(): void;
	setCellAlive(xy: number): void;
	setCellDead(xy: number): void;
	toggleCell(x: number, y: number): void;
	imageSetCells(image: HTMLImageElement, filterStrength: number): void;
	patternSetCells(pattern: string): void;
	replaceCells(cells: Iterable<number>): void;
}

class ConwayGrid implements Grid {
	static instance: ConwayGrid = new ConwayGrid();
	playing: boolean;
	live: Set<number>;
	renderCells: Float64Array;
	worker: Worker;
	constructor() {
		this.playing = false;
		const initial = ["33,31", "33,32", "32,32", "32,31", "35,35", "35,36", "36,36", "36,35", "33,38", "32,38", "32,39", "33,39", "49,51", "49,52", "50,51", "31,52", "31,53", "51,54", "52,54", "44,52", "44,53", "44,54", "43,52", "42,52", "41,53", "41,54", "41,56", "41,57", "42,58", "43,59", "44,58", "45,57", "43,62", "44,62", "44,63", "43,63"];
		const newInit = [];
		for (let i of initial) {
			const [y, x] = i.split(',').map(Number);
			const e = encode(x, y);
			newInit.push(e)
		}
		this.live = new Set([]);
		this.renderCells = new Float64Array();
		this.worker = new Worker(new URL("./lifeWorker.ts", import.meta.url), { type: "module" });
	}

	clearGrid(): void {
		this.live.clear();

		this.worker.postMessage({
			type: "clear",
		})
	}
	setCellAlive(xy: number): void {
		if (this.live.has(xy)) return;
		this.live.add(xy);

		this.worker.postMessage({
			type: "setAlive",
			xy,
		});
	}

	setCellDead(xy: number): void {
		if (!this.live.has(xy)) return;

		this.live.delete(xy);

		this.worker.postMessage({
			type: "setDead",
			xy,
		})
	}
	toggleCell(x: number, y: number): void {
		const xy = encode(x, y);
		this.live.has(xy) ? this.setCellDead(xy) : this.setCellAlive(xy);
	}
	replaceCells(cells: Iterable<number>): void {
		this.live = new Set(cells);

		const snapshot = Float64Array.from(this.live);

		this.worker.postMessage({
			type: "setCells",
			cells: snapshot,
			generation: 0,
		}, [snapshot.buffer]);
	}

	stepInf(): void {
		const counts = new Map<number, number>();
		for (let xy of this.live) {
			for (let i = 0; i < 8; i++) {
				const neighborXY = xy + DELTAS[i]
				counts.set(neighborXY, (counts.get(neighborXY) || 0) + 1)
			}
		}
		const newLive = new Set<number>();
		for (const [xy, numNeighbors] of counts) {
			if (numNeighbors === 3 || (numNeighbors == 2 && this.live.has(xy))) {
				newLive.add(xy);
			}
		}
		this.live = newLive;
		for (let xy of this.live) {
			if (!newLive.has(xy)) {
				this.setCellDead(xy)
			}
			this.setCellAlive(xy);
		}
		for (let xy of newLive) {
			if (!this.live.has(xy)) {
				this.setCellAlive(xy)
			}
		}
	}
	imageSetCells(image: HTMLImageElement, filterStrength: number): void {
		let imgLive:number[] = [];
		const canvas = document.createElement("canvas");
		const ctx = canvas.getContext("2d");
		canvas.width = image.width;
		canvas.height = image.height;
		ctx?.drawImage(image, 0, 0);
		const imgData = ctx?.getImageData(0, 0, canvas.width, canvas.height);
		const data = imgData!.data;
		const w = imgData?.width!;
		const h = imgData?.height!;
		const l = w! * h!;
		for (let i = 0; i < l; i++) {
			let y = Math.floor(i / w);
			let x = i % w;
			let r = data[i*4];
			let g = data[i*4 + 1];
			let b = data[i*4 + 2];
			let grayscale = 0.21263903 * r + 0.71516871 * g + 0.072192319 * b
			if (255-grayscale > filterStrength) {
				const xy = encode(x, y)
				imgLive.push(xy);
			} 
		}
		this.replaceCells(imgLive);
	}
	async decodeRLE(lines: string[]): Promise<[number, number]> {
		let patternLive:number[] = [];
		let x = 0;
		let y = 0;
		let w;
		let h;
		let calcW = 0;
		let calcH = 0;
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i]
			if (line[0] === "#") continue;
			if (line[0] === "x") {
				const header = lines[i].split(", ");
				w = header[0].split(" = ")[1];
				h = header[1].split(" = ")[1];
				continue;
			}
			let count = "";
			for (let c = 0; c < line.length; c++) {
				if (line[c] >= '0' && line[c] <= '9') {
					count += line[c];
				} else {
					const tag = line[c]
					const countNum = Number(count);
					if (tag === "$") {
						if (x > calcW) calcW = x;
						y += countNum || 1;
						x = 0;
					} else if (tag === "b") {
						x += countNum || 1;
					} else if (tag === "o") {
						const n = countNum || 1;
						for (let cnt = 0; cnt < n; cnt++) {
							patternLive.push(encode(x, y));
							x += 1
						}
					} else if (tag === "!") {
						if (x > calcW) calcW = x;
						calcH = y + 1;
						// console.log("file done")
						// console.log(h, calcH, w, calcW);
						if (Number(h) !== calcH || Number(w) !== calcW) {
							console.warn("height and width don't match")
						}
					} else {
						throw new Error("Error decoding")
					}
					count = "";
				}
			}
		}
		this.replaceCells(patternLive);
		return [calcW, calcH];
	}
	async decodeCells(lines: string[]): Promise<[number, number]> {
		let patternLive:number[] = [];
		let calcW = 0;
		let calcH = 0;
		let x = 0;
		let y = 0;
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i]
			if (line[0] === "!") continue;
			for (let c = 0; c < line.length; c++) {
				if (line[c] === "O") {
					patternLive.push(encode(x, y));
				}
				x += 1;
			}
			if (x > calcW) calcW = x;
			x = 0;
			y += 1;
		}
		calcH = y + 1;
		this.replaceCells(patternLive);
		return [calcW, calcH];
	}
	download(data: string, fileName: string): void {
		const blob = new Blob([data], {type: "text/plain"});

		const link = document.createElement("a");
		link.href = URL.createObjectURL(blob);
		link.download = fileName;

		link.click();
		URL.revokeObjectURL(link.href);
	}
	async encodeRLE(): Promise<void>{
		const addPieceToDataLines = (currRun: number, currTag: string, currLine: string, endOfLine: boolean, endOfFile: boolean, dataLines: string[]) => {
			let piece = currRun > 1 ? `${currRun}${currTag}` : `${currTag}`;
			if (endOfFile) {
				piece = currTag === "o" ? `${piece}!` : "!";
			} else if (endOfLine) {
				piece = currTag === "o" ?`${piece}$` : "$";
			}
			const totalLen = currLine.length + piece.length + (endOfLine ? 1 : 0);
			if (endOfFile) {
				if (totalLen > MAX_LINE_COL) {
					dataLines.push(currLine, piece);
				} else {
					dataLines.push(currLine + piece);
				}
				return currLine;
			}
			if (totalLen > MAX_LINE_COL) {
				dataLines.push(currLine);
				return piece;
			} else {
				return currLine + piece;
			}
		}
		const dateName = new Date().toISOString().replace(/T/, "-").replace(/\..+/, "").replace(/:/g, "");
		const fileName = `gol_pattern_${dateName}.rle`;
		// Empty encoding
		if (this.live.size === 0) {
			const dataLines: string[] = ["#C Exported RLE file", `x = ${1}, y = ${1}, rule = B3/S23`];
			addPieceToDataLines(0, "", "", false, true, dataLines);
			const data = dataLines.join("\n")
			this.download(data, fileName);
			return;
		}
		// Encoding with data
		let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
		for (const xy of this.live) {
			const x = decodeX(xy);
			const y = decodeY(xy)
			if (x < minX) minX = x;
			if (y < minY) minY = y;
			if (x > maxX) maxX = x;
			if (y > maxY) maxY = y;
		}
		const w = maxX - minX + 1;
		const h = maxY - minY + 1;
		const dataLines: string[] = ["#C Exported RLE file", `x = ${w}, y = ${h}, rule = B3/S23`];
		let currLine = ""
		for (let y = minY; y <= maxY; y++) {
			let currRun = 0;
			let currTag = "";
			for (let x = minX; x <= maxX; x++) {
				const alive = this.live.has(encode(x, y))
				const newTag = alive ? "o" : "b";
				if (newTag != currTag) {
					if (currRun != 0 && currTag != "") {
						currLine = addPieceToDataLines(currRun, currTag, currLine, false, false, dataLines)
					}
					currRun = 1;
					currTag = newTag;
				} else {
					currRun += 1
				}
				if (x === maxX) {
					if (y === maxY) {
						// EOF
						addPieceToDataLines(currRun, currTag, currLine, false, true, dataLines)
					} else {
						// End of line
						currLine = addPieceToDataLines(currRun, currTag, currLine, true, false, dataLines);
					}
				}
			}
		}

		const data = dataLines.join("\n")
		this.download(data, fileName);
	}
	detectFormat(firstLine: string): string {
		const firstChar = firstLine[0];
		if (firstChar === "#" || firstLine[0] == "x"){
			return "rle";
		} else if (firstChar === "!" || firstChar === "." || firstChar === "O") {
			return "cells";
		} else {
			return "unknown"
		}
	}

	async patternSetCells(patternURL: string): Promise<[number, number]> {
		const res = await fetch(patternURL);
		const text = await res.text()
		const lines = text.split(/\r?\n/);
		const fileFormat = this.detectFormat(lines[0]);
		if (fileFormat === "rle") {
			return this.decodeRLE(lines);
		} else if (fileFormat === "cells") {
			return this.decodeCells(lines);
		} else {
			throw new Error("Unsupported file type")
		}
	}
}

export { ConwayGrid };
