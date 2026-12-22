# Real-ESRGAN General x4v3

[Official weights](https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-general-x4v3.pth)
from Xintao Wang's Real-ESRGAN, under the included BSD 3-Clause license.
The source file SHA-256 is
`8dc7edb9ac80ccdc30c3a5dca6616509367f05fbc184ad95b731f05bece96292`.

The browser implementation in `lib/realesrgan.ts` reads the 34 SRVGGNetCompact
convolutions in order. Each block has float32 little-endian HWIO kernel values,
biases and (except for the last layer) channel-wise PReLU slopes from `params`.
For the last kernel and biases, output index `3 * offset + channel` comes from
PyTorch index `16 * channel + offset`, matching TensorFlow depthToSpace.
