"""Convert RetroArch reshade LUT strip PNGs (width=N*N, height=N) into compact .bin files.
Layout of the PNG strip (see reshade/shaders/LUT/LUT.slang): pixel(x = b*N + r, y = g).
Output .bin: 4-byte magic 'CLUT', uint8 size N (resampled to <= 33), then N^3 RGB triplets, r fastest, then g, then b.
"""
import sys, struct
from PIL import Image
import numpy as np

def load_strip(path):
    im = np.asarray(Image.open(path).convert('RGB')).astype(np.float64) / 255.0
    n = im.shape[0]
    assert im.shape[1] == n * n, (path, im.shape)
    # lut[b, g, r, c]
    lut = np.zeros((n, n, n, 3))
    for b in range(n):
        lut[b] = im[:, b * n:(b + 1) * n, :]   # rows = g, cols = r
    return lut

def resample(lut, m):
    n = lut.shape[0]
    if n == m:
        return lut
    t = np.linspace(0, n - 1, m)
    i0 = np.floor(t).astype(int); i1 = np.minimum(i0 + 1, n - 1); f = t - i0
    def interp(a, axis):
        a0 = np.take(a, i0, axis=axis); a1 = np.take(a, i1, axis=axis)
        sh = [1] * a.ndim; sh[axis] = m
        return a0 * (1 - f.reshape(sh)) + a1 * f.reshape(sh)
    return interp(interp(interp(lut, 0), 1), 2)

def write_bin(lut, out):
    n = lut.shape[0]
    data = np.clip(np.round(lut * 255), 0, 255).astype(np.uint8)  # [b][g][r][c]
    with open(out, 'wb') as fh:
        fh.write(b'CLUT' + struct.pack('B', n) + data.tobytes())

if __name__ == '__main__':
    src, dst, maxn = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 33
    lut = load_strip(src)
    n = lut.shape[0]
    m = n if n <= maxn else maxn
    lut = resample(lut, m)
    write_bin(lut, dst)
    # report deviation from identity for sanity
    g = np.linspace(0, 1, m)
    ident = np.stack(np.meshgrid(g, g, g, indexing='ij')[::-1], -1)  # [b][g][r] -> (r,g,b)
    print(f'{src.split("/")[-1]}: {n}->{m}  mean|L-I|={np.abs(lut-ident).mean():.4f}  white={lut[-1,-1,-1].round(3)}  black={lut[0,0,0].round(3)}')
