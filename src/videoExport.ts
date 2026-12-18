import { Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat, ALL_FORMATS, Quality,} from "mediabunny";
import { createGpuVideoLife, type GpuLifeOptions } from "./gpuLife";

export async function exportLifeVideo(file: File, options: GpuLifeOptions, onProgress: (progress: number) => void, signal: AbortSignal): Promise<Blob> {
	const input = new Input({
		source: new BlobSource(file),
		formats: ALL_FORMATS,
	});

	const target = new BufferTarget();

	const output = new Output({
		format: new Mp4OutputFormat(),
		target,
	})

	let renderer: ReturnType<typeof createGpuVideoLife> | undefined;

	let conversion: Conversion | undefined;
	let cancelTask: Promise<void> | undefined;

	const cancelConversion = () => {
		if (conversion) {
			cancelTask ??= conversion.cancel().catch(error => {
				console.error("Cancellation failed:", error);
			});
		}
	};
	signal.addEventListener("abort", cancelConversion);

	try {
		signal.throwIfAborted();

		const videoTrack = await input.getPrimaryVideoTrack();
		const audioTrack = await input.getPrimaryAudioTrack();

		if (!videoTrack) {
			throw new Error("No video track found.");
		}

		const width = Math.round(await videoTrack.getDisplayWidth());
		const height = Math.round(await videoTrack.getDisplayHeight());

		const outputWidth = Math.ceil(width / 2) * 2;
		const outputHeight = Math.ceil(height / 2)  *2;

		signal.throwIfAborted();

		const sourceCanvas = document.createElement("canvas");

		sourceCanvas.width = width;
		sourceCanvas.height = height;

		const sourceCtx = sourceCanvas.getContext("2d", {alpha: false});

		if (!sourceCtx) {
			throw new Error("Could not create source canvas.");
		}

		const exportCanvas = document.createElement("canvas");

		exportCanvas.width = outputWidth;
		exportCanvas.height = outputHeight;

		const exportLife = createGpuVideoLife(exportCanvas, null, options);
		renderer = exportLife;
		let lastTimestamp = -Infinity;
		conversion = await Conversion.init({
			input,
			output,

			tracks: "primary",

			video: {
				codec: "avc",
				quality: new Quality("very-high"),

				forceTranscode: true,
				allowTransformationMetadata: false,

				processedWidth: outputWidth,
				processedHeight: outputHeight,

				process: (sample) => {
					if (sample.timestamp < lastTimestamp) {
						throw new Error("Video frames out of order");
					}
					lastTimestamp = sample.timestamp;

					sample.draw(sourceCtx, 0, 0, width, height)
					exportLife.processCanvasFrame(sourceCanvas);

					return exportCanvas;
				},

			},

			audio: {
				discard: false,
			},
		});

		const hasTrack = (id: number) => conversion!.utilizedTracks.some(track => track.id === id);

		if (!conversion.isValid || !hasTrack(videoTrack.id) || (audioTrack && !hasTrack(audioTrack.id))) {
			console.error("Discarded tracks:", conversion.discardedTracks);

			throw new Error("Your bowser cannot export this video");
		}

		signal.throwIfAborted();

		conversion.onProgress = (progress) => {
			onProgress(progress);
		};

		await conversion.execute();

		signal.throwIfAborted();

		if(!target.buffer) {
			throw new Error("No exported video produced")
		}

		return new Blob([target.buffer], {
			type: "video/mp4",
		});
	} catch (error) {
		cancelConversion();

		if (cancelTask) {
			await cancelTask;
		}

		throw error;
	} finally {
		signal.removeEventListener("abort", cancelConversion);
		renderer?.dispose();
		input.dispose();
	}
}