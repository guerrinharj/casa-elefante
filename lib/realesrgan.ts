import * as tf from "@tensorflow/tfjs";

// Real-ESRGAN General x4v3 (SRVGGNetCompact). The weights are packed in
// execution order, with HWIO kernels and the final channels in depthToSpace order.
async function loadWeights() {
    const response = await fetch("/models/realesr-general-x4v3/weights.bin", {
        signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) throw new Error("Não foi possível carregar o Real-ESRGAN.");
    const data = new Float32Array(await response.arrayBuffer());
    if (data.byteLength !== 4853184) throw new Error("Pesos incompletos do Real-ESRGAN.");
    let offset = 0;
    function take(length: number) {
        const start = offset;
        offset += length;
        return data.subarray(start, offset);
    }
    return Array.from({ length: 34 }, (_, index) => {
        const input = index === 0 ? 3 : 64;
        const output = index === 33 ? 48 : 64;
        return {
            kernel: tf.tensor4d(take(9 * input * output), [3, 3, input, output]),
            bias: tf.tensor1d(take(output)),
            slope: index === 33 ? null : tf.tensor1d(take(output)),
        };
    });
}

let weights: ReturnType<typeof loadWeights> | undefined;

export async function enlarge(source: HTMLCanvasElement) {
    weights ??= loadWeights().catch(error => {
        weights = undefined;
        throw error;
    });
    const layers = await weights;
    const output = document.createElement("canvas");
    output.width = source.width * 4;
    output.height = source.height * 4;
    const context = source.getContext("2d")!;
    const target = output.getContext("2d")!;
    // Each 3x3 convolution needs one neighboring pixel on each side.
    const margin = layers.length;
    const size = 192;
    for (let y = 0; y < source.height; y += size) {
        for (let x = 0; x < source.width; x += size) {
            const left = Math.max(0, x - margin);
            const top = Math.max(0, y - margin);
            const width = Math.min(x + size + margin, source.width) - left;
            const height = Math.min(y + size + margin, source.height) - top;
            const tile = context.getImageData(left, top, width, height);
            const input = tf.tidy(() =>
                tf.browser.fromPixels(tile).toFloat().div(255).reshape<tf.Tensor4D>([1, height, width, 3]));
            let features = input;
            try {
                for (const { kernel, bias, slope } of layers) {
                    const next = tf.tidy(() => {
                        const conv = tf.conv2d(features, kernel, 1, "same").add(bias);
                        return (slope ? tf.prelu(conv, slope) : conv) as tf.Tensor4D;
                    });
                    if (features !== input) features.dispose();
                    features = next;
                }
                const result = tf.tidy(() => {
                    const base = tf.image.resizeNearestNeighbor(input, [height * 4, width * 4]);
                    return tf.depthToSpace(features, 4).add(base).clipByValue(0, 1)
                        .reshape<tf.Tensor3D>([height * 4, width * 4, 3]);
                });
                try {
                    const bytes = await tf.browser.toPixels(result);
                    const pixels = new ImageData(new Uint8ClampedArray(bytes), width * 4, height * 4);
                    target.putImageData(pixels, left * 4, top * 4,
                        (x - left) * 4, (y - top) * 4, size * 4, size * 4);
                } finally {
                    result.dispose();
                }
            } finally {
                if (features !== input) features.dispose();
                input.dispose();
            }
            await tf.nextFrame();
        }
    }
    return output;
}
