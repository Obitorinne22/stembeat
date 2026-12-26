#!/usr/bin/env python3
"""Make the graphs the app splits songs with on the phone (lib/localSplit).

Downloads SCNet and SCNet-large (MIT code and weights, starrytong/SCNet; int8 ONNX exports by
audiojs on Hugging Face, pinned by revision and SHA-256) and wraps each so it takes and returns
waveforms: the STFT and the inverse STFT run inside the graph, natively, instead of in JS.

  python3 -m pip install onnx==1.24.0 numpy
  python3 scripts/make-local-models.py           # writes assets/models/*.onnx and models.generated.ts

The .onnx files are not committed (60 MB); CI runs this before every native build. The generated
TS file is committed with nulls, so a build without the models still bundles (the option is hidden).
"""
import hashlib, os, sys, urllib.request
import numpy as np, onnx
from onnx import helper as h, TensorProto as TP, numpy_helper as nh, compose

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, 'assets', 'models')
GEN = os.path.join(ROOT, 'src', 'lib', 'localSplit', 'models.generated.ts')
CACHE = os.path.join(os.path.expanduser('~'), '.cache', 'hella-models')
MODELS = {
    'scnet': ('audiojs/scnet', 'e71bcdb42bce1d62b7fae25ba90fcbcf90f73f46', 'scnet.int8.onnx',
              '98228931494151762a1c4ab1ec7899a894b1f81fd4a509921a9d2f9bacc50845'),
    'scnet-large': ('audiojs/scnet-large', '95f22d9e68f6cab78aef358f1a0de248d4edf805', 'scnet-large.int8.onnx',
                    'b2dc586a1e0e6c0afe4915e9057ea29111397b7bbf589edc3d85de91de79cd72'),
}


def fetch(repo, rev, name, sha):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, f'{rev[:12]}-{name}')
    if not os.path.exists(path):
        url = f'https://huggingface.co/{repo}/resolve/{rev}/{name}'
        print('download', url)
        urllib.request.urlretrieve(url, path + '.part')
        os.replace(path + '.part', path)
    digest = hashlib.sha256(open(path, 'rb').read()).hexdigest()
    if sha and digest != sha:
        os.remove(path)
        sys.exit(f'{name}: SHA-256 {digest} is not the pinned {sha}')
    return path


def wrap(src, dst):
    n, hop, T, L, C, S = 4096, 1024, 476, 485100, 2, 4
    F = n // 2 + 1
    P = (T - 1) * hop          # 486400: SCNet pads the segment to this
    pad = n // 2
    Lp = P + 2 * pad           # 490496 after centre reflect padding
    scale = 1 / np.sqrt(n)
    I = lambda name, a: nh.from_array(np.asarray(a), name)
    inits, nodes = [], []
    def node(op, ins, outs, **kw): nodes.append(h.make_node(op, ins, outs, **kw)); return outs[0]
    # ---- pre: wave [1,2,L] -> mix_spec [1,4,F,T]
    inits += [I('pre_padP', np.array([0, 0, 0, 0, 0, P - L], np.int64)), I('pre_padC', np.array([0, 0, pad, 0, 0, pad], np.int64)),
              I('pre_step', np.array(hop, np.int64)), I('pre_len', np.array(n, np.int64)), I('pre_shp', np.array([C, Lp, 1], np.int64)),
              I('pre_scale', np.array(scale, np.float32)), I('pre_perm_shape', np.array([1, 2 * C, F, T], np.int64))]
    x = node('Pad', ['wave', 'pre_padP'], ['p0'], mode='constant')
    x = node('Pad', [x, 'pre_padC'], ['p1'], mode='reflect')            # [1,2,Lp]
    x = node('Reshape', [x, 'pre_shp'], ['p2'])                          # [2,Lp,1]
    x = node('STFT', [x, 'pre_step', '', 'pre_len'], ['p3'], onesided=1)  # [2,T,F,2]  (no window = ones)
    x = node('Mul', [x, 'pre_scale'], ['p4'])
    x = node('Transpose', [x], ['p5'], perm=[0, 3, 2, 1])                # [2,2(reim),F,T]
    node('Reshape', [x, 'pre_perm_shape'], ['mix_spec_w'])               # [1,4,F,T]: L re, L im, R re, R im
    pre = h.make_graph(nodes, 'pre', [h.make_tensor_value_info('wave', TP.FLOAT, [1, C, L])],
                       [h.make_tensor_value_info('mix_spec_w', TP.FLOAT, [1, 2 * C, F, T])], inits)
    # ---- post: stems_spec [1,16,F,T] -> stems [1,4,2,L]
    inits, nodes = [], []
    G = S * C
    inits += [I('q_shp', np.array([G, 2, F, T], np.int64)), I('q_unscale', np.array(1 / scale, np.float32)),
              I('q_s1', np.array([1], np.int64)), I('q_e1', np.array([F - 1], np.int64)), I('q_ax', np.array([2], np.int64)),
              I('q_neg', np.array([1, -1], np.float32).reshape(1, 1, 1, 2)), I('q_blk', np.array([G, T, 4, hop], np.int64)),
              I('q_flat', np.array([G, Lp], np.int64)), I('q_crop_s', np.array([pad], np.int64)), I('q_crop_e', np.array([pad + L], np.int64)),
              I('q_lastax', np.array([1], np.int64)), I('q_out', np.array([1, S, C, L], np.int64))]
    y = node('Reshape', ['stems_spec', 'q_shp'], ['q0'])                 # [G,2,F,T]
    y = node('Mul', [y, 'q_unscale'], ['q1'])
    y = node('Transpose', [y], ['q2'], perm=[0, 3, 2, 1])                # [G,T,F,2]
    # full spectrum: bins 0..F-1, then conj of bins F-2..1
    mid = node('Slice', [y, 'q_s1', 'q_e1', 'q_ax'], ['q3'])             # bins 1..F-2
    inits.append(I('q_rs', np.array([-1], np.int64))); inits.append(I('q_re', np.array([-(F - 1) - 1], np.int64))); inits.append(I('q_rstep', np.array([-1], np.int64)))
    rev = node('Slice', [mid, 'q_rs', 'q_re', 'q_ax', 'q_rstep'], ['q4']) # reversed
    rev = node('Mul', [rev, 'q_neg'], ['q5'])                            # conjugate
    full = node('Concat', [y, rev], ['q6'], axis=2)                      # [G,T,n,2]
    fr = node('DFT', [full, ''], ['q7'], axis=2, inverse=1, onesided=0)  # [G,T,n,2], /n by ONNX
    inits.append(I('q_r0', np.array([0], np.int64))); inits.append(I('q_r1', np.array([1], np.int64))); inits.append(I('q_ax3', np.array([3], np.int64)))
    fr = node('Slice', [fr, 'q_r0', 'q_r1', 'q_ax3'], ['q8'])            # real part [G,T,n,1]
    fr = node('Reshape', [fr, 'q_blk'], ['q9'])                          # [G,T,4,hop]
    # overlap-add at hop = n/4: output block j = sum_k frame[j-k] block k
    parts = []
    for k in range(4):
        inits += [I(f'q_k{k}s', np.array([k], np.int64)), I(f'q_k{k}e', np.array([k + 1], np.int64)),
                  I(f'q_k{k}pad', np.array([0, k, 0, 0, 0, 3 - k, 0, 0], np.int64))]
        b = node('Slice', [fr, f'q_k{k}s', f'q_k{k}e', 'q_ax'], [f'q_b{k}'])        # [G,T,1,hop]
        b = node('Pad', [b, f'q_k{k}pad'], [f'q_bp{k}'], mode='constant')            # [G,T+3,1,hop]
        parts.append(b)
    s = node('Sum', parts, ['q10'])                                                  # [G,T+3,1,hop] = [G,Lp]
    s = node('Reshape', [s, 'q_flat'], ['q11'])
    env = np.zeros(Lp, np.float32)
    for m in range(T): env[m * hop:m * hop + n] += 1
    inits.append(I('q_env', 1 / env))
    s = node('Mul', [s, 'q_env'], ['q12'])
    s = node('Slice', [s, 'q_crop_s', 'q_crop_e', 'q_lastax'], ['q13'])               # [G,L]
    node('Reshape', [s, 'q_out'], ['stems'])
    post = h.make_graph(nodes, 'post', [h.make_tensor_value_info('stems_spec', TP.FLOAT, [1, 4 * C * 2, F, T])],
                        [h.make_tensor_value_info('stems', TP.FLOAT, [1, S, C, L])], inits)
    core = onnx.load(src)
    op = [h.make_opsetid('', 17)]
    mk = lambda g: h.make_model(g, opset_imports=op, ir_version=core.ir_version)
    m = compose.merge_models(mk(pre), core, io_map=[('mix_spec_w', 'mix_spec')])
    m = compose.merge_models(m, mk(post), io_map=[('stems_spec', 'stems_spec')])
    onnx.checker.check_model(m)
    onnx.save(m, dst)
    print('saved', dst)


def main():
    os.makedirs(OUT, exist_ok=True)
    for key, (repo, rev, name, sha) in MODELS.items():
        dst = os.path.join(OUT, f'{key}-wave.onnx')
        wrap(fetch(repo, rev, name, sha), dst)
    with open(GEN, 'w') as f:
        f.write('// Written by scripts/make-local-models.py: the bundled graphs for splitting in the phone.\n')
        f.write('// Committed with nulls; CI fills it in before a native build.\n')
        f.write('/* eslint-disable @typescript-eslint/no-require-imports */\n')
        f.write('export const MODEL_ASSETS: Record<\'scnet\' | \'scnet-large\', number | null> = {\n')
        for key in MODELS:
            f.write(f"  '{key}': require('../../../assets/models/{key}-wave.onnx'),\n")
        f.write('};\n')
    print('wrote', GEN)


if __name__ == '__main__':
    main()
